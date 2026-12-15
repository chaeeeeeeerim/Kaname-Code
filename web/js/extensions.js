'use strict';
/*
 * Kaname Code (web) — extensões: plugins (@nome), skills (&nome, SKILL.md)
 * e connectors MCP (#nome). Script clássico, sem módulos/CDN, funciona em
 * file:// e WebView. Namespace: window.KC.ext.
 *
 * Estado: quem guarda é o KC.core. Todas as funções recebem `state` e mutam
 * `state.extensions` (array de {id,tipo,nome,fonte,descricao,conteudo,
 * arquivos?:[{path,content}],url?,transporte?,token?,enabled,pinned,
 * builtin?,instaladaEm}). Quem chama persiste com KC.core.save(state).
 * Nada aqui grava funções no state (cache de MCP fica em memória, fora dele).
 *
 * Execuções delegadas ao app.js: as ferramentas builtin recorta_e_cola,
 * gerar_imagem, codigo_para_midia e olhos só são DEFINIDAS aqui. No
 * execTool elas retornam {delegar:'<nome>', args} e o app.js executa de
 * verdade (canvas pixel a pixel, OpenRouter imagem/áudio/visão).
 */
(function () {
  var root = typeof window !== 'undefined' ? window : globalThis;
  root.KC = root.KC || {};

  var MAX_BYTES = 7.5 * 1024 * 1024; // teto de instalação: ~7,5 MB de texto
  var MAX_FILES = 1000;              // teto de instalação: 1000 arquivos
  var SIGIL = { plugin: '@', skill: '&', connector: '#' };

  // ---------------------------------------------------------------- utils
  function ensureState(state) {
    if (!state || typeof state !== 'object') throw new Error('Estado inválido: esperava o objeto state do app.');
    if (!Array.isArray(state.extensions)) state.extensions = [];
    return state;
  }
  function safeName(nome) {
    var n = String(nome || '')
      .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .trim().toLowerCase()
      .replace(/^[@&#]+/, '')
      .replace(/[^a-z0-9._-]+/g, '-')
      .replace(/^-+|-+$/g, '');
    if (!n) throw new Error('Nome de extensão inválido.');
    return n;
  }
  function trySafeName(nome) { try { return safeName(nome); } catch (_) { return ''; } }
  function novoId(tipo, nome) {
    return tipo + '-' + nome + '-' + Date.now().toString(36) +
      Math.random().toString(36).slice(2, 8);
  }
  function agora() { return new Date().toISOString(); }
  function fmtMB(bytes) { return (bytes / 1048576).toFixed(1).replace('.', ',') + ' MB'; }
  function primeiraLinhaUtil(texto) {
    var linhas = String(texto || '').split('\n');
    for (var i = 0; i < linhas.length; i++) {
      var l = linhas[i].trim();
      if (l && l[0] !== '#' && l.indexOf('---') !== 0 && l.indexOf('![') !== 0) {
        return l.replace(/[*_`>]/g, '').slice(0, 160);
      }
    }
    return '';
  }

  // ------------------------------------------------------------- sugestões
  // As do CLI (@roblox-pro, &testes, &seguranca) não trazem repo de origem
  // no src/extensions.js; para não inventar um repo externo, elas vêm como
  // conteúdo local pronto (fonte 'local' + conteudo) e instalam offline via
  // installFromText. Os connectors usam as URLs MCP públicas conhecidas.
  var SUGGESTIONS = [
    {
      tipo: 'plugin', nome: 'roblox-pro', fonte: 'local',
      descricao: 'Roblox/Luau profissional: arquitetura cliente-servidor, RemoteEvents seguros, DataStore, performance e boas práticas.',
      conteudo: [
        '# roblox-pro',
        'Você é especialista em Roblox (Luau). Regras:',
        '- Servidor é a autoridade: nunca confie no cliente. Valide todo RemoteEvent/RemoteFunction no servidor (tipo, faixa, distância, cooldown, dono do objeto) antes de aplicar efeito, dar item ou moeda.',
        '- Separe Script (servidor), LocalScript (cliente) e ModuleScript (compartilhado em ReplicatedStorage; lógica sensível só em ServerScriptService/ServerStorage).',
        '- Use task.wait/task.spawn/task.delay (nunca wait/spawn/delay antigos), --!strict e tipos do Luau quando o projeto já usa.',
        '- DataStore: sempre pcall com retry e backoff, UpdateAsync para evitar sobrescrever, salve em PlayerRemoving e BindToClose, versione a chave (ex.: PlayerData_v1) e nunca salve Instance/Vector3 cru sem serializar.',
        '- Performance: evite loops por frame sem necessidade (RunService só quando precisa), reutilize objetos, limite partículas/luzes, use StreamingEnabled em mapas grandes.',
        '- UI: construa com UDim2/AnchorPoint para escalar em celular e PC, teste em telas pequenas.',
        '- Não invente APIs do Roblox: se não tiver certeza de um método/serviço, diga que precisa confirmar na documentação (creator.roblox.com) em vez de chutar.',
        '- Entregue código completo e diga exatamente onde cada script vai (ex.: ServerScriptService, StarterPlayerScripts) e como testar no Studio.'
      ].join('\n')
    },
    {
      tipo: 'skill', nome: 'testes', fonte: 'local',
      descricao: 'Escrever e rodar testes: casos de borda, reprodução do bug antes da correção e verificação honesta do resultado.',
      conteudo: [
        '---',
        'name: testes',
        'description: Escrever e rodar testes, reproduzir bugs antes de corrigir e verificar o resultado de verdade.',
        '---',
        '',
        '# testes',
        '- Antes de corrigir um bug, reproduza: escreva o menor teste/caso que falha pelo motivo certo.',
        '- Cubra o caminho feliz, bordas (vazio, zero, máximo, unicode, erro de rede) e regressão do que já quebrou antes.',
        '- Teste comportamento observável, não detalhe interno; nome do teste diz o que ele garante.',
        '- Rode os testes de verdade e mostre a saída. Se não der para rodar neste ambiente, diga isso claramente em vez de afirmar que passou.',
        '- Não enfraqueça nem apague teste para fazer a suíte ficar verde; se o teste estiver errado, explique por quê antes de mudar.'
      ].join('\n')
    },
    {
      tipo: 'skill', nome: 'seguranca', fonte: 'local',
      descricao: 'Revisão de segurança: segredos, validação de entrada, autenticação/autorização, injeção e vazamento de dados.',
      conteudo: [
        '---',
        'name: seguranca',
        'description: Revisar código pensando em segurança sem exagero nem teatro.',
        '---',
        '',
        '# seguranca',
        '- Segredos (tokens, senhas, chaves) nunca no código, em log ou em commit; use variável de ambiente/cofre e avise se um segredo já vazou (precisa rotacionar).',
        '- Valide e sanitize toda entrada externa no servidor: tipo, tamanho, faixa; escape saída HTML e use consultas parametrizadas (nada de concatenar SQL/comando).',
        '- Confira autenticação E autorização em cada rota/ação: estar logado não basta, o recurso precisa ser do usuário.',
        '- Cuidado com caminho de arquivo vindo do usuário (../), upload (tipo/tamanho), CORS aberto e mensagens de erro que vazam detalhe interno.',
        '- Aponte o risco concreto e a correção mínima; não invente vulnerabilidade onde não há e não prometa "100% seguro".'
      ].join('\n')
    },
    {
      tipo: 'connector', nome: 'deepwiki',
      fonte: 'https://mcp.deepwiki.com/mcp', url: 'https://mcp.deepwiki.com/mcp',
      descricao: 'DeepWiki: perguntar sobre repositórios GitHub públicos e ler a documentação gerada deles.'
    },
    {
      tipo: 'connector', nome: 'context7',
      fonte: 'https://mcp.context7.com/mcp', url: 'https://mcp.context7.com/mcp',
      descricao: 'Context7: documentação atualizada de bibliotecas e frameworks, direto da fonte.'
    }
  ];

  // ------------------------------------------------------- builtin (@...)
  // Conteúdo real em pt-BR, com os limites honestos de cada um. A execução
  // das ferramentas é do app.js (ver execTool -> {delegar, args}).
  var BUILTINS = {
    'recorta-e-cola': {
      descricao: 'Recorta uma região de uma imagem anexada (canvas, pixel a pixel) e devolve o recorte para usar na conversa.',
      conteudo: [
        '# recorta-e-cola',
        'Use a ferramenta recorta_e_cola para recortar uma região de uma imagem anexada nesta conversa. O app recorta no navegador, via canvas, pixel a pixel, a partir das coordenadas que você passar — sem custo de créditos.',
        '- Passe `descricao` (o que recortar, ex.: "o botão rosa no canto inferior") e, sempre que conseguir estimar, as coordenadas x, y, largura e altura. Prefira unidade "percentual" (0–100 da largura/altura da imagem); use "pixels" só se souber as dimensões reais.',
        '- Se houver mais de uma imagem anexada, indique `imagem_indice` (0 = primeira).',
        '- Coordenada estimada por descrição é aproximada: se o recorte voltar errado, ajuste as coordenadas e tente de novo em vez de insistir.',
        '- Só dá para recortar imagem anexada na conversa. Sem imagem anexada, peça para a pessoa anexar — nunca finja que recortou nem descreva um recorte que a ferramenta não devolveu.',
        '- Depois do recorte, você pode analisar o pedaço (com @olhos se precisar de visão detalhada) ou usá-lo como referência para gerar/editar imagem.'
      ].join('\n')
    },
    'olhos': {
      descricao: 'Descreve/analisa imagem anexada com modelo de visão do OpenRouter (consome créditos).',
      conteudo: [
        '# olhos',
        'Use a ferramenta olhos quando precisar analisar uma imagem anexada com um modelo de visão do OpenRouter: descrever a cena, ler texto (OCR), identificar layout/cores/elementos de UI ou estimar onde algo está na imagem.',
        '- Passe `pergunta` dizendo exatamente o que observar (ex.: "leia todo o texto e diga as cores dos botões"); sem pergunta, ela descreve a imagem em geral.',
        '- Se houver mais de uma imagem anexada, indique `imagem_indice` (0 = primeira).',
        '- Limite honesto: consome créditos do OpenRouter e precisa de chave configurada. Se a ferramenta retornar erro (sem chave, sem créditos, modelo sem visão), reporte o erro claramente em vez de inventar a descrição.',
        '- Sem imagem anexada não há o que olhar: peça o anexo.'
      ].join('\n')
    },
    'gerar-imagem': {
      descricao: 'Gera imagem via modelo de imagem do OpenRouter (consome créditos) e mostra o resultado na conversa.',
      conteudo: [
        '# gerar-imagem',
        'Use a ferramenta gerar_imagem com um `prompt` detalhado (assunto, estilo, cores, composição, iluminação) sempre que a pessoa pedir uma imagem nova. O app chama o modelo de imagem configurado no OpenRouter e mostra a imagem gerada na conversa.',
        '- Se a pessoa pedir formato, passe `proporcao` (ex.: "1:1", "16:9", "9:16") e `estilo` quando fizer sentido.',
        '- Limite honesto: gerar imagem consome créditos do OpenRouter e depende de chave + modelo de imagem configurado. Se retornar erro, mostre o erro e sugira conferir chave/modelo — nunca finja que gerou nem descreva uma imagem que não voltou.',
        '- Para editar/recortar uma imagem que a pessoa já anexou, prefira @recorta-e-cola; gerar_imagem cria do zero a partir do prompt.'
      ].join('\n')
    },
    'codigo-para-midia': {
      descricao: 'Transforma código em vídeo animado de terminal ou em áudio narrado (áudio via OpenRouter consome créditos).',
      conteudo: [
        '# codigo-para-midia',
        'Use a ferramenta codigo_para_midia para transformar código/texto em mídia: `formato: "video"` gera uma animação de terminal digitando o código; `formato: "audio"` gera narração do roteiro/explicação.',
        '- Passe `codigo` (o trecho completo), `titulo` curto e, para áudio, `narracao` com o texto falado em português, natural e sem ler símbolos um por um.',
        '- Limites honestos: a narração usa modelo de áudio do OpenRouter e consome créditos (precisa de chave e modelo de áudio configurado); sem isso, entregue o roteiro em texto e avise o limite. O vídeo é uma animação gerada no navegador pelo app — o formato de exportação é o que o app suportar, e se a exportação falhar, reporte o erro em vez de prometer um arquivo.',
        '- Nunca afirme que o vídeo/áudio foi gerado se a ferramenta não retornou sucesso.'
      ].join('\n')
    }
  };

  function seedBuiltins(state) {
    ensureState(state);
    var out = [];
    Object.keys(BUILTINS).forEach(function (nome) {
      var b = BUILTINS[nome];
      var ext = find(state, 'plugin', nome);
      if (!ext) {
        ext = {
          id: 'builtin-plugin-' + nome, tipo: 'plugin', nome: nome,
          fonte: 'builtin', descricao: b.descricao, conteudo: b.conteudo,
          enabled: true, pinned: false, builtin: true, instaladaEm: agora()
        };
        state.extensions.push(ext);
      } else {
        // Já existe: garante a marca e preenche o que faltar, sem desfazer
        // enabled/pinned que a pessoa escolheu nem apagar edição dela.
        ext.builtin = true;
        if (!ext.descricao) ext.descricao = b.descricao;
        if (!ext.conteudo) ext.conteudo = b.conteudo;
        if (!ext.fonte) ext.fonte = 'builtin';
      }
      out.push(ext);
    });
    return out;
  }

  // ------------------------------------------------------------ CRUD base
  function list(state, tipo) {
    ensureState(state);
    return state.extensions
      .filter(function (e) { return !tipo || e.tipo === tipo; })
      .slice()
      .sort(function (a, b) {
        return ((b.pinned ? 1 : 0) - (a.pinned ? 1 : 0)) ||
          String(a.nome).localeCompare(String(b.nome));
      });
  }
  function find(state, tipo, nome) {
    ensureState(state);
    var n = trySafeName(nome);
    if (!n) return null;
    for (var i = 0; i < state.extensions.length; i++) {
      var e = state.extensions[i];
      if ((!tipo || e.tipo === tipo) && trySafeName(e.nome) === n) return e;
    }
    return null;
  }
  function byId(state, id) {
    ensureState(state);
    for (var i = 0; i < state.extensions.length; i++) {
      if (state.extensions[i].id === id) return state.extensions[i];
    }
    return null;
  }
  function remove(state, id) {
    ensureState(state);
    var ext = byId(state, id);
    if (!ext) throw new Error('Extensão não encontrada para remover.');
    if (ext.builtin) {
      throw new Error('"' + ext.nome + '" é pré-instalado: dá para desligar, mas não remover.');
    }
    state.extensions = state.extensions.filter(function (e) { return e.id !== id; });
    mcpCache.delete(cacheKey(ext));
    return ext;
  }
  function setEnabled(state, id, bool) {
    var ext = byId(state, id);
    if (!ext) throw new Error('Extensão não encontrada.');
    ext.enabled = !!bool;
    return ext;
  }
  function setPinned(state, id, bool) {
    var ext = byId(state, id);
    if (!ext) throw new Error('Extensão não encontrada.');
    ext.pinned = !!bool;
    return ext;
  }
  // Cria ou atualiza preservando id/enabled/pinned/instaladaEm quando já
  // existe uma extensão do mesmo tipo+nome (reinstalar não reseta escolhas).
  function upsert(state, dados) {
    ensureState(state);
    var nome = safeName(dados.nome);
    var ext = find(state, dados.tipo, nome);
    if (!ext) {
      ext = {
        id: dados.id || novoId(dados.tipo, nome), tipo: dados.tipo, nome: nome,
        enabled: dados.enabled !== false, pinned: !!dados.pinned,
        instaladaEm: agora()
      };
      state.extensions.push(ext);
    } else {
      ext.atualizadaEm = agora();
    }
    ['fonte', 'descricao', 'conteudo', 'arquivos', 'url', 'transporte', 'token', 'builtin']
      .forEach(function (k) { if (dados[k] !== undefined) ext[k] = dados[k]; });
    return ext;
  }

  // ------------------------------------------------------------- SKILL.md
  // Frontmatter YAML simples: name/description (aspas e bloco > ou | ok).
  function parseSkillMd(texto) {
    var t = String(texto || '').replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');
    var meta = {};
    var corpo = t;
    var m = t.match(/^---\n([\s\S]*?)\n---[ \t]*\n?/);
    if (m) {
      corpo = t.slice(m[0].length);
      var linhas = m[1].split('\n');
      for (var i = 0; i < linhas.length; i++) {
        var kv = linhas[i].match(/^([\w-]+):[ \t]*(.*)$/);
        if (!kv) continue;
        var chave = kv[1].toLowerCase();
        var valor = kv[2].trim();
        if (valor === '>' || valor === '|' || valor === '>-' || valor === '|-') {
          var bloco = [];
          while (i + 1 < linhas.length && /^\s+\S/.test(linhas[i + 1])) {
            bloco.push(linhas[++i].trim());
          }
          valor = bloco.join(valor[0] === '>' ? ' ' : '\n');
        }
        meta[chave] = valor.replace(/^["']|["']$/g, '').trim();
      }
    }
    return {
      nome: meta.name || '',
      descricao: meta.description || '',
      conteudo: corpo.trim()
    };
  }

  function installFromText(state, opts) {
    ensureState(state);
    opts = opts || {};
    var tipo = opts.tipo || 'skill';
    if (tipo === 'connector') throw new Error('Connector não instala por texto: use addConnector com a URL MCP.');
    if (tipo !== 'plugin' && tipo !== 'skill') throw new Error('Tipo inválido: use "plugin" ou "skill".');
    var texto = String(opts.texto || '');
    if (!texto.trim()) throw new Error('Texto vazio: nada para instalar.');
    if (texto.length > MAX_BYTES) throw new Error('Texto grande demais (' + fmtMB(texto.length) + '; limite ~7,5 MB).');

    var nome = opts.nome, descricao = opts.descricao || '', conteudo = texto.trim();
    var arquivoPrincipal = tipo === 'skill' ? 'SKILL.md' : 'PLUGIN.md';
    if (tipo === 'skill') {
      var parsed = parseSkillMd(texto);
      nome = nome || parsed.nome;
      descricao = descricao || parsed.descricao;
      conteudo = parsed.conteudo || conteudo;
    }
    if (!nome) throw new Error('Dê um nome para a ' + (tipo === 'skill' ? 'skill' : 'extensão') + ' (ou name: no frontmatter do SKILL.md).');
    if (!descricao) descricao = primeiraLinhaUtil(conteudo);
    return upsert(state, {
      tipo: tipo, nome: nome, fonte: opts.fonte || 'local',
      descricao: descricao, conteudo: conteudo,
      arquivos: [{ path: arquivoPrincipal, content: texto }]
    });
  }

  function addConnector(state, opts) {
    ensureState(state);
    opts = opts || {};
    var nome = safeName(opts.nome);
    var url = String(opts.url || '').trim();
    if (!/^https?:\/\//i.test(url)) {
      throw new Error('URL do connector inválida: precisa começar com https:// (endpoint MCP HTTP).');
    }
    var transporte = String(opts.transporte || 'http').toLowerCase();
    if (transporte === 'streamable-http' || transporte === 'streamable') transporte = 'http';
    if (transporte !== 'http') {
      throw new Error('Transporte "' + transporte + '" não é suportado no navegador: use um endpoint MCP HTTP/streamable (SSE puro, com GET /sse + POST /messages, não funciona aqui).');
    }
    var ext = upsert(state, {
      tipo: 'connector', nome: nome, fonte: url, url: url,
      transporte: transporte,
      token: opts.token ? String(opts.token) : undefined,
      descricao: opts.descricao || ('Connector MCP em ' + url),
      conteudo: 'Connector MCP #' + nome + ' (' + url + '). As ferramentas dele aparecem como mcp__' + nome + '__<ferramenta> quando ele estiver ativo.'
    });
    if (!opts.token) delete ext.token;
    mcpCache.delete(cacheKey(ext)); // URL/token podem ter mudado
    return ext;
  }

  // ------------------------------------------------- instalar de repo GitHub
  // Aceita "dono/repo", URL do GitHub e URL com /tree/<branch>[/subpasta].
  function parseRepoFonte(fonte) {
    var s = String(fonte || '').trim()
      .replace(/^git@github\.com:/i, '')
      .replace(/\.git$/i, '');
    var branch = null, subpath = '';
    var tree = s.match(/^https?:\/\/github\.com\/([\w.-]+)\/([\w.-]+)\/tree\/([^/]+)(?:\/(.+?))?\/?$/i);
    if (tree) {
      branch = decodeURIComponent(tree[3]);
      subpath = (tree[4] || '').replace(/\/+$/, '');
      return { full: tree[1] + '/' + tree[2], branch: branch, subpath: subpath };
    }
    var m = s.replace(/^https?:\/\/github\.com\//i, '').replace(/\/+$/, '')
      .match(/^([\w.-]+)\/([\w.-]+)$/);
    if (!m) return null;
    return { full: m[1] + '/' + m[2], branch: null, subpath: '' };
  }
  function fonteDoRepo(repo, branch, subpath) {
    if (!branch && !subpath) return repo.full;
    return 'https://github.com/' + repo.full + '/tree/' + branch +
      (subpath ? '/' + subpath : '');
  }

  function ghHeaders(state) {
    var h = {
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28'
    };
    var token = state && state.settings && state.settings.githubToken;
    if (token) h.Authorization = 'Bearer ' + token;
    return h;
  }
  function erroRede(e, contexto) {
    return new Error(contexto + ': falha de rede/CORS (' +
      (e && e.message ? e.message : e) + '). Confira a conexão; se estiver ' +
      'abrindo o arquivo local (file://) ou numa WebView, o servidor pode ' +
      'bloquear a origem — tente de novo ou sirva a página por https.');
  }
  async function ghJson(state, path, contexto) {
    var res;
    try {
      res = await fetch('https://api.github.com' + path, { headers: ghHeaders(state) });
    } catch (e) { throw erroRede(e, contexto || 'GitHub'); }
    var text = await res.text();
    var json = null;
    try { json = text ? JSON.parse(text) : null; } catch (_) { /* corpo não-JSON */ }
    if (!res.ok) {
      var msg = (json && json.message) || text.slice(0, 200);
      var restante = res.headers.get('x-ratelimit-remaining');
      if (res.status === 403 || res.status === 429) {
        if (restante === '0' || /rate limit/i.test(msg)) {
          var reset = Number(res.headers.get('x-ratelimit-reset') || 0);
          var quando = reset ? ' Libera às ' + new Date(reset * 1000).toLocaleTimeString('pt-BR') + '.' : '';
          throw new Error('Limite de requisições da API do GitHub atingido (sem login são 60/hora).' + quando +
            ' Faça login no GitHub nas configurações para aumentar o limite.');
        }
        throw new Error('GitHub recusou o acesso (403): ' + msg + '. Se o repo for privado, faça login no GitHub primeiro.');
      }
      if (res.status === 404) {
        throw new Error('Não encontrado no GitHub (404): ' + msg + '. Confira dono/repo — repo privado também responde 404 sem login/token com acesso.');
      }
      if (res.status === 401) throw new Error('Token do GitHub inválido ou expirado (401). Faça login de novo nas configurações.');
      if (res.status === 409 && /empty/i.test(msg)) throw new Error('O repositório está vazio; nada para instalar.');
      var err = new Error('GitHub respondeu ' + res.status + ': ' + msg);
      err.status = res.status;
      throw err;
    }
    return json;
  }

  var TEXT_EXT = /\.(md|markdown|txt|json|js|mjs|cjs|ts|tsx|jsx|py|lua|luau|yml|yaml|toml)$/i;
  var SEM_EXT_OK = /(^|\/)(README|LICENSE|LICENCE|NOTICE|Makefile|Dockerfile)$/i;
  function arquivoDeTexto(path) {
    if (/(^|\/)(node_modules|\.git|dist|build|vendor)\//.test(path)) return false;
    if (/(^|\/)\.DS_Store$/.test(path)) return false;
    return TEXT_EXT.test(path) || SEM_EXT_OK.test(path);
  }
  // Categorias que importam num plugin (manifesto/README/skills/commands/
  // agents/referências/scripts). Usado para enxugar repo grande demais.
  function arquivoRelevantePlugin(path) {
    return /(^|\/)(\.claude-plugin|skills|commands|agents|references|referencias|docs|scripts|hooks)\//i.test(path) ||
      /^[^/]+\.(md|markdown|txt|json|toml|yml|yaml)$/i.test(path) ||
      SEM_EXT_OK.test(path);
  }
  function dentroDaSubpasta(path, subpath) {
    return !subpath || path === subpath || path.indexOf(subpath + '/') === 0;
  }
  function semSubpasta(path, subpath) {
    return subpath && path.indexOf(subpath + '/') === 0
      ? path.slice(subpath.length + 1) : path;
  }

  async function baixarArquivo(state, repo, branch, item) {
    // raw.githubusercontent.com não consome o limite da API (60/h sem login)
    // e libera CORS; com token, funciona também para repo privado.
    var rawUrl = 'https://raw.githubusercontent.com/' + repo.full + '/' +
      branch.split('/').map(encodeURIComponent).join('/') + '/' +
      item.path.split('/').map(encodeURIComponent).join('/');
    var headers = {};
    var token = state && state.settings && state.settings.githubToken;
    if (token) headers.Authorization = 'Bearer ' + token;
    try {
      var res = await fetch(rawUrl, { headers: headers });
      if (res.ok) return await res.text();
      if (!token) throw new Error('raw respondeu ' + res.status);
    } catch (e) {
      if (!token) throw e;
      // com token, tenta o blob da API antes de desistir
    }
    var blob = await ghJson(state, '/repos/' + repo.full + '/git/blobs/' + item.sha,
      'Baixando ' + item.path);
    if (!blob || blob.encoding !== 'base64' || typeof blob.content !== 'string') {
      throw new Error('Não consegui baixar ' + item.path + ' (resposta inesperada da API do GitHub).');
    }
    var bin = atob(blob.content.replace(/\n/g, ''));
    var bytes = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder('utf-8').decode(bytes);
  }

  async function baixarEmParalelo(state, repo, branch, itens, onProgress) {
    var arquivos = new Array(itens.length);
    var proximo = 0, feitos = 0, bytes = 0;
    var totalBytes = itens.reduce(function (s, t) { return s + (t.size || 0); }, 0);
    function progresso() {
      if (typeof onProgress === 'function') {
        try { onProgress({ feitos: feitos, total: itens.length, bytes: bytes, totalBytes: totalBytes }); } catch (_) {}
      }
    }
    progresso();
    async function trabalhador() {
      while (proximo < itens.length) {
        var idx = proximo++;
        var item = itens[idx];
        var content = await baixarArquivo(state, repo, branch, item);
        arquivos[idx] = { path: item.path, content: content };
        feitos++; bytes += item.size || content.length;
        progresso();
      }
    }
    var trabalhadores = [];
    for (var w = 0; w < Math.min(8, itens.length); w++) trabalhadores.push(trabalhador());
    await Promise.all(trabalhadores); // qualquer falha cancela a instalação inteira
    return arquivos;
  }

  function checarTetos(itens, full) {
    var total = itens.reduce(function (s, t) { return s + (t.size || 0); }, 0);
    if (itens.length > MAX_FILES) {
      throw new Error('São ' + itens.length + ' arquivos de texto relevantes em ' + full +
        ' (limite ' + MAX_FILES + '). Instalação cancelada — tente a URL de uma subpasta: https://github.com/' + full + '/tree/<branch>/<pasta>.');
    }
    if (total > MAX_BYTES) {
      throw new Error('São ' + fmtMB(total) + ' de texto relevante em ' + full +
        ' (limite ~7,5 MB). Instalação cancelada — tente a URL de uma subpasta: https://github.com/' + full + '/tree/<branch>/<pasta>.');
    }
    return total;
  }

  async function installFromRepo(state, opts, onProgress) {
    ensureState(state);
    opts = opts || {};
    var tipo = opts.tipo || 'plugin';
    if (tipo === 'connector') throw new Error('Connector não instala de repo: use addConnector com a URL MCP.');
    if (tipo !== 'plugin' && tipo !== 'skill') throw new Error('Tipo inválido: use "plugin" ou "skill".');
    var repo = parseRepoFonte(opts.fonte);
    if (!repo) {
      throw new Error('Fonte inválida: use "dono/repo" ou a URL do GitHub (ex.: https://github.com/dono/repo).');
    }

    var info = await ghJson(state, '/repos/' + repo.full, 'Buscando o repositório');
    var branch = repo.branch || info.default_branch;
    if (!branch) throw new Error('Não consegui descobrir a branch padrão de ' + repo.full + ' (repo vazio?).');
    var arvore = await ghJson(state,
      '/repos/' + repo.full + '/git/trees/' + encodeURIComponent(branch) + '?recursive=1',
      'Listando os arquivos do repositório');
    if (arvore && arvore.truncated) {
      throw new Error('O repositório ' + repo.full + ' é grande demais: a árvore de arquivos veio truncada da API. Tente a URL de uma subpasta.');
    }
    var blobs = ((arvore && arvore.tree) || []).filter(function (t) {
      return t.type === 'blob' && dentroDaSubpasta(t.path, repo.subpath) && arquivoDeTexto(t.path);
    });
    if (!blobs.length) {
      throw new Error('Nenhum arquivo de texto relevante (md, txt, json, js, ts, py, lua, yml, toml…) em ' + repo.full + '.');
    }

    var itens, skillDirs = null;
    if (tipo === 'skill') {
      var skillMds = blobs.filter(function (t) { return /(^|\/)SKILL\.md$/i.test(t.path); });
      if (!skillMds.length) {
        throw new Error('Nenhum SKILL.md encontrado em ' + repo.full + '. Para instalar como plugin, use o tipo plugin.');
      }
      skillDirs = skillMds.map(function (t) {
        return t.path.replace(/\/?SKILL\.md$/i, '');
      });
      // Se pediram uma skill pelo nome e a pasta bate, baixa só ela.
      if (opts.nome) {
        var alvo = trySafeName(opts.nome);
        var filtrados = skillDirs.filter(function (d) {
          return trySafeName(d.split('/').pop() || repo.full.split('/')[1]) === alvo;
        });
        if (filtrados.length) skillDirs = filtrados;
      }
      itens = blobs.filter(function (t) {
        return skillDirs.some(function (d) { return d === '' || t.path.indexOf(d + '/') === 0; });
      });
    } else {
      itens = blobs;
      var totalBlobs = blobs.reduce(function (s, t) { return s + (t.size || 0); }, 0);
      if (blobs.length > MAX_FILES || totalBlobs > MAX_BYTES) {
        // Repo pesado: enxuga para manifesto/README/skills/commands/agents/
        // referências/scripts antes de desistir pelos tetos.
        itens = blobs.filter(function (t) { return arquivoRelevantePlugin(semSubpasta(t.path, repo.subpath)); });
      }
    }
    checarTetos(itens, repo.full);

    var baixados = await baixarEmParalelo(state, repo, branch, itens, onProgress);
    var fonte = fonteDoRepo(repo, repo.branch ? branch : null, repo.subpath);
    var criadas = [];

    if (tipo === 'skill') {
      var encontrados = [];
      skillDirs.forEach(function (dir) {
        var arquivos = baixados
          .filter(function (a) { return dir === '' || a.path.indexOf(dir + '/') === 0; })
          .map(function (a) {
            return { path: dir === '' ? semSubpasta(a.path, repo.subpath) : a.path.slice(dir.length + 1), content: a.content };
          });
        var skillMd = arquivos.filter(function (a) { return /^SKILL\.md$/i.test(a.path); })[0];
        if (!skillMd) return;
        var parsed = parseSkillMd(skillMd.content);
        var nome = parsed.nome ||
          (dir === '' ? repo.full.split('/')[1] : dir.split('/').pop());
        encontrados.push(nome);
        if (opts.nome && trySafeName(nome) !== trySafeName(opts.nome) &&
            trySafeName(dir.split('/').pop() || '') !== trySafeName(opts.nome)) return;
        criadas.push(upsert(state, {
          tipo: 'skill', nome: nome, fonte: fonte,
          descricao: parsed.descricao || primeiraLinhaUtil(parsed.conteudo),
          conteudo: parsed.conteudo, arquivos: arquivos
        }));
      });
      if (!criadas.length) {
        throw new Error('Skill "' + opts.nome + '" não encontrada em ' + repo.full +
          '. Skills lá: ' + (encontrados.join(', ') || 'nenhuma') + '.');
      }
      return criadas;
    }

    // plugin: um só, com todos os arquivos baixados
    var arquivosPlugin = baixados.map(function (a) {
      return { path: semSubpasta(a.path, repo.subpath), content: a.content };
    });
    function acharArquivo(re) {
      return arquivosPlugin.filter(function (a) { return re.test(a.path); })[0] || null;
    }
    var manifesto = acharArquivo(/(^|\/)\.claude-plugin\/plugin\.json$/i) ||
      acharArquivo(/^plugin\.json$/i);
    var meta = {};
    if (manifesto) { try { meta = JSON.parse(manifesto.content) || {}; } catch (_) {} }
    var principal = acharArquivo(/^PLUGIN\.md$/i) || acharArquivo(/^README\.md$/i) ||
      acharArquivo(/^CLAUDE\.md$/i) || acharArquivo(/\.md$/i) || manifesto;
    var nomePlugin = opts.nome || meta.name || repo.full.split('/')[1];
    var descricaoPlugin = meta.description || info.description ||
      (principal ? primeiraLinhaUtil(principal.content) : '');
    criadas.push(upsert(state, {
      tipo: 'plugin', nome: nomePlugin, fonte: fonte,
      descricao: String(descricaoPlugin || '').slice(0, 300),
      conteudo: principal ? principal.content : '',
      arquivos: arquivosPlugin
    }));
    return criadas;
  }

  async function reinstall(state, id, onProgress) {
    ensureState(state);
    var ext = byId(state, id);
    if (!ext) throw new Error('Extensão não encontrada para reinstalar.');

    if (ext.builtin && BUILTINS[ext.nome]) {
      ext.descricao = BUILTINS[ext.nome].descricao;
      ext.conteudo = BUILTINS[ext.nome].conteudo;
      ext.atualizadaEm = agora();
      return [ext]; // enabled/pinned preservados
    }
    if (ext.tipo === 'connector') {
      var teste = await testConnector(ext); // testa de novo (e grava ultimoTeste)
      if (!teste.ok) throw new Error('Connector #' + ext.nome + ' não respondeu: ' + teste.erro);
      return [ext];
    }
    if (parseRepoFonte(ext.fonte)) {
      // Baixa de novo; upsert preserva id/enabled/pinned.
      return installFromRepo(state,
        { tipo: ext.tipo, fonte: ext.fonte, nome: ext.nome }, onProgress);
    }
    // Sugestão local conhecida: restaura o conteúdo pronto.
    var sugestao = SUGGESTIONS.filter(function (s) {
      return s.tipo === ext.tipo && s.nome === ext.nome && s.conteudo;
    })[0];
    if (sugestao) {
      return [installFromText(state, {
        tipo: ext.tipo, nome: ext.nome, texto: sugestao.conteudo, fonte: 'local'
      })];
    }
    throw new Error('"' + ext.nome + '" foi instalada por texto/local e não tem repo para baixar de novo. Edite o conteúdo ou instale de novo pelo texto.');
  }

  // -------------------------------------------------- ativas e contexto
  // mentions: array de '@nome'/'&nome'/'#nome'/'nome' ou {tipo,nome}.
  function parseMentions(mentions) {
    if (!mentions) return [];
    if (typeof mentions === 'string') mentions = mentions.split(/[\s,]+/).filter(Boolean);
    if (!Array.isArray(mentions)) return [];
    return mentions.map(function (m) {
      if (m && typeof m === 'object') {
        return { tipo: m.tipo || null, nome: trySafeName(m.nome || m.name || '') };
      }
      var s = String(m || '').trim();
      var tipo = null;
      if (s[0] === '@') tipo = 'plugin';
      else if (s[0] === '&') tipo = 'skill';
      else if (s[0] === '#') tipo = 'connector';
      return { tipo: tipo, nome: trySafeName(s) };
    }).filter(function (m) { return m.nome; });
  }

  // Ativas = fixadas E habilitadas + mencionadas (mencionar ativa mesmo se
  // estiver desligada: foi um pedido explícito nesta mensagem).
  function activeFor(state, mentions) {
    ensureState(state);
    var mencionadas = parseMentions(mentions);
    var ativas = state.extensions.filter(function (e) {
      if (e.pinned && e.enabled) return true;
      return mencionadas.some(function (m) {
        return m.nome === trySafeName(e.nome) && (!m.tipo || m.tipo === e.tipo);
      });
    });
    return ativas.sort(function (a, b) {
      return (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0);
    });
  }

  // Texto para o system prompt. Carrega o conteúdo principal (SKILL.md/
  // README/manifesto já está em ext.conteudo) até caber no orçamento; o
  // resto dos arquivos é listado para leitura sob demanda (ext_read_file).
  function contextText(state, mentions, budgetChars) {
    ensureState(state);
    var budget = Math.max(500, budgetChars || 24000);
    var ativas = activeFor(state, mentions);
    if (!ativas.length) return '';

    var partes = [];
    var usado = 0;
    function empurrar(texto) {
      if (usado >= budget) return false;
      var t = String(texto || '');
      if (usado + t.length > budget) t = t.slice(0, budget - usado);
      if (t) { partes.push(t); usado += t.length; }
      return usado < budget;
    }

    empurrar('Extensões ativas nesta conversa (siga as instruções delas):\n');
    ativas.forEach(function (ext, idx) {
      var sigil = SIGIL[ext.tipo] || '@';
      var cabecalho = '\n[' + sigil + ext.nome + ' — ' + ext.tipo +
        (ext.descricao ? ': ' + ext.descricao : '') + ']\n';
      if (!empurrar(cabecalho)) return;

      if (ext.tipo === 'connector') {
        var cache = mcpCache.get(cacheKey(ext));
        var nomes = cache && cache.tools
          ? cache.tools.map(function (t) { return 'mcp__' + safeName(ext.nome) + '__' + t.name; })
          : [];
        empurrar('Connector MCP em ' + (ext.url || ext.fonte || '') + '.' +
          (nomes.length
            ? ' Ferramentas: ' + nomes.join(', ') + '.\n'
            : ' Ferramentas MCP dele ficam disponíveis como mcp__' + safeName(ext.nome) + '__<ferramenta>.\n'));
        return;
      }

      var arquivos = Array.isArray(ext.arquivos) ? ext.arquivos : [];
      var restantes = budget - usado;
      var fatia = Math.max(600, Math.floor(restantes / Math.max(1, ativas.length - idx)));
      var conteudo = String(ext.conteudo || '');
      if (conteudo.length > fatia) {
        empurrar(conteudo.slice(0, fatia) +
          '\n[…conteúdo cortado para caber no contexto; leia o arquivo completo com ext_read_file…]\n');
      } else if (conteudo) {
        empurrar(conteudo + '\n');
      }

      if (arquivos.length > 1 || (arquivos.length === 1 && arquivos[0].content.length > conteudo.length)) {
        var lista = arquivos.map(function (a) { return a.path; });
        var textoLista = 'Arquivos desta extensão (' + lista.length + '), não carregados por inteiro: ' +
          lista.slice(0, 80).join(', ') + (lista.length > 80 ? ', …' : '') +
          '\nUse ext_list_files para listar e ext_read_file (extensao: "' + ext.nome +
          '", caminho: "<arquivo>") para ler sob demanda antes de afirmar o que há neles.\n';
        empurrar(textoLista);
      }
    });
    return partes.join('').slice(0, budget);
  }

  // ------------------------------------------------------------------ MCP
  // Cache em memória (nunca no state): ferramentas, sessão e servidor.
  var mcpCache = new Map();
  var mcpNextId = 1;
  // Nome da ferramenta exposta ao modelo -> {extId, remoteName}
  var mcpToolMap = new Map();

  function cacheKey(ext) {
    return (ext && (ext.id || (ext.nome + '|' + (ext.url || '')))) || '';
  }
  function validarConnector(ext) {
    if (!ext || ext.tipo !== 'connector') throw new Error('Connector inválido.');
    if (!/^https?:\/\//i.test(String(ext.url || ''))) {
      throw new Error('Connector #' + ext.nome + ' sem URL MCP válida (https://…).');
    }
    if (ext.transporte && ext.transporte !== 'http') {
      throw new Error('Transporte "' + ext.transporte + '" não é suportado no navegador: use endpoint MCP HTTP/streamable.');
    }
  }

  // JSON-RPC 2.0 via POST. Aceita resposta JSON ou SSE (linhas data:),
  // guarda Mcp-Session-Id quando o servidor manda.
  async function mcpCall(ext, method, params) {
    validarConnector(ext);
    var key = cacheKey(ext);
    var cache = mcpCache.get(key) || {};
    var headers = {
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream'
    };
    if (ext.token) {
      headers.Authorization = /^Bearer\s/i.test(ext.token) ? ext.token : 'Bearer ' + ext.token;
    }
    if (cache.sessionId) headers['Mcp-Session-Id'] = cache.sessionId;

    var id = mcpNextId++;
    var ehNotificacao = String(method).indexOf('notifications/') === 0;
    var res;
    try {
      res = await fetch(ext.url, {
        method: 'POST', headers: headers,
        body: JSON.stringify(ehNotificacao
          ? { jsonrpc: '2.0', method: method, params: params || {} }
          : { jsonrpc: '2.0', id: id, method: method, params: params || {} })
      });
    } catch (e) {
      throw erroRede(e, 'Connector #' + ext.nome);
    }
    var sessao = res.headers.get('mcp-session-id');
    if (sessao) { cache.sessionId = sessao; mcpCache.set(key, cache); }
    var text = await res.text();
    if (ehNotificacao && (res.status === 202 || !text.trim())) return null;
    if (!res.ok) {
      var dica = res.status === 401 || res.status === 403
        ? ' Confira o token do connector.'
        : res.status === 404
          ? ' Confira se a URL é o endpoint MCP certo (muitas vezes termina em /mcp).'
          : '';
      throw new Error('Connector #' + ext.nome + ' respondeu ' + res.status + ': ' +
        text.slice(0, 300) + dica);
    }
    var json = null;
    try { json = JSON.parse(text); } catch (_) {
      // SSE: pega a mensagem com o nosso id; senão a última com result/error.
      var candidatas = [];
      text.split('\n').forEach(function (linha) {
        if (linha.indexOf('data:') === 0) {
          try { candidatas.push(JSON.parse(linha.slice(5).trim())); } catch (_) {}
        }
      });
      json = candidatas.filter(function (c) { return c && c.id === id; })[0] ||
        candidatas.filter(function (c) { return c && (c.result !== undefined || c.error); }).pop() ||
        null;
    }
    if (!json) {
      throw new Error('Connector #' + ext.nome + ' respondeu algo que não é JSON-RPC nem SSE legível. Servidor SSE puro (GET /sse + POST /messages) não é suportado no navegador — use um endpoint HTTP/streamable.');
    }
    if (json.error) {
      throw new Error('Connector #' + ext.nome + ' retornou erro MCP: ' +
        (json.error.message || JSON.stringify(json.error).slice(0, 300)));
    }
    return json.result;
  }

  async function mcpInitialize(ext, forcar) {
    var key = cacheKey(ext);
    var cache = mcpCache.get(key) || {};
    if (cache.initialized && !forcar) return cache.server || null;
    if (forcar) { cache = {}; mcpCache.set(key, cache); }
    var init = await mcpCall(ext, 'initialize', {
      protocolVersion: '2025-03-26',
      capabilities: {},
      clientInfo: { name: 'kaname-code-web', version: '1.0.0' }
    });
    cache = mcpCache.get(key) || {};
    cache.initialized = true;
    cache.server = (init && init.serverInfo) || null;
    mcpCache.set(key, cache);
    // Notificação exigida por servidores streamable; se falhar, segue o jogo.
    try { await mcpCall(ext, 'notifications/initialized', {}); } catch (_) {}
    return cache.server;
  }

  // Ferramentas cruas do servidor [{name,description,inputSchema}], com
  // cache em memória (5 min). Não grava nada na ext/state.
  async function listTools(ext) {
    validarConnector(ext);
    var key = cacheKey(ext);
    var cache = mcpCache.get(key) || {};
    if (cache.tools && Date.now() - (cache.toolsEm || 0) < 5 * 60 * 1000) {
      return cache.tools;
    }
    await mcpInitialize(ext, false);
    var r = await mcpCall(ext, 'tools/list', {});
    var tools = (r && r.tools) || [];
    cache = mcpCache.get(key) || {};
    cache.tools = tools;
    cache.toolsEm = Date.now();
    mcpCache.set(key, cache);
    return tools;
  }

  // Não lança: retorna {ok, ferramentas:[nomes], servidor?, erro?} e grava
  // ext.ultimoTeste (dado simples, pode persistir) para a UI mostrar.
  async function testConnector(ext) {
    try {
      validarConnector(ext);
      var servidor = await mcpInitialize(ext, true);
      var tools = await listTools(ext);
      var resultado = {
        ok: true,
        ferramentas: tools.map(function (t) { return t.name; }),
        servidor: servidor || null
      };
      ext.ultimoTeste = { ok: true, ferramentas: resultado.ferramentas, em: agora() };
      return resultado;
    } catch (e) {
      var erro = e && e.message ? e.message : String(e);
      if (ext && typeof ext === 'object') {
        ext.ultimoTeste = { ok: false, erro: erro, em: agora() };
      }
      return { ok: false, ferramentas: [], erro: erro };
    }
  }

  // ----------------------------------------------------------- ferramentas
  function fn(name, description, properties, required) {
    return {
      type: 'function',
      function: {
        name: name, description: description,
        parameters: { type: 'object', properties: properties || {}, required: required || [] }
      }
    };
  }
  function str(description) { return { type: 'string', description: description }; }
  function num(description) { return { type: 'number', description: description }; }

  var BUILTIN_TOOLS = {
    'recorta-e-cola': function () {
      return fn('recorta_e_cola',
        'Recortar uma região de uma imagem anexada (canvas no navegador, pixel a pixel) e devolver o recorte. Passe a descrição do que recortar e as coordenadas estimadas.',
        {
          descricao: str('o que recortar, ex.: "o botão rosa no canto inferior direito"'),
          x: num('canto esquerdo da região'), y: num('canto superior da região'),
          largura: num('largura da região'), altura: num('altura da região'),
          unidade: { type: 'string', enum: ['percentual', 'pixels'], description: 'percentual = 0–100 da imagem (prefira); pixels = dimensões reais' },
          imagem_indice: num('qual imagem anexada (0 = primeira)')
        }, ['descricao']);
    },
    'olhos': function () {
      return fn('olhos',
        'Analisar/descrever uma imagem anexada com modelo de visão do OpenRouter (consome créditos).',
        {
          pergunta: str('o que observar na imagem (opcional; sem pergunta, descreve em geral)'),
          imagem_indice: num('qual imagem anexada (0 = primeira)')
        });
    },
    'gerar-imagem': function () {
      return fn('gerar_imagem',
        'Gerar uma imagem nova via modelo de imagem do OpenRouter (consome créditos) e mostrar na conversa.',
        {
          prompt: str('descrição detalhada da imagem: assunto, estilo, cores, composição'),
          proporcao: str('proporção desejada, ex.: "1:1", "16:9", "9:16" (opcional)'),
          estilo: str('estilo visual (opcional)')
        }, ['prompt']);
    },
    'codigo-para-midia': function () {
      return fn('codigo_para_midia',
        'Transformar código em vídeo animado de terminal ou em áudio narrado (áudio via OpenRouter consome créditos).',
        {
          codigo: str('código ou texto completo a transformar'),
          formato: { type: 'string', enum: ['video', 'audio'], description: 'video = animação de terminal; audio = narração' },
          titulo: str('título curto (opcional)'),
          narracao: str('texto falado em português, para formato audio (opcional)')
        }, ['codigo', 'formato']);
    }
  };
  var DELEGADAS = {
    recorta_e_cola: 'recorta-e-cola', olhos: 'olhos',
    gerar_imagem: 'gerar-imagem', codigo_para_midia: 'codigo-para-midia'
  };

  function schemaMcp(tool) {
    var s = tool && tool.inputSchema;
    if (!s || typeof s !== 'object') return { type: 'object', properties: {} };
    var copia = JSON.parse(JSON.stringify(s));
    if (!copia.type) copia.type = 'object';
    if (copia.type === 'object' && !copia.properties) copia.properties = {};
    return copia;
  }
  function definicaoMcp(ext, tool) {
    var nomeExposto = 'mcp__' + safeName(ext.nome) + '__' +
      String(tool.name).replace(/[^a-zA-Z0-9_-]+/g, '_');
    mcpToolMap.set(nomeExposto, { extId: ext.id, remoteName: tool.name });
    return {
      type: 'function',
      function: {
        name: nomeExposto,
        description: '[#' + ext.nome + '] ' + (tool.description || tool.name),
        parameters: schemaMcp(tool)
      }
    };
  }

  // Síncrona, só com o cache de MCP já carregado (não faz rede).
  function toolsCached(state, mentions) {
    ensureState(state);
    var ativas = activeFor(state, mentions);
    var out = [];
    var vistos = {};
    function adicionar(def) {
      if (def && !vistos[def.function.name]) {
        vistos[def.function.name] = true;
        out.push(def);
      }
    }
    var temArquivos = ativas.some(function (e) {
      return e.tipo !== 'connector' && Array.isArray(e.arquivos) && e.arquivos.length;
    });
    if (temArquivos) {
      adicionar(fn('ext_list_files',
        'Listar os arquivos de um plugin/skill instalado (para ler sob demanda).',
        { extensao: str('nome da extensão, sem @/&'), tipo: str('"plugin" ou "skill" (opcional)') },
        ['extensao']));
      adicionar(fn('ext_read_file',
        'Ler um arquivo de um plugin/skill instalado sob demanda (plugin pesado não vem inteiro no contexto).',
        {
          extensao: str('nome da extensão, sem @/&'),
          tipo: str('"plugin" ou "skill" (opcional)'),
          caminho: str('caminho do arquivo dentro da extensão'),
          inicio: num('caractere inicial (opcional, para arquivo grande)'),
          limite: num('máximo de caracteres (opcional, padrão 20000)')
        }, ['extensao', 'caminho']));
    }
    ativas.forEach(function (ext) {
      if (ext.tipo === 'plugin' && BUILTIN_TOOLS[ext.nome]) {
        adicionar(BUILTIN_TOOLS[ext.nome]());
      }
      if (ext.tipo === 'connector') {
        var cache = mcpCache.get(cacheKey(ext));
        ((cache && cache.tools) || []).forEach(function (t) {
          adicionar(definicaoMcp(ext, t));
        });
      }
    });
    return out;
  }

  // Assíncrona: busca as ferramentas dos connectors ativos (com cache).
  // Connector fora do ar/CORS é pulado sem quebrar as outras ferramentas;
  // o erro fica em ext.ultimoTeste para a UI avisar.
  async function tools(state, mentions) {
    ensureState(state);
    var connectors = activeFor(state, mentions).filter(function (e) {
      return e.tipo === 'connector';
    });
    await Promise.all(connectors.map(async function (ext) {
      try { await listTools(ext); } catch (e) {
        ext.ultimoTeste = { ok: false, erro: e.message || String(e), em: agora() };
      }
    }));
    return toolsCached(state, mentions);
  }

  // ------------------------------------------------------------- execTool
  function acharExtensao(state, args) {
    var nome = args.extensao || args.nome || args.ext || '';
    var ext = find(state, args.tipo || null, nome);
    if (!ext && args.tipo) ext = find(state, null, nome);
    if (!ext) throw new Error('Extensão "' + nome + '" não encontrada. Confira o nome (sem @/&/#).');
    return ext;
  }
  function execListFiles(state, args) {
    var ext = acharExtensao(state, args);
    var arquivos = Array.isArray(ext.arquivos) ? ext.arquivos : [];
    if (!arquivos.length) {
      return SIGIL[ext.tipo] + ext.nome + ' não tem arquivos separados; o conteúdo dela já está no contexto.';
    }
    return 'Arquivos de ' + SIGIL[ext.tipo] + ext.nome + ' (' + arquivos.length + '):\n' +
      arquivos.map(function (a) {
        return '- ' + a.path + ' (' + String(a.content || '').length + ' caracteres)';
      }).join('\n');
  }
  function execReadFile(state, args) {
    var ext = acharExtensao(state, args);
    var caminho = String(args.caminho || args.path || '').replace(/^\.\//, '');
    if (!caminho) throw new Error('Informe o caminho do arquivo dentro da extensão.');
    var arquivos = Array.isArray(ext.arquivos) ? ext.arquivos : [];
    var arquivo = arquivos.filter(function (a) { return a.path === caminho; })[0] ||
      arquivos.filter(function (a) { return a.path.toLowerCase() === caminho.toLowerCase(); })[0];
    if (!arquivo) {
      var base = caminho.split('/').pop().toLowerCase();
      var porBase = arquivos.filter(function (a) {
        return a.path.split('/').pop().toLowerCase() === base;
      });
      if (porBase.length === 1) arquivo = porBase[0];
    }
    var conteudo;
    if (arquivo) conteudo = String(arquivo.content || '');
    else if (!arquivos.length && /^(SKILL|PLUGIN|README)\.md$/i.test(caminho)) {
      conteudo = String(ext.conteudo || '');
    } else {
      throw new Error('Arquivo "' + caminho + '" não existe em ' + SIGIL[ext.tipo] + ext.nome +
        '. Use ext_list_files para ver os caminhos certos.');
    }
    var inicio = Math.max(0, Math.floor(args.inicio || 0));
    var limite = Math.min(60000, Math.max(500, Math.floor(args.limite || 20000)));
    var trecho = conteudo.slice(inicio, inicio + limite);
    var nota = conteudo.length > inicio + trecho.length
      ? '\n[…cortado: mostrando caracteres ' + inicio + '–' + (inicio + trecho.length) +
        ' de ' + conteudo.length + '; chame de novo com inicio=' + (inicio + trecho.length) + ' para continuar…]'
      : '';
    return '[' + SIGIL[ext.tipo] + ext.nome + ' :: ' + (arquivo ? arquivo.path : caminho) + ']\n' + trecho + nota;
  }
  function textoResultadoMcp(resultado) {
    if (resultado == null) return '(connector respondeu vazio)';
    var partes = [];
    if (Array.isArray(resultado.content)) {
      resultado.content.forEach(function (c) {
        if (!c) return;
        if (c.type === 'text') partes.push(String(c.text || ''));
        else if (c.type === 'image') partes.push('[imagem retornada pelo connector: ' + (c.mimeType || 'imagem') + ']');
        else if (c.type === 'resource' && c.resource) {
          partes.push(String(c.resource.text || ('[recurso ' + (c.resource.uri || '') + ']')));
        } else partes.push(JSON.stringify(c).slice(0, 2000));
      });
    }
    if (resultado.structuredContent !== undefined) {
      partes.push(JSON.stringify(resultado.structuredContent, null, 2));
    }
    if (!partes.length) partes.push(JSON.stringify(resultado, null, 2));
    var texto = partes.join('\n');
    return resultado.isError ? 'Erro retornado pelo connector: ' + texto : texto;
  }
  async function execMcp(state, name, args) {
    var mapa = mcpToolMap.get(name);
    var ext = null, remoteName = null;
    if (mapa) {
      ext = byId(state, mapa.extId);
      remoteName = mapa.remoteName;
    }
    if (!ext) {
      // Sem mapa (ex.: cache limpo): mcp__<connector>__<ferramenta>
      var partes = name.split('__');
      if (partes.length < 3) throw new Error('Ferramenta MCP inválida: ' + name);
      var nomeConnector = partes[1];
      remoteName = partes.slice(2).join('__');
      ext = state.extensions.filter(function (e) {
        return e.tipo === 'connector' && trySafeName(e.nome) === trySafeName(nomeConnector);
      })[0] || null;
    }
    if (!ext) throw new Error('Connector da ferramenta ' + name + ' não está instalado.');
    // Sem checar enabled aqui: a ferramenta só é oferecida com o connector
    // ativo (fixado+habilitado ou mencionado), então quem chama já decidiu.
    await mcpInitialize(ext, false);
    var resultado = await mcpCall(ext, 'tools/call', { name: remoteName, arguments: args || {} });
    return textoResultadoMcp(resultado);
  }

  // Retorna string (resultado para o modelo) ou {delegar, args} nas builtin,
  // cuja execução real é do app.js: recorta_e_cola (canvas), gerar_imagem e
  // olhos/codigo_para_midia (OpenRouter). ctx é livre para o app (ex.:
  // imagens anexadas); aqui ele não é necessário.
  async function execTool(state, name, args, ctx) {
    ensureState(state);
    if (typeof args === 'string') {
      try { args = args.trim() ? JSON.parse(args) : {}; } catch (_) {
        throw new Error('Argumentos da ferramenta ' + name + ' não são JSON válido.');
      }
    }
    args = args || {};
    if (name === 'ext_list_files') return execListFiles(state, args);
    if (name === 'ext_read_file') return execReadFile(state, args);
    if (String(name).indexOf('mcp__') === 0) return execMcp(state, name, args);
    if (DELEGADAS[name]) {
      if (name === 'gerar_imagem' && !String(args.prompt || '').trim()) {
        throw new Error('gerar_imagem precisa de um prompt.');
      }
      if (name === 'codigo_para_midia' && !String(args.codigo || '').trim()) {
        throw new Error('codigo_para_midia precisa do código.');
      }
      if (name === 'recorta_e_cola' && !String(args.descricao || '').trim() &&
          args.x === undefined && args.y === undefined) {
        throw new Error('recorta_e_cola precisa da descrição do que recortar ou das coordenadas.');
      }
      return { delegar: name, args: args };
    }
    throw new Error('Ferramenta desconhecida: ' + name);
  }

  root.KC.ext = {
    SUGGESTIONS: SUGGESTIONS,
    BUILTINS: BUILTINS,
    MAX_BYTES: MAX_BYTES,
    MAX_FILES: MAX_FILES,
    safeName: safeName,
    seedBuiltins: seedBuiltins,
    list: list,
    find: find,
    remove: remove,
    setEnabled: setEnabled,
    setPinned: setPinned,
    installFromRepo: installFromRepo,
    installFromText: installFromText,
    addConnector: addConnector,
    reinstall: reinstall,
    parseSkillMd: parseSkillMd,
    activeFor: activeFor,
    contextText: contextText,
    mcpCall: mcpCall,
    testConnector: testConnector,
    listTools: listTools,
    tools: tools,
    toolsCached: toolsCached,
    execTool: execTool
  };
})();
