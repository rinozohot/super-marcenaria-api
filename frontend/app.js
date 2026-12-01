const API_URL = "http://127.0.0.1:8000";

const gridProdutos = document.getElementById("grid-produtos");
const statusApi = document.getElementById("status-api");
const toggleClube = document.getElementById("toggle-clube");
const filtroMaterial = document.getElementById("filtro-material");
const btnFiltrar = document.getElementById("btn-filtrar");

// Estado da sessão e carrinho
let produtosCache = [];
let usuarioLogado = JSON.parse(localStorage.getItem("smarc_usuario") || "null");
let pedidoAtualId = null;
let gatewayTxAtual = null;
let itensVisuaisCarrinho = [];
let produtosCurtidosUsuario = new Set();

// ========================
// 1. STATUS API E USUÁRIO
// ========================
async function verificarApi() {
  try {
    const res = await fetch(`${API_URL}/`);
    if (res.ok) {
      statusApi.textContent = "API Online";
      statusApi.className = "text-xs px-2.5 py-1 rounded-full bg-emerald-900/60 text-emerald-300 border border-emerald-700";
    }
  } catch {
    statusApi.textContent = "API Offline (ligue o Uvicorn)";
    statusApi.className = "text-xs px-2.5 py-1 rounded-full bg-red-900/60 text-red-300 border border-red-700";
  }
}

async function carregarCurtidasUsuario() {
  if (!usuarioLogado) {
    produtosCurtidosUsuario.clear();
    return;
  }
  try {
    const res = await fetch(`${API_URL}/catalogo/curtidas/${usuarioLogado.usuario_id}`);
    if (res.ok) {
      const ids = await res.json();
      produtosCurtidosUsuario = new Set(ids);
    }
  } catch (e) {
    console.error("Erro ao carregar curtidas:", e);
  }
}

function atualizarHeaderUsuario() {
  const area = document.getElementById("area-usuario");
  if (usuarioLogado) {
    area.innerHTML = `
      <span class="text-xs text-stone-300">Olá, <strong class="text-white">${usuarioLogado.nome.split(" ")[0]}</strong></span>
      <button id="btn-assinar-clube" class="text-xs bg-amber-500/20 text-amber-300 border border-amber-500/40 px-2.5 py-1 rounded-full hover:bg-amber-500/30">
        Ativar Clube
      </button>
      <button id="btn-sair" class="text-xs text-stone-400 hover:text-white underline">Sair</button>
    `;
    document.getElementById("btn-sair").addEventListener("click", () => {
      localStorage.removeItem("smarc_usuario");
      usuarioLogado = null;
      pedidoAtualId = null;
      itensVisuaisCarrinho = [];
      produtosCurtidosUsuario.clear();
      document.getElementById("badge-carrinho").textContent = "0";
      atualizarHeaderUsuario();
      renderizarProdutos();
    });
    document.getElementById("btn-assinar-clube").addEventListener("click", ativarClubeReal);
  } else {
    area.innerHTML = `
      <button id="btn-abrir-auth" class="bg-stone-800 hover:bg-stone-700 border border-stone-600 text-xs sm:text-sm px-3.5 py-1.5 rounded-full transition">
        Entrar / Cadastrar
      </button>
    `;
    document.getElementById("btn-abrir-auth").addEventListener("click", () => abrirModal("modal-auth"));
  }
}

async function ativarClubeReal() {
  if (!usuarioLogado) return;
  const res = await fetch(`${API_URL}/usuarios/${usuarioLogado.usuario_id}/assinar-clube`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ tipo_plano: "MENSAL", valor_mensal: 49.90 })
  });
  const data = await res.json();
  if (res.ok) {
    alert(data.mensagem);
    toggleClube.checked = true;
    renderizarProdutos();
  } else {
    alert(data.detail || "Erro ao ativar Clube S-Marc.");
  }
}

// ========================
// 2. MODAIS E AUTENTICAÇÃO
// ========================
function abrirModal(id) {
  const el = document.getElementById(id);
  el.classList.remove("hidden");
  el.classList.add("flex");
}

function fecharModal(id) {
  const el = document.getElementById(id);
  el.classList.add("hidden");
  el.classList.remove("flex");
}

document.getElementById("fechar-auth").addEventListener("click", () => fecharModal("modal-auth"));
document.getElementById("fechar-carrinho").addEventListener("click", () => fecharModal("modal-carrinho"));

const tabLogin = document.getElementById("tab-login");
const tabCadastro = document.getElementById("tab-cadastro");
const formLogin = document.getElementById("form-login");
const formCadastro = document.getElementById("form-cadastro");

