from uuid import UUID
from typing import List, Optional
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import or_
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import Marcenaria, Produto, Usuario, CurtidaProduto
from app.schemas import (
    MarcenariaCreate, MarcenariaResponse,
    ProdutoCreate, ProdutoResponse,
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
def cadastrar_produto(dados: ProdutoCreate, db: Session = Depends(get_db)):
    if dados.medida_max_cm < dados.medida_min_cm:
        raise HTTPException(status_code=400, detail="medida_max_cm deve ser maior ou igual a medida_min_cm.")
    
    marcenaria = db.query(Marcenaria).filter(Marcenaria.id == dados.marcenaria_id).first()
    if not marcenaria:
        raise HTTPException(status_code=404, detail="Marcenaria não encontrada.")

    novo_produto = Produto(**dados.model_dump())
    db.add(novo_produto)
    db.commit()
    db.refresh(novo_produto)
    return novo_produto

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
        # Remove a curtida (toggle) e decrementa contador
        db.delete(curtida_existente)
        produto.curtidas = max(0, (produto.curtidas or 0) - 1)
        db.commit()
        return {
            "produto_id": produto.id,
            "curtidas": produto.curtidas,
            "curtido_pelo_usuario": False,
            "mensagem": "Curtida removida."
        }

    # Registra a curtida única (RN10)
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