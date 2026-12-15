/* Kaname Code — núcleo da versão web (navegador/WebView, file://).
   Script clássico, sem módulos ES, sem CDN e sem dependências.
   Expõe window.KC.core. Mensagens ao usuário em português brasileiro.
   Regra fixa: nenhum modelo Kaname/Muse é selecionável; o fallback é só
   OpenRouter, escolhido pelo usuário, e a troca só acontece quando esgota. */
(function () {
  'use strict';

  var root = typeof window !== 'undefined' ? window : globalThis;
  root.KC = root.KC || {};

  var STORAGE_KEY = 'kaname-code-web-v2';
  var MODELS_CACHE_KEY = 'kaname-code-web-v2:models';
  var MODELS_CACHE_MS = 6 * 60 * 60 * 1000; // 6 horas
  var DEFAULT_MODEL = 'anthropic/claude-sonnet-4.5';
  var DEFAULT_VISION_MODEL = 'google/gemini-2.5-flash';
  var DEFAULT_IMAGE_MODEL = 'google/gemini-2.5-flash-image';
  var OPENROUTER_BASE = 'https://openrouter.ai/api/v1';
  // Chaves de versões antigas da web (a atual, antes desta, era "kanameCode.v1").
  var LEGACY_KEYS = [
    'kaname-code-web-v1', 'kanameCode.v1', 'kaname-code-web',
    'kanameCode', 'kaname-code', 'kaname_code_web'
  ];

  /* ---------------- utilidades pequenas ---------------- */

  var uidCounter = 0;
  function uid() {
    uidCounter += 1;
    var aleatorio = '';
    try {
      if (root.crypto && root.crypto.getRandomValues) {
        var bytes = new Uint8Array(6);
        root.crypto.getRandomValues(bytes);
        aleatorio = Array.prototype.map.call(bytes, function (b) {
          return ('0' + b.toString(16)).slice(-2);
        }).join('');
      }
    } catch (e) { aleatorio = ''; }
    if (!aleatorio) aleatorio = Math.random().toString(36).slice(2, 10);
    return 'kc-' + Date.now().toString(36) + '-' + uidCounter.toString(36) + '-' + aleatorio;
  }

  function texto(v) { return v == null ? '' : String(v); }
  function numero(v, padrao) {
    var n = Number(v);
    return isFinite(n) ? n : (padrao || 0);
  }
  function storage() {
    try { return root.localStorage || null; } catch (e) { return null; }
  }

  // Igual ao CLI (src/config.js sanitizeApiKey): remove bracketed paste/ANSI,
  // caracteres de controle, aspas nas pontas e espaços; extrai sk-or-... se houver.
  function sanitizeKey(raw) {
    if (!raw) return '';
    var s = String(raw)
      .replace(/\u001b\[[0-9;~]*[A-Za-z~]/g, '')
      .replace(/[\u0000-\u001f\u007f]/g, '')
      .trim();
    s = s.replace(/^['"]|['"]$/g, '').trim();
    var m = s.match(/sk-or-[A-Za-z0-9_-]+/);
    if (m) return m[0];
    return s.replace(/\s+/g, '');
  }

  function maskKey(key) {
    if (!key) return '(não configurada)';
    var s = String(key);
    if (s.length <= 8) return '••••';
    var prefixo = s.indexOf('sk-or-') === 0 ? 'sk-or-...' : s.slice(0, 3) + '...';
    return prefixo + s.slice(-4);
  }

  // Modelo proibido aqui: qualquer id que comece com muse/kaname.
  function modeloProibido(id) {
    return /^(muse|kaname)([\/_-]|$)/i.test(texto(id).trim());
  }
  function modeloValido(id, padrao) {
    var m = texto(id).trim();
    if (!m || modeloProibido(m)) return padrao || DEFAULT_MODEL;
    return m;
  }
  function filtrarFallback(lista, principal) {
    var vistos = {};
    var saida = [];
    (Array.isArray(lista) ? lista : []).forEach(function (item) {
      var m = texto(item && item.id ? item.id : item).trim();
      if (!m || modeloProibido(m) || vistos[m] || m === principal) return;
      vistos[m] = true;
      saida.push(m);
    });
    return saida;
  }

  /* ---------------- estado persistente ---------------- */

  function settingsPadrao() {
    return {
      apiKey: '',
      model: DEFAULT_MODEL,
      fallback: [],
      mode: 'padrao',
      systemExtra: '',
      visionModel: DEFAULT_VISION_MODEL,
      imageModel: DEFAULT_IMAGE_MODEL,
      githubToken: '',
      githubUser: ''
    };
  }

  function novoEstado() {
    return { settings: settingsPadrao(), sessions: [], activeId: null, extensions: [] };
  }

  function normalizarMensagem(m) {
    if (!m || typeof m !== 'object') return null;
    var role = ['user', 'assistant', 'system', 'tool'].indexOf(m.role) >= 0 ? m.role : 'user';
    var msg = {
      role: role,
      content: m.content == null ? '' : m.content,
      ts: numero(m.ts, Date.now())
    };
    if (m.modelo) msg.modelo = texto(m.modelo);
    if (m.model && !msg.modelo) msg.modelo = texto(m.model);
    if (Array.isArray(m.anexos)) msg.anexos = m.anexos;
    if (m.toolInfo) msg.toolInfo = m.toolInfo;
    if (m.tool_calls) msg.tool_calls = m.tool_calls;
    if (m.tool_call_id) msg.tool_call_id = m.tool_call_id;
    if (m.name) msg.name = m.name;
    return msg;
  }

  function normalizarSessao(s) {
    if (!s || typeof s !== 'object') return null;
    var agora = Date.now();
    var uso = (s.uso && typeof s.uso === 'object') ? s.uso : {};
    var sessao = {
      id: texto(s.id) || uid(),
      titulo: texto(s.titulo || s.title) || 'Nova conversa',
      criadaEm: numero(s.criadaEm || s.createdAt, agora),
      atualizadaEm: numero(s.atualizadaEm || s.updatedAt, agora),
      mensagens: (Array.isArray(s.mensagens) ? s.mensagens : (Array.isArray(s.messages) ? s.messages : []))
        .map(normalizarMensagem).filter(Boolean),
      repo: texto(s.repo),
      branch: texto(s.branch),
      contexto: texto(s.contexto || s.contextMd),
      uso: {
        promptTokens: numero(uso.promptTokens),
        completionTokens: numero(uso.completionTokens),
        custo: numero(uso.custo)
      }
    };
    if (s.rascunhoParcial) sessao.rascunhoParcial = texto(s.rascunhoParcial);
    return sessao;
  }

  // Garante a estrutura, sem apagar campos extras que a interface possa guardar.
  function normalizarEstado(bruto) {
    var estado = (bruto && typeof bruto === 'object') ? bruto : novoEstado();
    var s = (estado.settings && typeof estado.settings === 'object') ? estado.settings : {};
    var settings = settingsPadrao();
    Object.keys(s).forEach(function (k) { settings[k] = s[k]; });
    settings.apiKey = sanitizeKey(settings.apiKey || settings.token || settings.openrouterApiKey || '');
    delete settings.token;
    delete settings.openrouterApiKey;
    settings.model = modeloValido(settings.model || settings.modelo, DEFAULT_MODEL);
    delete settings.modelo;
    settings.fallback = filtrarFallback(settings.fallback, settings.model);
    settings.mode = MODES[settings.mode] ? settings.mode : normalizarModo(settings.mode || settings.modo);
    delete settings.modo;
    settings.systemExtra = texto(settings.systemExtra);
    settings.visionModel = modeloValido(settings.visionModel, DEFAULT_VISION_MODEL);
    settings.imageModel = modeloValido(settings.imageModel, DEFAULT_IMAGE_MODEL);
    settings.githubToken = texto(settings.githubToken).trim();
    settings.githubUser = texto(settings.githubUser).trim();
    estado.settings = settings;
    estado.sessions = (Array.isArray(estado.sessions) ? estado.sessions : [])
      .map(normalizarSessao).filter(Boolean);
    estado.extensions = Array.isArray(estado.extensions) ? estado.extensions
      : (Array.isArray(estado.extensoes) ? estado.extensoes : []);
    delete estado.extensoes;
    if (!estado.sessions.some(function (x) { return x.id === estado.activeId; })) {
      estado.activeId = estado.sessions.length ? estado.sessions[0].id : null;
    }
    return estado;
  }

  function novaSessao(state, titulo) {
    var estado = normalizarEstado(state);
    var agora = Date.now();
    var sessao = {
      id: uid(),
      titulo: texto(titulo).trim() || 'Nova conversa',
      criadaEm: agora,
      atualizadaEm: agora,
      mensagens: [],
      repo: '',
      branch: '',
      contexto: '',
      uso: { promptTokens: 0, completionTokens: 0, custo: 0 }
    };
    estado.sessions.unshift(sessao); // mais recente primeiro
    estado.activeId = sessao.id;
    return sessao;
  }

  function sessaoAtiva(state) {
    if (!state || !Array.isArray(state.sessions) || !state.sessions.length) return null;
    for (var i = 0; i < state.sessions.length; i++) {
      if (state.sessions[i].id === state.activeId) return state.sessions[i];
    }
    state.activeId = state.sessions[0].id;
    return state.sessions[0];
  }

  function apagarSessao(state, id) {
    if (!state || !Array.isArray(state.sessions)) return false;
    var antes = state.sessions.length;
    state.sessions = state.sessions.filter(function (s) { return s.id !== id; });
    if (state.sessions.length === antes) return false;
    if (state.activeId === id) {
      state.activeId = state.sessions.length ? state.sessions[0].id : null;
    }
    return true;
  }

  /* Migração de versões antigas. Formato antigo conhecido (web/app.js):
     "kanameCode.v1" -> {token, modelo, fallback, modo, mensagens, extensoes, contextMd}
     Também aceita "kaname-code-web-v1" e variações óbvias, sem perder a chave. */
  function textoDeConteudoAntigo(content, anexos) {
    if (typeof content === 'string') return content;
    if (!Array.isArray(content)) return texto(content);
    var partes = [];
    content.forEach(function (p) {
      if (!p) return;
      if (p.type === 'text') partes.push(texto(p.text));
      else if (p.type === 'image_url' && p.image_url && p.image_url.url) {
        anexos.push({ nome: 'imagem anexada', tipo: 'imagem', dataUrl: p.image_url.url });
      }
    });
    return partes.join('\n');
  }

  function migrarAntigo(bruto) {
    if (!bruto || typeof bruto !== 'object') return null;
    var cfg = (bruto.settings && typeof bruto.settings === 'object') ? bruto.settings : bruto;
    var estado = novoEstado();
    estado.settings.apiKey = sanitizeKey(
      cfg.apiKey || cfg.token || cfg.openrouterApiKey || cfg.openRouterKey || bruto.token || '');
    estado.settings.model = modeloValido(cfg.model || cfg.modelo || bruto.modelo, DEFAULT_MODEL);
    estado.settings.fallback = filtrarFallback(cfg.fallback || bruto.fallback, estado.settings.model);
    estado.settings.mode = normalizarModo(cfg.mode || cfg.modo || bruto.modo);
    estado.settings.systemExtra = texto(cfg.systemExtra || bruto.systemExtra);
    estado.settings.visionModel = modeloValido(cfg.visionModel || cfg.modeloVisao, DEFAULT_VISION_MODEL);
    estado.settings.imageModel = modeloValido(cfg.imageModel || cfg.modeloImagem, DEFAULT_IMAGE_MODEL);
    estado.settings.githubToken = texto(cfg.githubToken || bruto.githubToken).trim();
    estado.settings.githubUser = texto(cfg.githubUser || bruto.githubUser).trim();
    estado.extensions = Array.isArray(bruto.extensions) ? bruto.extensions
      : (Array.isArray(bruto.extensoes) ? bruto.extensoes : []);

    if (Array.isArray(bruto.sessions) && bruto.sessions.length) {
      estado.sessions = bruto.sessions.map(normalizarSessao).filter(Boolean);
      estado.activeId = bruto.activeId || (estado.sessions[0] && estado.sessions[0].id) || null;
      return normalizarEstado(estado);
    }

    var mensagensBrutas = bruto.mensagens || bruto.messages || bruto.conversa || [];
    var contexto = texto(bruto.contextMd || bruto.contexto || bruto.context);
    var repo = texto(bruto.repo || cfg.repo);
    var branch = texto(bruto.branch || cfg.branch);
    if ((Array.isArray(mensagensBrutas) && mensagensBrutas.length) || contexto || repo) {
      var mensagens = (Array.isArray(mensagensBrutas) ? mensagensBrutas : []).map(function (m) {
        if (!m || typeof m !== 'object') return null;
        var anexos = Array.isArray(m.anexos) ? m.anexos.slice() : [];
        var msg = normalizarMensagem({
          role: m.role, content: textoDeConteudoAntigo(m.content, anexos),
          ts: m.ts, modelo: m.modelo || m.model, anexos: anexos, toolInfo: m.toolInfo
        });
        if (msg && !msg.anexos.length) delete msg.anexos;
        return msg;
      }).filter(Boolean);
      var primeira = mensagens.filter(function (m) { return m.role === 'user'; })[0];
      var titulo = primeira && typeof primeira.content === 'string' && primeira.content.trim()
        ? primeira.content.trim().replace(/\s+/g, ' ').slice(0, 48)
        : 'Conversa migrada';
      var sessao = novaSessao(estado, titulo);
      sessao.mensagens = mensagens;
      sessao.contexto = contexto;
      sessao.repo = repo;
      sessao.branch = branch;
    }
    return normalizarEstado(estado);
  }

  function lerJson(chave) {
    var ls = storage();
    if (!ls) return null;
    try {
      var bruto = ls.getItem(chave);
      return bruto ? JSON.parse(bruto) : null;
    } catch (e) { return null; }
  }

  function load() {
    var atual = lerJson(STORAGE_KEY);
    if (atual) return normalizarEstado(atual);

    // Procura o formato antigo nas chaves conhecidas e, por segurança,
    // em qualquer outra chave com "kaname" no nome que pareça deste app.
    var candidatas = LEGACY_KEYS.slice();
    var ls = storage();
    if (ls) {
      try {
        for (var i = 0; i < ls.length; i++) {
          var chave = ls.key(i);
          if (chave && /kaname/i.test(chave) && chave !== STORAGE_KEY &&
              chave !== MODELS_CACHE_KEY && candidatas.indexOf(chave) < 0) {
            candidatas.push(chave);
          }
        }
      } catch (e) { /* localStorage indisponível: segue com estado novo */ }
    }
    for (var j = 0; j < candidatas.length; j++) {
      var antigo = lerJson(candidatas[j]);
      var pareceNosso = antigo && typeof antigo === 'object' && (
        'token' in antigo || 'apiKey' in antigo || 'modelo' in antigo || 'model' in antigo ||
        'mensagens' in antigo || 'messages' in antigo || 'settings' in antigo || 'sessions' in antigo);
      if (!pareceNosso) continue;
      var migrado = migrarAntigo(antigo);
      if (migrado) {
        save(migrado); // grava já no formato novo; a chave antiga fica intacta
        return migrado;
      }
    }
    return novoEstado();
  }

  function save(state) {
    var ls = storage();
    if (!ls || !state) return false;
    normalizarEstado(state);
    try {
      ls.setItem(STORAGE_KEY, JSON.stringify(state));
      return true;
    } catch (e) {
      // Quota estourada (anexos em dataUrl pesam muito): tenta uma cópia
      // enxuta, sem os dataUrl, para não perder conversa/configuração.
      try {
        var enxuto = JSON.parse(JSON.stringify(state));
        var removeu = false;
        (enxuto.sessions || []).forEach(function (s) {
          (s.mensagens || []).forEach(function (m) {
            (m.anexos || []).forEach(function (a) {
              if (a && a.dataUrl) { delete a.dataUrl; a.removidoPorQuota = true; removeu = true; }
            });
          });
        });
        if (!removeu) throw e;
        ls.setItem(STORAGE_KEY, JSON.stringify(enxuto));
        if (root.console) console.warn('Kaname Code: armazenamento cheio; salvei sem os dados dos anexos.');
        return true;
      } catch (e2) {
        if (root.console) console.warn('Kaname Code: não consegui salvar neste aparelho (' + (e2 && e2.message) + ').');
        return false;
      }
    }
  }

  /* ---------------- modos e system prompt ---------------- */

  var MODES = {
    padrao: {
      nome: 'Padrão',
      extra: 'Modo padrão: programadora parceira, direta e prática. Entenda o pedido, entregue a solução funcionando e explique só o essencial (o que fez, como testar, limites reais).'
    },
    roblox: {
      nome: 'Roblox/Luau',
      extra: 'Modo Roblox/Luau: foque em Luau e Roblox Studio. Diga onde cada script vai (ServerScriptService, StarterPlayerScripts, ReplicatedStorage, StarterGui...) e o caminho no Explorer. Segurança cliente/servidor: nunca confie no cliente; valide tudo no servidor, RemoteEvents/RemoteFunctions com checagem de tipo, distância e cooldown. Cuide de performance (evite loops pesados, conexões vazadas e Instance.new em excesso) e de boas práticas de Rojo quando fizer sentido.'
    },
    web: {
      nome: 'Web Fullstack',
      extra: 'Modo Web Fullstack: frontend + backend + banco quando o pedido pedir. Mobile-first e responsivo, acessibilidade, segurança (autenticação, validação no servidor, CORS, segredos só em variável de ambiente), deploy e testes. Prefira o simples que resolve, sem dependência desnecessária.'
    },
    revisor: {
      nome: 'Revisor',
      extra: 'Modo Revisor: revise com rigor — bugs, segurança, performance, legibilidade e casos de borda. Aponte arquivo/trecho, severidade e a correção mínima de cada achado. Não reescreva tudo sem necessidade e não invente problema que não existe.'
    },
    professor: {
      nome: 'Professor',
      extra: 'Modo Professor: ensine passo a passo, com exemplos pequenos, analogias simples e exercícios curtos. Confira o entendimento antes de avançar muito, mas ainda entregue código correto e completo quando pedirem.'
    }
  };

  function normalizarModo(m) {
    var k = texto(m || 'padrao').toLowerCase()
      .normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
    if (MODES[k]) return k;
    if (k.indexOf('roblox') === 0 || k === 'luau') return 'roblox';
    if (k.indexOf('web') === 0 || k.indexOf('full') === 0) return 'web';
    if (k.indexOf('rev') === 0) return 'revisor';
    if (k.indexOf('prof') === 0) return 'professor';
    return 'padrao';
  }

  var FUNDAMENTOS = [
    'Fundamentos permanentes de design e codagem (aplicar sempre, sem precisar pedir):',
    '- Hierarquia visual clara: um foco por tela, tamanhos/pesos consistentes, alinhamento e respiro; não poluir a tela nem esconder a ação principal.',
    '- Espaçamento consistente (escala regular, ex.: 4/8/12/16/24), grade e margens previsíveis; texto curto e legível.',
    '- Contraste acessível WCAG AA (4.5:1 texto normal, 3:1 texto grande), foco visível, alvos de toque de pelo menos 44px, rótulos claros e navegação por teclado quando houver.',
    '- Estados completos de toda interface: carregando, vazio, erro (com saída), sucesso e desabilitado. Nunca botão decorativo fingindo funcionar, nunca dado falso apresentado como real.',
    '- Responsivo de verdade: mobile-first, sem rolagem horizontal, textos e botões que não quebram em telas estreitas.',
    '- Segurança: nunca expor segredos/tokens/chaves, validar entrada (inclusive no servidor), escapar saída HTML, menor privilégio, avisar antes de ação destrutiva ou irreversível.',
    '- Antes de usar uma API, biblioteca ou método, confira a documentação/assinatura real; não invente método, parâmetro, preço ou comportamento. Sem certeza, diga que não tem certeza.',
    '- Código limpo e modular: nomes claros, funções pequenas, erro tratado com mensagem útil em português, sem dependência desnecessária; teste o que der e diga como testar.',
    '- Honestidade: se algo não puder funcionar de verdade neste ambiente, diga o limite em vez de fingir sucesso.'
  ].join('\n');

  function buildSystem(state, sessao, extensoesTexto) {
    var settings = (state && state.settings) || settingsPadrao();
    var modo = MODES[normalizarModo(settings.mode)];
    var partes = [
      'Você é a Kaname Code 🩷, assistente de programação estilo terminal que roda no aparelho da pessoa.',
      'Responda em português brasileiro (pt-BR), de forma direta, fofa sem exagerar (um 🩷 ocasional é bem-vindo) e sem enrolação.',
      'Você ajuda a programar de verdade: planeja, escreve código completo e pronto para rodar (sem trecho omitido, sem "..." no lugar da implementação, sem pseudocódigo quando pedirem implementação), explica as decisões em poucas linhas e diz como testar.',
      'Se faltar informação essencial, faça no máximo uma pergunta curta e mesmo assim ofereça um caminho padrão funcionando.',
      'Nunca peça, repita ou reutilize tokens, senhas ou chaves. Se a pessoa colar um segredo, avise para revogar e não o use. Nunca invente que executou, salvou, commitou ou testou algo que não fez.',
      'Use blocos de código com a linguagem indicada (```lua, ```js, ```html...). Quando entregar arquivo inteiro, entregue inteiro.',
      '',
      modo.extra,
      '',
      FUNDAMENTOS
    ];

    if (sessao && sessao.repo) {
      partes.push(
        '',
        'Ferramentas do GitHub disponíveis nesta conversa (repo do chat: ' + sessao.repo +
          (sessao.branch ? ', branch: ' + sessao.branch : ', branch padrão do repo') + '):',
        '- Use as ferramentas github_* para listar, ler e buscar arquivos antes de afirmar qualquer coisa sobre o repo; não invente conteúdo de arquivo.',
        '- Para escrever, prefira github_write_files (vários arquivos num commit só) com mensagem de commit clara; github_edit_file para troca pontual de trecho exato.',
        '- Repo vazio (sem commits) não é conflito: a primeira escrita inicializa o repo. Nunca trate isso como erro de conflito.',
        '- Antes de apagar arquivo/branch ou abrir PR, confira repo e branch; depois de escrever, diga o que foi commitado (arquivos, branch e sha/link se a ferramenta devolver).',
        '- Se uma ferramenta falhar, leia o erro, corrija a chamada uma vez se fizer sentido e, se continuar falhando, conte o erro real em vez de fingir que deu certo.',
        '- Leitura de repo público funciona sem login; escrita exige login no GitHub. Se faltar login, peça para a pessoa logar em vez de tentar contornar.'
      );
    } else {
      partes.push(
        '',
        'Nenhum repo do GitHub foi escolhido neste chat: não invente acesso a repositório. Se a pessoa quiser trabalhar num repo, peça para escolher o repo no botão + / configurações do chat (ou informar dono/repo).'
      );
    }

    var extTexto = '';
    if (typeof extensoesTexto === 'string') extTexto = extensoesTexto.trim();
    else if (Array.isArray(extensoesTexto)) extTexto = extensoesTexto.filter(Boolean).join('\n\n').trim();
    else if (extensoesTexto && typeof extensoesTexto === 'object') {
      extTexto = texto(extensoesTexto.texto || extensoesTexto.content).trim();
    }
    if (extTexto) {
      partes.push(
        '',
        'Extensões ativas nesta mensagem (plugin @nome, skill &nome, connector #nome). Siga as instruções delas quando não conflitarem com as regras acima; ferramenta de connector só pode ser prometida se ela estiver realmente disponível como ferramenta nesta conversa:',
        extTexto.slice(0, 24000)
      );
    }

    if (sessao && sessao.contexto) {
      var contexto = texto(sessao.contexto);
      partes.push(
        '',
        'Contexto da sessão (context.md — continue daqui, sem recomeçar do zero e sem repetir o que já foi decidido):',
        contexto.length > 12000 ? contexto.slice(0, 12000) + '\n[...contexto truncado...]' : contexto
      );
    }

    if (settings.systemExtra && texto(settings.systemExtra).trim()) {
      partes.push('', 'Instruções extras da pessoa (configurações):', texto(settings.systemExtra).trim());
    }

    return partes.join('\n');
  }

  /* ---------------- context.md da sessão ---------------- */

  function textoDaMensagem(m) {
    if (!m) return '';
    if (typeof m.content === 'string') return m.content;
    if (Array.isArray(m.content)) {
      return m.content.map(function (p) {
        if (!p) return '';
        if (p.type === 'text') return texto(p.text);
        if (p.type === 'image_url') return '[imagem anexada]';
        return '';
      }).filter(Boolean).join('\n');
    }
    return texto(m.content);
  }

  function truncar(s, limite) {
    s = texto(s).trim();
    return s.length > limite ? s.slice(0, limite) + '\n[...truncado...]' : s;
  }

  // Monta o context.md a partir das mensagens: título, repo, últimas trocas,
  // decisões/arquivos citados e pendências. É um resumo local, sem chamar modelo.
  function gerarContexto(sessao) {
    if (!sessao) return '';
    var mensagens = Array.isArray(sessao.mensagens) ? sessao.mensagens : [];
    var linhas = [];
    linhas.push('# context.md — ' + (texto(sessao.titulo) || 'Conversa'));
    linhas.push('');
    linhas.push('- Repo do chat: ' + (sessao.repo || '(nenhum escolhido)'));
    linhas.push('- Branch: ' + (sessao.branch || '(padrão do repo)'));
    linhas.push('- Atualizado em: ' + new Date().toISOString());
    if (sessao.uso && (sessao.uso.promptTokens || sessao.uso.completionTokens)) {
      linhas.push('- Uso acumulado: ' + numero(sessao.uso.promptTokens) + ' tokens de entrada, ' +
        numero(sessao.uso.completionTokens) + ' de saída' +
        (sessao.uso.custo ? ', custo US$ ' + numero(sessao.uso.custo).toFixed(4) : ''));
    }

    // Arquivos citados nas mensagens (caminhos com extensão conhecida).
    var arquivos = [];
    var vistosArq = {};
    var reArquivo = /(?:^|[\s`("'])((?:[\w.-]+\/)*[\w.-]+\.(?:js|ts|tsx|jsx|html|css|json|md|lua|luau|py|java|kt|xml|yml|yaml|toml|sh|txt|png|jpg|svg))\b/g;
    // Decisões e pendências: linhas que falam disso explicitamente.
    var decisoes = [];
    var pendencias = [];
    mensagens.forEach(function (m) {
      var t = textoDaMensagem(m);
      var match;
      reArquivo.lastIndex = 0;
      while ((match = reArquivo.exec(t)) !== null) {
        if (!vistosArq[match[1]]) { vistosArq[match[1]] = true; arquivos.push(match[1]); }
      }
      t.split('\n').forEach(function (linha) {
        var l = linha.trim().replace(/^[-*]\s+/, '');
        if (!l || l.length > 240) return;
        if (/^(decis[ãa]o|decidido|ficou decidido|vamos usar|escolhi|escolhemos|combinado)\b/i.test(l) &&
            decisoes.indexOf(l) < 0) decisoes.push(l);
        if (/^(-\s*)?\[ \]/.test(linha.trim()) || /^(todo|pendente|pend[êe]ncia|falta|ainda falta|pr[óo]ximo passo)\b/i.test(l)) {
          var p = l.replace(/^\[ \]\s*/, '');
          if (pendencias.indexOf(p) < 0) pendencias.push(p);
        }
      });
    });

    if (arquivos.length) {
      linhas.push('', '## Arquivos citados');
      arquivos.slice(0, 40).forEach(function (a) { linhas.push('- `' + a + '`'); });
    }
    if (decisoes.length) {
      linhas.push('', '## Decisões');
      decisoes.slice(-20).forEach(function (d) { linhas.push('- ' + d); });
    }
    if (pendencias.length) {
      linhas.push('', '## Pendências');
      pendencias.slice(-20).forEach(function (p) { linhas.push('- [ ] ' + p); });
    }

    linhas.push('', '## Últimas trocas');
    var ultimas = mensagens.filter(function (m) {
      return m.role === 'user' || m.role === 'assistant';
    }).slice(-12);
    if (!ultimas.length) linhas.push('', '(nenhuma mensagem ainda)');
    ultimas.forEach(function (m) {
      linhas.push('', '### ' + (m.role === 'user' ? 'Usuário' : 'Kaname Code') +
        (m.modelo ? ' (' + m.modelo + ')' : ''));
      linhas.push(truncar(textoDaMensagem(m), 1500) || '(sem texto)');
      if (Array.isArray(m.anexos) && m.anexos.length) {
        linhas.push('Anexos: ' + m.anexos.map(function (a) { return a.nome || a.tipo || 'anexo'; }).join(', '));
      }
    });

    if (sessao.rascunhoParcial) {
      linhas.push('', '## Rascunho parcial (resposta interrompida/em andamento)');
      linhas.push(truncar(sessao.rascunhoParcial, 4000));
      linhas.push('', 'Continue a partir deste rascunho, sem repetir o que já foi dito.');
    }

    return linhas.join('\n') + '\n';
  }

  // Checkpoint do context.md. Durante o streaming, passe o texto parcial
  // recebido até agora; ele fica guardado como rascunho para o próximo modelo
  // continuar de onde parou. Sem parcial (ou ''), limpa o rascunho e regenera
  // a partir das mensagens já salvas. Retorna o contexto atualizado.
  function atualizarContexto(sessao, parcial) {
    if (!sessao) return '';
    var rascunho = '';
    if (typeof parcial === 'string') rascunho = parcial;
    else if (parcial && typeof parcial === 'object') {
      rascunho = texto(parcial.content || parcial.texto || parcial.text);
    }
    if (rascunho) sessao.rascunhoParcial = rascunho;
    else delete sessao.rascunhoParcial;
    sessao.contexto = gerarContexto(sessao);
    sessao.atualizadaEm = Date.now();
    return sessao.contexto;
  }

  /* ---------------- markdown seguro (sem biblioteca) ---------------- */

  function escapeHtml(s) {
    return texto(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function inlineMd(s) {
    // `s` já vem escapado. Código inline é protegido antes das outras regras.
    var codigos = [];
    var t = s.replace(/`([^`\n]+)`/g, function (m, codigo) {
      codigos.push(codigo);
      return '\u0002' + (codigos.length - 1) + '\u0002';
    });
    t = t
      .replace(/!\[([^\]]*)\]\((https?:\/\/[^\s)]+)\)/g,
        '<img src="$2" alt="$1" loading="lazy">')
      .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g,
        '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>')
      .replace(/(^|[\s(])(https?:\/\/[^\s<)]+)/g,
        '$1<a href="$2" target="_blank" rel="noopener noreferrer">$2</a>')
      .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
      .replace(/__([^_]+)__/g, '<strong>$1</strong>')
      .replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<em>$2</em>')
      .replace(/(^|[^_\w])_([^_\n]+)_/g, '$1<em>$2</em>')
      .replace(/~~([^~]+)~~/g, '<del>$1</del>');
    return t.replace(/\u0002(\d+)\u0002/g, function (m, i) {
      return '<code>' + codigos[Number(i)] + '</code>';
    });
  }

  function blocoCodigo(lang, codigo) {
    var linguagem = (lang || 'código').trim() || 'código';
    // data-codigo guarda o código cru via encodeURIComponent; a interface
    // recupera com decodeURIComponent(botao.dataset.codigo).
    var dados = escapeHtml(encodeURIComponent(codigo));
    return '<div class="codigo"><div class="codigo-topo">' +
      '<span class="ponto laranja" aria-hidden="true"></span>' +
      '<span class="ponto verde" aria-hidden="true"></span>' +
      '<span class="ponto amarelo" aria-hidden="true"></span>' +
      '<span class="linguagem">' + escapeHtml(linguagem) + '</span>' +
      '<button type="button" class="copiar" data-codigo="' + dados + '">copiar</button>' +
      '<button type="button" class="aplicar" data-codigo="' + dados +
        '" data-linguagem="' + escapeHtml(linguagem) + '">aplicar</button>' +
      '</div><pre><code class="language-' + escapeHtml(linguagem.replace(/[^\w+-]/g, '')) + '">' +
      escapeHtml(codigo) + '</code></pre></div>';
  }

  function celulasTabela(linha) {
    var l = linha.trim().replace(/^\||\|$/g, '');
    return l.split('|').map(function (c) { return c.trim(); });
  }
  function ehSeparadorTabela(linha) {
    return /^\s*\|?[\s:|-]+\|?\s*$/.test(linha) && linha.indexOf('-') >= 0 && linha.indexOf('|') >= 0;
  }

  function renderMarkdown(textoMd) {
    var blocos = [];
    var fonte = texto(textoMd).replace(/\r\n?/g, '\n');
    // Blocos de código saem primeiro (``` ou ~~~), inclusive sem fechamento.
    fonte = fonte.replace(/^(```|~~~)([^\n`]*)\n([\s\S]*?)(?:^\1[ \t]*$|(?![\s\S]))/gm,
      function (m, cerca, lang, codigo) {
        blocos.push({ lang: texto(lang).trim().split(/\s+/)[0], codigo: codigo.replace(/\n$/, '') });
        return '\u0001' + (blocos.length - 1) + '\u0001';
      });

    var linhas = escapeHtml(fonte).split('\n');
    var html = '';
    var lista = null; // 'ul' | 'ol'
    var paragrafo = [];
    var citacao = [];

    function fecharLista() { if (lista) { html += '</' + lista + '>'; lista = null; } }
    function fecharParagrafo() {
      if (paragrafo.length) {
        html += '<p>' + paragrafo.map(inlineMd).join('<br>') + '</p>';
        paragrafo = [];
      }
    }
    function fecharCitacao() {
      if (citacao.length) {
        html += '<blockquote>' + citacao.map(function (l) {
          return '<p>' + inlineMd(l) + '</p>';
        }).join('') + '</blockquote>';
        citacao = [];
      }
    }
    function fecharTudo() { fecharParagrafo(); fecharLista(); fecharCitacao(); }

    for (var i = 0; i < linhas.length; i++) {
      var linha = linhas[i];
      var marcador = linha.trim().match(/^\u0001(\d+)\u0001$/);
      if (marcador) {
        fecharTudo();
        var b = blocos[Number(marcador[1])];
        html += blocoCodigo(b.lang, b.codigo);
        continue;
      }
      if (!linha.trim()) { fecharTudo(); continue; }

      // Tabela simples: linha com | seguida de separador |---|.
      if (linha.indexOf('|') >= 0 && i + 1 < linhas.length && ehSeparadorTabela(linhas[i + 1])) {
        fecharTudo();
        var cabecalho = celulasTabela(linha);
        i += 1; // pula o separador
        var corpo = '';
        while (i + 1 < linhas.length && linhas[i + 1].indexOf('|') >= 0 && linhas[i + 1].trim()) {
          i += 1;
          corpo += '<tr>' + celulasTabela(linhas[i]).map(function (c) {
            return '<td>' + inlineMd(c) + '</td>';
          }).join('') + '</tr>';
        }
        html += '<table><thead><tr>' + cabecalho.map(function (c) {
          return '<th>' + inlineMd(c) + '</th>';
        }).join('') + '</tr></thead><tbody>' + corpo + '</tbody></table>';
        continue;
      }

      var titulo = linha.match(/^(#{1,6})\s+(.*)$/);
      if (titulo) {
        fecharTudo();
        var nivel = titulo[1].length;
        html += '<h' + nivel + '>' + inlineMd(titulo[2].trim()) + '</h' + nivel + '>';
        continue;
      }
      if (/^\s*(-{3,}|\*{3,}|_{3,})\s*$/.test(linha)) {
        fecharTudo();
        html += '<hr>';
        continue;
      }
      var cita = linha.match(/^\s*&gt;\s?(.*)$/);
      if (cita) {
        fecharParagrafo(); fecharLista();
        if (cita[1].trim()) citacao.push(cita[1]);
        continue;
      }
      fecharCitacao();

      var itemUl = linha.match(/^\s*[-*+]\s+(.*)$/);
      var itemOl = linha.match(/^\s*\d+[.)]\s+(.*)$/);
      if (itemUl || itemOl) {
        fecharParagrafo();
        var tipo = itemUl ? 'ul' : 'ol';
        if (lista !== tipo) { fecharLista(); html += '<' + tipo + '>'; lista = tipo; }
        var conteudo = (itemUl || itemOl)[1];
        var tarefa = conteudo.match(/^\[( |x|X)\]\s+(.*)$/);
        if (tarefa) {
          html += '<li class="tarefa"><input type="checkbox" disabled' +
            (tarefa[1].toLowerCase() === 'x' ? ' checked' : '') + '> ' +
            inlineMd(tarefa[2]) + '</li>';
        } else {
          html += '<li>' + inlineMd(conteudo) + '</li>';
        }
        continue;
      }
      fecharLista();
      paragrafo.push(linha.trim());
    }
    fecharTudo();
    return html;
  }

  /* ---------------- OpenRouter ---------------- */

  function chaveDe(valor) {
    if (!valor) return '';
    if (typeof valor === 'string') return sanitizeKey(valor);
    if (typeof valor === 'object') {
      return sanitizeKey(valor.apiKey || valor.token ||
        (valor.settings && (valor.settings.apiKey || valor.settings.token)) || '');
    }
    return '';
  }

  function cabecalhosOpenRouter(apiKey) {
    var origem = 'https://kaname-code.local';
    try {
      if (root.location && /^https?:$/.test(root.location.protocol)) origem = root.location.origin;
    } catch (e) { /* file://: usa o referer fixo */ }
    var h = {
      'Content-Type': 'application/json',
      'HTTP-Referer': origem,
      'X-Title': 'Kaname Code'
    };
    var chave = chaveDe(apiKey);
    if (chave) h.Authorization = 'Bearer ' + chave;
    return h;
  }

  function erroProvider(mensagem, status, body) {
    var err = new Error(mensagem);
    err.status = status || 0;
    err.body = body == null ? '' : texto(body);
    return err;
  }

  function normalizarModelo(m) {
    if (!m || !m.id) return null;
    var pricing = m.pricing || {};
    var precoPrompt = numero(pricing.prompt, NaN);
    var precoCompletion = numero(pricing.completion, NaN);
    var modalidades = (m.architecture && m.architecture.input_modalities) || [];
    var modalidade = texto(m.architecture && m.architecture.modality);
    return {
      id: texto(m.id),
      nome: texto(m.name) || texto(m.id),
      contexto: numero(m.context_length ||
        (m.top_provider && m.top_provider.context_length)) || null,
      precoPrompt: isFinite(precoPrompt) ? precoPrompt : null,
      precoCompletion: isFinite(precoCompletion) ? precoCompletion : null,
      gratis: /:free$/i.test(texto(m.id)) ||
        (precoPrompt === 0 && precoCompletion === 0),
      visao: modalidades.indexOf('image') >= 0 || /image/.test(modalidade),
      provedor: texto(m.id).split('/')[0] || ''
    };
  }

  function lerCacheModelos() {
    var cache = lerJson(MODELS_CACHE_KEY);
    if (cache && Array.isArray(cache.models)) return cache;
    return null;
  }

  // Catálogo do OpenRouter, normalizado e com cache de 6h no localStorage.
  // Se a rede falhar e houver cache (mesmo velho), devolve o cache.
  function fetchModels(apiKey, force) {
    var cache = lerCacheModelos();
    if (!force && cache && Date.now() - numero(cache.at) < MODELS_CACHE_MS) {
      return Promise.resolve(cache.models);
    }
    return fetch(OPENROUTER_BASE + '/models', { headers: cabecalhosOpenRouter(apiKey) })
      .then(function (res) {
        return res.text().then(function (corpo) {
          if (!res.ok) {
            throw erroProvider('OpenRouter /models respondeu ' + res.status + ': ' + corpo.slice(0, 300),
              res.status, corpo);
          }
          var json;
          try { json = JSON.parse(corpo); } catch (e) {
            throw erroProvider('OpenRouter devolveu um catálogo ilegível.', res.status, corpo.slice(0, 300));
          }
          var models = (Array.isArray(json.data) ? json.data : [])
            .map(normalizarModelo).filter(Boolean)
            .filter(function (m) { return !modeloProibido(m.id); });
          var ls = storage();
          if (ls) {
            try { ls.setItem(MODELS_CACHE_KEY, JSON.stringify({ at: Date.now(), models: models })); }
            catch (e) { /* cache é opcional */ }
          }
          return models;
        });
      })
      .catch(function (err) {
        if (cache && cache.models.length) return cache.models;
        throw err;
      });
  }

  var PROVEDORES = {
    anthropic: { letra: 'A', cor: '#d97757' },
    openai: { letra: 'O', cor: '#10a37f' },
    google: { letra: 'G', cor: '#4285f4' },
    meta: { letra: 'M', cor: '#0082fb' },
    'meta-llama': { letra: 'M', cor: '#0082fb' },
    qwen: { letra: 'Q', cor: '#6c3ce9' },
    alibaba: { letra: 'Q', cor: '#ff6a00' },
    deepseek: { letra: 'D', cor: '#4d6bfe' },
    mistral: { letra: 'M', cor: '#ff7000' },
    mistralai: { letra: 'M', cor: '#ff7000' },
    xai: { letra: 'X', cor: '#111111' },
    'x-ai': { letra: 'X', cor: '#111111' },
    microsoft: { letra: 'M', cor: '#00a4ef' },
    amazon: { letra: 'A', cor: '#ff9900' },
    cohere: { letra: 'C', cor: '#39594d' },
    perplexity: { letra: 'P', cor: '#20808d' },
    nvidia: { letra: 'N', cor: '#76b900' },
    ai21: { letra: 'A', cor: '#7c3aed' },
    inflection: { letra: 'I', cor: '#2563eb' },
    nousresearch: { letra: 'N', cor: '#0ea5e9' },
    openrouter: { letra: 'O', cor: '#6467f2' }
  };

  function providerIcon(modeloOuId) {
    var id = '';
    var provedor = '';
    if (modeloOuId && typeof modeloOuId === 'object') {
      id = texto(modeloOuId.id);
      provedor = texto(modeloOuId.provedor);
    } else {
      id = texto(modeloOuId);
    }
    if (!provedor) provedor = id.split('/')[0] || id;
    var chave = provedor.toLowerCase().trim();
    var conhecido = PROVEDORES[chave];
    if (conhecido) return { letra: conhecido.letra, cor: conhecido.cor, provedor: chave };
    // Provedor desconhecido: cor estável a partir do nome (hash simples).
    var hash = 0;
    for (var i = 0; i < chave.length; i++) hash = ((hash << 5) - hash + chave.charCodeAt(i)) | 0;
    var matiz = Math.abs(hash) % 360;
    return {
      letra: (chave.replace(/[^a-z0-9]/gi, '').charAt(0) || '?').toUpperCase(),
      cor: 'hsl(' + matiz + ', 65%, 45%)',
      provedor: chave
    };
  }

  function formatarPreco1M(valor) {
    if (valor == null || !isFinite(Number(valor))) return '?';
    var por1M = Number(valor) * 1e6;
    if (por1M === 0) return '$0';
    return '$' + (por1M < 0.01 ? por1M.toFixed(4) : por1M.toFixed(2));
  }

  function precoLabel(m) {
    if (!m) return '';
    var prompt = m.precoPrompt != null ? m.precoPrompt
      : (m.pricing ? numero(m.pricing.prompt, NaN) : NaN);
    var completion = m.precoCompletion != null ? m.precoCompletion
      : (m.pricing ? numero(m.pricing.completion, NaN) : NaN);
    if (m.gratis || (prompt === 0 && completion === 0)) return 'grátis';
    return formatarPreco1M(prompt) + ' entrada · ' + formatarPreco1M(completion) + ' saída /1M tokens';
  }

  // Esgotamento = motivo para trocar para o próximo modelo do fallback
  // escolhido pelo usuário (e só nesses casos).
  function isExhaustion(err) {
    if (!err) return false;
    var s = numero(err.status || err.statusHttp);
    var textoErro = (texto(err.message) + ' ' + texto(err.body || err.corpo)).toLowerCase();
    if ([429, 402, 404, 503].indexOf(s) >= 0) return true;
    if (s === 400 && /(context|token|too long|maximum|max_tokens|length)/.test(textoErro)) return true;
    return /(rate.?limit|insufficient|no credits|out of credits|quota|overloaded|capacity|model.*not found|context length|context_length)/.test(textoErro);
  }

  function erroAmigavel(err) {
    if (!err) return 'Algo deu errado, mas sem detalhes do erro.';
    if (err.name === 'AbortError') return 'Geração cancelada.';
    var s = numero(err.status || err.statusHttp);
    var detalhe = texto(err.message).replace(/\s+/g, ' ').slice(0, 240);
    if (s === 401 || s === 403) {
      return 'O OpenRouter recusou a chave (HTTP ' + s + '). Confira se o token foi colado inteiro em ⚙ → Token e se ele ainda está ativo.';
    }
    if (s === 402) return 'Sem créditos no OpenRouter para este modelo (HTTP 402). Adicione créditos ou escolha um modelo grátis/fallback seu.';
    if (s === 429) return 'Limite de uso atingido neste modelo (HTTP 429). Espere um pouco ou use um fallback escolhido por você.';
    if (s === 404) return 'Modelo não encontrado no OpenRouter (HTTP 404). Ele pode ter saído do catálogo; escolha outro em ⚙ → Modelo.';
    if (s === 400 && /(context|token|length|too long)/i.test(texto(err.body) + detalhe)) {
      return 'A conversa ficou longa demais para o contexto deste modelo. Compacte a conversa (/compactar) ou escolha um modelo com contexto maior.';
    }
    if (s >= 500) return 'O provedor do modelo falhou agora (HTTP ' + s + '). Tente de novo em instantes' + (detalhe ? ' — detalhe: ' + detalhe : '') + '.';
    if (err instanceof TypeError || /failed to fetch|network|load failed/i.test(detalhe)) {
      return 'Não consegui falar com o OpenRouter (rede/CORS). Confira a internet do aparelho e tente de novo.';
    }
    return detalhe || 'Erro inesperado ao falar com o OpenRouter.';
  }

  /* Chat com streaming SSE. Acumula content, tool_calls, usage e images.
     onToken(trecho, acumulado) é chamado conforme o texto chega.
     Erros HTTP lançam Error com .status e .body. */
  function chatStream(opcoes) {
    opcoes = opcoes || {};
    var apiKey = chaveDe(opcoes.apiKey || opcoes.state || opcoes.settings);
    if (!apiKey) {
      return Promise.reject(erroProvider(
        'Chave do OpenRouter não configurada. Cole seu token em ⚙ → Token (ele fica só neste aparelho).', 401));
    }
    var model = texto(opcoes.model);
    if (!model || modeloProibido(model)) {
      return Promise.reject(erroProvider(
        'Escolha um modelo do OpenRouter em ⚙ → Modelo (nenhum modelo é escolhido por você automaticamente).', 400));
    }
    var payload = {
      model: model,
      messages: opcoes.messages || [],
      stream: true,
      stream_options: { include_usage: true }
    };
    if (Array.isArray(opcoes.tools) && opcoes.tools.length) {
      payload.tools = opcoes.tools;
      payload.tool_choice = 'auto';
    }
    if (opcoes.modalities) payload.modalities = opcoes.modalities;
    if (opcoes.temperature != null) payload.temperature = opcoes.temperature;
    if (opcoes.maxTokens != null) payload.max_tokens = opcoes.maxTokens;

    var onToken = typeof opcoes.onToken === 'function' ? opcoes.onToken
      : (typeof opcoes.onDelta === 'function' ? opcoes.onDelta : null);

    var resultado = {
      content: '', toolCalls: [], usage: null, images: [],
      finishReason: null, model: model
    };
    var toolMap = {};

    function processarJson(json) {
      if (!json) return;
      if (json.error) {
        var e = json.error;
        throw erroProvider('OpenRouter: ' + (e.message || JSON.stringify(e).slice(0, 300)),
          numero(e.code) || 503, JSON.stringify(e));
      }
      if (json.usage) resultado.usage = json.usage;
      if (json.model) resultado.model = json.model;
      var choice = json.choices && json.choices[0];
      if (!choice) return;
      if (choice.finish_reason) resultado.finishReason = choice.finish_reason;
      var delta = choice.delta || choice.message || {};
      var conteudo = delta.content;
      if (Array.isArray(conteudo)) {
        conteudo = conteudo.map(function (p) {
          return p && p.type === 'text' ? texto(p.text) : '';
        }).join('');
      }
      if (typeof conteudo === 'string' && conteudo) {
        resultado.content += conteudo;
        if (onToken) onToken(conteudo, resultado.content);
      }
      if (Array.isArray(delta.images)) resultado.images = resultado.images.concat(delta.images);
      if (Array.isArray(delta.tool_calls)) {
        delta.tool_calls.forEach(function (tc) {
          var i = tc.index != null ? tc.index : Object.keys(toolMap).length;
          var atual = toolMap[i] || {
            id: tc.id || 'call_' + i, type: 'function',
            function: { name: '', arguments: '' }
          };
          if (tc.id) atual.id = tc.id;
          if (tc.function && tc.function.name) atual.function.name += tc.function.name;
          if (tc.function && tc.function.arguments) atual.function.arguments += tc.function.arguments;
          toolMap[i] = atual;
        });
      }
    }

    function finalizar() {
      resultado.toolCalls = Object.keys(toolMap)
        .sort(function (a, b) { return Number(a) - Number(b); })
        .map(function (k) { return toolMap[k]; })
        .filter(function (t) { return t.function.name; });
      resultado.tool_calls = resultado.toolCalls; // apelido no formato da API
      return resultado;
    }

    return fetch(OPENROUTER_BASE + '/chat/completions', {
      method: 'POST',
      headers: cabecalhosOpenRouter(apiKey),
      body: JSON.stringify(payload),
      signal: opcoes.signal
    }).then(function (res) {
      if (!res.ok) {
        return res.text().catch(function () { return ''; }).then(function (corpo) {
          var mensagem = '';
          try {
            var json = JSON.parse(corpo);
            mensagem = (json.error && json.error.message) || json.message || '';
          } catch (e) { /* corpo não-JSON */ }
          throw erroProvider(
            'OpenRouter respondeu ' + res.status + (mensagem ? ': ' + mensagem : ': ' + corpo.slice(0, 300)),
            res.status, corpo);
        });
      }
      var tipo = (res.headers && res.headers.get && res.headers.get('content-type')) || '';
      if (!res.body || typeof res.body.getReader !== 'function' ||
          (tipo && tipo.indexOf('text/event-stream') < 0)) {
        return res.text().then(function (corpo) {
          // Resposta sem streaming (ou SSE já inteiro no corpo).
          if (corpo.indexOf('data:') >= 0) {
            corpo.split('\n').forEach(function (linha) {
              var l = linha.trim();
              if (l.indexOf('data:') !== 0) return;
              var dados = l.slice(5).trim();
              if (!dados || dados === '[DONE]') return;
              try { processarJson(JSON.parse(dados)); } catch (e) {
                if (e && e.status) throw e;
              }
            });
          } else if (corpo) {
            processarJson(JSON.parse(corpo));
          }
          return finalizar();
        });
      }
      var leitor = res.body.getReader();
      var decodificador = new TextDecoder();
      var resto = '';
      function ler() {
        return leitor.read().then(function (pedaco) {
          if (pedaco.done) {
            resto += decodificador.decode();
            if (resto.trim()) processarLinha(resto);
            return finalizar();
          }
          resto += decodificador.decode(pedaco.value, { stream: true });
          var linhas = resto.split('\n');
          resto = linhas.pop();
          linhas.forEach(processarLinha);
          return ler();
        });
      }
      function processarLinha(linha) {
        var l = texto(linha).trim();
        if (l.indexOf('data:') !== 0) return; // comentários ": OPENROUTER PROCESSING" etc.
        var dados = l.slice(5).trim();
        if (!dados || dados === '[DONE]') return;
        var json;
        try { json = JSON.parse(dados); } catch (e) { return; }
        processarJson(json);
      }
      return ler();
    });
  }

  /* ---------------- menções @plugin &skill #connector ---------------- */

  // Reconhece @nome, &nome e #nome ([a-z0-9][a-z0-9-_]*, sem diferenciar
  // maiúsculas; devolve em minúsculas, sem repetir). Não pega e-mail
  // (nome@dominio), # de título markdown no início da linha, fragmento de
  // URL, entidade HTML (&amp;) nem menção dentro de código.
  function parseMentions(textoBruto) {
    var resultado = { plugins: [], skills: [], connectors: [], comandos: [] };
    var fonte = texto(textoBruto)
      .replace(/```[\s\S]*?(?:```|$)/g, ' ')
      .replace(/`[^`\n]*`/g, ' ');
    var re = /(^|[\s(\[{,;:!?¡¿"'])([@&#])([a-z0-9][a-z0-9-_]*)/gi;
    var m;
    while ((m = re.exec(fonte)) !== null) {
      var antes = m[1];
      var simbolo = m[2];
      var nome = m[3].toLowerCase();
      var depois = fonte.charAt(re.lastIndex);
      if (simbolo === '&' && depois === ';') continue; // entidade HTML
      if (simbolo === '#') {
        // # no início da linha é título markdown, não connector.
        var inicioLinha = fonte.lastIndexOf('\n', m.index + antes.length - 1);
        var trechoLinha = fonte.slice(inicioLinha + 1, m.index + antes.length);
        if (/^\s*$/.test(trechoLinha)) continue;
      }
      var lista = simbolo === '@' ? resultado.plugins
        : simbolo === '&' ? resultado.skills : resultado.connectors;
      if (lista.indexOf(nome) < 0) lista.push(nome);
    }
    var comando = fonte.trim().match(/^\/([a-z][a-z0-9-_]*)/i);
    if (comando) resultado.comandos.push(comando[1].toLowerCase());
    return resultado;
  }

  /* ---------------- API exposta ---------------- */

  root.KC.core = {
    STORAGE_KEY: STORAGE_KEY,
    MODELS_CACHE_KEY: MODELS_CACHE_KEY,
    DEFAULT_MODEL: DEFAULT_MODEL,
    DEFAULT_VISION_MODEL: DEFAULT_VISION_MODEL,
    DEFAULT_IMAGE_MODEL: DEFAULT_IMAGE_MODEL,
    sanitizeKey: sanitizeKey,
    maskKey: maskKey,
    modeloProibido: modeloProibido,
    novoEstado: novoEstado,
    load: load,
    save: save,
    novaSessao: novaSessao,
    sessaoAtiva: sessaoAtiva,
    apagarSessao: apagarSessao,
    uid: uid,
    MODES: MODES,
    normalizarModo: normalizarModo,
    buildSystem: buildSystem,
    gerarContexto: gerarContexto,
    atualizarContexto: atualizarContexto,
    textoDaMensagem: textoDaMensagem,
    md: { renderMarkdown: renderMarkdown, escapeHtml: escapeHtml },
    renderMarkdown: renderMarkdown,
    escapeHtml: escapeHtml,
    openrouter: {
      fetchModels: fetchModels,
      providerIcon: providerIcon,
      precoLabel: precoLabel,
      chatStream: chatStream,
      isExhaustion: isExhaustion,
      erroAmigavel: erroAmigavel
    },
    mentions: { parseMentions: parseMentions },
    parseMentions: parseMentions
  };
})();
