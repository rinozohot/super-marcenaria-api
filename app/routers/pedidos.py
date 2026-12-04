import uuid
from decimal import Decimal
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import (
    Produto, Pedido, ItemPedido, Pagamento, Usuario, Marcenaria,
    EstadoClube, StatusPedidoJIT, StatusPagamento
)
from app.auth import exigir_marceneiro
from app.schemas import AdicionarItemRequest, CheckoutRequest, AtualizarStatusJITRequest
from app.services.precificacao import calcular_preco_parametrico, validar_medidas_adicionais

router = APIRouter(prefix="/pedidos", tags=["Carrinho, Checkout e Produção JIT"])


@router.post("/carrinho/adicionar")
def adicionar_ao_carrinho(dados: AdicionarItemRequest, db: Session = Depends(get_db)):
    produto = db.query(Produto).filter(Produto.id == dados.produto_id).first()
    if not produto:
        raise HTTPException(status_code=404, detail="Produto não encontrado.")

    usuario = db.query(Usuario).filter(Usuario.id == dados.usuario_id).first()
    if not usuario:
        raise HTTPException(status_code=404, detail="Usuário não encontrado.")

    is_assinante = (
        usuario.assinatura is not None and
        usuario.assinatura.estado == EstadoClube.ATIVA
    )

    medidas_validadas = validar_medidas_adicionais(
        produto.medidas_adicionais,
        [m.model_dump() for m in dados.medidas_adicionais]
    )

    preco_unitario = calcular_preco_parametrico(
        preco_base=produto.preco_base,
        altura_padrao=produto.altura_padrao_cm,
        largura_padrao=produto.largura_padrao_cm,
        profundidade_padrao=produto.profundidade_padrao_cm,
        altura_min=produto.altura_min_cm,
        altura_max=produto.altura_max_cm,
        largura_min=produto.largura_min_cm,
        largura_max=produto.largura_max_cm,
        profundidade_min=produto.profundidade_min_cm,
        profundidade_max=produto.profundidade_max_cm,
        altura_escolhida=dados.altura_cm,
        largura_escolhida=dados.largura_cm,
        profundidade_escolhida=dados.profundidade_cm,
        taxa_por_cm=produto.taxa_por_cm,
        adicional_material=dados.adicional_material,
        is_assinante_clube=is_assinante
    )

    # Busca sub-pedido CARRINHO aberto para a marcenaria deste produto ou cria um novo
    pedido = db.query(Pedido).filter(
        Pedido.usuario_id == usuario.id,
        Pedido.marcenaria_id == produto.marcenaria_id,
        Pedido.status_jit == StatusPedidoJIT.CARRINHO
    ).first()

    if not pedido:
        pedido = Pedido(
            usuario_id=usuario.id,
            marcenaria_id=produto.marcenaria_id,
            status_jit=StatusPedidoJIT.CARRINHO
        )
        db.add(pedido)
        db.flush()

    item = ItemPedido(
        pedido_id=pedido.id,
        produto_id=produto.id,
        altura_cm=dados.altura_cm,
        largura_cm=dados.largura_cm,
        profundidade_cm=dados.profundidade_cm,
        medidas_adicionais=medidas_validadas,
        material_escolhido=dados.material_escolhido,
        quantidade=dados.quantidade,
        preco_unitario_calculado=preco_unitario
    )
    db.add(item)

    pedido.valor_total = Decimal(pedido.valor_total or 0) + (preco_unitario * dados.quantidade)
    db.commit()
    db.refresh(pedido)

    # Soma total de todos os sub-pedidos abertos no carrinho do usuário
    carrinhos_abertos = db.query(Pedido).filter(
        Pedido.usuario_id == usuario.id,
        Pedido.status_jit == StatusPedidoJIT.CARRINHO
    ).all()
    total_geral = sum(Decimal(p.valor_total or 0) for p in carrinhos_abertos)

    return {
        "pedido_id": pedido.id,
        "marcenaria_id": pedido.marcenaria_id,
        "desconto_clube_aplicado": is_assinante,
        "preco_unitario_calculado": preco_unitario,
        "valor_total_subpedido": pedido.valor_total,
        "valor_total_carrinho": total_geral,
        "quantidade_marcenarias": len(carrinhos_abertos)
    }


