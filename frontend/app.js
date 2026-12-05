const API_URL = "http://127.0.0.1:8000";

const gridProdutos = document.getElementById("grid-produtos");
const statusApi = document.getElementById("status-api");
const toggleClube = document.getElementById("toggle-clube");
const filtroMaterial = document.getElementById("filtro-material");
const btnFiltrar = document.getElementById("btn-filtrar");

// Estado da sessão e carrinho
let produtosCache = [];
let usuarioLogado = JSON.parse(localStorage.getItem("smarc_usuario") || "null");
let gatewayTxAtual = null;
let produtosCurtidosUsuario = new Set();

// Estado do Modal de Galeria / Visualização Detalhada
let galeriaAtualUrls = [];
let galeriaIndiceAtual = 0;
let galeriaProdutoAtual = null;

const LABELS_STATUS_PRODUCAO = {
  AGUARDANDO_PAGAMENTO: "Aguardando Pagamento",
  PAGO: "Pagamento Confirmado",
  EM_FABRICACAO: "Em Fabricação",
  EM_ROTA: "Em Rota de Entrega",
  ENTREGUE: "Entregue",
  CANCELADO: "Cancelado"
};

function headersAuth() {
  return {
    "Content-Type": "application/json",
    ...(usuarioLogado?.token ? { Authorization: `Bearer ${usuarioLogado.token}` } : {})
  };
}

// ========================
// SISTEMA DE NOTIFICAÇÕES (TOAST)
// ========================
function mostrarToast(mensagem, tipo = "sucesso") {
  const container = document.getElementById("toast-container");
  if (!container) return;

  const cores = {
    sucesso: "bg-stone-900 border-emerald-500 text-white",
    erro: "bg-red-950 border-red-500 text-red-100",
    aviso: "bg-amber-950 border-amber-500 text-amber-100"
  };

  const icones = {
    sucesso: "✓",
    erro: "!",
    aviso: "✦"
  };

  const toast = document.createElement("div");
  toast.className = `pointer-events-auto border-l-4 ${cores[tipo] || cores.sucesso} px-4 py-3 rounded-xl shadow-xl flex items-center gap-3 text-xs sm:text-sm font-medium transition-all duration-300 opacity-0 translate-y-2`;
  toast.innerHTML = `
    <span class="w-5 h-5 rounded-full bg-white/15 flex items-center justify-center text-xs font-bold flex-shrink-0">${icones[tipo] || "✓"}</span>
    <span class="leading-snug">${mensagem}</span>
  `;

  container.appendChild(toast);
  requestAnimationFrame(() => {
    toast.classList.remove("opacity-0", "translate-y-2");
  });

  setTimeout(() => {
    toast.classList.add("opacity-0", "translate-y-2");
    setTimeout(() => toast.remove(), 300);
  }, 3600);
}

// ========================
// 1. STATUS DA PLATAFORMA E USUÁRIO
// ========================
async function verificarApi() {
  try {
    const res = await fetch(`${API_URL}/`);
    if (res.ok) {
      statusApi.innerHTML = `<span class="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse"></span><span>Loja Online</span>`;
      statusApi.className = "text-[11px] px-2.5 py-1 rounded-full bg-emerald-950/80 text-emerald-300 border border-emerald-800 flex items-center gap-1.5";
    }
  } catch {
    statusApi.innerHTML = `<span class="w-1.5 h-1.5 rounded-full bg-red-400"></span><span>Offline</span>`;
    statusApi.className = "text-[11px] px-2.5 py-1 rounded-full bg-red-950/80 text-red-300 border border-red-800 flex items-center gap-1.5";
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
    const isMarceneiro = usuarioLogado.perfil === "MARCENEIRO";
    area.innerHTML = `
      <span class="text-xs text-stone-300 hidden sm:inline">Olá, <strong class="text-white">${usuarioLogado.nome.split(" ")[0]}</strong></span>
      ${
        isMarceneiro
          ? `<button id="btn-painel-marceneiro" class="text-xs bg-emerald-600 hover:bg-emerald-500 text-white font-semibold px-3.5 py-1.5 rounded-full shadow-xs transition">
               Minha Marcenaria
             </button>`
          : `<button id="btn-assinar-clube" class="text-xs bg-amber-500/15 text-amber-300 border border-amber-500/40 px-3 py-1.5 rounded-full hover:bg-amber-500/25 font-medium transition">
               Clube S-Marc
             </button>`
      }
      <button id="btn-sair" class="text-xs text-stone-400 hover:text-white underline ml-1 transition">Sair</button>
    `;

    document.getElementById("btn-sair").addEventListener("click", () => {
      localStorage.removeItem("smarc_usuario");
      usuarioLogado = null;
      produtosCurtidosUsuario.clear();
      document.getElementById("badge-carrinho").textContent = "0";
      atualizarHeaderUsuario();
      renderizarProdutos();
      mostrarToast("Você saiu da sua conta.", "aviso");
    });

    if (isMarceneiro) {
      document.getElementById("btn-painel-marceneiro").addEventListener("click", abrirPainelMarceneiro);
    } else {
      document.getElementById("btn-assinar-clube").addEventListener("click", ativarClubeReal);
    }
  } else {
    area.innerHTML = `
      <button id="btn-abrir-auth" class="bg-stone-800 hover:bg-stone-700 border border-stone-700 text-xs sm:text-sm font-medium px-4 py-1.5 rounded-full transition">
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
    mostrarToast(data.mensagem || "Assinatura Clube S-Marc ativada com sucesso!");
    toggleClube.checked = true;
    renderizarProdutos();
  } else {
    mostrarToast(data.detail || "Não foi possível ativar o Clube S-Marc.", "erro");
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

function fecharTodosModais() {
  document.querySelectorAll(".modal-backdrop").forEach((m) => {
    m.classList.add("hidden");
    m.classList.remove("flex");
  });
}

document.querySelectorAll(".modal-backdrop").forEach((backdrop) => {
  backdrop.addEventListener("click", (e) => {
    if (e.target === backdrop) {
      fecharModal(backdrop.id);
    }
  });
});

document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") fecharTodosModais();
});

document.getElementById("fechar-auth").addEventListener("click", () => fecharModal("modal-auth"));
document.getElementById("fechar-carrinho").addEventListener("click", () => fecharModal("modal-carrinho"));
document.getElementById("fechar-marceneiro").addEventListener("click", () => fecharModal("modal-marceneiro"));
document.getElementById("fechar-3d").addEventListener("click", () => fecharModal("modal-3d"));
document.getElementById("fechar-detalhes-produto").addEventListener("click", () => fecharModal("modal-detalhes-produto"));

const tabLogin = document.getElementById("tab-login");
const tabCadastro = document.getElementById("tab-cadastro");
const formLogin = document.getElementById("form-login");
const formCadastro = document.getElementById("form-cadastro");
const selectPerfil = document.getElementById("cad-perfil");
const boxMarcenariaId = document.getElementById("box-marcenaria-id");

selectPerfil.addEventListener("change", () => {
  if (selectPerfil.value === "MARCENEIRO") {
    boxMarcenariaId.classList.remove("hidden");
  } else {
    boxMarcenariaId.classList.add("hidden");
  }
});

tabLogin.addEventListener("click", () => {
  formLogin.classList.remove("hidden");
  formCadastro.classList.add("hidden");
  tabLogin.className = "flex-1 py-2 text-sm font-bold rounded-lg bg-white shadow-sm text-stone-900 transition";
  tabCadastro.className = "flex-1 py-2 text-sm font-semibold rounded-lg text-stone-500 hover:text-stone-700 transition";
});

tabCadastro.addEventListener("click", () => {
  formCadastro.classList.remove("hidden");
  formLogin.classList.add("hidden");
  tabCadastro.className = "flex-1 py-2 text-sm font-bold rounded-lg bg-white shadow-sm text-stone-900 transition";
  tabLogin.className = "flex-1 py-2 text-sm font-semibold rounded-lg text-stone-500 hover:text-stone-700 transition";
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
    usuarioLogado = {
      usuario_id: data.usuario_id,
      nome: data.nome,
      perfil: data.perfil || "CLIENTE",
      marcenaria_id: data.marcenaria_id || null,
      token: data.access_token
    };
    localStorage.setItem("smarc_usuario", JSON.stringify(usuarioLogado));
    atualizarHeaderUsuario();
    await carregarCurtidasUsuario();
    renderizarProdutos();
    await sincronizarCarrinhoDoBanco(false);
    fecharModal("modal-auth");
    mostrarToast(`Bem-vindo(a) de volta, ${usuarioLogado.nome.split(" ")[0]}!`);
  } else {
    msg.textContent = data.detail || "E-mail ou senha incorretos.";
  }
});

formCadastro.addEventListener("submit", async (e) => {
  e.preventDefault();
  const msg = document.getElementById("auth-msg");
  msg.textContent = "";

  const perfil = selectPerfil.value;
  const marcenariaIdVal = document.getElementById("cad-marcenaria-id").value.trim();

  const payload = {
    nome: document.getElementById("cad-nome").value,
    cpf: document.getElementById("cad-cpf").value,
    email: document.getElementById("cad-email").value,
    senha: document.getElementById("cad-senha").value,
    telefone: document.getElementById("cad-telefone").value,
    endereco: document.getElementById("cad-endereco").value,
    perfil: perfil,
    marcenaria_id: perfil === "MARCENEIRO" && marcenariaIdVal ? marcenariaIdVal : null
  };

  const res = await fetch(`${API_URL}/usuarios/cadastro`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload)
  });
  const data = await res.json();
  if (res.ok) {
    const loginRes = await fetch(`${API_URL}/usuarios/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: payload.email, senha: payload.senha })
    });
    const loginData = await loginRes.json();

    usuarioLogado = {
      usuario_id: data.id,
      nome: data.nome,
      perfil: data.perfil || perfil,
      marcenaria_id: data.marcenaria_id || null,
      token: loginData.access_token || null
    };
    localStorage.setItem("smarc_usuario", JSON.stringify(usuarioLogado));
    atualizarHeaderUsuario();
    await carregarCurtidasUsuario();
    renderizarProdutos();
    fecharModal("modal-auth");
    mostrarToast("Conta criada com sucesso!");
  } else {
    msg.textContent = Array.isArray(data.detail) ? data.detail[0].msg : (data.detail || "Erro ao criar conta.");
  }
});

