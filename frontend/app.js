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

// Helper para requisições autenticadas com Bearer Token
function headersAuth() {
  return {
    "Content-Type": "application/json",
    ...(usuarioLogado?.token ? { Authorization: `Bearer ${usuarioLogado.token}` } : {})
  };
}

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
    const isMarceneiro = usuarioLogado.perfil === "MARCENEIRO";
    area.innerHTML = `
      <span class="text-xs text-stone-300">Olá, <strong class="text-white">${usuarioLogado.nome.split(" ")[0]}</strong></span>
      ${
        isMarceneiro
          ? `<button id="btn-painel-marceneiro" class="text-xs bg-emerald-600 hover:bg-emerald-700 text-white font-semibold px-3 py-1 rounded-full transition">
               Minha Marcenaria
             </button>`
          : `<button id="btn-assinar-clube" class="text-xs bg-amber-500/20 text-amber-300 border border-amber-500/40 px-2.5 py-1 rounded-full hover:bg-amber-500/30">
               Ativar Clube
             </button>`
      }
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

    if (isMarceneiro) {
      document.getElementById("btn-painel-marceneiro").addEventListener("click", abrirPainelMarceneiro);
    } else {
      document.getElementById("btn-assinar-clube").addEventListener("click", ativarClubeReal);
    }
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
document.getElementById("fechar-marceneiro").addEventListener("click", () => fecharModal("modal-marceneiro"));
document.getElementById("fechar-3d").addEventListener("click", () => fecharModal("modal-3d"));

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
    fecharModal("modal-auth");
  } else {
    msg.textContent = data.detail || "Falha no login.";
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
  } else {
    msg.textContent = Array.isArray(data.detail) ? data.detail[0].msg : (data.detail || "Erro ao cadastrar.");
  }
});

// ========================
// 3. PAINEL DO MARCENEIRO (MULTI-TENANT RBAC)
// ========================
const tabMarcNovo = document.getElementById("tab-marc-novo");
const tabMarcProdutos = document.getElementById("tab-marc-produtos");
const tabMarcPedidos = document.getElementById("tab-marc-pedidos");
const formProdutoMarc = document.getElementById("form-produto-marc");
const boxMarcProdutos = document.getElementById("box-marc-produtos");
const boxMarcPedidos = document.getElementById("box-marc-pedidos");

function alternarAbaMarceneiro(aba) {
  formProdutoMarc.classList.add("hidden");
  boxMarcProdutos.classList.add("hidden");
  boxMarcPedidos.classList.add("hidden");

  [tabMarcNovo, tabMarcProdutos, tabMarcPedidos].forEach((t) => {
    t.className = "flex-1 py-1.5 text-xs sm:text-sm font-semibold rounded-lg text-stone-500";
  });

  if (aba === "novo") {
    formProdutoMarc.classList.remove("hidden");
    tabMarcNovo.className = "flex-1 py-1.5 text-xs sm:text-sm font-semibold rounded-lg bg-white shadow text-stone-900";
  } else if (aba === "produtos") {
    boxMarcProdutos.classList.remove("hidden");
    tabMarcProdutos.className = "flex-1 py-1.5 text-xs sm:text-sm font-semibold rounded-lg bg-white shadow text-stone-900";
    carregarProdutosDaMinhaMarcenaria();
  } else if (aba === "pedidos") {
    boxMarcPedidos.classList.remove("hidden");
    tabMarcPedidos.className = "flex-1 py-1.5 text-xs sm:text-sm font-semibold rounded-lg bg-white shadow text-stone-900";
    carregarPedidosDaMinhaMarcenaria();
  }
}

tabMarcNovo.addEventListener("click", () => alternarAbaMarceneiro("novo"));
tabMarcProdutos.addEventListener("click", () => alternarAbaMarceneiro("produtos"));
tabMarcPedidos.addEventListener("click", () => alternarAbaMarceneiro("pedidos"));

function abrirPainelMarceneiro() {
  if (!usuarioLogado || usuarioLogado.perfil !== "MARCENEIRO") return;
  document.getElementById("marc-info-id").textContent = `Marcenaria vinculada: ${usuarioLogado.marcenaria_id || "Não vinculada"}`;
  resetarFormProdutoMarc();
  alternarAbaMarceneiro("novo");
  abrirModal("modal-marceneiro");
}

function resetarFormProdutoMarc() {
  document.getElementById("prod-edit-id").value = "";
  document.getElementById("titulo-form-prod").textContent = "Publicar Novo Móvel Paramétrico";
  document.getElementById("btn-salvar-prod").textContent = "Publicar no Catálogo";
  document.getElementById("btn-cancelar-edicao").classList.add("hidden");
  document.getElementById("marc-prod-msg").textContent = "";
  formProdutoMarc.reset();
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
    msg.textContent = "Regra RN03: Selecione ao menos 1 foto do móvel (máx. 10).";
    return;
  }

  if (arquivosInput && arquivosInput.files.length > 10) {
    msg.className = "text-xs text-center font-semibold text-red-600";
    msg.textContent = "Regra RN03: Máximo de 10 fotos por produto.";
    return;
  }

  const opcionaisRaw = document.getElementById("prod-mat-opc").value;
  const opcionais = opcionaisRaw
    ? opcionaisRaw.split(",").map((s) => s.trim()).filter(Boolean)
    : [];

  const payload = {
    nome: document.getElementById("prod-nome").value,
    descricao: document.getElementById("prod-desc").value || null,
    material_base: document.getElementById("prod-mat-base").value,
    materiais_opcionais: opcionais,
    medida_min_cm: Number(document.getElementById("prod-min").value),
    medida_max_cm: Number(document.getElementById("prod-max").value),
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
    msg.textContent = data.detail || "Erro ao salvar produto (verifique seu token JWT).";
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
      msg.textContent = errImg.detail || "Móvel criado, mas houve erro ao enviar imagens.";
      return;
    }
  }

  msg.className = "text-xs text-center font-semibold text-emerald-700";
  msg.textContent = editId ? "✔ Móvel atualizado com sucesso!" : "✔ Móvel publicado com sucesso!";
  await carregarProdutos();
  setTimeout(() => {
    resetarFormProdutoMarc();
    alternarAbaMarceneiro("produtos");
  }, 800);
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
    const item = document.createElement("div");
    item.className = "flex items-center justify-between bg-stone-50 border border-stone-200 p-3 rounded-xl";
    item.innerHTML = `
      <div>
        <p class="text-sm font-bold text-stone-900">${p.nome}</p>
        <p class="text-xs text-stone-500">${p.material_base} • ${p.medida_min_cm}–${p.medida_max_cm} cm • R$ ${Number(p.preco_base).toFixed(2)}</p>
      </div>
      <button class="btn-editar-prod text-xs bg-stone-900 hover:bg-stone-800 text-white px-3 py-1.5 rounded-lg">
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
      document.getElementById("prod-min").value = p.medida_min_cm;
      document.getElementById("prod-max").value = p.medida_max_cm;
      document.getElementById("prod-preco").value = p.preco_base;
      document.getElementById("prod-prazo").value = p.prazo_entrega_dias;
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
    lista.innerHTML = `<p class="text-xs text-red-600">${err.detail || "Erro ao carregar pedidos (faça login novamente)."}</p>`;
    return;
  }

  const pedidos = await res.json();
  if (pedidos.length === 0) {
    lista.innerHTML = `<p class="text-xs text-stone-500">Nenhum pedido finalizado para sua marcenaria ainda.</p>`;
    return;
  }

  lista.innerHTML = "";
  pedidos.forEach((ped) => {
    const card = document.createElement("div");
    card.className = "bg-stone-50 border border-stone-200 p-3 rounded-xl flex flex-wrap items-center justify-between gap-2";
    card.innerHTML = `
      <div>
        <p class="text-xs font-bold text-stone-900">Pedido #${ped.id.slice(0, 8).toUpperCase()}</p>
        <p class="text-xs text-stone-600">Status atual: <strong class="text-amber-700">${ped.status_jit}</strong> • Total: R$ ${Number(ped.valor_total).toFixed(2)}</p>
      </div>
      <div class="flex items-center gap-1.5">
        <select class="sel-status-jit border rounded-lg px-2 py-1 text-xs bg-white">
          <option value="EM_FABRICACAO">EM_FABRICACAO</option>
          <option value="EM_ROTA">EM_ROTA</option>
          <option value="ENTREGUE">ENTREGUE</option>
        </select>
        <button class="btn-avancar-jit text-xs bg-emerald-600 hover:bg-emerald-700 text-white font-semibold px-2.5 py-1 rounded-lg">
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
        carregarPedidosDaMinhaMarcenaria();
      } else {
        alert(upData.detail || "Não foi possível atualizar o status.");
      }
    });

    lista.appendChild(card);
  });
}

// ========================
// 4. CATÁLOGO PARAMÉTRICO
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
  } catch (err) {
    console.error("Erro em carregarProdutos:", err);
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

    const fotoPrincipal = prod.imagens_urls && prod.imagens_urls.length > 0
      ? `${API_URL}${prod.imagens_urls[0]}`
      : "https://images.unsplash.com/photo-1555041469-a586c61ea9bc?w=600&q=80";
    const qtdFotos = prod.imagens_urls ? prod.imagens_urls.length : 0;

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

        <div class="relative mt-3 rounded-xl overflow-hidden bg-stone-100 h-44 border border-stone-200">
          <img src="${fotoPrincipal}" alt="${prod.nome}" class="w-full h-full object-cover" />
          <span class="absolute bottom-2 left-2 bg-black/70 text-white text-[11px] px-2 py-0.5 rounded-md">
            ${qtdFotos} foto(s)
          </span>
          <button type="button" class="btn-ver-3d absolute bottom-2 right-2 bg-stone-900/90 hover:bg-amber-600 text-white text-xs font-semibold px-2.5 py-1 rounded-lg shadow transition">
            🧊 Ver em 3D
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

    card.querySelector(".btn-ver-3d").addEventListener("click", async () => {
      document.getElementById("titulo-modal-3d").textContent = `${prod.nome} — Visão 3D`;
      document.getElementById("loading-3d").classList.remove("hidden");
      document.getElementById("container-viewer-3d").classList.add("hidden");
      abrirModal("modal-3d");

      const res3d = await fetch(`${API_URL}/catalogo/produtos/${prod.id}/gerar-3d`, { method: "POST" });
      const data3d = await res3d.json();

      document.getElementById("loading-3d").classList.add("hidden");
      if (!res3d.ok) {
        alert(data3d.detail || "Erro ao gerar visualização 3D.");
        fecharModal("modal-3d");
        return;
      }

      const urlFinal = data3d.modelo_3d_url.startsWith("http")
        ? data3d.modelo_3d_url
        : `${API_URL}${data3d.modelo_3d_url}`;

      document.getElementById("subtitulo-modal-3d").textContent =
        `Gerado a partir de ${data3d.imagens_analisadas} foto(s) • Origem: ${data3d.origem}`;
      document.getElementById("viewer-3d-element").setAttribute("src", urlFinal);
      document.getElementById("container-viewer-3d").classList.remove("hidden");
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

    card.querySelector(".btn-encomendar").addEventListener("click", () => {
      adicionarAoCarrinhoReal(prod, Number(slider.value), selectMaterial.value);
    });

    gridProdutos.appendChild(card);
  });
}

// ==========================================
// 5. CARRINHO, CHECKOUT E WEBHOOK MERCADO PAGO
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

  await sincronizarCarrinhoDoBanco(true);
}

function renderizarCarrinhoModal(carrinhoData) {
  document.getElementById("etapa-checkout").classList.remove("hidden");
  document.getElementById("etapa-gateway").classList.add("hidden");
  document.getElementById("etapa-sucesso").classList.add("hidden");

  const lista = document.getElementById("lista-itens-carrinho");
  const box = document.getElementById("form-checkout-box");

  if (!carrinhoData || carrinhoData.subpedidos.length === 0) {
    lista.innerHTML = `<p class="text-stone-500">Seu carrinho está vazio.</p>`;
    box.classList.add("hidden");
    return;
  }

  lista.innerHTML = carrinhoData.subpedidos.map((sub, idx) => `
    <div class="border border-stone-200 rounded-xl p-3 bg-stone-50 space-y-2">
      <div class="flex justify-between items-center border-b border-stone-200 pb-1.5">
        <span class="text-xs font-bold text-amber-800 uppercase">Sub-pedido #${idx + 1} • ${sub.marcenaria_nome}</span>
        <span class="text-xs font-semibold text-stone-600">Subtotal: ${Number(sub.subtotal_marcenaria).toLocaleString("pt-BR", { style: "currency", currency: "BRL" })}</span>
      </div>
      ${sub.itens.map((item) => `
        <div class="flex justify-between items-center text-sm">
          <div>
            <p class="font-bold text-stone-900">${item.nome}</p>
            <p class="text-xs text-stone-500">${item.largura_cm} cm • ${item.material_escolhido} (x${item.quantidade})</p>
          </div>
          <span class="font-bold text-stone-900">${Number(item.preco_unitario).toLocaleString("pt-BR", { style: "currency", currency: "BRL" })}</span>
        </div>
      `).join("")}
    </div>
  `).join("");

  const qtdMarc = carrinhoData.quantidade_marcenarias;
  const infoMulti = qtdMarc > 1 ? ` (${qtdMarc} marcenarias = ${qtdMarc} fretes)` : "";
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
    alert(data.detail || "Erro ao finalizar checkout.");
    return;
  }

  gatewayTxAtual = data.gateway_tx_id;

  document.getElementById("etapa-checkout").classList.add("hidden");
  document.getElementById("etapa-gateway").classList.remove("hidden");

  document.getElementById("gw-tx-id").textContent = `${data.gateway_tx_id} (${data.quantidade_subpedidos} sub-pedido(s))`;
  document.getElementById("gw-valor-total").textContent = Number(data.valor_total).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
  document.getElementById("gw-copia-cola").value = data.qr_code_copia_cola;
  document.getElementById("gw-qr-img").src = `https://api.qrserver.com/v1/create-qr-code/?size=180x180&data=${encodeURIComponent(data.qr_code_copia_cola)}`;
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
    alert(data.detail || "Erro no webhook.");
    return;
  }

  document.getElementById("etapa-gateway").classList.add("hidden");
  document.getElementById("etapa-sucesso").classList.remove("hidden");
  document.getElementById("sucesso-msg").textContent = data.mensagem || "Sub-pedidos liberados para produção JIT!";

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