@router.get("/carrinho/{usuario_id}")
def obter_carrinho_multi_marcenaria(usuario_id: uuid.UUID, db: Session = Depends(get_db)):
    pedidos = db.query(Pedido).filter(
        Pedido.usuario_id == usuario_id,
        Pedido.status_jit == StatusPedidoJIT.CARRINHO
    ).all()

    subpedidos = []
    subtotal_geral = Decimal("0.00")
    total_itens = 0

    for ped in pedidos:
        marcenaria = db.query(Marcenaria).filter(Marcenaria.id == ped.marcenaria_id).first()
        itens_detalhados = []
        for it in ped.itens:
            prod = db.query(Produto).filter(Produto.id == it.produto_id).first()
            itens_detalhados.append({
                "item_id": it.id,
                "produto_id": it.produto_id,
                "nome": prod.nome if prod else "Móvel Sob Medida",
                "altura_cm": it.altura_cm,
                "largura_cm": it.largura_cm,
                "profundidade_cm": it.profundidade_cm,
                "medidas_adicionais": it.medidas_adicionais or [],
                "imagens_urls": prod.imagens_urls if prod else [],
                "material_escolhido": it.material_escolhido,
                "quantidade": it.quantidade,
                "preco_unitario": it.preco_unitario_calculado
            })
            total_itens += it.quantidade

        subtotal_geral += Decimal(ped.valor_total or 0)
        subpedidos.append({
            "pedido_id": ped.id,
            "marcenaria_id": ped.marcenaria_id,
            "marcenaria_nome": marcenaria.nome_fantasia if marcenaria else "Marcenaria Parceira",
            "subtotal_marcenaria": ped.valor_total,
            "itens": itens_detalhados
        })

    return {
        "usuario_id": usuario_id,
        "total_itens": total_itens,
        "quantidade_marcenarias": len(subpedidos),
        "subtotal_geral": subtotal_geral,
        "subpedidos": subpedidos
    }


@router.post("/carrinho/{usuario_id}/checkout")
def finalizar_checkout_multi_marcenaria(usuario_id: uuid.UUID, dados: CheckoutRequest, db: Session = Depends(get_db)):
    subpedidos = db.query(Pedido).filter(
        Pedido.usuario_id == usuario_id,
        Pedido.status_jit == StatusPedidoJIT.CARRINHO
    ).all()

    if not subpedidos:
        raise HTTPException(status_code=400, detail="Seu carrinho está vazio.")

    # Regra RN11: Agrupa todos os sub-pedidos sob um único grupo_checkout_id
    grupo_id = uuid.uuid4()
    frete_por_marcenaria = Decimal("50.00") if dados.cidade_destino.lower() == "alto paraná" else Decimal("120.00")

    valor_total_geral = Decimal("0.00")
    frete_total_geral = Decimal("0.00")
    resumo_subpedidos = []

    for ped in subpedidos:
        ped.grupo_checkout_id = grupo_id
        ped.valor_frete = frete_por_marcenaria
        ped.valor_total = Decimal(ped.valor_total or 0) + frete_por_marcenaria
        ped.status_jit = StatusPedidoJIT.AGUARDANDO_PAGAMENTO

        valor_total_geral += ped.valor_total
        frete_total_geral += frete_por_marcenaria

        marc = db.query(Marcenaria).filter(Marcenaria.id == ped.marcenaria_id).first()
        resumo_subpedidos.append({
            "pedido_id": ped.id,
            "marcenaria": marc.nome_fantasia if marc else str(ped.marcenaria_id),
            "valor_frete": ped.valor_frete,
            "valor_total": ped.valor_total
        })

    # Cria o registro de pagamento vinculado ao primeiro sub-pedido (e rastreado pelo grupo_checkout_id)
    tx_id = f"SMARC-{uuid.uuid4().hex[:10].upper()}"
    pagamento = Pagamento(
        pedido_id=subpedidos[0].id,
        gateway_tx_id=tx_id,
        forma=dados.forma_pagamento,
        status=StatusPagamento.PENDENTE,
        qr_code_copia_cola=f"00020126580014BR.GOV.BCB.PIX0136{tx_id}520400005303986"
    )
    db.add(pagamento)
    db.commit()

    return {
        "grupo_checkout_id": grupo_id,
        "quantidade_subpedidos": len(subpedidos),
        "subpedidos": resumo_subpedidos,
        "frete_total": frete_total_geral,
        "valor_total": valor_total_geral,
        "gateway_tx_id": tx_id,
        "qr_code_copia_cola": pagamento.qr_code_copia_cola
    }