// ========================
// 3. VISUALIZADOR DE PRODUTO & GALERIA MULTI-ÂNGULO
// ========================
async function abrirVisualizador3D(produto) {
  if (!produto || !produto.id) return;
  document.getElementById("titulo-modal-3d").textContent = `${produto.nome} — Visão 3D`;
  document.getElementById("loading-3d").classList.remove("hidden");
  document.getElementById("container-viewer-3d").classList.add("hidden");
  abrirModal("modal-3d");

  const res3d = await fetch(`${API_URL}/catalogo/produtos/${produto.id}/gerar-3d`, { method: "POST" });
  const data3d = await res3d.json();

  document.getElementById("loading-3d").classList.add("hidden");
  if (!res3d.ok) {
    mostrarToast(data3d.detail || "Não foi possível carregar o modelo 3D.", "erro");
    fecharModal("modal-3d");
    return;
  }

  const urlFinal = data3d.modelo_3d_url.startsWith("http")
    ? data3d.modelo_3d_url
    : `${API_URL}${data3d.modelo_3d_url}`;

  document.getElementById("subtitulo-modal-3d").textContent =
    `Reconstrução proporcional baseada em ${data3d.imagens_analisadas} foto(s)`;
  document.getElementById("viewer-3d-element").setAttribute("src", urlFinal);
  document.getElementById("container-viewer-3d").classList.remove("hidden");
}

function atualizarSlideGaleria() {
  const imgPrincipal = document.getElementById("detalhe-img-principal");
  const contador = document.getElementById("detalhe-contador-fotos");
  const miniaturas = document.getElementById("detalhe-miniaturas");

  if (galeriaAtualUrls.length === 0) {
    imgPrincipal.src = "https://images.unsplash.com/photo-1555041469-a586c61ea9bc?w=600&q=80";
    contador.textContent = "0 / 0";
    miniaturas.innerHTML = "";
    return;
  }

  imgPrincipal.src = galeriaAtualUrls[galeriaIndiceAtual];
  contador.textContent = `${galeriaIndiceAtual + 1} / ${galeriaAtualUrls.length}`;

  miniaturas.innerHTML = galeriaAtualUrls.map((url, idx) => `
    <button
      type="button"
      data-idx="${idx}"
      class="btn-miniatura w-16 h-16 rounded-xl overflow-hidden border-2 flex-shrink-0 transition ${
        idx === galeriaIndiceAtual ? "border-amber-600 ring-2 ring-amber-300" : "border-stone-200 opacity-70 hover:opacity-100"
      }"
    >
      <img src="${url}" class="w-full h-full object-cover" />
    </button>
  `).join("");

  miniaturas.querySelectorAll(".btn-miniatura").forEach((btn) => {
    btn.addEventListener("click", () => {
      galeriaIndiceAtual = Number(btn.dataset.idx);
      atualizarSlideGaleria();
    });
  });
}

document.getElementById("btn-foto-anterior").addEventListener("click", () => {
  if (galeriaAtualUrls.length <= 1) return;
  galeriaIndiceAtual = (galeriaIndiceAtual - 1 + galeriaAtualUrls.length) % galeriaAtualUrls.length;
  atualizarSlideGaleria();
});

document.getElementById("btn-foto-proxima").addEventListener("click", () => {
  if (galeriaAtualUrls.length <= 1) return;
  galeriaIndiceAtual = (galeriaIndiceAtual + 1) % galeriaAtualUrls.length;
  atualizarSlideGaleria();
});

document.getElementById("btn-detalhe-ver-3d").addEventListener("click", () => {
  if (galeriaProdutoAtual) {
    abrirVisualizador3D(galeriaProdutoAtual);
  }
});

