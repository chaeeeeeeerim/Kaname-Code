"use strict";
/* Kaname Code — web standalone (navegador + WebView Android).
   Sem dependências externas. Token e dados ficam no localStorage do aparelho.
   O token só é enviado para openrouter.ai. */
const $ = (s) => document.querySelector(s);
const CHAVE = "kanameCode.v1";
const API = "https://openrouter.ai/api/v1";

const MODOS = {
  padrao: "Modo padrão: ajude com programação em geral, do planejamento ao código pronto para rodar.",
  roblox: "Modo Roblox/Luau: foque em Roblox Studio, Luau, serviços (Players, ReplicatedStorage, ServerScriptService, StarterGui), RemoteEvents/RemoteFunctions, ModuleScripts, segurança cliente-servidor (nunca confie no cliente), performance e organização de projetos no Rojo quando fizer sentido. Diga onde cada script vai (Server, LocalScript ou ModuleScript) e o caminho no Explorer.",
  web: "Modo Web Fullstack: foque em HTML/CSS/JavaScript, acessibilidade, responsivo mobile-first, APIs REST, autenticação segura, banco de dados e deploy. Prefira soluções simples e sem dependências desnecessárias; explique variáveis de ambiente sem pedir segredos.",
  revisor: "Modo Revisor: revise o código enviado procurando bugs, riscos de segurança, performance e legibilidade. Liste achados por gravidade, mostre a correção mínima de cada um e não reescreva tudo sem necessidade.",
  professor: "Modo Professor: ensine passo a passo, com exemplos pequenos e analogias simples, verificando o entendimento. Ainda assim entregue código correto e completo quando pedirem."
};

const estado = carregar();
let catalogo = [];
let anexosPendentes = []; // {tipo:'imagem'|'texto', nome, dados}
let enviando = false;

