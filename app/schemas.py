from decimal import Decimal
from uuid import UUID
from typing import Optional, List
from pydantic import BaseModel, Field
from app.models import StatusPedidoJIT, FormaPagamento, PerfilUsuario

# --- MARCENARIA ---
class MarcenariaCreate(BaseModel):
    nome_fantasia: str
    cnpj: str
    cidade: str = "Alto Paraná"
    cep: str
    alvara_funcionamento: str

class MarcenariaResponse(MarcenariaCreate):
    id: UUID
    ativa: bool

    class Config:
        from_attributes = True

# --- PRODUTO E CURTIDAS (RN10) ---
class ProdutoCreate(BaseModel):
    marcenaria_id: UUID
    nome: str
    descricao: Optional[str] = None
    material_base: str
    materiais_opcionais: List[str] = []
    medida_min_cm: Decimal = Field(..., gt=0)
    medida_max_cm: Decimal = Field(..., gt=0)
    preco_base: Decimal = Field(..., ge=0)
    prazo_entrega_dias: int = Field(..., gt=0)

class ProdutoResponse(ProdutoCreate):
    id: UUID
    curtidas: int

    class Config:
        from_attributes = True

class CurtirProdutoRequest(BaseModel):
    usuario_id: UUID

class CurtidaResponse(BaseModel):
    produto_id: UUID
    curtidas: int
    curtido_pelo_usuario: bool
    mensagem: str

# --- PEDIDO E CHECKOUT ---
class AdicionarItemRequest(BaseModel):
    usuario_id: UUID
    produto_id: UUID
    altura_cm: Decimal
    largura_cm: Decimal
    profundidade_cm: Decimal
    material_escolhido: str
    adicional_material: Decimal = Decimal("0.00")
    quantidade: int = Field(default=1, gt=0)

class CheckoutRequest(BaseModel):
    forma_pagamento: FormaPagamento
    cidade_destino: str = "Alto Paraná"

class AtualizarStatusJITRequest(BaseModel):
    novo_status: StatusPedidoJIT

# --- USUÁRIOS E CLUBE S-MARC ---
class UsuarioCreate(BaseModel):
    nome: str
    cpf: str
    email: str
    senha: str
    telefone: str
    endereco: str
    perfil: PerfilUsuario = PerfilUsuario.CLIENTE
    marcenaria_id: Optional[UUID] = None

class UsuarioResponse(BaseModel):
    id: UUID
    nome: str
    email: str
    perfil: str
    marcenaria_id: Optional[UUID] = None

    class Config:
        from_attributes = True

class LoginRequest(BaseModel):
    email: str
    senha: str

class AssinarClubeRequest(BaseModel):
    tipo_plano: str = "MENSAL_PRO"
    valor_mensal: Decimal = Decimal("49.90")

class ProdutoCreate(BaseModel):
    marcenaria_id: Optional[UUID] = None
    nome: str
    descricao: Optional[str] = None
    material_base: str
    materiais_opcionais: List[str] = []
    medida_min_cm: Decimal = Field(..., gt=0)
    medida_max_cm: Decimal = Field(..., gt=0)
    preco_base: Decimal = Field(..., ge=0)
    prazo_entrega_dias: int = Field(..., gt=0)

class ProdutoUpdate(BaseModel):
    nome: Optional[str] = None
    descricao: Optional[str] = None
    material_base: Optional[str] = None
    materiais_opcionais: Optional[List[str]] = None
    medida_min_cm: Optional[Decimal] = Field(default=None, gt=0)
    medida_max_cm: Optional[Decimal] = Field(default=None, gt=0)
    preco_base: Optional[Decimal] = Field(default=None, ge=0)
    prazo_entrega_dias: Optional[int] = Field(default=None, gt=0)

class ProdutoResponse(BaseModel):
    id: UUID
    marcenaria_id: UUID
    nome: str
    descricao: Optional[str] = None
    material_base: str
    materiais_opcionais: List[str] = []
    medida_min_cm: Decimal
    medida_max_cm: Decimal
    preco_base: Decimal
    prazo_entrega_dias: int
    curtidas: int

    class Config:
        from_attributes = True