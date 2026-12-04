import os
import uuid
import shutil
import asyncio
import logging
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

logger = logging.getLogger("smarc.3d")
router = APIRouter(prefix="/catalogo", tags=["Catálogo e Marcenarias"])

UPLOAD_DIR = Path("static/uploads/produtos")
UPLOAD_DIR.mkdir(parents=True, exist_ok=True)
HF_TOKEN = os.getenv("HF_TOKEN", "").strip()


def _validar_dimensoes_produto(
    alt_padrao, alt_min, alt_max,
    larg_padrao, larg_min, larg_max,
    prof_padrao, prof_min, prof_max
):
    if alt_max < alt_min or not (alt_min <= alt_padrao <= alt_max):
        raise HTTPException(status_code=400, detail="Altura inválida: verifique se Mínimo <= Medida da Foto <= Máximo.")
    if larg_max < larg_min or not (larg_min <= larg_padrao <= larg_max):
        raise HTTPException(status_code=400, detail="Largura inválida: verifique se Mínimo <= Medida da Foto <= Máximo.")
    if prof_max < prof_min or not (prof_min <= prof_padrao <= prof_max):
        raise HTTPException(status_code=400, detail="Profundidade inválida: verifique se Mínimo <= Medida da Foto <= Máximo.")


def _remover_fundo_branco(img: Image.Image, tolerancia: int = 232) -> Image.Image:
    rgba = img.convert("RGBA")
    dados = np.array(rgba, dtype=np.uint8)
    r, g, b = dados[:, :, 0], dados[:, :, 1], dados[:, :, 2]
    mascara_fundo = (r >= tolerancia) & (g >= tolerancia) & (b >= tolerancia)
    dados[mascara_fundo, 3] = 0
    img_sem_fundo = Image.fromarray(dados, mode="RGBA")
    bbox = img_sem_fundo.getbbox()
    if bbox:
        img_sem_fundo = img_sem_fundo.crop(bbox)
    return img_sem_fundo


def _criar_plano_texturizado(img_rgba: Image.Image, largura_m: float, altura_m: float, angulo_y_rad: float = 0.0) -> trimesh.Trimesh:
    w = largura_m / 2.0
    h = altura_m / 2.0
    vertices = np.array([
        [-w, -h,  0.001], [ w, -h,  0.001], [ w,  h,  0.001], [-w,  h,  0.001],
        [ w, -h, -0.001], [-w, -h, -0.001], [-w,  h, -0.001], [ w,  h, -0.001],
    ], dtype=np.float64)
    faces = np.array([[0, 1, 2], [0, 2, 3], [4, 5, 6], [4, 6, 7]], dtype=np.int64)
    uv = np.array([
        [0.0, 0.0], [1.0, 0.0], [1.0, 1.0], [0.0, 1.0],
        [0.0, 0.0], [1.0, 0.0], [1.0, 1.0], [0.0, 1.0],
    ], dtype=np.float64)

    material = trimesh.visual.texture.PBRMaterial(
        baseColorTexture=img_rgba,
        alphaMode="BLEND",
        metallicFactor=0.05,
        roughnessFactor=0.65,
        doubleSided=True
    )
    malha = trimesh.Trimesh(
        vertices=vertices,
        faces=faces,
        visual=trimesh.visual.TextureVisuals(uv=uv, material=material)
    )
    if angulo_y_rad != 0.0:
        rotacao = trimesh.transformations.rotation_matrix(angulo_y_rad, [0, 1, 0])
        malha.apply_transform(rotacao)
    return malha


def _gerar_movel_3d_silhueta_multiview(produto: Produto, caminhos_imagens: List[Path], destino_glb: Path) -> str:
    altura_m = max(0.35, min(2.6, float(produto.altura_padrao_cm) / 100.0))
    largura_m = max(0.35, min(2.6, float(produto.largura_padrao_cm) / 100.0))
    profundidade_m = max(0.30, min(2.0, float(produto.profundidade_padrao_cm) / 100.0))

    cena = trimesh.Scene()
    imagens_validas = [p for p in caminhos_imagens if p.exists()]

    if imagens_validas:
        img_frente = _remover_fundo_branco(Image.open(imagens_validas[0]))
        plano_frente = _criar_plano_texturizado(img_frente, largura_m, altura_m, 0.0)
        cena.add_geometry(plano_frente, node_name="vista_frontal")

        if len(imagens_validas) >= 2:
            img_lado = _remover_fundo_branco(Image.open(imagens_validas[-1]))
            plano_lado = _criar_plano_texturizado(img_lado, profundidade_m, altura_m, np.pi / 2.0)
            cena.add_geometry(plano_lado, node_name="vista_lateral")

    cena.export(str(destino_glb), file_type="glb")
    return f"/static/uploads/produtos/{destino_glb.name}"