function abrirDetalhesProduto(produto, configEscolhida = null) {
  galeriaProdutoAtual = produto;
  galeriaIndiceAtual = 0;

  const urls = produto.imagens_urls && produto.imagens_urls.length > 0
    ? produto.imagens_urls.map((u) => (u.startsWith("http") ? u : `${API_URL}${u}`))
    : ["https://images.unsplash.com/photo-1555041469-a586c61ea9bc?w=600&q=80"];
  galeriaAtualUrls = urls;

  document.getElementById("detalhe-badge-origem").textContent = configEscolhida
    ? "Item Personalizado no Carrinho"
    : "Galeria & Ficha Técnica";
  document.getElementById("detalhe-titulo").textContent = produto.nome;
  document.getElementById("detalhe-descricao").textContent = produto.descricao || "Móvel sob medida com corte automatizado de precisão.";

  if (configEscolhida) {
    document.getElementById("detalhe-material").textContent = configEscolhida.material_escolhido;
    document.getElementById("detalhe-altura").textContent = `${configEscolhida.altura_cm} cm`;
    document.getElementById("detalhe-largura").textContent = `${configEscolhida.largura_cm} cm`;
    document.getElementById("detalhe-profundidade").textContent = `${configEscolhida.profundidade_cm} cm`;
    document.getElementById("detalhe-quantidade").textContent = `${configEscolhida.quantidade} un.`;
    document.getElementById("detalhe-box-qtd").classList.remove("hidden");
    document.getElementById("detalhe-preco").textContent = Number(configEscolhida.preco_unitario).toLocaleString("pt-BR", {
      style: "currency",
      currency: "BRL"
    });

    const cotas = configEscolhida.medidas_adicionais || [];
    const boxCotas = document.getElementById("detalhe-box-cotas");
    if (cotas.length > 0) {
      boxCotas.classList.remove("hidden");
      document.getElementById("detalhe-lista-cotas").innerHTML = cotas.map((c) => `
        <div class="flex justify-between">
          <span class="text-stone-600">${c.nome}:</span>
          <strong class="text-stone-900">${c.valor_cm} cm</strong>
        </div>
      `).join("");
    } else {
      boxCotas.classList.add("hidden");
    }
  } else {
    document.getElementById("detalhe-material").textContent = produto.material_base;
    document.getElementById("detalhe-altura").textContent = `${produto.altura_padrao_cm} cm`;
    document.getElementById("detalhe-largura").textContent = `${produto.largura_padrao_cm} cm`;
    document.getElementById("detalhe-profundidade").textContent = `${produto.profundidade_padrao_cm} cm`;
    document.getElementById("detalhe-box-qtd").classList.add("hidden");
    document.getElementById("detalhe-preco").textContent = calcularPreco3D(
      produto,
      Number(produto.altura_padrao_cm),
      Number(produto.largura_padrao_cm),
      Number(produto.profundidade_padrao_cm)
    );

    const cotas = produto.medidas_adicionais || [];
    const boxCotas = document.getElementById("detalhe-box-cotas");
    if (cotas.length > 0) {
      boxCotas.classList.remove("hidden");
      document.getElementById("detalhe-lista-cotas").innerHTML = cotas.map((c) => `
        <div class="flex justify-between">
          <span class="text-stone-600">${c.nome}:</span>
          <strong class="text-stone-900">${c.padrao_cm} cm ${c.editavel ? "" : "🔒"}</strong>
        </div>
      `).join("");
    } else {
      boxCotas.classList.add("hidden");
    }
  }

  atualizarSlideGaleria();
  abrirModal("modal-detalhes-produto");
}

// ========================
// 4. PAINEL DO MARCENEIRO
// ========================
const tabMarcNovo = document.getElementById("tab-marc-novo");
const tabMarcProdutos = document.getElementById("tab-marc-produtos");
const tabMarcPedidos = document.getElementById("tab-marc-pedidos");
const formProdutoMarc = document.getElementById("form-produto-marc");
const boxMarcProdutos = document.getElementById("box-marc-produtos");
const boxMarcPedidos = document.getElementById("box-marc-pedidos");
const listaCotasMarc = document.getElementById("lista-cotas-marc");
const chkUsarTaxaCm = document.getElementById("chk-usar-taxa-cm");
const inputTaxaCm = document.getElementById("prod-taxa-cm");

chkUsarTaxaCm.addEventListener("change", () => {
  if (chkUsarTaxaCm.checked) {
    inputTaxaCm.disabled = false;
    inputTaxaCm.className = "w-full border border-amber-400 rounded-lg px-3 py-2 text-sm mt-1 bg-white text-stone-900 font-semibold";
    inputTaxaCm.placeholder = "Ex: 3.50";
    inputTaxaCm.focus();
  } else {
    inputTaxaCm.disabled = true;
    inputTaxaCm.value = "";
    inputTaxaCm.className = "w-full border border-stone-300 rounded-lg px-3 py-2 text-sm mt-1 bg-stone-100 text-stone-500 disabled:cursor-not-allowed";
    inputTaxaCm.placeholder = "Cálculo automático";
  }
});

function adicionarLinhaCotaTecnica(cota = null) {
  const row = document.createElement("div");
  row.className = "cota-row bg-white border border-stone-200 rounded-xl p-2.5 grid grid-cols-1 sm:grid-cols-12 gap-2 items-end";
  row.innerHTML = `
    <div class="sm:col-span-4">
      <label class="block text-[10px] font-semibold text-stone-500">Nome da Peça / Cota</label>
      <input type="text" class="cota-nome w-full border border-stone-300 rounded-lg px-2 py-1 text-xs mt-0.5" placeholder="Ex: Travessa dos pés" value="${cota ? cota.nome : ""}" required />
    </div>
    <div class="sm:col-span-2">
      <label class="block text-[10px] font-semibold text-stone-500">Padrão (cm)</label>
      <input type="number" step="0.1" class="cota-padrao w-full border border-stone-300 rounded-lg px-2 py-1 text-xs mt-0.5" placeholder="45" value="${cota ? cota.padrao_cm : ""}" required />
    </div>
    <div class="sm:col-span-2">
      <label class="block text-[10px] font-semibold text-stone-500">Mín (cm)</label>
      <input type="number" step="0.1" class="cota-min w-full border border-stone-300 rounded-lg px-2 py-1 text-xs mt-0.5" placeholder="40" value="${cota ? cota.min_cm : ""}" required />
    </div>
    <div class="sm:col-span-2">
      <label class="block text-[10px] font-semibold text-stone-500">Máx (cm)</label>
      <input type="number" step="0.1" class="cota-max w-full border border-stone-300 rounded-lg px-2 py-1 text-xs mt-0.5" placeholder="50" value="${cota ? cota.max_cm : ""}" required />
    </div>
    <div class="sm:col-span-2 flex items-center justify-between gap-1 pb-1">
      <label class="flex items-center gap-1 text-[10px] font-bold text-stone-700 cursor-pointer" title="Bloqueia alteração pelo cliente">
        <input type="checkbox" class="cota-nao-editavel accent-red-600" ${cota && cota.editavel === false ? "checked" : ""} />
        <span>Fixo</span>
      </label>
      <button type="button" class="btn-rem-cota text-red-500 hover:text-red-700 font-bold text-base px-1" title="Remover">&times;</button>
    </div>
  `;
  row.querySelector(".btn-rem-cota").addEventListener("click", () => row.remove());
  listaCotasMarc.appendChild(row);
}

document.getElementById("btn-add-cota").addEventListener("click", () => adicionarLinhaCotaTecnica());