function padrao() {
  return { token: "", modelo: "", fallback: [], modo: "padrao",
    mensagens: [], extensoes: [], contextMd: "" };
}
function carregar() {
  try {
    const bruto = localStorage.getItem(CHAVE);
    if (!bruto) return padrao();
    return Object.assign(padrao(), JSON.parse(bruto));
  } catch (e) { return padrao(); }
}
function salvar() {
  try { localStorage.setItem(CHAVE, JSON.stringify(estado)); }
  catch (e) { status("aviso: não consegui salvar neste aparelho (" + e.message + ")"); }
}
function status(texto) { $("#status").textContent = texto; }
function escapar(s) {
  return String(s).replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

/* ---------- markdown simples e seguro ---------- */
function inlineMd(s) {
  return s
    .replace(/`([^`]+)`/g, "<code>$1</code>")
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
    .replace(/(^|[^*])\*([^*\n]+)\*/g, "$1<em>$2</em>")
    .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g,
      '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>');
}
function markdown(texto) {
  const blocos = [];
  let t = String(texto).replace(/```([\w+-]*)\n?([\s\S]*?)(?:```|$)/g, (m, lang, codigo) => {
    blocos.push({ lang: lang || "código", codigo: codigo.replace(/\n$/, "") });
    return "\u0001" + (blocos.length - 1) + "\u0001";
  });
  t = escapar(t);
  const linhas = t.split("\n");
  let html = "", lista = null;
  const fecharLista = () => { if (lista) { html += "</" + lista + ">"; lista = null; } };
  for (const linha of linhas) {
    const marcador = linha.match(/^\u0001(\d+)\u0001$/);
    if (marcador) {
      fecharLista();
      const b = blocos[Number(marcador[1])];
      html += '<div class="codigo"><div class="codigo-topo" aria-hidden="true">' +
        '<span class="ponto laranja"></span><span class="ponto verde"></span><span class="ponto amarelo"></span>' +
        '<span class="linguagem">' + escapar(b.lang) + "</span>" +
        '<button type="button" class="copiar">copiar</button></div>' +
        "<pre><code>" + escapar(b.codigo) + "</code></pre></div>";
      continue;
    }
    const titulo = linha.match(/^(#{1,3})\s+(.*)$/);
    const itemUl = linha.match(/^\s*[-*]\s+(.*)$/);
    const itemOl = linha.match(/^\s*\d+[.)]\s+(.*)$/);
    if (titulo) { fecharLista(); const n = titulo[1].length + 1;
      html += "<h" + n + ">" + inlineMd(titulo[2]) + "</h" + n + ">"; }
    else if (itemUl || itemOl) {
      const tipo = itemUl ? "ul" : "ol";
      if (lista !== tipo) { fecharLista(); html += "<" + tipo + ">"; lista = tipo; }
      html += "<li>" + inlineMd((itemUl || itemOl)[1]) + "</li>";
    } else if (linha.trim() === "") { fecharLista(); }
    else { fecharLista(); html += "<p>" + inlineMd(linha) + "</p>"; }
  }
  fecharLista();
  return html;
}

/* ---------- mensagens na tela ---------- */
function adicionarMensagem(tipo, texto, imagens) {
  const caixa = $("#mensagens");
  const div = document.createElement("article");
  div.className = "msg " + tipo;
  const quem = document.createElement("div");
  quem.className = "quem";
  quem.textContent = tipo === "usuario" ? "você" :
    tipo === "assistente" ? "kaname code" : "sistema";
  const corpo = document.createElement("div");
  corpo.className = "corpo";
  if (tipo === "assistente") corpo.innerHTML = markdown(texto);
  else corpo.textContent = texto;
  div.append(quem, corpo);
  (imagens || []).forEach((src) => {
    const img = document.createElement("img");
    img.className = "anexo-img"; img.src = src; img.alt = "Imagem anexada";
    div.appendChild(img);
  });
  caixa.appendChild(div);
  caixa.scrollTop = caixa.scrollHeight;
  return corpo;
}
function renderizarHistorico() {
  $("#mensagens").innerHTML = "";
  if (!estado.mensagens.length) {
    adicionarMensagem("sistema",
      "Oi! Eu sou a Kaname Code 🩷\n" +
      "1) Toque em ⚙ → Token e cole seu token do OpenRouter.\n" +
      "2) Em ⚙ → Modelo, escolha um modelo (e, se quiser, a cadeia de fallback).\n" +
      "3) Peça código aqui embaixo. Digite /ajuda para ver os comandos.");
  }
  for (const m of estado.mensagens) {
    if (m.role === "user") adicionarMensagem("usuario", textoDaMensagem(m), imagensDaMensagem(m));
    else if (m.role === "assistant") adicionarMensagem("assistente", m.content);
  }
}
function textoDaMensagem(m) {
  if (typeof m.content === "string") return m.content;
  return m.content.filter((p) => p.type === "text").map((p) => p.text).join("\n");
}
function imagensDaMensagem(m) {
  if (typeof m.content === "string") return [];
  return m.content.filter((p) => p.type === "image_url").map((p) => p.image_url.url);
}

/* ---------- prompt de sistema ---------- */
function promptSistema(extras) {
  let p =
    "Você é a Kaname Code, assistente de programação estilo terminal, fofa e direta, que responde em português brasileiro (pt-BR). " +
    "Regras: entregue código completo e pronto para rodar, sem trechos omitidos nem pseudocódigo quando pedirem implementação; " +
    "explique em poucas linhas o que fez e como testar; se faltar informação essencial, faça no máximo uma pergunta curta e mesmo assim ofereça um caminho padrão; " +
    "nunca invente APIs, funções ou preços — se não tiver certeza, diga que não tem certeza; " +
    "nunca peça nem repita tokens, senhas ou chaves; se a pessoa colar um segredo, avise para revogar e não o reutilize; " +
    "aponte riscos de segurança e de perda de dados antes de comandos destrutivos; prefira a solução mais simples que resolve; " +
    "use blocos de código com a linguagem indicada; seja honesta sobre limites (o que não dá para fazer, diga que não dá). " +
    "Design: mobile-first, hierarquia visual clara, espaçamento consistente, contraste acessível (WCAG AA), alvos de toque de pelo menos 44px, foco visível, textos curtos. " +
    "Codagem: nomes claros, funções pequenas, tratamento de erro explícito, sem dependências desnecessárias, valide entradas, escape saídas HTML. " +
    MODOS[estado.modo] + " ";
  if (estado.contextMd) {
    p += "\n\nContexto da sessão (context.md, continue daqui):\n" + estado.contextMd.slice(0, 6000);
  }
  if (extras) p += "\n\n" + extras;
  return p;
}
function atualizarContextMd() {
  const ultimas = estado.mensagens.slice(-12).map((m) => {
    const quem = m.role === "user" ? "Usuário" : "Kaname Code";
    return "## " + quem + "\n" + textoDaMensagem(m).slice(0, 1500);
  }).join("\n\n");
  estado.contextMd =
    "# context.md — sessão Kaname Code\n\n" +
    "- Modo: " + estado.modo + "\n- Modelo atual: " + (estado.modelo || "(nenhum)") +
    "\n- Fallback escolhido: " + (estado.fallback.join(", ") || "(nenhum)") +
    "\n- Atualizado em: " + new Date().toISOString() +
    "\n\n## Últimas trocas\n\n" + ultimas + "\n";
  $("#verContexto").value = estado.contextMd;
}

/* ---------- extensões (@plugin &skill #connector) ---------- */
function extensaoPorMencao(texto) {
  const achadas = [];
  const re = /([@&#])([\p{L}\p{N}_-]+)/gu;
  let m;
  while ((m = re.exec(texto)) !== null) {
    const tipo = m[1] === "@" ? "plugin" : m[1] === "&" ? "skill" : "connector";
    const ext = estado.extensoes.find((e) => e.tipo === tipo && e.nome === m[2]);
    if (ext && !achadas.includes(ext)) achadas.push(ext);
  }
  return achadas;
}
function textoDasExtensoes(exts) {
  if (!exts.length) return "";
  return exts.map((e) => {
    if (e.tipo === "connector") {
      return "Connector MCP #" + e.nome + " (" + e.url + "). Ferramentas conhecidas: " +
        ((e.ferramentas || []).join(", ") || "(nenhuma listada ainda)") +
        ". Limite honesto: nesta versão web as ferramentas MCP são listadas para referência; não prometa executá-las sozinha.";
    }
    return (e.tipo === "plugin" ? "Plugin @" : "Skill &") + e.nome + " — siga estas instruções:\n" +
      (e.texto || "").slice(0, 8000);
  }).join("\n\n");
}
async function baixarTexto(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error("HTTP " + r.status + " ao baixar " + url);
  return (await r.text()).slice(0, 60000);
}
async function resolverUrlExtensao(url, tipo) {
  const repo = url.match(/^https:\/\/github\.com\/([^/]+)\/([^/#?]+?)(?:\.git)?\/?$/);
  if (repo) {
    const base = "https://raw.githubusercontent.com/" + repo[1] + "/" + repo[2] + "/";
    const candidatos = tipo === "skill"
      ? ["main/SKILL.md", "master/SKILL.md", "main/README.md", "master/README.md"]
      : ["main/README.md", "master/README.md"];
    let ultimoErro = null;
    for (const c of candidatos) {
      try { return await baixarTexto(base + c); } catch (e) { ultimoErro = e; }
    }
    throw ultimoErro || new Error("não achei README/SKILL.md no repo");
  }
  return baixarTexto(url);
}
async function testarConnector(ext) {
  const cab = { "Content-Type": "application/json", "Accept": "application/json, text/event-stream" };
  if (ext.token) cab["Authorization"] = "Bearer " + ext.token;
  async function rpc(metodo, params, id) {
    const r = await fetch(ext.url, { method: "POST", headers: cab,
      body: JSON.stringify({ jsonrpc: "2.0", id: id, method: metodo, params: params || {} }) });
    if (!r.ok) throw new Error("HTTP " + r.status + " no MCP (" + metodo + ")");
    const bruto = await r.text();
    const linha = bruto.split("\n").find((l) => l.startsWith("data:")) || bruto;
    return JSON.parse(linha.replace(/^data:\s*/, ""));
  }
  await rpc("initialize", { protocolVersion: "2024-11-05", capabilities: {},
    clientInfo: { name: "kaname-code", version: "1.0.0" } }, 1);
  const lista = await rpc("tools/list", {}, 2);
  const tools = (lista.result && lista.result.tools) || [];
  return tools.map((t) => t.name);
}

/* ---------- OpenRouter ---------- */
function cabecalhos() {
  const h = { "Content-Type": "application/json",
    "HTTP-Referer": location.origin === "null" ? "https://kaname-code.local" : location.origin,
    "X-Title": "Kaname Code" };
  if (estado.token) h["Authorization"] = "Bearer " + estado.token;
  return h;
}
async function buscarCatalogo() {
  status("buscando catálogo de modelos…");
  const r = await fetch(API + "/models", { headers: cabecalhos() });
  if (!r.ok) throw new Error("catálogo respondeu HTTP " + r.status);
  const dados = await r.json();
  catalogo = dados.data || [];
  renderizarModelos();
  status(catalogo.length + " modelos no catálogo · escolha o seu");
}
function preco(v) {
  const n = Number(v);
  if (!isFinite(n)) return "?";
  return "$" + (n * 1e6).toFixed(2) + "/1M";
}
function renderizarModelos() {
  const termo = $("#buscaModelo").value.trim().toLowerCase();
  const caixa = $("#listaModelos");
  caixa.innerHTML = "";
  const filtrados = catalogo.filter((m) =>
    !termo || (m.id + " " + (m.name || "")).toLowerCase().includes(termo)).slice(0, 80);
  if (!catalogo.length) {
    caixa.innerHTML = '<p class="nota">Toque em “Atualizar” para buscar o catálogo.</p>';
  } else if (!filtrados.length) {
    caixa.innerHTML = '<p class="nota">Nenhum modelo com esse nome.</p>';
  }
  for (const m of filtrados) {
    const div = document.createElement("div");
    div.className = "modelo" + (m.id === estado.modelo ? " atual" : "");
    const nome = document.createElement("div");
    nome.className = "nome";
    nome.textContent = (m.name || m.id) + " — " + m.id;
    const meta = document.createElement("div");
    meta.className = "meta";
    const p = m.pricing || {};
    meta.textContent = "contexto: " + (m.context_length || "?") +
      " tokens · entrada " + preco(p.prompt) + " · saída " + preco(p.completion);
    const acoes = document.createElement("div");
    acoes.className = "acoes";
    const bUsar = document.createElement("button");
    bUsar.type = "button";
    bUsar.textContent = m.id === estado.modelo ? "modelo atual ✓" : "usar este";
    bUsar.onclick = () => { estado.modelo = m.id; salvar(); atualizarPilulas(); renderizarModelos();
      status("modelo: " + m.id); };
    const bFb = document.createElement("button");
    bFb.type = "button";
    bFb.textContent = estado.fallback.includes(m.id) ? "no fallback ✓" : "+ fallback";
    bFb.onclick = () => {
      if (!estado.fallback.includes(m.id)) estado.fallback.push(m.id);
      salvar(); renderizarModelos(); renderizarFallback();
    };
    acoes.append(bUsar, bFb);
    div.append(nome, meta, acoes);
    caixa.appendChild(div);
  }
  renderizarFallback();
}
function renderizarFallback() {
  const ol = $("#listaFallback");
  ol.innerHTML = "";
  if (!estado.fallback.length) {
    ol.innerHTML = '<li class="nota">nenhum — só o modelo principal é usado</li>';
    return;
  }
  estado.fallback.forEach((id, i) => {
    const li = document.createElement("li");
    li.textContent = id + " ";
    const b = document.createElement("button");
    b.type = "button"; b.textContent = "remover"; b.setAttribute("aria-label", "Remover " + id + " do fallback");
    b.onclick = () => { estado.fallback.splice(i, 1); salvar(); renderizarModelos(); };
    li.appendChild(b);
    ol.appendChild(li);
  });
}
function ehEsgotamento(statusHttp, corpoTexto) {
  if ([429, 402, 404, 503].includes(statusHttp)) return true;
  return /context|too long|maximum.*token|rate.?limit|quota|overloaded/i.test(corpoTexto || "");
}
async function chamarModelo(modelo, mensagens, aoReceber) {
  const r = await fetch(API + "/chat/completions", {
    method: "POST", headers: cabecalhos(),
    body: JSON.stringify({ model: modelo, messages: mensagens, stream: true })
  });
  if (!r.ok) {
    const corpo = await r.text().catch(() => "");
    const erro = new Error("HTTP " + r.status + (corpo ? ": " + corpo.slice(0, 300) : ""));
    erro.statusHttp = r.status; erro.corpo = corpo;
    throw erro;
  }
  const leitor = r.body.getReader();
  const decod = new TextDecoder();
  let resto = "", completo = "";
  for (;;) {
    const { done, value } = await leitor.read();
    if (done) break;
    resto += decod.decode(value, { stream: true });
    const linhas = resto.split("\n");
    resto = linhas.pop();
    for (const linha of linhas) {
      const l = linha.trim();
      if (!l.startsWith("data:")) continue;
      const dados = l.slice(5).trim();
      if (dados === "[DONE]") continue;
      try {
        const json = JSON.parse(dados);
        const delta = json.choices && json.choices[0] &&
          json.choices[0].delta && json.choices[0].delta.content;
        if (delta) { completo += delta; aoReceber(completo); }
      } catch (e) { /* linha parcial de SSE: ignora */ }
    }
  }
  if (!completo) throw new Error("o modelo respondeu vazio");
  return completo;
}
async function enviarParaModelo(extras) {
  const cadeia = [estado.modelo, ...estado.fallback.filter((m) => m !== estado.modelo)];
  const corpo = adicionarMensagem("assistente", "");
  corpo.innerHTML = '<span class="cursor" aria-label="gerando resposta"></span>';
  let ultimoErro = null;
  for (let i = 0; i < cadeia.length; i++) {
    const modelo = cadeia[i];
    try {
      status("gerando com " + modelo + "…");
      const mensagens = [{ role: "system", content: promptSistema(extras) },
        ...estado.mensagens.slice(-40)];
      const resposta = await chamarModelo(modelo, mensagens, (parcial) => {
        corpo.innerHTML = markdown(parcial);
        const caixa = $("#mensagens"); caixa.scrollTop = caixa.scrollHeight;
      });
      corpo.innerHTML = markdown(resposta);
      estado.mensagens.push({ role: "assistant", content: resposta });
      atualizarContextMd(); salvar();
      status("pronto · " + modelo);
      return;
    } catch (e) {
      ultimoErro = e;
      const podeTrocar = i < cadeia.length - 1 && ehEsgotamento(e.statusHttp, e.corpo || e.message);
      if (podeTrocar) {
        adicionarMensagem("sistema",
          modelo + " esgotou (" + e.message.slice(0, 160) + "). Continuando de onde parou com " +
          cadeia[i + 1] + ", usando o contexto da conversa.");
        continue;
      }
      break;
    }
  }
  corpo.parentElement.remove();
  adicionarMensagem("erro",
    "Não consegui responder: " + (ultimoErro ? ultimoErro.message : "erro desconhecido") +
    "\nConfira o token e o modelo em ⚙. Se foi limite/crédito, escolha outro modelo ou adicione um fallback seu.");
  status("erro — veja a mensagem acima");
}

/* ---------- comandos ---------- */
function comando(texto) {
  const [cmd, ...resto] = texto.trim().split(/\s+/);
  const arg = resto.join(" ");
  switch (cmd) {
    case "/ajuda":
      adicionarMensagem("sistema",
        "Comandos:\n/ajuda — esta lista\n/modelos — abrir escolha de modelo e fallback\n" +
        "/fallback — ver a cadeia de fallback escolhida\n/token — configurar o token do OpenRouter\n" +
        "/contexto — ver/baixar o context.md da sessão\n/compactar — resumir a conversa no context.md e enxugar o histórico\n" +
        "/limpar — apagar a conversa deste aparelho\n\n" +
        "Menções: @plugin, &skill, #connector (cadastre em ⚙ → Extensões).\n" +
        "Botão + anexa imagem (modelo de visão) ou arquivo de texto.\n" +
        "Modos: padrão, Roblox/Luau, Web Fullstack, Revisor, Professor (⚙ → Token).");
      return true;
    case "/modelos": abrirPainel("modelo"); if (!catalogo.length) buscarCatalogo().catch(erroStatus); return true;
    case "/token": abrirPainel("token"); return true;
    case "/contexto": atualizarContextMd(); abrirPainel("contexto"); return true;
    case "/fallback":
      adicionarMensagem("sistema",
        "Modelo principal: " + (estado.modelo || "(nenhum)") +
        "\nFallback (só os que você escolheu): " +
        (estado.fallback.join(" → ") || "(nenhum)") +
        "\nA troca só acontece quando o atual esgota (429/402/contexto/404/503).");
      return true;
    case "/limpar": limparConversa(); return true;
    case "/compactar": {
      atualizarContextMd();
      const resumo = estado.contextMd;
      estado.mensagens = [{ role: "assistant",
        content: "Conversa compactada. Resumo guardado no context.md da sessão:\n\n" + resumo.slice(0, 3000) }];
      salvar(); renderizarHistorico();
      status("conversa compactada no context.md");
      return true;
    }
    default:
      if (cmd.startsWith("/")) {
        adicionarMensagem("sistema", "Comando desconhecido: " + cmd + " — digite /ajuda.");
        return true;
      }
      return false;
  }
}
function limparConversa() {
  estado.mensagens = []; estado.contextMd = "";
  salvar(); renderizarHistorico(); atualizarContextMd();
  status("conversa apagada deste aparelho");
}
function erroStatus(e) { status("erro: " + e.message); }

/* ---------- anexos ---------- */
function renderizarAnexos() {
  const caixa = $("#anexos");
  caixa.innerHTML = "";
  anexosPendentes.forEach((a, i) => {
    const chip = document.createElement("span");
    chip.className = "chip";
    if (a.tipo === "imagem") {
      const img = document.createElement("img"); img.src = a.dados; img.alt = "";
      chip.appendChild(img);
    }
    chip.appendChild(document.createTextNode(a.nome));
    const b = document.createElement("button");
    b.type = "button"; b.textContent = "✕";
    b.setAttribute("aria-label", "Remover anexo " + a.nome);
    b.onclick = () => { anexosPendentes.splice(i, 1); renderizarAnexos(); };
    chip.appendChild(b);
    caixa.appendChild(chip);
  });
}
function lerArquivo(arquivo) {
  return new Promise((resolve, reject) => {
    const leitor = new FileReader();
    leitor.onerror = () => reject(new Error("não consegui ler " + arquivo.name));
    if (arquivo.type.startsWith("image/")) {
      leitor.onload = () => resolve({ tipo: "imagem", nome: arquivo.name, dados: leitor.result });
      leitor.readAsDataURL(arquivo);
    } else {
      leitor.onload = () => resolve({ tipo: "texto", nome: arquivo.name,
        dados: String(leitor.result).slice(0, 200000) });
      leitor.readAsText(arquivo);
    }
  });
}

/* ---------- painel / configurações ---------- */
function abrirPainel(aba) {
  const painel = $("#painel");
  document.querySelectorAll(".aba").forEach((b) =>
    b.classList.toggle("ativa", b.dataset.aba === aba));
  document.querySelectorAll("[data-secao]").forEach((s) =>
    s.classList.toggle("ativa", s.dataset.secao === aba));
  $("#token").value = estado.token;
  $("#modo").value = estado.modo;
  atualizarContextMd();
  renderizarModelos(); renderizarExtensoes();
  if (!painel.open) { if (painel.showModal) painel.showModal(); else painel.setAttribute("open",""); }
}
function fecharPainel() { const p = $("#painel"); if (p.close) p.close(); else p.removeAttribute("open"); }
function renderizarExtensoes() {
  const ul = $("#listaExtensoes");
  ul.innerHTML = "";
  if (!estado.extensoes.length) {
    ul.innerHTML = '<li class="nota">nenhuma extensão ainda</li>';
    return;
  }
  const simbolo = { plugin: "@", skill: "&", connector: "#" };
  estado.extensoes.forEach((e, i) => {
    const li = document.createElement("li");
    li.textContent = simbolo[e.tipo] + e.nome + " (" + e.tipo + ")" +
      (e.tipo === "connector" && e.ferramentas ? " — ferramentas: " + e.ferramentas.join(", ") : "") + " ";
    const b = document.createElement("button");
    b.type = "button"; b.textContent = "remover";
    b.setAttribute("aria-label", "Remover extensão " + e.nome);
    b.onclick = () => { estado.extensoes.splice(i, 1); salvar(); renderizarExtensoes(); };
    li.appendChild(b);
    ul.appendChild(li);
  });
}
async function salvarExtensao() {
  const tipo = $("#extTipo").value;
  const nome = $("#extNome").value.trim().replace(/\s+/g, "-");
  const url = $("#extUrl").value.trim();
  const textoColado = $("#extTexto").value.trim();
  const nota = $("#extStatus");
  if (!nome) { nota.textContent = "Dê um nome para a extensão."; return; }
  const ext = { tipo: tipo, nome: nome, url: url, texto: textoColado,
    token: tipo === "connector" ? $("#extToken").value.trim() : "" };
  try {
    if (tipo === "connector") {
      if (!url) { nota.textContent = "Connector MCP precisa da URL do servidor."; return; }
      nota.textContent = "testando connector MCP (initialize + tools/list)…";
      ext.ferramentas = await testarConnector(ext);
      nota.textContent = "Connector #" + nome + " respondeu. Ferramentas: " +
        (ext.ferramentas.join(", ") || "(nenhuma)");
    } else if (!textoColado && url) {
      nota.textContent = "baixando da URL…";
      ext.texto = await resolverUrlExtensao(url, tipo);
      nota.textContent = "Baixei " + ext.texto.length + " caracteres para " +
        (tipo === "plugin" ? "@" : "&") + nome + ".";
    } else if (!textoColado) {
      nota.textContent = "Cole o texto ou informe uma URL."; return;
    } else {
      nota.textContent = "Extensão salva neste aparelho.";
    }
  } catch (e) {
    nota.textContent = "Não consegui: " + e.message +
      ". Pode ser CORS/bloqueio do servidor — nesse caso cole o texto manualmente" +
      (tipo === "connector" ? " ou confira URL/token do MCP." : ".");
    if (tipo === "connector") return;
    if (!ext.texto) return;
  }
  estado.extensoes = estado.extensoes.filter((x) => !(x.tipo === tipo && x.nome === nome));
  estado.extensoes.push(ext);
  salvar(); renderizarExtensoes();
}

/* ---------- sugestões (comandos e menções) ---------- */
function atualizarSugestoes() {
  const entrada = $("#entrada");
  const antes = entrada.value.slice(0, entrada.selectionStart);
  const m = antes.match(/(^|\s)([/@&#])([\p{L}\p{N}_-]*)$/u);
  const caixa = $("#sugestoes");
  if (!m) { caixa.hidden = true; return; }
  const simbolo = m[2], parcial = m[3].toLowerCase();
  let opcoes = [];
  if (simbolo === "/") {
    opcoes = ["/ajuda", "/modelos", "/fallback", "/token", "/contexto", "/compactar", "/limpar"]
      .filter((c) => c.slice(1).startsWith(parcial));
  } else {
    const tipo = simbolo === "@" ? "plugin" : simbolo === "&" ? "skill" : "connector";
    opcoes = estado.extensoes.filter((e) => e.tipo === tipo && e.nome.toLowerCase().startsWith(parcial))
      .map((e) => simbolo + e.nome);
    if (!opcoes.length) opcoes = ["(nenhuma extensão " + simbolo + " ainda — cadastre em ⚙ → Extensões)"];
  }
  caixa.innerHTML = "";
  opcoes.slice(0, 8).forEach((op) => {
    const b = document.createElement("button");
    b.type = "button"; b.setAttribute("role", "option"); b.textContent = op;
    b.onclick = () => {
      if (op.startsWith("(")) { abrirPainel("extensoes"); caixa.hidden = true; return; }
      const pos = entrada.selectionStart;
      entrada.value = antes.replace(/([/@&#])([\p{L}\p{N}_-]*)$/u, op + " ") +
        entrada.value.slice(pos);
      caixa.hidden = true;
      entrada.focus();
    };
    caixa.appendChild(b);
  });
  caixa.hidden = !opcoes.length;
}

/* ---------- envio ---------- */
async function enviar(evento) {
  evento.preventDefault();
  if (enviando) return;
  const entrada = $("#entrada");
  const texto = entrada.value.trim();
  if (!texto && !anexosPendentes.length) return;
  $("#sugestoes").hidden = true;
  if (texto.startsWith("/") && !anexosPendentes.length) {
    entrada.value = ""; ajustarAltura();
    adicionarMensagem("usuario", texto);
    comando(texto);
    return;
  }
  if (!estado.token) {
    adicionarMensagem("sistema", "Falta seu token do OpenRouter: toque em ⚙ → Token, cole e salve. Ele fica só neste aparelho.");
    abrirPainel("token"); return;
  }
  if (!estado.modelo) {
    adicionarMensagem("sistema", "Escolha um modelo primeiro em ⚙ → Modelo (nenhum modelo é escolhido por você automaticamente).");
    abrirPainel("modelo");
    if (!catalogo.length) buscarCatalogo().catch(erroStatus);
    return;
  }
  const imagens = anexosPendentes.filter((a) => a.tipo === "imagem");
  const textos = anexosPendentes.filter((a) => a.tipo === "texto");
  let textoFinal = texto || "Analise o anexo, por favor.";
  for (const t of textos) {
    textoFinal += "\n\n--- arquivo anexado: " + t.nome + " ---\n" + t.dados;
  }
  const conteudo = imagens.length
    ? [{ type: "text", text: textoFinal },
       ...imagens.map((i) => ({ type: "image_url", image_url: { url: i.dados } }))]
    : textoFinal;
  estado.mensagens.push({ role: "user", content: conteudo });
  adicionarMensagem("usuario", textoFinal.slice(0, 4000), imagens.map((i) => i.dados));
  entrada.value = ""; ajustarAltura();
  anexosPendentes = []; renderizarAnexos();
  atualizarContextMd(); salvar();
  enviando = true; $("#btnEnviar").disabled = true;
  try {
    await enviarParaModelo(textoDasExtensoes(extensaoPorMencao(texto)));
  } finally {
    enviando = false; $("#btnEnviar").disabled = false;
    $("#entrada").focus();
  }
}
function ajustarAltura() {
  const e = $("#entrada");
  e.style.height = "auto";
  e.style.height = Math.min(e.scrollHeight, 180) + "px";
}
function atualizarPilulas() {
  $("#pilulaModelo").textContent = estado.modelo || "escolher modelo";
  const nomes = { padrao: "padrão", roblox: "Roblox/Luau", web: "Web Fullstack",
    revisor: "Revisor", professor: "Professor" };
  $("#pilulaModo").textContent = nomes[estado.modo];
}

/* ---------- ligações ---------- */
document.addEventListener("DOMContentLoaded", () => {
  renderizarHistorico();
  atualizarPilulas();
  atualizarContextMd();
  if (estado.token && estado.modelo) status("pronto · " + estado.modelo);
  else if (!estado.token) status("configure seu token do OpenRouter em ⚙");
  else status("escolha um modelo em ⚙ → Modelo");

  $("#compositor").addEventListener("submit", enviar);
  $("#entrada").addEventListener("input", () => { ajustarAltura(); atualizarSugestoes(); });
  $("#entrada").addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); enviar(e); }
  });
  $("#btnAnexar").onclick = () => $("#arquivo").click();
  $("#arquivo").addEventListener("change", async (e) => {
    for (const f of e.target.files) {
      try { anexosPendentes.push(await lerArquivo(f)); }
      catch (err) { status(err.message); }
    }
    e.target.value = "";
    renderizarAnexos();
    if (anexosPendentes.some((a) => a.tipo === "imagem")) {
      status("imagem anexada — use um modelo com visão para ela ser analisada");
    }
  });
  $("#btnConfig").onclick = () => abrirPainel("modelo");
  $("#pilulaModelo").onclick = () => { abrirPainel("modelo");
    if (!catalogo.length) buscarCatalogo().catch(erroStatus); };
  $("#pilulaModo").onclick = () => abrirPainel("token");
  $("#btnFecharPainel").onclick = () => fecharPainel();
  document.querySelectorAll(".aba").forEach((b) =>
    b.onclick = () => abrirPainel(b.dataset.aba));
  $("#btnCatalogo").onclick = () => buscarCatalogo().catch(erroStatus);
  $("#buscaModelo").addEventListener("input", renderizarModelos);
  $("#btnSalvarToken").onclick = () => {
    estado.token = $("#token").value.trim(); salvar();
    status(estado.token ? "token salvo neste aparelho" : "token vazio");
  };
  $("#btnApagarToken").onclick = () => {
    estado.token = ""; $("#token").value = ""; salvar(); status("token apagado deste aparelho");
  };
  $("#modo").addEventListener("change", (e) => {
    estado.modo = e.target.value; salvar(); atualizarPilulas();
    status("modo: " + e.target.selectedOptions[0].textContent);
  });
  $("#btnSalvarExt").onclick = () => salvarExtensao().catch(erroStatus);
  $("#btnLimpar").onclick = () => { limparConversa(); fecharPainel(); };
  $("#btnBaixarContexto").onclick = () => {
    atualizarContextMd();
    const blob = new Blob([estado.contextMd], { type: "text/markdown" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob); a.download = "context.md";
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  };
  $("#mensagens").addEventListener("click", (e) => {
    const botao = e.target.closest(".copiar");
    if (!botao) return;
    const codigo = botao.closest(".codigo").querySelector("code").textContent;
    const feito = () => { botao.textContent = "copiado ✓";
      setTimeout(() => { botao.textContent = "copiar"; }, 1600); };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(codigo).then(feito).catch(() => status("não consegui copiar"));
    } else {
      const ta = document.createElement("textarea");
      ta.value = codigo; document.body.appendChild(ta); ta.select();
      try { document.execCommand("copy"); feito(); } catch (err) { status("não consegui copiar"); }
      ta.remove();
    }
  });
});