@router.post("/{pedido_id}/cancelar")
def cancelar_pedido_antes_fabricacao(pedido_id: uuid.UUID, db: Session = Depends(get_db)):
    pedido = db.query(Pedido).filter(Pedido.id == pedido_id).first()
    if not pedido:
        raise HTTPException(status_code=404, detail="Pedido não encontrado.")

    # Regra RN12: Só cancela se ainda não entrou em produção
    if pedido.status_jit in [StatusPedidoJIT.EM_FABRICACAO, StatusPedidoJIT.EM_ROTA, StatusPedidoJIT.ENTREGUE]:
        raise HTTPException(
            status_code=403,
            detail="Regra RN12: O pedido já entrou em fabricação/entrega e não pode mais ser cancelado automaticamente."
        )

    pedido.status_jit = StatusPedidoJIT.CANCELADO
    pagamento = db.query(Pagamento).filter(Pagamento.pedido_id == pedido.id).first()
    if pagamento and pagamento.status == StatusPagamento.APROVADO:
        pagamento.status = StatusPagamento.ESTORNADO

    db.commit()
    return {
        "mensagem": "Pedido cancelado com sucesso (Regra RN12). Estorno acionado caso já estivesse pago.",
        "pedido_id": pedido.id,
        "status_jit": pedido.status_jit
    }


@router.get("/marcenaria/meus-pedidos")
def listar_pedidos_da_marcenaria(
    db: Session = Depends(get_db),
    marceneiro: Usuario = Depends(exigir_marceneiro)
):
    pedidos = db.query(Pedido).filter(
        Pedido.marcenaria_id == marceneiro.marcenaria_id,
        Pedido.status_jit != StatusPedidoJIT.CARRINHO
    ).all()
    return pedidos


@router.patch("/{pedido_id}/status-jit")
def avancar_status_producao(
    pedido_id: uuid.UUID,
    dados: AtualizarStatusJITRequest,
    db: Session = Depends(get_db),
    marceneiro: Usuario = Depends(exigir_marceneiro)
):
    pedido = db.query(Pedido).filter(Pedido.id == pedido_id).first()
    if not pedido:
        raise HTTPException(status_code=404, detail="Pedido não encontrado.")

    if pedido.marcenaria_id != marceneiro.marcenaria_id:
        raise HTTPException(status_code=403, detail="Acesso negado: este pedido pertence a outra marcenaria.")

    if pedido.status_jit in [StatusPedidoJIT.CARRINHO, StatusPedidoJIT.AGUARDANDO_PAGAMENTO, StatusPedidoJIT.CANCELADO]:
        raise HTTPException(
            status_code=403,
            detail="Regra RN02: O pedido precisa ter o pagamento aprovado antes de entrar em produção."
        )

    pedido.status_jit = dados.novo_status
    db.commit()
    return {"pedido_id": pedido.id, "novo_status_jit": pedido.status_jit}