function alternarAbaMarceneiro(aba) {
  formProdutoMarc.classList.add("hidden");
  boxMarcProdutos.classList.add("hidden");
  boxMarcPedidos.classList.add("hidden");

  [tabMarcNovo, tabMarcProdutos, tabMarcPedidos].forEach((t) => {
    t.className = "flex-1 py-2 text-xs sm:text-sm font-semibold rounded-lg text-stone-500 hover:text-stone-800 transition";
  });

  if (aba === "novo") {
    formProdutoMarc.classList.remove("hidden");
    tabMarcNovo.className = "flex-1 py-2 text-xs sm:text-sm font-bold rounded-lg bg-white shadow-sm text-stone-900 transition";
  } else if (aba === "produtos") {
    boxMarcProdutos.classList.remove("hidden");
    tabMarcProdutos.className = "flex-1 py-2 text-xs sm:text-sm font-bold rounded-lg bg-white shadow-sm text-stone-900 transition";
    carregarProdutosDaMinhaMarcenaria();
  } else if (aba === "pedidos") {
    boxMarcPedidos.classList.remove("hidden");
    tabMarcPedidos.className = "flex-1 py-2 text-xs sm:text-sm font-bold rounded-lg bg-white shadow-sm text-stone-900 transition";
    carregarPedidosDaMinhaMarcenaria();
  }
}

tabMarcNovo.addEventListener("click", () => alternarAbaMarceneiro("novo"));
tabMarcProdutos.addEventListener("click", () => alternarAbaMarceneiro("produtos"));
tabMarcPedidos.addEventListener("click", () => alternarAbaMarceneiro("pedidos"));

async function abrirPainelMarceneiro() {
  if (!usuarioLogado || usuarioLogado.perfil !== "MARCENEIRO") return;
  const infoEl = document.getElementById("marc-info-id");
  infoEl.textContent = "Carregando oficina...";

  resetarFormProdutoMarc();
  alternarAbaMarceneiro("novo");
  abrirModal("modal-marceneiro");

  if (usuarioLogado.marcenaria_id) {
    try {
      const res = await fetch(`${API_URL}/catalogo/marcenarias/${usuarioLogado.marcenaria_id}`);
      if (res.ok) {
        const marc = await res.json();
        infoEl.textContent = `${marc.nome_fantasia} • ${marc.cidade}`;
        return;
      }
    } catch (e) {
      console.error("Erro ao buscar dados da marcenaria:", e);
    }
  }
  infoEl.textContent = "Oficina não vinculada ao perfil";
}

function resetarFormProdutoMarc() {
  document.getElementById("prod-edit-id").value = "";
  document.getElementById("titulo-form-prod").textContent = "Cadastrar Novo Móvel Sob Medida";
  document.getElementById("btn-salvar-prod").textContent = "Publicar no Catálogo";
  document.getElementById("btn-cancelar-edicao").classList.add("hidden");
  document.getElementById("marc-prod-msg").textContent = "";
  listaCotasMarc.innerHTML = "";
  formProdutoMarc.reset();
  chkUsarTaxaCm.checked = false;
  chkUsarTaxaCm.dispatchEvent(new Event("change"));
}

document.getElementById("btn-cancelar-edicao").addEventListener("click", resetarFormProdutoMarc);

formProdutoMarc.addEventListener("submit", async (e) => {
  e.preventDefault();
  const msg = document.getElementById("marc-prod-msg");
  msg.textContent = "";

  const editId = document.getElementById("prod-edit-id").value;
  const arquivosInput = document.getElementById("prod-imagens");

  if (!editId && arquivosInput && arquivosInput.files.length === 0) {
    msg.className = "text-xs text-center font-semibold text-red-600";
    msg.textContent = "Selecione ao menos 1 foto do móvel (máx. 10).";
    return;
  }

  if (arquivosInput && arquivosInput.files.length > 10) {
    msg.className = "text-xs text-center font-semibold text-red-600";
    msg.textContent = "Máximo de 10 fotos por produto.";
    return;
  }

  const opcionaisRaw = document.getElementById("prod-mat-opc").value;
  const opcionais = opcionaisRaw
    ? opcionaisRaw.split(",").map((s) => s.trim()).filter(Boolean)
    : [];

  const medidasAdicionais = [];
  document.querySelectorAll(".cota-row").forEach((row) => {
    const nome = row.querySelector(".cota-nome").value.trim();
    const padrao = Number(row.querySelector(".cota-padrao").value);
    const min = Number(row.querySelector(".cota-min").value);
    const max = Number(row.querySelector(".cota-max").value);
    const naoEditavel = row.querySelector(".cota-nao-editavel").checked;
    if (nome) {
      medidasAdicionais.push({
        nome,
        padrao_cm: padrao,
        min_cm: min,
        max_cm: max,
        editavel: !naoEditavel
      });
    }
  });

  const taxaPorCm = chkUsarTaxaCm.checked && inputTaxaCm.value !== ""
    ? Number(inputTaxaCm.value)
    : null;

  const payload = {
    nome: document.getElementById("prod-nome").value,
    descricao: document.getElementById("prod-desc").value || null,
    material_base: document.getElementById("prod-mat-base").value,
    materiais_opcionais: opcionais,
    altura_padrao_cm: Number(document.getElementById("prod-alt-padrao").value),
    altura_min_cm: Number(document.getElementById("prod-alt-min").value),
    altura_max_cm: Number(document.getElementById("prod-alt-max").value),
    largura_padrao_cm: Number(document.getElementById("prod-larg-padrao").value),
    largura_min_cm: Number(document.getElementById("prod-larg-min").value),
    largura_max_cm: Number(document.getElementById("prod-larg-max").value),
    profundidade_padrao_cm: Number(document.getElementById("prod-prof-padrao").value),
    profundidade_min_cm: Number(document.getElementById("prod-prof-min").value),
    profundidade_max_cm: Number(document.getElementById("prod-prof-max").value),
    medidas_adicionais: medidasAdicionais,
    taxa_por_cm: taxaPorCm,
    preco_base: Number(document.getElementById("prod-preco").value),
    prazo_entrega_dias: Number(document.getElementById("prod-prazo").value)
  };

  const url = editId
    ? `${API_URL}/catalogo/produtos/${editId}`
    : `${API_URL}/catalogo/produtos`;
  const method = editId ? "PUT" : "POST";

  const res = await fetch(url, {
    method,
    headers: headersAuth(),
    body: JSON.stringify(payload)
  });

  const data = await res.json();
  if (!res.ok) {
    msg.className = "text-xs text-center font-semibold text-red-600";
    msg.textContent = Array.isArray(data.detail) ? data.detail[0].msg : (data.detail || "Erro ao salvar produto.");
    return;
  }

  if (arquivosInput && arquivosInput.files.length > 0) {
    const formData = new FormData();
    for (const file of arquivosInput.files) {
      formData.append("arquivos", file);
    }
    const upImgRes = await fetch(`${API_URL}/catalogo/produtos/${data.id}/imagens`, {
      method: "POST",
      headers: { Authorization: `Bearer ${usuarioLogado.token}` },
      body: formData
    });
    if (!upImgRes.ok) {
      const errImg = await upImgRes.json().catch(() => ({}));
      msg.className = "text-xs text-center font-semibold text-red-600";
      msg.textContent = errImg.detail || "Móvel salvo, mas houve erro ao enviar imagens.";
      return;
    }
  }

  mostrarToast(editId ? "Móvel atualizado com sucesso!" : "Móvel publicado no catálogo!");
  await carregarProdutos();
  resetarFormProdutoMarc();
  alternarAbaMarceneiro("produtos");
});