tabLogin.addEventListener("click", () => {
  formLogin.classList.remove("hidden");
  formCadastro.classList.add("hidden");
  tabLogin.className = "flex-1 py-1.5 text-sm font-semibold rounded-lg bg-white shadow text-stone-900";
  tabCadastro.className = "flex-1 py-1.5 text-sm font-semibold rounded-lg text-stone-500";
});

tabCadastro.addEventListener("click", () => {
  formCadastro.classList.remove("hidden");
  formLogin.classList.add("hidden");
  tabCadastro.className = "flex-1 py-1.5 text-sm font-semibold rounded-lg bg-white shadow text-stone-900";
  tabLogin.className = "flex-1 py-1.5 text-sm font-semibold rounded-lg text-stone-500";
});

formLogin.addEventListener("submit", async (e) => {
  e.preventDefault();
  const msg = document.getElementById("auth-msg");
  msg.textContent = "";

  const res = await fetch(`${API_URL}/usuarios/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      email: document.getElementById("login-email").value,
      senha: document.getElementById("login-senha").value
    })
  });
  const data = await res.json();
  if (res.ok) {
    usuarioLogado = { usuario_id: data.usuario_id, nome: data.nome, token: data.access_token };
    localStorage.setItem("smarc_usuario", JSON.stringify(usuarioLogado));
    atualizarHeaderUsuario();
    await carregarCurtidasUsuario();
    renderizarProdutos();
    fecharModal("modal-auth");
  } else {
    msg.textContent = data.detail || "Falha no login.";
  }
});

formCadastro.addEventListener("submit", async (e) => {
  e.preventDefault();
  const msg = document.getElementById("auth-msg");
  msg.textContent = "";

  const payload = {
    nome: document.getElementById("cad-nome").value,
    cpf: document.getElementById("cad-cpf").value,
    email: document.getElementById("cad-email").value,
    senha: document.getElementById("cad-senha").value,
    telefone: document.getElementById("cad-telefone").value,
    endereco: document.getElementById("cad-endereco").value
  };

  const res = await fetch(`${API_URL}/usuarios/cadastro`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload)
  });
  const data = await res.json();
  if (res.ok) {
    usuarioLogado = { usuario_id: data.id, nome: data.nome };
    localStorage.setItem("smarc_usuario", JSON.stringify(usuarioLogado));
    atualizarHeaderUsuario();
    await carregarCurtidasUsuario();
    renderizarProdutos();
    fecharModal("modal-auth");
  } else {
    msg.textContent = data.detail || "Erro ao cadastrar.";
  }
});

// ========================
// 3. CATÁLOGO PARAMÉTRICO
// ========================
function calcularPreco(produto, larguraCm) {
  const min = Number(produto.medida_min_cm);
  const base = Number(produto.preco_base);
  const proporcao = min > 0 ? larguraCm / min : 1;
  let total = base * proporcao;
  if (toggleClube.checked) total *= 0.9;
  return total.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

async function carregarProdutos(termo = "") {
  gridProdutos.innerHTML = `<p class="text-stone-500 col-span-full">Carregando móveis do banco de dados...</p>`;
  try {
    const url = termo.trim()
      ? `${API_URL}/catalogo/produtos?busca=${encodeURIComponent(termo.trim())}`
      : `${API_URL}/catalogo/produtos`;

    const res = await fetch(url);
    if (!res.ok) throw new Error("Erro ao buscar catálogo");
    produtosCache = await res.json();
    await carregarCurtidasUsuario();
    renderizarProdutos();
  } catch {
    gridProdutos.innerHTML = `<div class="col-span-full bg-red-50 border border-red-200 text-red-700 p-4 rounded-xl text-sm">Erro ao conectar na API em ${API_URL}.</div>`;
  }
}

function renderizarProdutos() {
  if (produtosCache.length === 0) {
    gridProdutos.innerHTML = `<p class="text-stone-500 col-span-full">Nenhum móvel encontrado no catálogo.</p>`;
    return;
  }

  gridProdutos.innerHTML = "";

  produtosCache.forEach((prod) => {
    const min = Number(prod.medida_min_cm);
    const max = Number(prod.medida_max_cm);
    const larguraInicial = Math.round((min + max) / 2);
    const opcoesMaterial = [prod.material_base, ...(prod.materiais_opcionais || [])];

    const jaCurtiu = produtosCurtidosUsuario.has(prod.id);
    const classeCurtida = jaCurtiu
      ? "bg-rose-50 text-rose-600 border-rose-300 font-semibold"
      : "text-stone-500 hover:text-rose-600 border-stone-200";

    const card = document.createElement("article");
    card.className = "bg-white border border-stone-200 rounded-2xl p-6 shadow-sm hover:shadow-md transition flex flex-col justify-between";

    card.innerHTML = `
      <div>
        <div class="flex items-start justify-between gap-2">
          <span class="text-xs font-medium bg-amber-100 text-amber-800 px-2.5 py-0.5 rounded-full">
            Prazo JIT: ${prod.prazo_entrega_dias} dias
          </span>
          <button class="btn-curtir text-xs flex items-center gap-1 transition border px-2.5 py-1 rounded-full ${classeCurtida}">
            ♥ <span class="contador-likes">${prod.curtidas}</span>
          </button>
        </div>

        <h4 class="text-lg font-bold text-stone-900 mt-3">${prod.nome}</h4>
        <p class="text-sm text-stone-500 mt-1 line-clamp-2">${prod.descricao || "Móvel sob medida com corte automatizado."}</p>

        <div class="mt-4">
          <label class="block text-xs font-semibold text-stone-600 uppercase mb-1">Acabamento / MDF</label>
          <select class="select-material w-full border border-stone-300 rounded-lg px-3 py-2 text-sm bg-stone-50">
            ${opcoesMaterial.map((m) => `<option value="${m}">${m}</option>`).join("")}
          </select>
        </div>

        <div class="mt-4 bg-stone-50 p-3.5 rounded-xl border border-stone-200">
          <div class="flex justify-between text-xs font-semibold text-stone-700 mb-1">
            <span>Largura Sob Medida</span>
            <span class="label-largura text-amber-700 font-bold">${larguraInicial} cm</span>
          </div>
          <input type="range" min="${min}" max="${max}" value="${larguraInicial}" class="slider-largura w-full accent-amber-600 cursor-pointer" />
          <div class="flex justify-between text-[11px] text-stone-400 mt-1">
            <span>Mín: ${min} cm</span>
            <span>Máx: ${max} cm</span>
          </div>
        </div>
      </div>

      <div class="mt-6 pt-4 border-t border-stone-100 flex items-center justify-between">
        <div>
          <span class="block text-xs text-stone-400">Valor estimado</span>
          <span class="preco-display text-xl font-extrabold text-stone-900">${calcularPreco(prod, larguraInicial)}</span>
        </div>
        <button class="btn-encomendar bg-amber-600 hover:bg-amber-700 text-white text-sm font-semibold px-4 py-2.5 rounded-xl transition">
          Encomendar
        </button>
      </div>
    `;

    const slider = card.querySelector(".slider-largura");
    const labelLargura = card.querySelector(".label-largura");
    const precoDisplay = card.querySelector(".preco-display");
    const selectMaterial = card.querySelector(".select-material");

    slider.addEventListener("input", (e) => {
      const novaLargura = Number(e.target.value);
      labelLargura.textContent = `${novaLargura} cm`;
      precoDisplay.textContent = calcularPreco(prod, novaLargura);
    });

    card.querySelector(".btn-curtir").addEventListener("click", async () => {
      if (!usuarioLogado) {
        abrirModal("modal-auth");
        return;
      }

      const res = await fetch(`${API_URL}/catalogo/produtos/${prod.id}/curtir`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ usuario_id: usuarioLogado.usuario_id })
      });

      if (res.ok) {
        const data = await res.json();
        prod.curtidas = data.curtidas;
        if (data.curtido_pelo_usuario) {
          produtosCurtidosUsuario.add(prod.id);
        } else {
          produtosCurtidosUsuario.delete(prod.id);
        }
        renderizarProdutos();
      }
    });

    // Conecta botão Encomendar ao POST /pedidos/carrinho/adicionar
    card.querySelector(".btn-encomendar").addEventListener("click", () => {
      adicionarAoCarrinhoReal(prod, Number(slider.value), selectMaterial.value);
    });

    gridProdutos.appendChild(card);
  });
}

// ==========================================
// 4. CARRINHO, CHECKOUT E WEBHOOK MERCADO PAGO
// ==========================================
async function adicionarAoCarrinhoReal(produto, larguraCm, materialEscolhido) {
  if (!usuarioLogado) {
    abrirModal("modal-auth");
    return;
  }

  const payload = {
    usuario_id: usuarioLogado.usuario_id,
    produto_id: produto.id,
    altura_cm: 70,
    largura_cm: larguraCm,
    profundidade_cm: 40,
    material_escolhido: materialEscolhido,
    quantidade: 1,
    adicional_material: 0
  };

  const res = await fetch(`${API_URL}/pedidos/carrinho/adicionar`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload)
  });

  const data = await res.json();
  if (!res.ok) {
    alert(data.detail || "Erro ao adicionar item ao carrinho.");
    return;
  }

  pedidoAtualId = data.pedido_id;
  itensVisuaisCarrinho.push({
    nome: produto.nome,
    largura: larguraCm,
    material: materialEscolhido,
    preco: Number(data.preco_unitario_calculado),
    descontoClube: data.desconto_clube_aplicado
  });

  document.getElementById("badge-carrinho").textContent = itensVisuaisCarrinho.length;
  renderizarCarrinhoModal(Number(data.valor_total_carrinho));
  abrirModal("modal-carrinho");
}

function renderizarCarrinhoModal(totalCarrinho) {
  document.getElementById("etapa-checkout").classList.remove("hidden");
  document.getElementById("etapa-gateway").classList.add("hidden");
  document.getElementById("etapa-sucesso").classList.add("hidden");

  const lista = document.getElementById("lista-itens-carrinho");
  const box = document.getElementById("form-checkout-box");

  if (itensVisuaisCarrinho.length === 0) {
    lista.innerHTML = `<p class="text-stone-500">Seu carrinho está vazio.</p>`;
    box.classList.add("hidden");
    return;
  }

  lista.innerHTML = itensVisuaisCarrinho.map((item) => `
    <div class="flex justify-between items-center bg-stone-50 p-3 rounded-xl border">
      <div>
        <p class="font-bold text-stone-900">${item.nome}</p>
        <p class="text-xs text-stone-500">${item.largura} cm • ${item.material}</p>
        ${item.descontoClube ? `<span class="text-[11px] text-emerald-700 font-semibold">✓ Desconto Clube S-Marc aplicado</span>` : ""}
      </div>
      <span class="font-bold text-stone-900">${item.preco.toLocaleString("pt-BR", { style: "currency", currency: "BRL" })}</span>
    </div>
  `).join("");

  document.getElementById("carrinho-subtotal").textContent = totalCarrinho.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
  box.classList.remove("hidden");
}

document.getElementById("btn-abrir-carrinho").addEventListener("click", () => {
  abrirModal("modal-carrinho");
});

// Dispara POST /pedidos/{pedido_id}/checkout e abre simulador Mercado Pago
document.getElementById("btn-gerar-pagamento").addEventListener("click", async () => {
  if (!pedidoAtualId) return;

  const res = await fetch(`${API_URL}/pedidos/${pedidoAtualId}/checkout`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      cidade_destino: document.getElementById("checkout-cidade").value,
      forma_pagamento: document.getElementById("checkout-pagamento").value
    })
  });

  const data = await res.json();
  if (!res.ok) {
    alert(data.detail || "Erro ao finalizar checkout.");
    return;
  }

  gatewayTxAtual = data.gateway_tx_id;

  document.getElementById("etapa-checkout").classList.add("hidden");
  document.getElementById("etapa-gateway").classList.remove("hidden");

  document.getElementById("gw-tx-id").textContent = data.gateway_tx_id;
  document.getElementById("gw-valor-total").textContent = Number(data.valor_total).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
  document.getElementById("gw-copia-cola").value = data.qr_code_copia_cola;
  document.getElementById("gw-qr-img").src = `https://api.qrserver.com/v1/create-qr-code/?size=180x180&data=${encodeURIComponent(data.qr_code_copia_cola)}`;
});

// Dispara POST /webhooks/pagamento simulando o banco aprovando o PIX
document.getElementById("btn-simular-webhook").addEventListener("click", async () => {
  if (!gatewayTxAtual) return;

  const res = await fetch(`${API_URL}/webhooks/pagamento`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      gateway_tx_id: gatewayTxAtual,
      status: "approved"
    })
  });

  const data = await res.json();
  if (!res.ok) {
    alert(data.detail || "Erro no webhook.");
    return;
  }

  document.getElementById("etapa-gateway").classList.add("hidden");
  document.getElementById("etapa-sucesso").classList.remove("hidden");
  document.getElementById("sucesso-msg").textContent = data.mensagem || "Pedido liberado para produção JIT!";

  // Limpa carrinho concluído
  pedidoAtualId = null;
  gatewayTxAtual = null;
  itensVisuaisCarrinho = [];
  document.getElementById("badge-carrinho").textContent = "0";
});

document.getElementById("btn-novo-pedido").addEventListener("click", () => {
  fecharModal("modal-carrinho");
});

// Eventos gerais
toggleClube.addEventListener("change", renderizarProdutos);
btnFiltrar.addEventListener("click", () => carregarProdutos(filtroMaterial.value));
filtroMaterial.addEventListener("keyup", (e) => {
  if (e.key === "Enter") carregarProdutos(filtroMaterial.value);
});

atualizarHeaderUsuario();
verificarApi();
carregarProdutos();