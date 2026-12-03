from datetime import datetime
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import (
    Pedido, Pagamento, Notificacao, Marcenaria,
    StatusPedidoJIT, StatusPagamento, CanalNotificacao
)

router = APIRouter(prefix="/webhooks", tags=["Webhooks e Automação"])

class WebhookPagamentoPayload(BaseModel):
    gateway_tx_id: str
    status: str  # "approved"

@router.post("/pagamento")
def webhook_confirmacao_pagamento(payload: WebhookPagamentoPayload, db: Session = Depends(get_db)):
    pagamento = db.query(Pagamento).filter(
        Pagamento.gateway_tx_id == payload.gateway_tx_id
    ).first()

    if not pagamento:
        raise HTTPException(status_code=404, detail="Transação não encontrada.")

    if payload.status == "approved" and pagamento.status != StatusPagamento.APROVADO:
        pagamento.status = StatusPagamento.APROVADO
        pagamento.pago_em = datetime.utcnow()

        pedido_principal = db.query(Pedido).filter(Pedido.id == pagamento.pedido_id).first()

        # Busca todos os sub-pedidos do mesmo grupo_checkout_id (RN11)
        if pedido_principal.grupo_checkout_id:
            subpedidos = db.query(Pedido).filter(
                Pedido.grupo_checkout_id == pedido_principal.grupo_checkout_id
            ).all()
        else:
            subpedidos = [pedido_principal]

        ids_liberados = []
        for ped in subpedidos:
            ped.status_jit = StatusPedidoJIT.PAGO
            ids_liberados.append(str(ped.id))

            marcenaria = db.query(Marcenaria).filter(Marcenaria.id == ped.marcenaria_id).first()
            notificacao = Notificacao(
                pedido_id=ped.id,
                canal=CanalNotificacao.WHATSAPP,
                destinatario=marcenaria.nome_fantasia if marcenaria else "Marcenaria",
                mensagem=f"NOVO SUB-PEDIDO PAGO ({pagamento.gateway_tx_id})! Valor: R$ {ped.valor_total}. Liberado para produção JIT.",
                enviada=True
            )
            db.add(notificacao)

        db.commit()

        return {
            "mensagem": f"Pagamento aprovado via Webhook! {len(subpedidos)} sub-pedido(s) liberado(s) para produção JIT.",
            "subpedidos_liberados": ids_liberados,
            "status_jit": StatusPedidoJIT.PAGO
        }

    return {"mensagem": "Evento ignorado ou já processado."}