async function carregarProdutosDaMinhaMarcenaria() {
  const lista = document.getElementById("lista-marc-produtos");
  lista.innerHTML = `<p class="text-xs text-stone-400">Carregando seus móveis...</p>`;

  const res = await fetch(`${API_URL}/catalogo/produtos?marcenaria_id=${usuarioLogado.marcenaria_id}`);
  if (!res.ok) {
    lista.innerHTML = `<p class="text-xs text-red-600">Erro ao carregar móveis.</p>`;
    return;
  }

  const meusProdutos = await res.json();
  if (meusProdutos.length === 0) {
    lista.innerHTML = `<p class="text-xs text-stone-500">Sua marcenaria ainda não possui móveis cadastrados.</p>`;
    return;
  }

  lista.innerHTML = "";
  meusProdutos.forEach((p) => {
    const modoPreco = p.taxa_por_cm !== null && p.taxa_por_cm !== undefined
      ? `R$ ${Number(p.taxa_por_cm).toFixed(2)}/cm`
      : "Proporcional";

    const item = document.createElement("div");
    item.className = "flex items-center justify-between bg-stone-50 border border-stone-200 p-3.5 rounded-xl";
    item.innerHTML = `
      <div>
        <p class="text-sm font-bold text-stone-900">${p.nome}</p>
        <p class="text-xs text-stone-500">
          Padrão: ${p.altura_padrao_cm}×${p.largura_padrao_cm}×${p.profundidade_padrao_cm} cm •
          Base: R$ ${Number(p.preco_base).toFixed(2)} (${modoPreco})
        </p>
      </div>
      <button class="btn-editar-prod text-xs font-semibold bg-stone-900 hover:bg-stone-800 text-white px-3.5 py-1.5 rounded-lg transition">
        Editar
      </button>
    `;

    item.querySelector(".btn-editar-prod").addEventListener("click", () => {
      alternarAbaMarceneiro("novo");
      document.getElementById("prod-edit-id").value = p.id;
      document.getElementById("titulo-form-prod").textContent = `Editando: ${p.nome}`;
      document.getElementById("btn-salvar-prod").textContent = "Salvar Alterações";
      document.getElementById("btn-cancelar-edicao").classList.remove("hidden");

      document.getElementById("prod-nome").value = p.nome;
      document.getElementById("prod-desc").value = p.descricao || "";
      document.getElementById("prod-mat-base").value = p.material_base;
      document.getElementById("prod-mat-opc").value = (p.materiais_opcionais || []).join(", ");

      document.getElementById("prod-alt-padrao").value = p.altura_padrao_cm;
      document.getElementById("prod-alt-min").value = p.altura_min_cm;
      document.getElementById("prod-alt-max").value = p.altura_max_cm;

      document.getElementById("prod-larg-padrao").value = p.largura_padrao_cm;
      document.getElementById("prod-larg-min").value = p.largura_min_cm;
      document.getElementById("prod-larg-max").value = p.largura_max_cm;

      document.getElementById("prod-prof-padrao").value = p.profundidade_padrao_cm;
      document.getElementById("prod-prof-min").value = p.profundidade_min_cm;
      document.getElementById("prod-prof-max").value = p.profundidade_max_cm;

      document.getElementById("prod-preco").value = p.preco_base;
      document.getElementById("prod-prazo").value = p.prazo_entrega_dias;

      if (p.taxa_por_cm !== null && p.taxa_por_cm !== undefined) {
        chkUsarTaxaCm.checked = true;
        chkUsarTaxaCm.dispatchEvent(new Event("change"));
        inputTaxaCm.value = p.taxa_por_cm;
      } else {
        chkUsarTaxaCm.checked = false;
        chkUsarTaxaCm.dispatchEvent(new Event("change"));
      }

      listaCotasMarc.innerHTML = "";
      (p.medidas_adicionais || []).forEach((c) => adicionarLinhaCotaTecnica(c));
    });

    lista.appendChild(item);
  });
}

async function carregarPedidosDaMinhaMarcenaria() {
  const lista = document.getElementById("lista-marc-pedidos");
  lista.innerHTML = `<p class="text-xs text-stone-400">Buscando pedidos da sua marcenaria...</p>`;

  const res = await fetch(`${API_URL}/pedidos/marcenaria/meus-pedidos`, {
    headers: headersAuth()
  });

  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    lista.innerHTML = `<p class="text-xs text-red-600">${err.detail || "Erro ao carregar pedidos."}</p>`;
    return;
  }

  const pedidos = await res.json();
  if (pedidos.length === 0) {
    lista.innerHTML = `<p class="text-xs text-stone-500">Nenhum pedido confirmado para sua oficina ainda.</p>`;
    return;
  }

  lista.innerHTML = "";
  pedidos.forEach((ped) => {
    const labelStatus = LABELS_STATUS_PRODUCAO[ped.status_jit] || ped.status_jit;
    const card = document.createElement("div");
    card.className = "bg-stone-50 border border-stone-200 p-3.5 rounded-xl flex flex-wrap items-center justify-between gap-2";
    card.innerHTML = `
      <div>
        <p class="text-xs font-extrabold text-stone-900">Pedido #${ped.id.slice(0, 8).toUpperCase()}</p>
        <p class="text-xs text-stone-600 mt-0.5">Status: <strong class="text-amber-800">${labelStatus}</strong> • Total: R$ ${Number(ped.valor_total).toFixed(2)}</p>
      </div>
      <div class="flex items-center gap-1.5">
        <select class="sel-status-jit border border-stone-300 rounded-lg px-2.5 py-1.5 text-xs bg-white font-medium">
          <option value="EM_FABRICACAO">Em Fabricação</option>
          <option value="EM_ROTA">Em Rota de Entrega</option>
          <option value="ENTREGUE">Entregue</option>
        </select>
        <button class="btn-avancar-jit text-xs bg-emerald-600 hover:bg-emerald-700 text-white font-semibold px-3 py-1.5 rounded-lg transition">
          Atualizar
        </button>
      </div>
    `;

    card.querySelector(".btn-avancar-jit").addEventListener("click", async () => {
      const novoStatus = card.querySelector(".sel-status-jit").value;
      const upRes = await fetch(`${API_URL}/pedidos/${ped.id}/status-jit`, {
        method: "PATCH",
        headers: headersAuth(),
        body: JSON.stringify({ novo_status: novoStatus })
      });
      const upData = await upRes.json();
      if (upRes.ok) {
        mostrarToast("Status de produção atualizado!");
        carregarPedidosDaMinhaMarcenaria();
      } else {
        mostrarToast(upData.detail || "Não foi possível atualizar o status.", "erro");
      }
    });

    lista.appendChild(card);
  });
}

// ========================
// 5. CATÁLOGO SOB MEDIDA
// ========================
function clamp(val, min, max) {
  return Math.round(Math.max(min, Math.min(max, val)) * 10) / 10;
}

