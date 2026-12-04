from decimal import Decimal
from uuid import UUID
from typing import Optional, List
from pydantic import BaseModel, Field, model_validator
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

# --- COTAS TÉCNICAS E PREDEFINIÇÕES PARAMÉTRICAS ---
class MedidaAdicionalSchema(BaseModel):
    nome: str = Field(..., min_length=1, max_length=100)
    padrao_cm: Decimal = Field(..., gt=0)
    min_cm: Decimal = Field(..., gt=0)
    max_cm: Decimal = Field(..., gt=0)
    editavel: bool = True

    @model_validator(mode="after")
    def validar_intervalo(self):
        if self.max_cm < self.min_cm:
            raise ValueError(f"Cota '{self.nome}': max_cm deve ser maior ou igual a min_cm.")
        if not (self.min_cm <= self.padrao_cm <= self.max_cm):
            raise ValueError(f"Cota '{self.nome}': padrao_cm deve estar entre min_cm e max_cm.")
        return self

class MedidaAdicionalEscolhida(BaseModel):
    nome: str
    valor_cm: Decimal = Field(..., gt=0)

# --- PRODUTO E CURTIDAS (RN03, RN05, RN08, RN10, RF14) ---
class ProdutoCreate(BaseModel):
    marcenaria_id: Optional[UUID] = None
    nome: str
    descricao: Optional[str] = None
    material_base: str
    materiais_opcionais: List[str] = []

    # Dimensões de referência da foto (Tamanho Padrão)
    altura_padrao_cm: Decimal = Field(..., gt=0)
    largura_padrao_cm: Decimal = Field(..., gt=0)
    profundidade_padrao_cm: Decimal = Field(..., gt=0)

    # Limites fabris por eixo
    altura_min_cm: Decimal = Field(..., gt=0)
    altura_max_cm: Decimal = Field(..., gt=0)
    largura_min_cm: Decimal = Field(..., gt=0)
    largura_max_cm: Decimal = Field(..., gt=0)
    profundidade_min_cm: Decimal = Field(..., gt=0)
    profundidade_max_cm: Decimal = Field(..., gt=0)

    # Cotas técnicas adicionais (editáveis ou travadas pelo marceneiro)
    medidas_adicionais: List[MedidaAdicionalSchema] = Field(default_factory=list)

    # Taxa opcional por cm alterado (None = cálculo volumétrico automático)
    taxa_por_cm: Optional[Decimal] = Field(default=None, ge=0)

    preco_base: Decimal = Field(..., ge=0)
    prazo_entrega_dias: int = Field(..., gt=0)
    imagens_urls: List[str] = Field(default_factory=list, max_length=10)

class ProdutoUpdate(BaseModel):
    nome: Optional[str] = None
    descricao: Optional[str] = None
    material_base: Optional[str] = None
    materiais_opcionais: Optional[List[str]] = None

    altura_padrao_cm: Optional[Decimal] = Field(default=None, gt=0)
    largura_padrao_cm: Optional[Decimal] = Field(default=None, gt=0)
    profundidade_padrao_cm: Optional[Decimal] = Field(default=None, gt=0)

    altura_min_cm: Optional[Decimal] = Field(default=None, gt=0)
    altura_max_cm: Optional[Decimal] = Field(default=None, gt=0)
    largura_min_cm: Optional[Decimal] = Field(default=None, gt=0)
    largura_max_cm: Optional[Decimal] = Field(default=None, gt=0)
    profundidade_min_cm: Optional[Decimal] = Field(default=None, gt=0)
    profundidade_max_cm: Optional[Decimal] = Field(default=None, gt=0)

    medidas_adicionais: Optional[List[MedidaAdicionalSchema]] = None
    taxa_por_cm: Optional[Decimal] = Field(default=None, ge=0)

    preco_base: Optional[Decimal] = Field(default=None, ge=0)
    prazo_entrega_dias: Optional[int] = Field(default=None, gt=0)
    imagens_urls: Optional[List[str]] = Field(default=None, max_length=10)

class ProdutoResponse(BaseModel):
    id: UUID
    marcenaria_id: UUID
    nome: str
    descricao: Optional[str] = None
    material_base: str
    materiais_opcionais: List[str] = []

    altura_padrao_cm: Decimal
    largura_padrao_cm: Decimal
    profundidade_padrao_cm: Decimal

    altura_min_cm: Decimal
    altura_max_cm: Decimal
    largura_min_cm: Decimal
    largura_max_cm: Decimal
    profundidade_min_cm: Decimal
    profundidade_max_cm: Decimal

    medidas_adicionais: List[MedidaAdicionalSchema] = []
    taxa_por_cm: Optional[Decimal] = None

    preco_base: Decimal
    prazo_entrega_dias: int
    curtidas: int
    imagens_urls: List[str] = []
    modelo_3d_url: Optional[str] = None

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
    altura_cm: Decimal = Field(..., gt=0)
    largura_cm: Decimal = Field(..., gt=0)
    profundidade_cm: Decimal = Field(..., gt=0)
    medidas_adicionais: List[MedidaAdicionalEscolhida] = Field(default_factory=list)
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
    perfil: PerfilUsuario
    marcenaria_id: Optional[UUID] = None

    class Config:
        from_attributes = True

class LoginRequest(BaseModel):
    email: str
    senha: str

class AssinarClubeRequest(BaseModel):
    tipo_plano: str = "MENSAL_PRO"
    valor_mensal: Decimal = Decimal("49.90")