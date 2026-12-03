import os
import uuid
import shutil
import asyncio
from pathlib import Path
from uuid import UUID
from typing import List, Optional
from PIL import Image
import trimesh
import numpy as np
from fastapi import APIRouter, Depends, HTTPException, UploadFile, File
from sqlalchemy import or_
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import Marcenaria, Produto, Usuario, CurtidaProduto
from app.auth import exigir_marceneiro
from app.schemas import (
    MarcenariaCreate, MarcenariaResponse,
    ProdutoCreate, ProdutoUpdate, ProdutoResponse,
    CurtirProdutoRequest, CurtidaResponse
)

router = APIRouter(prefix="/catalogo", tags=["Catálogo e Marcenarias"])

UPLOAD_DIR = Path("static/uploads/produtos")
UPLOAD_DIR.mkdir(parents=True, exist_ok=True)
HF_TOKEN = os.getenv("HF_TOKEN", "").strip()


def _cor_mdf_por_material(material_base: str) -> list[int]:
    mat = (material_base or "").lower()
    if "branco" in mat:
        return [242, 240, 235, 255]
    if "preto" in mat or "grafite" in mat:
        return [52, 54, 58, 255]
    if "carvalho" in mat or "freijo" in mat or "freijó" in mat or "madeira" in mat:
        return [176, 132, 88, 255]
    if "nogueira" in mat or "imbuia" in mat:
        return [110, 74, 48, 255]
    return [198, 166, 128, 255]  # Tom padrão MDF amadeirado claro


def _gerar_movel_3d_parametrico(produto: Produto, caminhos_imagens: List[Path], destino_glb: Path) -> str:
    """
    Constrói um modelo 3D (.glb) nas proporções reais do móvel cadastrado,
    aplicando a foto principal do produto como textura frontal e a cor do MDF na estrutura.
    """
    largura_m = max(0.4, min(3.0, float((produto.medida_min_cm + produto.medida_max_cm) / 2) / 100.0))
    altura_m = 0.85 if "balc" in produto.nome.lower() or "pia" in produto.nome.lower() else (
        2.10 if "guarda" in produto.nome.lower() or "roupeiro" in produto.nome.lower() else 0.75
    )
    profundidade_m = 0.45 if "aereo" in produto.nome.lower() or "aéreo" in produto.nome.lower() else 0.58

    cena = trimesh.Scene()

    # 1. Corpo principal do móvel (caixa estrutural na cor do MDF escolhido)
    corpo = trimesh.creation.box(extents=[largura_m, altura_m, profundidade_m])
    cor_mdf = _cor_mdf_por_material(produto.material_base)
    corpo.visual.vertex_colors = np.tile(cor_mdf, (len(corpo.vertices), 1))
    cena.add_geometry(corpo, node_name="estrutura_mdf")

    # 2. Painel frontal texturizado com a foto real enviada pelo marceneiro
    if caminhos_imagens and caminhos_imagens[0].exists():
        img = Image.open(caminhos_imagens[0]).convert("RGBA")
        w, h = largura_m * 0.96, altura_m * 0.96
        z_frente = (profundidade_m / 2.0) + 0.004

        vertices = np.array([
            [-w / 2, -h / 2, z_frente],
            [ w / 2, -h / 2, z_frente],
            [ w / 2,  h / 2, z_frente],
            [-w / 2,  h / 2, z_frente],
        ], dtype=np.float64)

        faces = np.array([[0, 1, 2], [0, 2, 3]], dtype=np.int64)
        uv = np.array([[0.0, 0.0], [1.0, 0.0], [1.0, 1.0], [0.0, 1.0]], dtype=np.float64)

        material_textura = trimesh.visual.texture.PBRMaterial(
            baseColorTexture=img,
            metallicFactor=0.05,
            roughnessFactor=0.75
        )
        painel_frontal = trimesh.Trimesh(
            vertices=vertices,
            faces=faces,
            visual=trimesh.visual.TextureVisuals(uv=uv, material=material_textura)
        )
        cena.add_geometry(painel_frontal, node_name="frente_produto")

    cena.export(str(destino_glb), file_type="glb")
    return f"/static/uploads/produtos/{destino_glb.name}"


