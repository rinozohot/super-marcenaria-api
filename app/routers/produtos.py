import os
import uuid
import httpx
from pathlib import Path
from uuid import UUID
from typing import List, Optional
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

# Modelo .glb público de fallback caso o HF_TOKEN não esteja configurado ou a cota gratuita esgote
FALLBACK_GLB_URL = "https://modelviewer.dev/shared-assets/models/Astronaut.glb"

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
    # Invalida cache 3D antigo para regenerar com os novos ângulos na próxima solicitação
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

    # 1. Retorna do cache se já foi gerado anteriormente
    if produto.modelo_3d_url:
        return {
            "produto_id": produto.id,
            "modelo_3d_url": produto.modelo_3d_url,
            "origem": "cache",
            "imagens_analisadas": len(produto.imagens_urls)
        }

    # 2. Tenta gerar via Hugging Face Inference API se HF_TOKEN estiver configurado no .env
    modelo_gerado_url = None
    origem = "demonstracao_fallback"

    if HF_TOKEN:
        try:
            primeira_img_path = Path(produto.imagens_urls[0].lstrip("/"))
            if primeira_img_path.exists():
                async with httpx.AsyncClient(timeout=45.0) as client:
                    resp = await client.post(
                        "https://api-inference.huggingface.co/models/stabilityai/TripoSR",
                        headers={"Authorization": f"Bearer {HF_TOKEN}"},
                        content=primeira_img_path.read_bytes()
                    )
                    if resp.status_code == 200 and len(resp.content) > 1000:
                        glb_nome = f"{produto.id}_ia3d.glb"
                        glb_path = UPLOAD_DIR / glb_nome
                        glb_path.write_bytes(resp.content)
                        modelo_gerado_url = f"/static/uploads/produtos/{glb_nome}"
                        origem = "huggingface_triposr"
        except Exception:
            modelo_gerado_url = None

    # 3. Fallback garantido para apresentação sem créditos pagos
    if not modelo_gerado_url:
        modelo_gerado_url = FALLBACK_GLB_URL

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