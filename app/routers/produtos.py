from uuid import UUID
from typing import List, Optional
from fastapi import APIRouter, Depends, HTTPException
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

    # Isolamento Multi-Tenant: força o produto a pertencer à marcenaria do marceneiro logado
    if dados.marcenaria_id and dados.marcenaria_id != marceneiro.marcenaria_id:
        raise HTTPException(status_code=403, detail="Você só pode cadastrar produtos na sua própria marcenaria.")

    payload = dados.model_dump()
    payload["marcenaria_id"] = marceneiro.marcenaria_id

    novo_produto = Produto(**payload)
    db.add(novo_produto)
    db.commit()
    db.refresh(novo_produto)
    return novo_produto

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

    # Impede que a Marcenaria A edite produto da Marcenaria B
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