def _tentar_gerar_via_hf_space(caminhos_imagens: List[Path], destino_glb: Path) -> Optional[str]:
    """
    Tenta reconstruir a malha 3D via Hugging Face Space público (gradio_client).
    """
    if not HF_TOKEN or not caminhos_imagens:
        return None

    from gradio_client import Client, handle_file

    # Tenta primeiro o Space do TripoSR (mais rápido para 1 imagem)
    try:
        client = Client("stabilityai/TripoSR", token=HF_TOKEN)
        resultado = client.predict(
            handle_file(str(caminhos_imagens[0])),
            True,   # remover fundo automaticamente
            0.85,   # foreground ratio
            api_name="/run"
        )
        arquivo_glb = resultado[1] if isinstance(resultado, (list, tuple)) and len(resultado) > 1 else resultado
        if arquivo_glb and os.path.exists(str(arquivo_glb)):
            shutil.copy(str(arquivo_glb), str(destino_glb))
            return f"/static/uploads/produtos/{destino_glb.name}"
    except Exception:
        pass

    return None


@router.post("/marcenarias", response_model=MarcenariaResponse, status_code=201)
def cadastrar_marcenaria(dados: MarcenariaCreate, db: Session = Depends(get_db)):
    nova = Marcenaria(**dados.model_dump())
    db.add(nova)
    db.commit()
    db.refresh(nova)
    return nova


@router.post("/produtos", response_model=ProdutoResponse, status_code=201)
def cadastrar_produto(
    dados: ProdutoCreate,
    db: Session = Depends(get_db),
    marceneiro: Usuario = Depends(exigir_marceneiro)
):
    if dados.medida_max_cm < dados.medida_min_cm:
        raise HTTPException(status_code=400, detail="medida_max_cm deve ser maior ou igual a medida_min_cm.")

    if dados.marcenaria_id and dados.marcenaria_id != marceneiro.marcenaria_id:
        raise HTTPException(status_code=403, detail="Você só pode cadastrar produtos na sua própria marcenaria.")

    payload = dados.model_dump()
    payload["marcenaria_id"] = marceneiro.marcenaria_id

    novo_produto = Produto(**payload)
    db.add(novo_produto)
    db.commit()
    db.refresh(novo_produto)
    return novo_produto


@router.post("/produtos/{produto_id}/imagens", response_model=ProdutoResponse)
async def upload_imagens_produto(
    produto_id: UUID,
    arquivos: List[UploadFile] = File(...),
    db: Session = Depends(get_db),
    marceneiro: Usuario = Depends(exigir_marceneiro)
):
    produto = db.query(Produto).filter(Produto.id == produto_id).first()
    if not produto:
        raise HTTPException(status_code=404, detail="Produto não encontrado.")

    if produto.marcenaria_id != marceneiro.marcenaria_id:
        raise HTTPException(status_code=403, detail="Acesso negado: este produto pertence a outra marcenaria.")

    imagens_atuais = list(produto.imagens_urls or [])
    if len(imagens_atuais) + len(arquivos) > 10:
        raise HTTPException(status_code=400, detail="Limite máximo de 10 imagens por produto (RN03).")

    novas_urls = []
    for arquivo in arquivos:
        if not arquivo.content_type or not arquivo.content_type.startswith("image/"):
            raise HTTPException(status_code=400, detail=f"Arquivo inválido: {arquivo.filename}. Envie apenas imagens.")

        ext = Path(arquivo.filename).suffix or ".jpg"
        nome_unico = f"{produto_id}_{uuid.uuid4().hex[:8]}{ext}"
        destino = UPLOAD_DIR / nome_unico

        conteudo = await arquivo.read()
        destino.write_bytes(conteudo)
        novas_urls.append(f"/static/uploads/produtos/{nome_unico}")

    produto.imagens_urls = imagens_atuais + novas_urls
    produto.modelo_3d_url = None
    db.commit()
    db.refresh(produto)
    return produto


