from decimal import Decimal
from typing import List, Dict, Any, Optional
from fastapi import HTTPException


def gerar_predefinicoes_tamanho(produto) -> Dict[str, Dict[str, float]]:
    """
    Calcula as 3 predefinições proporcionais (Compacto 85%, Padrão 100%, Amplo 115%)
    ancoradas nas medidas reais da foto e respeitando os limites fabris do produto.
    """
    def _clamp(val: Decimal, minimo: Decimal, maximo: Decimal) -> float:
        return float(round(max(minimo, min(maximo, val)), 1))

    return {
        "compacto": {
            "altura_cm": _clamp(produto.altura_padrao_cm * Decimal("0.85"), produto.altura_min_cm, produto.altura_max_cm),
            "largura_cm": _clamp(produto.largura_padrao_cm * Decimal("0.85"), produto.largura_min_cm, produto.largura_max_cm),
            "profundidade_cm": _clamp(produto.profundidade_padrao_cm * Decimal("0.85"), produto.profundidade_min_cm, produto.profundidade_max_cm),
        },
        "padrao": {
            "altura_cm": float(round(produto.altura_padrao_cm, 1)),
            "largura_cm": float(round(produto.largura_padrao_cm, 1)),
            "profundidade_cm": float(round(produto.profundidade_padrao_cm, 1)),
        },
        "amplo": {
            "altura_cm": _clamp(produto.altura_padrao_cm * Decimal("1.15"), produto.altura_min_cm, produto.altura_max_cm),
            "largura_cm": _clamp(produto.largura_padrao_cm * Decimal("1.15"), produto.largura_min_cm, produto.largura_max_cm),
            "profundidade_cm": _clamp(produto.profundidade_padrao_cm * Decimal("1.15"), produto.profundidade_min_cm, produto.profundidade_max_cm),
        },
    }


def validar_medidas_adicionais(
    definicoes_produto: List[Dict[str, Any]],
    escolhidas_cliente: List[Dict[str, Any]]
) -> List[Dict[str, Any]]:
    """
    Garante integridade estrutural:
    - Cotas marcadas como 'editavel=False' mantêm obrigatoriamente o valor padrão do marceneiro.
    - Cotas marcadas como 'editavel=True' são validadas dentro de [min_cm, max_cm].
    """
    mapa_cliente = {item["nome"]: Decimal(str(item["valor_cm"])) for item in (escolhidas_cliente or [])}
    resultado_final: List[Dict[str, Any]] = []

    for cota in (definicoes_produto or []):
        nome = cota["nome"]
        padrao = Decimal(str(cota["padrao_cm"]))
        minimo = Decimal(str(cota["min_cm"]))
        maximo = Decimal(str(cota["max_cm"]))
        editavel = bool(cota.get("editavel", True))

        if not editavel:
            valor_client = mapa_cliente.get(nome)
            if valor_client is not None and valor_client != padrao:
                raise HTTPException(
                    status_code=400,
                    detail=f"A medida '{nome}' é fixa estruturalmente ({padrao} cm) e não pode ser editada."
                )
            resultado_final.append({"nome": nome, "valor_cm": float(padrao), "editavel": False})
        else:
            valor_final = mapa_cliente.get(nome, padrao)
            if not (minimo <= valor_final <= maximo):
                raise HTTPException(
                    status_code=400,
                    detail=f"A medida '{nome}' ({valor_final} cm) está fora do limite fabril ({minimo} cm a {maximo} cm)."
                )
            resultado_final.append({"nome": nome, "valor_cm": float(valor_final), "editavel": True})

    return resultado_final


def calcular_preco_parametrico(
    preco_base: Decimal,
    altura_padrao: Decimal,
    largura_padrao: Decimal,
    profundidade_padrao: Decimal,
    altura_min: Decimal,
    altura_max: Decimal,
    largura_min: Decimal,
    largura_max: Decimal,
    profundidade_min: Decimal,
    profundidade_max: Decimal,
    altura_escolhida: Decimal,
    largura_escolhida: Decimal,
    profundidade_escolhida: Decimal,
    taxa_por_cm: Optional[Decimal] = None,
    adicional_material: Decimal = Decimal("0.00"),
    is_assinante_clube: bool = False
) -> Decimal:
    # 1. Validação dos limites nos 3 eixos (RN05)
    if not (altura_min <= altura_escolhida <= altura_max):
        raise HTTPException(status_code=400, detail=f"Altura fora do limite fabril ({altura_min}cm a {altura_max}cm).")
    if not (largura_min <= largura_escolhida <= largura_max):
        raise HTTPException(status_code=400, detail=f"Largura fora do limite fabril ({largura_min}cm a {largura_max}cm).")
    if not (profundidade_min <= profundidade_escolhida <= profundidade_max):
        raise HTTPException(status_code=400, detail=f"Profundidade fora do limite fabril ({profundidade_min}cm a {profundidade_max}cm).")

    # 2. Precificação Dinâmica (RN08):
    # Modo A: Taxa personalizada por cm definida pelo marceneiro
    if taxa_por_cm is not None:
        delta_cm = (
            (altura_escolhida - altura_padrao)
            + (largura_escolhida - largura_padrao)
            + (profundidade_escolhida - profundidade_padrao)
        )
        preco_movel = preco_base + (delta_cm * taxa_por_cm)
        # Piso de segurança de 70% do preço base em reduções (tamanho Compacto)
        piso_minimo = preco_base * Decimal("0.70")
        preco_movel = max(piso_minimo, preco_movel)
    else:
        # Modo B: Cálculo volumétrico proporcional automático (65% custo variável de matéria-prima)
        volume_padrao = altura_padrao * largura_padrao * profundidade_padrao
        volume_escolhido = altura_escolhida * largura_escolhida * profundidade_escolhida
        fator_volume = volume_escolhido / volume_padrao
        multiplicador = Decimal("1.00") + ((fator_volume - Decimal("1.00")) * Decimal("0.65"))
        preco_movel = preco_base * max(Decimal("0.70"), multiplicador)

    preco_calculado = preco_movel + adicional_material

    # 3. Desconto Clube S-Marc (10%)
    if is_assinante_clube:
        preco_calculado *= Decimal("0.90")

    return round(preco_calculado, 2)