# ========================
# ROTAS DE MARCENARIAS
# ========================
@router.post("/marcenarias", response_model=MarcenariaResponse, status_code=201)
def cadastrar_marcenaria(dados: MarcenariaCreate, db: Session = Depends(get_db)):
    nova = Marcenaria(**dados.model_dump())
    db.add(nova)
    db.commit()
    db.refresh(nova)
    return nova


@router.get("/marcenarias/{marcenaria_id}", response_model=MarcenariaResponse)
def obter_marcenaria(marcenaria_id: UUID, db: Session = Depends(get_db)):
    marcenaria = db.query(Marcenaria).filter(Marcenaria.id == marcenaria_id).first()
    if not marcenaria:
        raise HTTPException(status_code=404, detail="Marcenaria não encontrada.")
    return marcenaria


# ========================
# ROTAS DE PRODUTOS
# ========================
@router.post("/produtos", response_model=ProdutoResponse, status_code=201)
def cadastrar_produto(
    dados: ProdutoCreate,
    db: Session = Depends(get_db),
    marceneiro: Usuario = Depends(exigir_marceneiro)
):
    if not marceneiro.marcenaria_id:
        raise HTTPException(status_code=403, detail="Seu perfil de marceneiro não está vinculado a uma marcenaria.")

    if dados.marcenaria_id and dados.marcenaria_id != marceneiro.marcenaria_id:
        raise HTTPException(status_code=403, detail="Você só pode cadastrar produtos na sua própria marcenaria.")

    _validar_dimensoes_produto(
        dados.altura_padrao_cm, dados.altura_min_cm, dados.altura_max_cm,
        dados.largura_padrao_cm, dados.largura_min_cm, dados.largura_max_cm,
        dados.profundidade_padrao_cm, dados.profundidade_min_cm, dados.profundidade_max_cm
    )

    payload = dados.model_dump()
    payload["marcenaria_id"] = marceneiro.marcenaria_id
    payload["medidas_adicionais"] = [m.model_dump(mode="json") for m in dados.medidas_adicionais]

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
        raise HTTPException(status_code=400, detail="Limite máximo de 10 imagens por produto.")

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
async def gerar_ou_obter_modelo_3d(
    produto_id: UUID,
    forcar: bool = False,
    db: Session = Depends(get_db)
):
    produto = db.query(Produto).filter(Produto.id == produto_id).first()
    if not produto:
        raise HTTPException(status_code=404, detail="Produto não encontrado.")

    if not produto.imagens_urls or len(produto.imagens_urls) == 0:
        raise HTTPException(status_code=400, detail="Este produto precisa ter ao menos 1 imagem para gerar o modelo 3D.")

    if not forcar and produto.modelo_3d_url:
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

    modelo_gerado_url = _gerar_movel_3d_silhueta_multiview(produto, caminhos_imagens, destino_glb)
    produto.modelo_3d_url = modelo_gerado_url
    db.commit()

    return {
        "produto_id": produto.id,
        "modelo_3d_url": modelo_gerado_url,
        "origem": "proporcional_smarc",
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
    if "medidas_adicionais" in campos and dados.medidas_adicionais is not None:
        campos["medidas_adicionais"] = [m.model_dump(mode="json") for m in dados.medidas_adicionais]

    for campo, valor in campos.items():
        setattr(produto, campo, valor)

    _validar_dimensoes_produto(
        produto.altura_padrao_cm, produto.altura_min_cm, produto.altura_max_cm,
        produto.largura_padrao_cm, produto.largura_min_cm, produto.largura_max_cm,
        produto.profundidade_padrao_cm, produto.profundidade_min_cm, produto.profundidade_max_cm
    )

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