@router.post("/produtos/{produto_id}/gerar-3d")
async def gerar_ou_obter_modelo_3d(produto_id: UUID, db: Session = Depends(get_db)):
    produto = db.query(Produto).filter(Produto.id == produto_id).first()
    if not produto:
        raise HTTPException(status_code=404, detail="Produto não encontrado.")

    if not produto.imagens_urls or len(produto.imagens_urls) == 0:
        raise HTTPException(status_code=400, detail="Regra RN03: Este produto precisa ter ao menos 1 imagem para gerar o modelo 3D.")

    # Ignora cache antigo caso tenha sido o astronauta externo
    if produto.modelo_3d_url and "Astronaut.glb" not in produto.modelo_3d_url:
        caminho_cache = Path(produto.modelo_3d_url.lstrip("/"))
        if caminho_cache.exists():
            return {
                "produto_id": produto.id,
                "modelo_3d_url": produto.modelo_3d_url,
                "origem": "cache",
                "imagens_analisadas": len(produto.imagens_urls)
            }

    caminhos_imagens = [Path(url.lstrip("/")) for url in produto.imagens_urls if Path(url.lstrip("/")).exists()]
    destino_glb = UPLOAD_DIR / f"{produto.id}_movel3d.glb"

    # 1. Tenta geração neural via Hugging Face Space (TripoSR)
    modelo_gerado_url = await asyncio.to_thread(_tentar_gerar_via_hf_space, caminhos_imagens, destino_glb)
    origem = "huggingface_triposr"

    # 2. Fallback inteligente: gera móvel 3D paramétrico com a foto e dimensões reais do produto
    if not modelo_gerado_url:
        modelo_gerado_url = _gerar_movel_3d_parametrico(produto, caminhos_imagens, destino_glb)
        origem = "parametrico_texturizado_smarc"

    produto.modelo_3d_url = modelo_gerado_url
    db.commit()

    return {
        "produto_id": produto.id,
        "modelo_3d_url": modelo_gerado_url,
        "origem": origem,
        "imagens_analisadas": len(produto.imagens_urls)
    }


@router.put("/produtos/{produto_id}", response_model=ProdutoResponse)
def editar_produto(
    produto_id: UUID,
    dados: ProdutoUpdate,
    db: Session = Depends(get_db),
    marceneiro: Usuario = Depends(exigir_marceneiro)
):
    produto = db.query(Produto).filter(Produto.id == produto_id).first()
    if not produto:
        raise HTTPException(status_code=404, detail="Produto não encontrado.")

    if produto.marcenaria_id != marceneiro.marcenaria_id:
        raise HTTPException(status_code=403, detail="Acesso negado: este produto pertence a outra marcenaria.")

    campos = dados.model_dump(exclude_unset=True)
    for campo, valor in campos.items():
        setattr(produto, campo, valor)

    if produto.medida_max_cm < produto.medida_min_cm:
        raise HTTPException(status_code=400, detail="medida_max_cm deve ser maior ou igual a medida_min_cm.")

    db.commit()
    db.refresh(produto)
    return produto


@router.get("/produtos", response_model=List[ProdutoResponse])
def listar_produtos(
    busca: Optional[str] = None,
    material: Optional[str] = None,
    marcenaria_id: Optional[UUID] = None,
    db: Session = Depends(get_db)
):
    query = db.query(Produto)
    termo = busca or material
    if termo:
        query = query.filter(
            or_(
                Produto.nome.ilike(f"%{termo}%"),
                Produto.material_base.ilike(f"%{termo}%"),
                Produto.descricao.ilike(f"%{termo}%")
            )
        )
    if marcenaria_id:
        query = query.filter(Produto.marcenaria_id == marcenaria_id)
    return query.all()


@router.get("/curtidas/{usuario_id}", response_model=List[UUID])
def listar_produtos_curtidos_usuario(usuario_id: UUID, db: Session = Depends(get_db)):
    curtidas = db.query(CurtidaProduto.produto_id).filter(CurtidaProduto.usuario_id == usuario_id).all()
    return [c.produto_id for c in curtidas]


@router.post("/produtos/{produto_id}/curtir", response_model=CurtidaResponse)
def curtir_ou_descurtir_produto(produto_id: UUID, dados: CurtirProdutoRequest, db: Session = Depends(get_db)):
    produto = db.query(Produto).filter(Produto.id == produto_id).first()
    if not produto:
        raise HTTPException(status_code=404, detail="Produto não encontrado.")

    usuario = db.query(Usuario).filter(Usuario.id == dados.usuario_id).first()
    if not usuario:
        raise HTTPException(status_code=404, detail="Usuário não encontrado. Faça login para curtir.")

    curtida_existente = db.query(CurtidaProduto).filter(
        CurtidaProduto.usuario_id == dados.usuario_id,
        CurtidaProduto.produto_id == produto_id
    ).first()

    if curtida_existente:
        db.delete(curtida_existente)
        produto.curtidas = max(0, (produto.curtidas or 0) - 1)
        db.commit()
        return {
            "produto_id": produto.id,
            "curtidas": produto.curtidas,
            "curtido_pelo_usuario": False,
            "mensagem": "Curtida removida."
        }

    nova_curtida = CurtidaProduto(usuario_id=dados.usuario_id, produto_id=produto_id)
    db.add(nova_curtida)
    produto.curtidas = (produto.curtidas or 0) + 1
    db.commit()

    return {
        "produto_id": produto.id,
        "curtidas": produto.curtidas,
        "curtido_pelo_usuario": True,
        "mensagem": "Produto curtido com sucesso!"
    }