function obterPredefinicoes(prod) {
  const a0 = Number(prod.altura_padrao_cm);
  const l0 = Number(prod.largura_padrao_cm);
  const p0 = Number(prod.profundidade_padrao_cm);

  return {
    compacto: {
      altura: clamp(a0 * 0.85, Number(prod.altura_min_cm), Number(prod.altura_max_cm)),
      largura: clamp(l0 * 0.85, Number(prod.largura_min_cm), Number(prod.largura_max_cm)),
      profundidade: clamp(p0 * 0.85, Number(prod.profundidade_min_cm), Number(prod.profundidade_max_cm))
    },
    padrao: {
      altura: a0,
      largura: l0,
      profundidade: p0
    },
    amplo: {
      altura: clamp(a0 * 1.15, Number(prod.altura_min_cm), Number(prod.altura_max_cm)),
      largura: clamp(l0 * 1.15, Number(prod.largura_min_cm), Number(prod.largura_max_cm)),
      profundidade: clamp(p0 * 1.15, Number(prod.profundidade_min_cm), Number(prod.profundidade_max_cm))
    }
  };
}

function calcularPreco3D(prod, alturaCm, larguraCm, profundidadeCm) {
  const base = Number(prod.preco_base);
  const a0 = Number(prod.altura_padrao_cm);
  const l0 = Number(prod.largura_padrao_cm);
  const p0 = Number(prod.profundidade_padrao_cm);

  let precoMovel = base;

  if (prod.taxa_por_cm !== null && prod.taxa_por_cm !== undefined) {
    const taxa = Number(prod.taxa_por_cm);
    const deltaCm = (alturaCm - a0) + (larguraCm - l0) + (profundidadeCm - p0);
    precoMovel = Math.max(base * 0.70, base + deltaCm * taxa);
  } else {
    const vol0 = a0 * l0 * p0;
    const volEscolhido = alturaCm * larguraCm * profundidadeCm;
    const fatorVol = vol0 > 0 ? volEscolhido / vol0 : 1;
    const mult = 1 + (fatorVol - 1) * 0.65;
    precoMovel = base * Math.max(0.70, mult);
  }

  if (toggleClube.checked) precoMovel *= 0.90;
  return precoMovel.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

async function carregarProdutos(termo = "") {
  gridProdutos.innerHTML = `<p class="text-stone-500 col-span-full text-sm">Carregando catálogo...</p>`;
  try {
    const url = termo.trim()
      ? `${API_URL}/catalogo/produtos?busca=${encodeURIComponent(termo.trim())}`
      : `${API_URL}/catalogo/produtos`;

    const res = await fetch(url);
    if (!res.ok) throw new Error("Erro ao buscar catálogo");
    produtosCache = await res.json();
    await carregarCurtidasUsuario();
    renderizarProdutos();
  } catch (err) {
    console.error("Erro em carregarProdutos:", err);
    gridProdutos.innerHTML = `<div class="col-span-full bg-red-50 border border-red-200 text-red-700 p-4 rounded-xl text-sm">Não foi possível carregar o catálogo no momento.</div>`;
  }
}

function renderizarProdutos() {
  if (produtosCache.length === 0) {
    gridProdutos.innerHTML = `<p class="text-stone-500 col-span-full text-sm">Nenhum móvel encontrado para esta busca.</p>`;
    return;
  }

  gridProdutos.innerHTML = "";

  produtosCache.forEach((prod) => {
    const presets = obterPredefinicoes(prod);
    const opcoesMaterial = [prod.material_base, ...(prod.materiais_opcionais || [])];
    const cotasTecnicas = prod.medidas_adicionais || [];

    const fotoPrincipal = prod.imagens_urls && prod.imagens_urls.length > 0
      ? `${API_URL}${prod.imagens_urls[0]}`
      : "https://images.unsplash.com/photo-1555041469-a586c61ea9bc?w=600&q=80";
    const qtdFotos = prod.imagens_urls ? prod.imagens_urls.length : 0;

    const jaCurtiu = produtosCurtidosUsuario.has(prod.id);
    const classeCurtida = jaCurtiu
      ? "bg-rose-50 text-rose-600 border-rose-300 font-bold"
      : "text-stone-500 hover:text-rose-600 border-stone-200";

    const card = document.createElement("article");
    card.className = "bg-white border border-stone-200/90 rounded-2xl p-5 shadow-xs hover:shadow-lg transition-all duration-200 flex flex-col justify-between";

    card.innerHTML = `
      <div>
        <div class="flex items-center justify-between gap-2">
          <span class="text-[11px] font-bold bg-amber-100/80 text-amber-900 px-2.5 py-1 rounded-full">
            Entrega em ${prod.prazo_entrega_dias} dias
          </span>
          <button class="btn-curtir text-xs flex items-center gap-1 transition border px-2.5 py-1 rounded-full ${classeCurtida}">
            ♥ <span class="contador-likes">${prod.curtidas}</span>
          </button>
        </div>

        <div class="relative mt-3.5 rounded-xl overflow-hidden bg-stone-100 h-48 border border-stone-200/80 group">
          <img src="${fotoPrincipal}" alt="${prod.nome}" class="img-card-galeria w-full h-full object-cover cursor-pointer group-hover:scale-105 transition duration-300" />
          <button type="button" class="btn-ver-fotos absolute bottom-2.5 left-2.5 bg-stone-950/75 hover:bg-amber-600 text-white text-[11px] font-semibold px-2.5 py-1 rounded-lg shadow transition cursor-pointer">
            📷 ${qtdFotos} foto(s)
          </button>
          <button type="button" class="btn-ver-3d absolute bottom-2.5 right-2.5 bg-stone-900/90 hover:bg-amber-600 text-white text-xs font-semibold px-2.5 py-1 rounded-lg shadow transition">
            🧊 Ver em 3D
          </button>
        </div>

        <h4 class="text-lg font-extrabold text-stone-900 mt-3.5 tracking-tight">${prod.nome}</h4>
        <p class="text-xs text-stone-500 mt-1 line-clamp-2 leading-relaxed">${prod.descricao || "Móvel sob medida com corte automatizado de precisão."}</p>

        <div class="mt-3.5">
          <label class="block text-[11px] font-bold text-stone-600 uppercase mb-1">Acabamento / Material</label>
          <select class="select-material w-full border border-stone-300 rounded-xl px-3 py-2 text-xs font-medium bg-stone-50 focus:outline-none focus:border-amber-600">
            ${opcoesMaterial.map((m) => `<option value="${m}">${m}</option>`).join("")}
          </select>
        </div>

        <!-- Seleção Rápida (Compacto / Padrão / Amplo) -->
        <div class="mt-3.5 bg-stone-50 p-3.5 rounded-xl border border-stone-200/80 space-y-2.5">
          <div class="flex items-center justify-between">
            <span class="text-[11px] font-extrabold text-stone-700 uppercase">Tamanho</span>
            <label class="flex items-center gap-1.5 text-[11px] font-semibold text-amber-800 cursor-pointer">
              <input type="checkbox" class="chk-proporcao accent-amber-600 rounded" checked />
              <span>Manter proporção</span>
            </label>
          </div>

          <div class="grid grid-cols-3 gap-1.5">
            <button type="button" data-preset="compacto" class="btn-preset py-1.5 px-2 rounded-lg text-xs font-semibold border border-stone-300 bg-white text-stone-700 hover:border-amber-500 transition">
              Compacto
            </button>
            <button type="button" data-preset="padrao" class="btn-preset py-1.5 px-2 rounded-lg text-xs font-bold border border-amber-600 bg-amber-600 text-white shadow-2xs transition">
              Padrão
            </button>
            <button type="button" data-preset="amplo" class="btn-preset py-1.5 px-2 rounded-lg text-xs font-semibold border border-stone-300 bg-white text-stone-700 hover:border-amber-500 transition">
              Amplo
            </button>
          </div>

          <!-- Ajuste Fino nos 3 Eixos -->
          <div class="grid grid-cols-3 gap-2 pt-1">
            <div>
              <label class="block text-[10px] font-bold text-stone-600">Altura (cm)</label>
              <input type="number" step="0.5" min="${prod.altura_min_cm}" max="${prod.altura_max_cm}" value="${presets.padrao.altura}" class="inp-altura w-full border border-stone-300 rounded-lg px-2 py-1 text-xs font-bold bg-white mt-0.5 focus:outline-none focus:border-amber-600" />
              <span class="block text-[9px] text-stone-400 mt-0.5">${prod.altura_min_cm}–${prod.altura_max_cm}</span>
            </div>
            <div>
              <label class="block text-[10px] font-bold text-stone-600">Largura (cm)</label>
              <input type="number" step="0.5" min="${prod.largura_min_cm}" max="${prod.largura_max_cm}" value="${presets.padrao.largura}" class="inp-largura w-full border border-stone-300 rounded-lg px-2 py-1 text-xs font-bold bg-white mt-0.5 focus:outline-none focus:border-amber-600" />
              <span class="block text-[9px] text-stone-400 mt-0.5">${prod.largura_min_cm}–${prod.largura_max_cm}</span>
            </div>
            <div>
              <label class="block text-[10px] font-bold text-stone-600">Profund. (cm)</label>
              <input type="number" step="0.5" min="${prod.profundidade_min_cm}" max="${prod.profundidade_max_cm}" value="${presets.padrao.profundidade}" class="inp-profundidade w-full border border-stone-300 rounded-lg px-2 py-1 text-xs font-bold bg-white mt-0.5 focus:outline-none focus:border-amber-600" />
              <span class="block text-[9px] text-stone-400 mt-0.5">${prod.profundidade_min_cm}–${prod.profundidade_max_cm}</span>
            </div>
          </div>

          <!-- Cotas Técnicas / Peças Conectivas -->
          ${
            cotasTecnicas.length > 0
              ? `<div class="pt-2 border-t border-stone-200 space-y-1.5">
                   <span class="block text-[10px] font-extrabold text-stone-500 uppercase">Especificações Técnicas</span>
                   ${cotasTecnicas.map((c) => `
                     <div class="flex items-center justify-between gap-2 text-xs">
                       <span class="text-stone-700 truncate" title="${c.nome}">${c.nome}</span>
                       ${
                         c.editavel
                           ? `<div class="flex items-center gap-1">
                                <input type="number" step="0.5" min="${c.min_cm}" max="${c.max_cm}" value="${c.padrao_cm}" data-cota-nome="${c.nome}" class="inp-cota-tecnica w-16 border border-stone-300 rounded px-1.5 py-0.5 text-xs text-right bg-white font-semibold" />
                                <span class="text-[10px] text-stone-400">cm</span>
                              </div>`
                           : `<span class="text-[11px] font-semibold text-stone-600 bg-stone-200/70 px-2 py-0.5 rounded" title="Medida estrutural fixa">
                                🔒 ${c.padrao_cm} cm
                              </span>`
                       }
                     </div>
                   `).join("")}
                 </div>`
              : ""
          }
        </div>
      </div>

      <div class="mt-4 pt-3.5 border-t border-stone-100 flex items-center justify-between">
        <div>
          <span class="block text-[11px] text-stone-400 font-medium">Valor estimado</span>
          <span class="preco-display text-xl font-extrabold text-stone-900">
            ${calcularPreco3D(prod, presets.padrao.altura, presets.padrao.largura, presets.padrao.profundidade)}
          </span>
        </div>
        <button class="btn-encomendar bg-amber-600 hover:bg-amber-700 text-white text-sm font-bold px-4 py-2.5 rounded-xl shadow-xs transition">
          Encomendar
        </button>
      </div>
    `;

    const inpAltura = card.querySelector(".inp-altura");
    const inpLargura = card.querySelector(".inp-largura");
    const inpProfundidade = card.querySelector(".inp-profundidade");
    const chkProporcao = card.querySelector(".chk-proporcao");
    const precoDisplay = card.querySelector(".preco-display");
    const selectMaterial = card.querySelector(".select-material");
    const botoesPreset = card.querySelectorAll(".btn-preset");

    function destacarBotaoPreset(ativo) {
      botoesPreset.forEach((b) => {
        if (b.dataset.preset === ativo) {
          b.className = "btn-preset py-1.5 px-2 rounded-lg text-xs font-bold border border-amber-600 bg-amber-600 text-white shadow-2xs transition";
        } else {
          b.className = "btn-preset py-1.5 px-2 rounded-lg text-xs font-semibold border border-stone-300 bg-white text-stone-700 hover:border-amber-500 transition";
        }
      });
    }

    function atualizarPrecoCard() {
      const a = Number(inpAltura.value);
      const l = Number(inpLargura.value);
      const p = Number(inpProfundidade.value);
      precoDisplay.textContent = calcularPreco3D(prod, a, l, p);
    }

    botoesPreset.forEach((btn) => {
      btn.addEventListener("click", () => {
        const tipo = btn.dataset.preset;
        const dims = presets[tipo];
        inpAltura.value = dims.altura;
        inpLargura.value = dims.largura;
        inpProfundidade.value = dims.profundidade;
        destacarBotaoPreset(tipo);
        atualizarPrecoCard();
      });
    });

    function aoAlterarDimensao(eixoAlterado) {
      destacarBotaoPreset("personalizado");
      const a0 = Number(prod.altura_padrao_cm);
      const l0 = Number(prod.largura_padrao_cm);
      const p0 = Number(prod.profundidade_padrao_cm);

      if (chkProporcao.checked) {
        let ratio = 1;
        if (eixoAlterado === "altura" && a0 > 0) ratio = Number(inpAltura.value) / a0;
        if (eixoAlterado === "largura" && l0 > 0) ratio = Number(inpLargura.value) / l0;
        if (eixoAlterado === "profundidade" && p0 > 0) ratio = Number(inpProfundidade.value) / p0;

        if (eixoAlterado !== "altura") {
          inpAltura.value = clamp(a0 * ratio, Number(prod.altura_min_cm), Number(prod.altura_max_cm));
        }
        if (eixoAlterado !== "largura") {
          inpLargura.value = clamp(l0 * ratio, Number(prod.largura_min_cm), Number(prod.largura_max_cm));
        }
        if (eixoAlterado !== "profundidade") {
          inpProfundidade.value = clamp(p0 * ratio, Number(prod.profundidade_min_cm), Number(prod.profundidade_max_cm));
        }
      }
      atualizarPrecoCard();
    }

    inpAltura.addEventListener("input", () => aoAlterarDimensao("altura"));
    inpLargura.addEventListener("input", () => aoAlterarDimensao("largura"));
    inpProfundidade.addEventListener("input", () => aoAlterarDimensao("profundidade"));

    card.querySelector(".btn-ver-fotos").addEventListener("click", () => abrirDetalhesProduto(prod, null));
    card.querySelector(".img-card-galeria").addEventListener("click", () => abrirDetalhesProduto(prod, null));
    card.querySelector(".btn-ver-3d").addEventListener("click", () => abrirVisualizador3D(prod));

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

    card.querySelector(".btn-encomendar").addEventListener("click", () => {
      const medidasAdicionaisEscolhidas = [];
      card.querySelectorAll(".inp-cota-tecnica").forEach((inp) => {
        medidasAdicionaisEscolhidas.push({
          nome: inp.dataset.cotaNome,
          valor_cm: Number(inp.value)
        });
      });

      adicionarAoCarrinhoReal(
        prod,
        Number(inpAltura.value),
        Number(inpLargura.value),
        Number(inpProfundidade.value),
        medidasAdicionaisEscolhidas,
        selectMaterial.value
      );
    });

    gridProdutos.appendChild(card);
  });
}

// ==========================================
// 6. CARRINHO, VISUALIZAR ITEM & PAGAMENTO
// ==========================================
async function sincronizarCarrinhoDoBanco(abrirModalApos = false) {
  if (!usuarioLogado) {
    document.getElementById("badge-carrinho").textContent = "0";
    renderizarCarrinhoModal(null);
    return;
  }

  const res = await fetch(`${API_URL}/pedidos/carrinho/${usuarioLogado.usuario_id}`);
  if (!res.ok) return;

  const carrinhoData = await res.json();
  document.getElementById("badge-carrinho").textContent = carrinhoData.total_itens;
  renderizarCarrinhoModal(carrinhoData);

  if (abrirModalApos) {
    abrirModal("modal-carrinho");
  }
}

async function adicionarAoCarrinhoReal(produto, alturaCm, larguraCm, profundidadeCm, medidasAdicionais, materialEscolhido) {
  if (!usuarioLogado) {
    abrirModal("modal-auth");
    return;
  }

  const payload = {
    usuario_id: usuarioLogado.usuario_id,
    produto_id: produto.id,
    altura_cm: alturaCm,
    largura_cm: larguraCm,
    profundidade_cm: profundidadeCm,
    medidas_adicionais: medidasAdicionais,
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
    mostrarToast(data.detail || "Não foi possível adicionar ao carrinho.", "erro");
    return;
  }

  mostrarToast(`${produto.nome} adicionado ao carrinho!`);
  await sincronizarCarrinhoDoBanco(true);
}

function renderizarCarrinhoModal(carrinhoData) {
  document.getElementById("etapa-checkout").classList.remove("hidden");
  document.getElementById("etapa-gateway").classList.add("hidden");
  document.getElementById("etapa-sucesso").classList.add("hidden");

  const lista = document.getElementById("lista-itens-carrinho");
  const box = document.getElementById("form-checkout-box");

  if (!carrinhoData || carrinhoData.subpedidos.length === 0) {
    lista.innerHTML = `<p class="text-stone-500 text-center py-6">Seu carrinho está vazio.</p>`;
    box.classList.add("hidden");
    return;
  }

  lista.innerHTML = "";
  carrinhoData.subpedidos.forEach((sub, idx) => {
    const blocoSub = document.createElement("div");
    blocoSub.className = "border border-stone-200 rounded-xl p-3.5 bg-stone-50 space-y-2.5";

    blocoSub.innerHTML = `
      <div class="flex justify-between items-center border-b border-stone-200 pb-2">
        <span class="text-xs font-extrabold text-amber-800 uppercase">Entrega #${idx + 1} • ${sub.marcenaria_nome}</span>
        <span class="text-xs font-bold text-stone-600">Subtotal: ${Number(sub.subtotal_marcenaria).toLocaleString("pt-BR", { style: "currency", currency: "BRL" })}</span>
      </div>
      <div class="itens-sub-container space-y-2"></div>
    `;

    const containerItens = blocoSub.querySelector(".itens-sub-container");
    sub.itens.forEach((item) => {
      const linhaItem = document.createElement("div");
      linhaItem.className = "bg-white border border-stone-200 rounded-xl p-3 flex items-center justify-between gap-2 text-sm";

      const dimsTexto = item.altura_cm && item.profundidade_cm
        ? `${item.altura_cm}×${item.largura_cm}×${item.profundidade_cm} cm`
        : `${item.largura_cm} cm`;

      linhaItem.innerHTML = `
        <div>
          <p class="font-bold text-stone-900">${item.nome}</p>
          <p class="text-xs text-stone-500 mt-0.5">${dimsTexto} • ${item.material_escolhido} (x${item.quantidade})</p>
          <button type="button" class="btn-visualizar-item-carrinho mt-2 inline-flex items-center gap-1 text-xs font-semibold text-amber-800 hover:text-amber-950 bg-amber-50 hover:bg-amber-100 border border-amber-200 px-2.5 py-1 rounded-lg transition">
            👁 Visualizar produto
          </button>
        </div>
        <span class="font-extrabold text-stone-900">${Number(item.preco_unitario).toLocaleString("pt-BR", { style: "currency", currency: "BRL" })}</span>
      `;

      linhaItem.querySelector(".btn-visualizar-item-carrinho").addEventListener("click", () => {
        const prodCompleto = produtosCache.find((p) => p.id === item.produto_id) || {
          id: item.produto_id,
          nome: item.nome,
          descricao: "Móvel personalizado no carrinho.",
          material_base: item.material_escolhido,
          imagens_urls: item.imagens_urls || []
        };
        abrirDetalhesProduto(prodCompleto, item);
      });

      containerItens.appendChild(linhaItem);
    });

    lista.appendChild(blocoSub);
  });

  const qtdMarc = carrinhoData.quantidade_marcenarias;
  const infoMulti = qtdMarc > 1 ? ` (${qtdMarc} oficinas)` : "";
  document.getElementById("carrinho-subtotal").textContent =
    `${Number(carrinhoData.subtotal_geral).toLocaleString("pt-BR", { style: "currency", currency: "BRL" })}${infoMulti}`;

  box.classList.remove("hidden");
}

document.getElementById("btn-abrir-carrinho").addEventListener("click", async () => {
  await sincronizarCarrinhoDoBanco(true);
});

document.getElementById("btn-gerar-pagamento").addEventListener("click", async () => {
  if (!usuarioLogado) return;

  const res = await fetch(`${API_URL}/pedidos/carrinho/${usuarioLogado.usuario_id}/checkout`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      cidade_destino: document.getElementById("checkout-cidade").value,
      forma_pagamento: document.getElementById("checkout-pagamento").value
    })
  });

  const data = await res.json();
  if (!res.ok) {
    mostrarToast(data.detail || "Erro ao iniciar pagamento.", "erro");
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

document.getElementById("btn-copiar-pix").addEventListener("click", () => {
  const inputPix = document.getElementById("gw-copia-cola");
  navigator.clipboard.writeText(inputPix.value);
  mostrarToast("Código PIX copiado para a área de transferência!");
});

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
    mostrarToast(data.detail || "Erro ao confirmar pagamento.", "erro");
    return;
  }

  document.getElementById("etapa-gateway").classList.add("hidden");
  document.getElementById("etapa-sucesso").classList.remove("hidden");
  document.getElementById("sucesso-msg").textContent = "Seu pagamento foi confirmado e o pedido já entrou na fila de produção da marcenaria.";

  gatewayTxAtual = null;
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
sincronizarCarrinhoDoBanco(false);