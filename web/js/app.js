'use strict';
/* Kaname Code web — interface e amarração (core + github + extensions).
   Sem modelo Kaname/Muse: só modelos do OpenRouter escolhidos pelo usuário. */
(function () {
  var core = window.KC.core, gh = window.KC.github, ext = window.KC.ext;
  var $ = function (id) { return document.getElementById(id); };
  var esc = core.md.escapeHtml;

  var state = core.load();
  ext.seedBuiltins(state);
  if (!state.sessions.length) core.novaSessao(state);
  core.save(state);

  var pendentes = []; // anexos aguardando envio {nome,tipo,dataUrl?,texto?}
  var modelosCache = [];
  var filtroModelo = 'todos';
  var abortCtrl = null;
  var respondendo = false;
  var deviceTimer = null;

  function sessao() { return core.sessaoAtiva(state); }
  function salvar() { core.save(state); }
  function el(html) { var d = document.createElement('div'); d.innerHTML = html; return d.firstElementChild; }

  /* ---------- render geral ---------- */
  function renderStatus(extra) {
    var s = sessao(), uso = s.uso || {};
    var partes = ['✻ ' + state.settings.model];
    if (uso.promptTokens || uso.completionTokens) partes.push(((uso.promptTokens || 0) + (uso.completionTokens || 0)).toLocaleString('pt-BR') + ' tokens');
    if (uso.custo) partes.push('$' + Number(uso.custo).toFixed(4));
    partes.push(s.repo ? ('🐙 ' + s.repo + (s.branch ? '@' + s.branch : '')) : 'sem repo');
    if (extra) partes.push(extra);
    $('status').textContent = partes.join(' · ');
    $('pilulaModelo').textContent = state.settings.model.split('/').pop();
    $('pilulaModelo').title = state.settings.model;
    $('pilulaRepo').textContent = s.repo ? s.repo.split('/').pop() : 'sem repo';
    $('pilulaRepo').title = s.repo || 'Escolher repo deste chat';
    $('bvModelo').textContent = state.settings.model;
    $('bvModo').textContent = (core.MODES[state.settings.mode] || {}).nome || state.settings.mode;
    $('bvRepo').textContent = s.repo || 'nenhum (toque em + → Escolher repo)';
  }

  function renderChips() {
    var s = sessao(), chips = [];
    if (s.repo) chips.push('<span class="chip">🐙 ' + esc(s.repo) + (s.branch ? ' @' + esc(s.branch) : '') + '</span>');
    ext.list(state).filter(function (e) { return e.pinned && e.enabled; }).forEach(function (e) {
      var simbolo = e.tipo === 'plugin' ? '@' : e.tipo === 'skill' ? '&' : '#';
      chips.push('<span class="chip">' + simbolo + esc(e.nome) + ' 📌</span>');
    });
    $('chipsAtivos').innerHTML = chips.join('');
  }

  function destacarMencoes(texto) {
    return esc(texto).replace(/(^|\s)([@&#][a-z0-9][a-z0-9-_]*)/gi, '$1<span class="mencao">$2</span>');
  }

  function htmlMensagem(m) {
    var quem = m.role === 'user' ? 'você' : m.role === 'assistant' ? ('Kaname Code' + (m.modelo ? ' · ' + m.modelo : '')) : m.role === 'tool' ? 'ferramenta' : 'sistema';
    var classe = m.role === 'user' ? 'usuario' : m.role === 'assistant' ? 'assistente' : m.role === 'tool' ? 'ferramenta' : (m.erro ? 'erro' : 'sistema');
    var corpo;
    if (m.role === 'assistant') corpo = core.md.renderMarkdown(m.content || '');
    else if (m.role === 'tool') corpo = '<span class="tool-chip">' + esc(m.content || '') + '</span>';
    else corpo = destacarMencoes(m.content || '').replace(/\n/g, '<br>');
    var imgs = '';
    (m.anexos || []).forEach(function (a) {
      if (a.dataUrl && /^image\//.test(a.tipo || '')) imgs += '<img class="anexo-img" alt="' + esc(a.nome) + '" src="' + a.dataUrl + '">';
      else if (a.nome) imgs += '<div class="chip">📎 ' + esc(a.nome) + '</div>';
    });
    if (m.imagemGerada) imgs += '<img class="anexo-img" alt="imagem gerada" src="' + m.imagemGerada + '">';
    return '<article class="msg ' + classe + '"><div class="quem">' + esc(quem) + '</div><div class="corpo">' + corpo + imgs + '</div></article>';
  }

  function renderMensagens() {
    var s = sessao();
    var main = $('mensagens');
    main.querySelectorAll('.msg').forEach(function (n) { n.remove(); });
    $('boasVindas').style.display = s.mensagens.length ? 'none' : '';
    s.mensagens.forEach(function (m) { main.appendChild(el(htmlMensagem(m))); });
    main.scrollTop = main.scrollHeight;
    renderStatus(); renderChips();
  }

  function addMensagem(m) {
    var s = sessao();
    m.ts = m.ts || Date.now();
    s.mensagens.push(m); s.atualizadaEm = Date.now();
    if (m.role === 'user' && (!s.titulo || s.titulo === 'Novo chat')) s.titulo = (m.content || 'Novo chat').slice(0, 42);
    core.atualizarContexto(s);
    salvar(); renderMensagens(); renderChats();
    return m;
  }

  function renderChats() {
    var ul = $('listaChats'); ul.innerHTML = '';
    state.sessions.forEach(function (s) {
      var li = el('<li class="chat-item' + (s.id === state.activeId ? ' ativo' : '') + '">' +
        '<button type="button" class="chat-info"><span class="chat-titulo">' + esc(s.titulo || 'Novo chat') + '</span>' +
        '<span class="chat-meta">' + s.mensagens.length + ' msgs' + (s.repo ? ' · 🐙 ' + esc(s.repo) : '') + '</span></button>' +
        '<button type="button" class="chat-renomear" aria-label="Renomear conversa">✎</button>' +
        '<button type="button" class="chat-apagar" aria-label="Apagar conversa">🗑</button></li>');
      li.querySelector('.chat-info').onclick = function () { state.activeId = s.id; salvar(); fecharDrawer(); renderMensagens(); renderChats(); };
      li.querySelector('.chat-renomear').onclick = function () {
        var nome = prompt('Nome da conversa:', s.titulo || '');
        if (nome && nome.trim()) { s.titulo = nome.trim(); salvar(); renderChats(); }
      };
      li.querySelector('.chat-apagar').onclick = function () {
        if (confirm('Apagar a conversa "' + (s.titulo || 'Novo chat') + '"?')) {
          core.apagarSessao(state, s.id);
          if (!state.sessions.length) core.novaSessao(state);
          salvar(); renderMensagens(); renderChats();
        }
      };
      ul.appendChild(li);
    });
  }

  function abrirDrawer() { $('drawerChats').classList.add('aberta'); $('drawerChats').setAttribute('aria-hidden', 'false'); $('drawerOverlay').hidden = false; renderChats(); }
  function fecharDrawer() { $('drawerChats').classList.remove('aberta'); $('drawerChats').setAttribute('aria-hidden', 'true'); $('drawerOverlay').hidden = true; }
  function novoChat() { core.novaSessao(state); salvar(); fecharDrawer(); renderMensagens(); renderChats(); $('entrada').focus(); }

  /* ---------- painéis ---------- */
  function abrirPainel(id) { var d = $(id); if (!d.open) d.showModal(); }
  document.querySelectorAll('dialog.folha').forEach(function (d) {
    d.querySelectorAll('.btn-fechar').forEach(function (b) { b.onclick = function () { d.close(); }; });
    d.addEventListener('click', function (ev) { if (ev.target === d) d.close(); });
  });

  /* ---------- anexos ---------- */
  function renderPendentes() {
    var box = $('anexos'); box.innerHTML = '';
    pendentes.forEach(function (a, i) {
      var chip = el('<span class="chip">' + (a.dataUrl && /^image\//.test(a.tipo) ? '<img alt="" src="' + a.dataUrl + '">' : '📎') + ' ' + esc(a.nome) + ' <button type="button" class="remover" aria-label="Remover anexo">✕</button></span>');
      chip.querySelector('button').onclick = function () { pendentes.splice(i, 1); renderPendentes(); };
      box.appendChild(chip);
    });
  }
  function lerArquivo(file) {
    return new Promise(function (resolve) {
      if (/^image\//.test(file.type)) {
        var r = new FileReader();
        r.onload = function () { resolve({ nome: file.name, tipo: file.type, dataUrl: r.result }); };
        r.readAsDataURL(file);
      } else if (/^video\//.test(file.type)) {
        // vídeo por quadros: captura 3 quadros para o modelo de visão
        var url = URL.createObjectURL(file), video = document.createElement('video');
        video.muted = true; video.playsInline = true; video.src = url;
        video.onloadedmetadata = function () {
          var quadros = [], tempos = [0.1, 0.5, 0.9].map(function (f) { return video.duration * f; }), i = 0;
          (function proximo() {
            if (i >= tempos.length) { URL.revokeObjectURL(url); resolve(quadros); return; }
            video.currentTime = tempos[i];
            video.onseeked = function () {
              var c = document.createElement('canvas');
              c.width = Math.min(640, video.videoWidth); c.height = Math.round(c.width * video.videoHeight / Math.max(1, video.videoWidth));
              c.getContext('2d').drawImage(video, 0, 0, c.width, c.height);
              quadros.push({ nome: file.name + ' (quadro ' + (i + 1) + ')', tipo: 'image/jpeg', dataUrl: c.toDataURL('image/jpeg', 0.8) });
              i++; proximo();
            };
          })();
        };
        video.onerror = function () { resolve({ nome: file.name, tipo: file.type, texto: '(vídeo não pôde ser lido neste aparelho)' }); };
      } else {
        file.text().then(function (t) { resolve({ nome: file.name, tipo: file.type || 'text/plain', texto: t.slice(0, 60000) }); })
          .catch(function () { resolve({ nome: file.name, tipo: file.type, texto: '(arquivo binário não legível como texto)' }); });
      }
    });
  }
  $('arquivo').addEventListener('change', function (ev) {
    var files = Array.prototype.slice.call(ev.target.files || []);
    Promise.all(files.map(lerArquivo)).then(function (res) {
      res.forEach(function (r) { if (Array.isArray(r)) pendentes.push.apply(pendentes, r); else pendentes.push(r); });
      renderPendentes();
    });
    ev.target.value = '';
  });

  /* ---------- modelos ---------- */
  function renderFallback() {
    var ol = $('listaFallback'); ol.innerHTML = '';
    if (!state.settings.fallback.length) { ol.innerHTML = '<li class="nota">Nenhum reserva ainda. Toque em “+ fallback” num modelo acima.</li>'; return; }
    state.settings.fallback.forEach(function (id, i) {
      var li = el('<li class="fallback-item"><span class="fallback-nome">' + esc(id) + '</span> ' +
        '<button type="button" data-a="subir" aria-label="Subir">↑</button><button type="button" data-a="descer" aria-label="Descer">↓</button>' +
        '<button type="button" data-a="remover" aria-label="Remover">✕</button></li>');
      li.querySelectorAll('button').forEach(function (b) {
        b.onclick = function () {
          var f = state.settings.fallback;
          if (b.dataset.a === 'remover') f.splice(i, 1);
          else if (b.dataset.a === 'subir' && i > 0) { var t = f[i - 1]; f[i - 1] = f[i]; f[i] = t; }
          else if (b.dataset.a === 'descer' && i < f.length - 1) { var t2 = f[i + 1]; f[i + 1] = f[i]; f[i] = t2; }
          salvar(); renderFallback();
        };
      });
      ol.appendChild(li);
    });
  }
  function renderModelos() {
    var q = ($('buscaModelo').value || '').toLowerCase();
    var prov = $('filtroProvedor').value;
    var lista = modelosCache.filter(function (m) {
      if (q && (m.id + ' ' + m.nome).toLowerCase().indexOf(q) < 0) return false;
      if (prov && m.provedor !== prov) return false;
      if (filtroModelo === 'gratis' && !m.gratis) return false;
      if (filtroModelo === 'visao' && !m.visao) return false;
      if (filtroModelo === 'codigo' && !/(coder|code|deepseek|qwen|gpt|claude|gemini|llama)/i.test(m.id)) return false;
      if (filtroModelo === 'baratos' && !(m.gratis || (m.precoPrompt != null && m.precoPrompt <= 0.5))) return false;
      return true;
    }).slice(0, 300);
    var grade = $('gradeModelos'); grade.innerHTML = '';
    if (!lista.length) { grade.innerHTML = '<p class="nota">Nenhum modelo encontrado. Atualize o catálogo ou ajuste os filtros.</p>'; return; }
    lista.forEach(function (m) {
      var ic = core.openrouter.providerIcon(m);
      var usando = m.id === state.settings.model;
      var card = el('<article class="modelo-card' + (usando ? ' usando' : '') + '">' +
        '<div class="modelo-icone" style="background:' + ic.cor + '">' + esc(ic.letra) + '</div>' +
        '<div class="modelo-nome">' + esc(m.nome || m.id) + '</div>' +
        '<div class="modelo-meta">' + esc(m.id) + '<br>contexto ' + (m.contexto ? Math.round(m.contexto / 1000) + 'k' : '?') + ' · ' + esc(core.openrouter.precoLabel(m)) + (m.visao ? ' · 👁 visão' : '') + '</div>' +
        (m.gratis ? '<span class="selo-gratis">GRÁTIS</span>' : '') + (usando ? '<span class="selo-usando">usando</span>' : '') +
        '<div class="modelo-acoes"><button type="button" class="usar-modelo">usar</button>' +
        '<button type="button" class="add-fallback">+ fallback</button></div></article>');
      card.querySelector('.usar-modelo').onclick = function () {
        state.settings.model = m.id; salvar(); renderModelos(); renderStatus();
      };
      card.querySelector('.add-fallback').onclick = function () {
        if (state.settings.fallback.indexOf(m.id) < 0 && m.id !== state.settings.model) state.settings.fallback.push(m.id);
        salvar(); renderFallback();
      };
      grade.appendChild(card);
    });
  }
  function carregarModelos(force) {
    $('gradeModelos').innerHTML = '<p class="nota">Carregando catálogo do OpenRouter…</p>';
    return core.openrouter.fetchModels(state.settings.apiKey, force).then(function (models) {
      modelosCache = models;
      var provedores = {};
      models.forEach(function (m) { provedores[m.provedor] = (provedores[m.provedor] || 0) + 1; });
      var sel = $('filtroProvedor'), atual = sel.value;
      sel.innerHTML = '<option value="">Todos os provedores</option>' + Object.keys(provedores).sort().map(function (p) {
        return '<option value="' + esc(p) + '">' + esc(p) + ' (' + provedores[p] + ')</option>';
      }).join('');
      sel.value = atual;
      renderModelos();
    }).catch(function (e) {
      $('gradeModelos').innerHTML = '<p class="nota">Não consegui carregar o catálogo: ' + esc(core.openrouter.erroAmigavel(e)) + '</p>';
    });
  }
  document.querySelectorAll('.filtro-modelo').forEach(function (b) {
    b.onclick = function () {
      document.querySelectorAll('.filtro-modelo').forEach(function (x) { x.classList.remove('ativo'); });
      b.classList.add('ativo'); filtroModelo = b.dataset.filtro; renderModelos();
    };
  });
  $('buscaModelo').addEventListener('input', renderModelos);
  $('filtroProvedor').addEventListener('change', renderModelos);
  $('btnAtualizarModelos').onclick = function () { carregarModelos(true); };
  function abrirModelos() { abrirPainel('painelModelos'); renderFallback(); if (!modelosCache.length) carregarModelos(false); else renderModelos(); }

  /* ---------- configurações ---------- */
  function renderConfig() {
    $('tokenStatus').textContent = state.settings.apiKey
      ? 'Chave salva neste aparelho: ' + core.maskKey(state.settings.apiKey)
      : 'Nenhuma chave salva. Cole sua chave do OpenRouter para conversar.';
    $('modo').value = state.settings.mode;
    $('sistemaExtra').value = state.settings.systemExtra || '';
    $('modeloVisao').value = state.settings.visionModel || '';
  }
  $('btnSalvarToken').onclick = function () {
    var key = core.sanitizeKey($('token').value);
    if (!key) { $('tokenStatus').textContent = 'Cole a chave primeiro.'; return; }
    if (key.indexOf('sk-or-') !== 0) { $('tokenStatus').textContent = '⚠ Isso não parece uma chave do OpenRouter (começa com sk-or-). Nada foi salvo.'; return; }
    state.settings.apiKey = key; $('token').value = ''; salvar(); renderConfig(); renderStatus();
  };
  $('btnApagarToken').onclick = function () { state.settings.apiKey = ''; salvar(); renderConfig(); };
  $('modo').onchange = function () { state.settings.mode = $('modo').value; salvar(); renderStatus(); };
  $('btnSalvarSistema').onclick = function () {
    state.settings.systemExtra = $('sistemaExtra').value;
    state.settings.visionModel = $('modeloVisao').value.trim() || state.settings.visionModel;
    salvar(); $('tokenStatus').textContent = 'Configurações salvas 🩷';
  };

  /* ---------- GitHub ---------- */
  function renderGithub() {
    var s = sessao();
    $('githubEstado').textContent = state.settings.githubToken
      ? 'Conectado' + (state.settings.githubUser ? ' como @' + state.settings.githubUser : '') + ' 🩷'
      : 'Não conectado. Entre com código ou cole um token pessoal (fica só neste aparelho).';
    $('btnSairGithub').style.display = state.settings.githubToken ? '' : 'none';
    $('repoAtualInfo').textContent = s.repo
      ? 'Repo deste chat: ' + s.repo + (s.branch ? ' · branch ' + s.branch : ' · branch padrão')
      : 'Nenhum repo escolhido neste chat.';
  }
  function escolherRepo(repo, branch) {
    var s = sessao();
    s.repo = repo || ''; s.branch = branch || '';
    core.atualizarContexto(s); salvar(); renderGithub(); renderStatus(); renderChips();
    if (repo) carregarBranchesECommits();
  }
  function carregarRepos() {
    var q = ($('buscaRepo').value || '').toLowerCase();
    if (!state.settings.githubToken) { $('listaRepos').innerHTML = '<p class="nota">Entre no GitHub para listar seus repositórios (inclusive privados), ou digite dono/repo abaixo.</p>'; return; }
    $('listaRepos').innerHTML = '<p class="nota">Carregando seus repositórios…</p>';
    gh.listRepos(state).then(function (repos) {
      var lista = repos.filter(function (r) { return !q || r.full_name.toLowerCase().indexOf(q) >= 0; });
      $('listaRepos').innerHTML = '';
      if (!lista.length) $('listaRepos').innerHTML = '<p class="nota">Nenhum repositório encontrado.</p>';
      lista.forEach(function (r) {
        var item = el('<button type="button" class="repo-item' + (sessao().repo === r.full_name ? ' ativo' : '') + '">' +
          '<span class="repo-nome">' + esc(r.full_name) + (r.private ? ' 🔒' : '') + '</span>' +
          '<span class="repo-meta">' + esc(r.description || '') + ' · branch ' + esc(r.default_branch || 'main') + '</span></button>');
        item.onclick = function () { escolherRepo(r.full_name, r.default_branch || ''); renderGithub(); };
        $('listaRepos').appendChild(item);
      });
    }).catch(function (e) { $('listaRepos').innerHTML = '<p class="nota">Erro ao listar repos: ' + esc(e.message) + '</p>'; });
  }
  function carregarBranchesECommits() {
    var s = sessao();
    if (!s.repo) { $('listaBranches').innerHTML = ''; $('listaCommits').innerHTML = ''; return; }
    gh.listBranches(state, s.repo).then(function (branches) {
      $('listaBranches').innerHTML = '';
      if (!branches.length) $('listaBranches').innerHTML = '<p class="nota">Repo vazio (sem branches ainda). O primeiro arquivo escrito inicializa o repositório.</p>';
      branches.forEach(function (b) {
        var nome = b.name || b;
        var item = el('<button type="button" class="branch-item' + (s.branch === nome ? ' ativo' : '') + '">' + esc(nome) + (s.branch === nome ? ' ●' : '') + '</button>');
        item.onclick = function () { escolherRepo(s.repo, nome); };
        $('listaBranches').appendChild(item);
      });
    }).catch(function (e) { $('listaBranches').innerHTML = '<p class="nota">' + esc(e.message) + '</p>'; });
    gh.listCommits(state, s.repo, s.branch, 10).then(function (commits) {
      $('listaCommits').innerHTML = commits.length ? '' : '<li class="nota">Nenhum commit ainda.</li>';
      commits.forEach(function (c) {
        var msg = (c.commit && c.commit.message || '').split('\n')[0];
        $('listaCommits').appendChild(el('<li>' + esc(msg) + ' <span class="commit-meta">' + esc((c.sha || '').slice(0, 7)) + '</span></li>'));
      });
    }).catch(function () { $('listaCommits').innerHTML = '<li class="nota">Sem commits para mostrar.</li>'; });
  }
  function abrirGithub() { abrirPainel('painelGithub'); renderGithub(); carregarRepos(); carregarBranchesECommits(); }
  $('buscaRepo').addEventListener('input', carregarRepos);
  $('btnRepoManual').onclick = function () {
    var p = gh.parseRepo($('repoManual').value);
    if (!p) { alert('Digite no formato dono/repo.'); return; }
    escolherRepo(p.full, ''); renderGithub();
  };
  $('btnSemRepo').onclick = function () { escolherRepo('', ''); renderGithub(); };
  $('btnCriarBranch').onclick = function () {
    var s = sessao(), nome = $('novaBranch').value.trim();
    if (!s.repo || !nome) { alert('Escolha um repo e digite o nome da branch.'); return; }
    gh.createBranch(state, s.repo, nome, s.branch || undefined)
      .then(function () { $('novaBranch').value = ''; escolherRepo(s.repo, nome); })
      .catch(function (e) { alert('Erro ao criar branch: ' + e.message); });
  };
  $('btnSalvarGithubToken').onclick = function () {
    var t = $('githubToken').value.trim();
    if (!t) return;
    state.settings.githubToken = t; $('githubToken').value = '';
    gh.me(state).then(function (me) {
      state.settings.githubUser = me.login || ''; salvar(); renderGithub(); carregarRepos();
    }).catch(function (e) {
      state.settings.githubToken = ''; salvar(); renderGithub();
      alert('Token não funcionou: ' + e.message);
    });
  };
  $('btnSairGithub').onclick = function () {
    state.settings.githubToken = ''; state.settings.githubUser = ''; salvar(); renderGithub(); carregarRepos();
  };
  $('btnLoginGithub').onclick = function () {
    $('deviceFlow').hidden = false;
    $('deviceStatus').textContent = 'Pedindo código ao GitHub…';
    gh.deviceStart().then(function (d) {
      $('deviceCodigo').textContent = d.userCode;
      $('deviceLink').href = d.verificationUri;
      $('deviceLink').textContent = d.verificationUri;
      $('deviceStatus').textContent = 'Abra o link, digite o código e autorize. Esperando…';
      var intervalo = Math.max(5, d.interval || 5) * 1000;
      clearInterval(deviceTimer);
      deviceTimer = setInterval(function () {
        gh.devicePoll(d.deviceCode, d.clientId).then(function (r) {
          if (r.pending) { if (r.slowDown) intervalo += 5000; return; }
          clearInterval(deviceTimer);
          state.settings.githubToken = r.token;
          gh.me(state).then(function (me) { state.settings.githubUser = me.login || ''; }).catch(function () {})
            .then(function () {
              salvar(); $('deviceFlow').hidden = true; renderGithub(); carregarRepos();
              addMensagem({ role: 'system', content: 'GitHub conectado' + (state.settings.githubUser ? ' como @' + state.settings.githubUser : '') + ' 🩷 Escolha um repo em + → Escolher repo.' });
            });
        }).catch(function (e) {
          clearInterval(deviceTimer);
          $('deviceStatus').textContent = e.cors
            ? 'O navegador bloqueou o login por código (CORS do GitHub). Use a alternativa abaixo: cole um token pessoal do GitHub — fica só neste aparelho.'
            : 'Erro no login: ' + e.message + ' Tente de novo ou cole um token pessoal abaixo.';
        });
      }, intervalo);
    }).catch(function (e) {
      $('deviceStatus').textContent = e.cors
        ? 'O navegador bloqueou o login por código (CORS do GitHub). Use a alternativa abaixo: cole um token pessoal do GitHub — fica só neste aparelho.'
        : 'Erro ao pedir código: ' + e.message;
    });
  };
  $('btnCancelarDevice').onclick = function () { clearInterval(deviceTimer); $('deviceFlow').hidden = true; };
  [['btnVerArquivos', '/arquivos'], ['btnVerBranches', '/branches'], ['btnVerCommits', '/commits']].forEach(function (par) {
    $(par[0]).onclick = function () { $('painelGithub').close(); enviarTexto(par[1]); };
  });

  /* ---------- extensões ---------- */
  function simboloExt(e) { return e.tipo === 'plugin' ? '@' : e.tipo === 'skill' ? '&' : '#'; }
  function renderExtensoes() {
    var lista = ext.list(state);
    var cont = { plugin: 0, skill: 0, connector: 0 };
    lista.forEach(function (e) { cont[e.tipo]++; });
    $('extContadores').textContent = '@' + cont.plugin + ' plugins · &' + cont.skill + ' skills · #' + cont.connector + ' connectors';
    var ul = $('listaExtensoes'); ul.innerHTML = '';
    lista.forEach(function (e) {
      var li = el('<li class="ext-item' + (e.enabled ? '' : ' desligada') + (e.pinned ? ' fixada' : '') + '">' +
        '<div class="ext-nome">' + simboloExt(e) + esc(e.nome) + (e.builtin ? ' <span class="nota">(pré-instalado)</span>' : '') + (e.pinned ? ' 📌' : '') + '</div>' +
        '<div class="ext-meta">' + esc(e.descricao || e.fonte || e.url || '') + (e.arquivos && e.arquivos.length ? ' · ' + e.arquivos.length + ' arquivos' : '') +
        (e.ultimoTeste ? ' · teste: ' + (e.ultimoTeste.ok ? 'ok (' + (e.ultimoTeste.ferramentas || []).length + ' ferramentas)' : 'falhou') : '') + '</div>' +
        '<div class="ext-acoes">' +
        '<button type="button" data-a="usar">usar</button>' +
        '<button type="button" data-a="ligar">' + (e.enabled ? 'desligar' : 'ligar') + '</button>' +
        '<button type="button" data-a="fixar">' + (e.pinned ? 'desfixar' : 'fixar') + '</button>' +
        (e.tipo === 'connector' ? '<button type="button" data-a="testar">testar</button>' : '') +
        '<button type="button" data-a="reinstalar">reinstalar</button>' +
        (e.builtin ? '' : '<button type="button" data-a="apagar">apagar</button>') +
        '</div></li>');
      li.querySelectorAll('button').forEach(function (b) {
        b.onclick = function () { acaoExtensao(e, b.dataset.a); };
      });
      ul.appendChild(li);
    });
    // sugestões ainda não instaladas
    var box = $('extSugestoes'); box.innerHTML = '';
    ext.SUGGESTIONS.forEach(function (sug) {
      if (ext.find(state, sug.tipo, sug.nome)) return;
      var b = el('<button type="button" class="ext-sugestao">' + (sug.tipo === 'plugin' ? '@' : sug.tipo === 'skill' ? '&' : '#') + esc(sug.nome) + '</button>');
      b.title = sug.descricao || '';
      b.onclick = function () { instalarSugestao(sug); };
      box.appendChild(b);
    });
    renderChips();
  }
  function progressoExt(p) {
    var box = $('extProgresso');
    if (!p) { box.hidden = true; return; }
    box.hidden = false;
    var pct = p.total ? Math.round(p.feitos / p.total * 100) : 0;
    box.querySelector('.barra > span').style.width = pct + '%';
    $('extStatus').textContent = 'Baixando… ' + p.feitos + '/' + p.total + ' arquivos (' + pct + '%)';
  }
  function instalarSugestao(sug) {
    try {
      if (sug.tipo === 'connector') ext.addConnector(state, { nome: sug.nome, url: sug.url, descricao: sug.descricao });
      else if (sug.conteudo) ext.installFromText(state, { tipo: sug.tipo, nome: sug.nome, texto: sug.conteudo, fonte: 'local', descricao: sug.descricao });
      else return instalarFonte(sug.tipo, sug.fonte, sug.nome);
      salvar(); renderExtensoes();
      $('extStatus').textContent = 'Instalado: ' + simboloExt(sug) + sug.nome + ' 🩷';
    } catch (e) { $('extStatus').textContent = 'Erro: ' + e.message; }
  }
  function instalarFonte(tipo, fonte, nome) {
    $('extStatus').textContent = 'Instalando de ' + fonte + '…';
    return ext.installFromRepo(state, { tipo: tipo, fonte: fonte, nome: nome || undefined }, progressoExt)
      .then(function (criadas) {
        progressoExt(null); salvar(); renderExtensoes();
        $('extStatus').textContent = 'Instalado 🩷 ' + criadas.map(function (e) { return simboloExt(e) + e.nome; }).join(', ');
        return criadas;
      })
      .catch(function (e) { progressoExt(null); $('extStatus').textContent = 'Erro ao instalar: ' + e.message; throw e; });
  }
  function acaoExtensao(e, acao) {
    if (acao === 'usar') {
      $('painelExtensoes').close();
      var entrada = $('entrada');
      entrada.value = simboloExt(e) + e.nome + ' ' + entrada.value;
      entrada.focus(); autoResize();
    } else if (acao === 'ligar') { ext.setEnabled(state, e.id, !e.enabled); salvar(); renderExtensoes(); }
    else if (acao === 'fixar') { ext.setPinned(state, e.id, !e.pinned); salvar(); renderExtensoes(); }
    else if (acao === 'apagar') {
      if (confirm('Apagar ' + simboloExt(e) + e.nome + '?')) { try { ext.remove(state, e.id); } catch (err) { alert(err.message); } salvar(); renderExtensoes(); }
    } else if (acao === 'testar') {
      $('extStatus').textContent = 'Testando #' + e.nome + '…';
      ext.testConnector(e).then(function (r) {
        salvar(); renderExtensoes();
        $('extStatus').textContent = r.ok ? ('#' + e.nome + ' ok 🩷 Ferramentas: ' + r.ferramentas.join(', ')) : ('#' + e.nome + ' falhou: ' + (r.erro || 'sem resposta'));
      });
    } else if (acao === 'reinstalar') {
      if (!confirm('Reinstalar ' + simboloExt(e) + e.nome + '? Edições locais serão sobrescritas; ligado/fixado são preservados.')) return;
      $('extStatus').textContent = 'Reinstalando ' + simboloExt(e) + e.nome + '…';
      ext.reinstall(state, e.id, progressoExt).then(function () {
        progressoExt(null); salvar(); renderExtensoes();
        $('extStatus').textContent = 'Reinstalado 🩷 ' + simboloExt(e) + e.nome;
      }).catch(function (err) { progressoExt(null); $('extStatus').textContent = 'Erro ao reinstalar: ' + err.message; });
    }
  }
  $('btnInstalarExt').onclick = function () {
    var tipo = $('extTipo').value, nome = $('extNome').value.trim(), fonte = $('extFonte').value.trim(), texto = $('extTexto').value;
    try {
      if (tipo === 'connector') {
        var url = $('extUrlMcp').value.trim() || fonte;
        if (!nome || !url) { $('extStatus').textContent = 'Connector precisa de nome e URL do servidor MCP.'; return; }
        var c = ext.addConnector(state, { nome: nome, url: url, transporte: $('extTransporte').value, token: $('extTokenMcp').value.trim() });
        salvar(); renderExtensoes();
        $('extStatus').textContent = 'Connector #' + c.nome + ' adicionado. Testando…';
        ext.testConnector(c).then(function (r) {
          salvar(); renderExtensoes();
          $('extStatus').textContent = r.ok ? ('#' + c.nome + ' conectado 🩷 Ferramentas: ' + r.ferramentas.join(', ')) : ('#' + c.nome + ' salvo, mas o teste falhou: ' + (r.erro || ''));
        });
      } else if (texto.trim()) {
        if (!nome) { $('extStatus').textContent = 'Dê um nome para a extensão.'; return; }
        var e2 = ext.installFromText(state, { tipo: tipo, nome: nome, texto: texto, fonte: fonte || 'manual' });
        salvar(); renderExtensoes();
        $('extStatus').textContent = 'Instalado 🩷 ' + simboloExt(e2) + e2.nome;
      } else if (fonte) {
        instalarFonte(tipo, fonte, nome || undefined).catch(function () {});
      } else {
        $('extStatus').textContent = 'Informe um repositório (dono/repo) ou cole o texto da extensão.';
      }
    } catch (e) { $('extStatus').textContent = 'Erro: ' + e.message; }
  };
  function abrirExtensoes() { abrirPainel('painelExtensoes'); renderExtensoes(); }

  /* ---------- contexto ---------- */
  function abrirContexto() {
    var s = sessao();
    core.atualizarContexto(s);
    $('verContexto').value = s.contexto || '';
    abrirPainel('painelContexto');
  }
  $('btnSalvarContexto').onclick = function () { sessao().contexto = $('verContexto').value; salvar(); };
  $('btnAtualizarContexto').onclick = function () { var s = sessao(); core.atualizarContexto(s); $('verContexto').value = s.contexto; salvar(); };
  $('btnBaixarContexto').onclick = function () {
    var blob = new Blob([$('verContexto').value], { type: 'text/markdown' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = 'context.md'; a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 2000);
  };
  $('btnLimparChat').onclick = function () {
    if (!confirm('Limpar as mensagens deste chat?')) return;
    var s = sessao(); s.mensagens = []; s.uso = { promptTokens: 0, completionTokens: 0, custo: 0 };
    core.atualizarContexto(s); salvar(); $('painelContexto').close(); renderMensagens(); renderChats();
  };

  /* ---------- autocomplete e menu + ---------- */
  var COMANDOS = ['/ajuda', '/modelos', '/modelo', '/fallback', '/modo', '/sistema', '/token', '/github', '/login', '/repo', '/arquivos', '/branches', '/commits', '/plugins', '/skills', '/connectors', '/reinstalar', '/contexto', '/compactar', '/novo', '/sair'];
  function fecharSugestoes() { $('sugestoes').hidden = true; $('sugestoes').innerHTML = ''; }
  $('entrada').addEventListener('input', function () {
    autoResize();
    var v = $('entrada').value, pos = $('entrada').selectionStart || v.length;
    var antes = v.slice(0, pos);
    var m = antes.match(/(^|\s)([@&#])([a-z0-9-_]*)$/i) || antes.match(/^(\/)([a-z]*)$/i);
    if (!m) { fecharSugestoes(); return; }
    var simbolo = m[2] || m[1], busca = (m[3] || m[2] || '').toLowerCase();
    var itens = [];
    if (simbolo === '/') {
      itens = COMANDOS.filter(function (c) { return c.indexOf('/' + busca) === 0; })
        .map(function (c) { return { rotulo: c, inserir: c + ' ', desc: 'comando' }; });
    } else {
      var tipo = simbolo === '@' ? 'plugin' : simbolo === '&' ? 'skill' : 'connector';
      itens = ext.list(state, tipo).filter(function (e) { return e.nome.indexOf(busca) === 0; })
        .map(function (e) { return { rotulo: simbolo + e.nome, inserir: simbolo + e.nome + ' ', desc: e.descricao || tipo }; });
    }
    if (!itens.length) { fecharSugestoes(); return; }
    var box = $('sugestoes'); box.innerHTML = ''; box.hidden = false;
    itens.slice(0, 8).forEach(function (item) {
      var b = el('<button type="button" class="sugestao-item"><span class="sugestao-nome">' + esc(item.rotulo) + '</span> <span class="sugestao-desc">' + esc(item.desc) + '</span></button>');
      b.onclick = function () {
        var inicio = antes.length - (simbolo.length + busca.length);
        $('entrada').value = v.slice(0, inicio) + item.inserir + v.slice(pos);
        fecharSugestoes(); $('entrada').focus(); autoResize();
      };
      box.appendChild(b);
    });
  });
  $('entrada').addEventListener('keydown', function (ev) {
    if (ev.key === 'Enter' && !ev.shiftKey) { ev.preventDefault(); $('compositor').requestSubmit(); }
    if (ev.key === 'Escape') { fecharSugestoes(); $('menuMais').hidden = true; }
  });
  function autoResize() {
    var t = $('entrada'); t.style.height = 'auto';
    t.style.height = Math.min(180, t.scrollHeight) + 'px';
  }
  $('btnMais').onclick = function (ev) { ev.stopPropagation(); $('menuMais').hidden = !$('menuMais').hidden; };
  document.addEventListener('click', function (ev) {
    if (!$('menuMais').contains(ev.target) && ev.target !== $('btnMais')) $('menuMais').hidden = true;
  });
  $('menuAnexar').onclick = function () { $('menuMais').hidden = true; $('arquivo').click(); };
  $('menuRepo').onclick = function () { $('menuMais').hidden = true; abrirGithub(); };
  $('menuContexto').onclick = function () { $('menuMais').hidden = true; abrirContexto(); };
  $('menuExtensoes').onclick = function () { $('menuMais').hidden = true; abrirExtensoes(); };

  /* ---------- ferramentas delegadas (builtin) ---------- */
  function ultimaImagem() {
    var s = sessao();
    for (var i = s.mensagens.length - 1; i >= 0; i--) {
      var anexos = s.mensagens[i].anexos || [];
      for (var j = anexos.length - 1; j >= 0; j--) if (anexos[j].dataUrl) return anexos[j];
    }
    return pendentes.filter(function (a) { return a.dataUrl; }).pop() || null;
  }
  function executarDelegada(delegar, args) {
    var apiKey = state.settings.apiKey;
    if (delegar === 'gerar_imagem') {
      if (!apiKey) return Promise.resolve('Sem chave do OpenRouter para gerar imagem.');
      return core.openrouter.chatStream({
        apiKey: apiKey, model: state.settings.imageModel, modalities: ['image', 'text'],
        messages: [{ role: 'user', content: (args.prompt || '') + (args.estilo ? ' Estilo: ' + args.estilo : '') + (args.proporcao ? ' Proporção: ' + args.proporcao : '') }]
      }).then(function (r) {
        var img = (r.images && r.images[0] && (r.images[0].image_url && r.images[0].image_url.url || r.images[0].url)) || null;
        if (img) addMensagem({ role: 'assistant', content: 'Imagem gerada 🩷 (consome créditos do OpenRouter)', imagemGerada: img });
        return img ? 'Imagem gerada e mostrada na conversa.' : ('O modelo não devolveu imagem. Resposta: ' + (r.content || ''));
      });
    }
    if (delegar === 'olhos') {
      var imgA = ultimaImagem();
      if (!imgA) return Promise.resolve('Nenhuma imagem anexada para olhar. Anexe uma imagem pelo botão +.');
      if (!apiKey) return Promise.resolve('Sem chave do OpenRouter para usar o modelo de visão.');
      return core.openrouter.chatStream({
        apiKey: apiKey, model: state.settings.visionModel,
        messages: [{ role: 'user', content: [
          { type: 'text', text: args.pergunta || 'Descreva esta imagem em detalhes, em português.' },
          { type: 'image_url', image_url: { url: imgA.dataUrl } }
        ] }]
      }).then(function (r) { return r.content || '(sem descrição)'; });
    }
    if (delegar === 'recorta_e_cola') {
      var imgB = ultimaImagem();
      if (!imgB) return Promise.resolve('Nenhuma imagem anexada para recortar. Anexe uma imagem pelo botão +.');
      return new Promise(function (resolve) {
        var im = new Image();
        im.onload = function () {
          var pct = args.unidade !== 'pixels';
          var x = pct ? im.width * (args.x || 0) / 100 : (args.x || 0);
          var y = pct ? im.height * (args.y || 0) / 100 : (args.y || 0);
          var w = pct ? im.width * (args.largura || 50) / 100 : (args.largura || im.width / 2);
          var h = pct ? im.height * (args.altura || 50) / 100 : (args.altura || im.height / 2);
          x = Math.max(0, Math.min(x, im.width - 1)); y = Math.max(0, Math.min(y, im.height - 1));
          w = Math.max(1, Math.min(w, im.width - x)); h = Math.max(1, Math.min(h, im.height - y));
          var c = document.createElement('canvas'); c.width = w; c.height = h;
          c.getContext('2d').drawImage(im, x, y, w, h, 0, 0, w, h);
          addMensagem({ role: 'assistant', content: 'Recorte idêntico (pixel a pixel) 🩷 ' + (args.descricao || ''), imagemGerada: c.toDataURL('image/png') });
          resolve('Recorte feito e mostrado na conversa (' + Math.round(w) + 'x' + Math.round(h) + ' px).');
        };
        im.onerror = function () { resolve('Não consegui abrir a imagem anexada para recortar.'); };
        im.src = imgB.dataUrl;
      });
    }
    if (delegar === 'codigo_para_midia') {
      if (args.formato === 'audio') {
        return Promise.resolve('Áudio narrado precisa de um modelo de áudio do OpenRouter configurado (consome créditos). O texto da narração é: ' + (args.narracao || args.codigo || ''));
      }
      // vídeo: terminal digitando o código, gravado via canvas + MediaRecorder
      return new Promise(function (resolve) {
        try {
          var c = document.createElement('canvas'); c.width = 720; c.height = 480;
          var ctx = c.getContext('2d');
          var stream = c.captureStream(30);
          var rec = new MediaRecorder(stream, { mimeType: 'video/webm' });
          var pedacos = [];
          rec.ondataavailable = function (e) { if (e.data.size) pedacos.push(e.data); };
          rec.onstop = function () {
            var blob = new Blob(pedacos, { type: 'video/webm' });
            var a = document.createElement('a');
            a.href = URL.createObjectURL(blob); a.download = 'kaname-code-video.webm'; a.click();
            resolve('Vídeo do terminal gerado e baixado (kaname-code-video.webm) 🩷');
          };
          var linhas = String(args.codigo || '').split('\n'), inicio = Date.now();
          rec.start();
          (function desenhar() {
            var t = (Date.now() - inicio) / 1000;
            ctx.fillStyle = '#0a0a0a'; ctx.fillRect(0, 0, 720, 480);
            ctx.fillStyle = '#ff7fb8'; ctx.font = 'bold 22px monospace';
            ctx.fillText('✻ ' + (args.titulo || 'Kaname Code'), 28, 44);
            ctx.font = '17px monospace'; ctx.fillStyle = '#f5f0f2';
            var visiveis = Math.min(linhas.length, Math.floor(t * 2) + 1);
            for (var i = 0; i < visiveis; i++) ctx.fillText(linhas[i].slice(0, 72), 28, 92 + i * 26);
            if (t < Math.max(3, linhas.length / 2 + 1)) requestAnimationFrame(desenhar);
            else rec.stop();
          })();
        } catch (e) { resolve('Este navegador não suporta gravar vídeo (MediaRecorder): ' + e.message); }
      });
    }
    return Promise.resolve('Ferramenta desconhecida: ' + delegar);
  }

  /* ---------- motor de conversa ---------- */
  var GERUNDIOS = ['pensando', 'codando', 'lendo arquivos', 'montando a resposta', 'revisando', 'desenhando a interface', 'testando mentalmente'];
  function mensagensApi(s, mentions) {
    var msgs = [{ role: 'system', content: core.buildSystem(state, s, ext.contextText(state, mentions)) }];
    s.mensagens.forEach(function (m) {
      if (m.role === 'user') {
        var partes = [{ type: 'text', text: m.content || '' }];
        (m.anexos || []).forEach(function (a) {
          if (a.dataUrl && /^image\//.test(a.tipo || '')) partes.push({ type: 'image_url', image_url: { url: a.dataUrl } });
          else if (a.texto) partes[0].text += '\n\n--- arquivo ' + a.nome + ' ---\n' + a.texto;
        });
        msgs.push({ role: 'user', content: partes.length > 1 ? partes : partes[0].text });
      } else if (m.role === 'assistant' && m.content) {
        msgs.push({ role: 'assistant', content: m.content });
      }
    });
    return msgs;
  }

  function responder(textoUsuario) {
    var s = sessao();
    if (!state.settings.apiKey) {
      addMensagem({ role: 'system', erro: true, content: 'Falta sua chave do OpenRouter 🩷 Toque na engrenagem ⚙ e cole a chave (começa com sk-or-).' });
      abrirPainel('painelConfig'); renderConfig();
      return Promise.resolve();
    }
    var mentions = core.parseMentions(textoUsuario);
    respondendo = true;
    $('btnEnviar').disabled = true; $('btnParar').hidden = false;
    abortCtrl = new AbortController();

    var bolha = el('<article class="msg assistente"><div class="quem">Kaname Code</div><div class="corpo">' +
      '<span class="spinner"></span> <span class="gerundio">pensando…</span></div></article>');
    $('mensagens').appendChild(bolha);
    $('mensagens').scrollTop = $('mensagens').scrollHeight;
    var gi = 0;
    var timerGerundio = setInterval(function () {
      var g = bolha.querySelector('.gerundio');
      if (g) g.textContent = GERUNDIOS[++gi % GERUNDIOS.length] + '…';
    }, 2200);

    var cadeia = [state.settings.model].concat(state.settings.fallback.filter(function (m) { return m !== state.settings.model; }));
    var apiMsgs = mensagensApi(s, mentions);
    var parcial = '';

    function tentarModelo(indice) {
      var modelo = cadeia[indice];
      return ext.tools(state, mentions).then(function (extTools) {
        var tools = gh.tools().concat(extTools);
        var rodadas = 0;
        function rodada() {
          var acumulado = '';
          return core.openrouter.chatStream({
            apiKey: state.settings.apiKey, model: modelo, messages: apiMsgs, tools: tools,
            signal: abortCtrl.signal,
            onToken: function (trecho, total) {
              acumulado = total; parcial = total;
              bolha.querySelector('.corpo').innerHTML = core.md.renderMarkdown(total) + '<span class="cursor"></span>';
              $('mensagens').scrollTop = $('mensagens').scrollHeight;
              core.atualizarContexto(s, total); // checkpoint no context.md
            }
          }).then(function (r) {
            if (r.usage) {
              s.uso = s.uso || { promptTokens: 0, completionTokens: 0, custo: 0 };
              s.uso.promptTokens += r.usage.prompt_tokens || 0;
              s.uso.completionTokens += r.usage.completion_tokens || 0;
              s.uso.custo += r.usage.cost || 0;
            }
            var calls = r.toolCalls || r.tool_calls || [];
            if (calls.length && rodadas < 8) {
              rodadas++;
              apiMsgs.push({ role: 'assistant', content: r.content || null, tool_calls: calls });
              return calls.reduce(function (prom, call) {
                return prom.then(function () {
                  var nome = call.function.name, args = {};
                  try { args = JSON.parse(call.function.arguments || '{}'); } catch (e) {}
                  var chip = el('<article class="msg ferramenta"><div class="quem">ferramenta</div><div class="corpo"><span class="tool-chip">⏺ ' + esc(nome) + '…</span></div></article>');
                  $('mensagens').insertBefore(chip, bolha);
                  var exec = nome.indexOf('github_') === 0
                    ? gh.execTool(state, s, nome, args)
                    : ext.execTool(state, nome, args, { sessao: s });
                  return Promise.resolve(exec).then(function (resultado) {
                    if (resultado && resultado.delegar) return executarDelegada(resultado.delegar, resultado.args || {});
                    return resultado;
                  }).then(function (resultado) {
                    var texto = typeof resultado === 'string' ? resultado : JSON.stringify(resultado);
                    chip.querySelector('.tool-chip').textContent = '⏺ ' + nome + ' ✓';
                    s.mensagens.push({ role: 'tool', content: nome + ': ' + texto.slice(0, 400), ts: Date.now() });
                    apiMsgs.push({ role: 'tool', tool_call_id: call.id, content: texto.slice(0, 12000) });
                    salvar(); renderStatus();
                  }).catch(function (e) {
                    chip.querySelector('.tool-chip').textContent = '⏺ ' + nome + ' ✕ ' + e.message;
                    apiMsgs.push({ role: 'tool', tool_call_id: call.id, content: 'Erro: ' + e.message });
                  });
                });
              }, Promise.resolve()).then(rodada);
            }
            return { content: r.content || acumulado, modelo: modelo };
          });
        }
        return rodada();
      }).catch(function (err) {
        if (err && err.name === 'AbortError') throw err;
        if (core.openrouter.isExhaustion(err) && indice + 1 < cadeia.length) {
          var proximo = cadeia[indice + 1];
          addMensagem({ role: 'system', content: 'Modelo ' + modelo + ' esgotou (' + core.openrouter.erroAmigavel(err) + '). Continuando com ' + proximo + ' de onde parou… 🩷' });
          if (parcial) apiMsgs.push({ role: 'assistant', content: parcial });
          apiMsgs.push({ role: 'user', content: 'Continue exatamente de onde a resposta anterior parou, sem repetir o que já foi dito. Contexto da sessão:\n' + (s.contexto || '') });
          parcial = '';
          return tentarModelo(indice + 1);
        }
        throw err;
      });
    }

    return tentarModelo(0).then(function (r) {
      clearInterval(timerGerundio);
      bolha.remove();
      core.atualizarContexto(s, '');
      addMensagem({ role: 'assistant', content: r.content || '(resposta vazia)', modelo: r.modelo });
    }).catch(function (err) {
      clearInterval(timerGerundio);
      bolha.remove();
      if (err && err.name === 'AbortError') {
        core.atualizarContexto(s, '');
        addMensagem({ role: 'system', content: 'Resposta interrompida.' + (parcial ? '\n\nParcial:\n' + parcial : '') });
      } else {
        addMensagem({ role: 'system', erro: true, content: 'Erro: ' + core.openrouter.erroAmigavel(err) });
      }
    }).then(function () {
      respondendo = false;
      $('btnEnviar').disabled = false; $('btnParar').hidden = true;
      salvar(); renderStatus();
    });
  }
  $('btnParar').onclick = function () { if (abortCtrl) abortCtrl.abort(); };

  /* ---------- comandos ---------- */
  var AJUDA = [
    'Comandos 🩷',
    '/ajuda — esta ajuda',
    '/modelos — galeria com todos os modelos do OpenRouter',
    '/modelo <id> — trocar o modelo principal',
    '/fallback — ver/editar a cadeia de reserva (só modelos que você escolher)',
    '/modo padrao|roblox|web|revisor|professor',
    '/sistema — system prompt e configurações',
    '/token — configurar a chave do OpenRouter',
    '/github ou /login — conexão e repositórios do GitHub',
    '/repo [dono/repo] — escolher o repo deste chat',
    '/arquivos [pasta] · /branches · /commits — ler o repo direto',
    '/plugins · /skills · /connectors — painel de extensões',
    '/reinstalar @nome — reinstalar extensão',
    '/contexto — context.md deste chat',
    '/compactar — resumir a conversa no context.md',
    '/novo — novo chat separado',
    '',
    'Menções: @plugin &skill #connector — ex.: "@roblox-pro &testes #deepwiki faz um sistema de combate"',
    'Também entendo: "instala dono/repo como plugin" / "instala dono/repo como skill".',
    'Fallback: só entre modelos do OpenRouter que você escolher, e só troca quando um esgota.'
  ].join('\n');

  function comando(texto) {
    var partes = texto.trim().split(/\s+/);
    var cmd = partes[0].toLowerCase(), arg = partes.slice(1).join(' ');
    var s = sessao();
    switch (cmd) {
      case '/ajuda': case '/help': addMensagem({ role: 'system', content: AJUDA }); return true;
      case '/modelos': abrirModelos(); return true;
      case '/modelo':
        if (arg) {
          if (/^(muse|kaname)\b/i.test(arg)) { addMensagem({ role: 'system', erro: true, content: 'Esse modelo não entra aqui — só modelos do OpenRouter que você escolher.' }); return true; }
          state.settings.model = arg; salvar(); renderStatus();
          addMensagem({ role: 'system', content: 'Modelo principal: ' + arg + ' 🩷' });
        } else abrirModelos();
        return true;
      case '/fallback': abrirModelos(); return true;
      case '/modo':
        if (arg && core.MODES[core.normalizarModo(arg)]) {
          state.settings.mode = core.normalizarModo(arg); salvar(); renderStatus();
          addMensagem({ role: 'system', content: 'Modo: ' + core.MODES[state.settings.mode].nome + ' 🩷' });
        } else addMensagem({ role: 'system', content: 'Modos: padrao, roblox, web, revisor, professor. Atual: ' + state.settings.mode });
        return true;
      case '/sistema': case '/token': abrirPainel('painelConfig'); renderConfig(); return true;
      case '/github': case '/login': abrirGithub(); return true;
      case '/repo': {
        if (!arg) { abrirGithub(); return true; }
        var p = gh.parseRepo(arg);
        if (!p) { addMensagem({ role: 'system', erro: true, content: 'Use /repo dono/repo' }); return true; }
        escolherRepo(p.full, '');
        addMensagem({ role: 'system', content: 'Repo deste chat: ' + p.full + ' 🐙' });
        return true;
      }
      case '/arquivos': case '/branches': case '/commits': {
        if (!s.repo) { addMensagem({ role: 'system', erro: true, content: 'Nenhum repo escolhido neste chat. Use + → Escolher repo ou /repo dono/repo.' }); return true; }
        var nome = cmd === '/arquivos' ? 'github_list_files' : cmd === '/branches' ? 'github_list_branches' : 'github_list_commits';
        var args = cmd === '/arquivos' && arg ? { path: arg } : {};
        gh.execTool(state, s, nome, args)
          .then(function (r) { addMensagem({ role: 'system', content: r }); })
          .catch(function (e) { addMensagem({ role: 'system', erro: true, content: e.message }); });
        return true;
      }
      case '/plugins': case '/skills': case '/connectors': abrirExtensoes(); return true;
      case '/reinstalar': {
        var m = arg.match(/^([@&#])([a-z0-9-_]+)$/i);
        if (!m) { addMensagem({ role: 'system', erro: true, content: 'Use /reinstalar @nome (ou &nome / #nome).' }); return true; }
        var tipo = m[1] === '@' ? 'plugin' : m[1] === '&' ? 'skill' : 'connector';
        var e = ext.find(state, tipo, m[2].toLowerCase());
        if (!e) { addMensagem({ role: 'system', erro: true, content: 'Não achei ' + arg + ' instalado.' }); return true; }
        addMensagem({ role: 'system', content: 'Reinstalando ' + arg + '…' });
        ext.reinstall(state, e.id).then(function () {
          salvar(); addMensagem({ role: 'system', content: 'Reinstalado 🩷 ' + arg });
        }).catch(function (err) { addMensagem({ role: 'system', erro: true, content: 'Erro ao reinstalar: ' + err.message }); });
        return true;
      }
      case '/contexto': abrirContexto(); return true;
      case '/compactar': {
        core.atualizarContexto(s);
        var resumo = s.contexto;
        s.mensagens = s.mensagens.slice(-6);
        s.mensagens.unshift({ role: 'system', content: 'Conversa compactada. Resumo guardado no context.md:\n' + resumo.slice(0, 3000), ts: Date.now() });
        salvar(); renderMensagens(); renderChats();
        return true;
      }
      case '/novo': novoChat(); return true;
      case '/sair': addMensagem({ role: 'system', content: 'Até logo 🩷 Suas conversas ficam salvas neste aparelho.' }); return true;
      default: return false;
    }
  }

  function enviarTexto(texto) {
    texto = (texto || '').trim();
    if (!texto && !pendentes.length) return;
    if (respondendo) return;
    // instalação por frase: "instala dono/repo como plugin/skill"
    var inst = texto.match(/instala(?:r)?\s+([\w.-]+\/[\w.-]+)\s+como\s+(plugin|skill)/i);
    addMensagem({ role: 'user', content: texto, anexos: pendentes.slice() });
    pendentes = []; renderPendentes();
    if (inst) {
      addMensagem({ role: 'system', content: 'Instalando ' + inst[1] + ' como ' + inst[2].toLowerCase() + '…' });
      instalarFonte(inst[2].toLowerCase(), inst[1]).then(function (criadas) {
        addMensagem({ role: 'system', content: 'Instalado 🩷 ' + criadas.map(function (e) { return simboloExt(e) + e.nome; }).join(', ') });
      }).catch(function (e) { addMensagem({ role: 'system', erro: true, content: 'Erro ao instalar: ' + e.message }); });
      return;
    }
    if (texto.charAt(0) === '/' && comando(texto)) return;
    responder(texto);
  }

  $('compositor').addEventListener('submit', function (ev) {
    ev.preventDefault();
    var texto = $('entrada').value;
    $('entrada').value = ''; autoResize(); fecharSugestoes();
    enviarTexto(texto);
  });

  /* botões copiar/aplicar dos blocos de código (delegação) */
  $('mensagens').addEventListener('click', function (ev) {
    var btn = ev.target.closest('.copiar, .aplicar');
    if (!btn) return;
    var codigo = '';
    try { codigo = decodeURIComponent(btn.dataset.codigo || ''); } catch (e) {}
    if (btn.classList.contains('copiar')) {
      (navigator.clipboard ? navigator.clipboard.writeText(codigo) : Promise.reject())
        .then(function () { btn.textContent = 'copiado ✓'; })
        .catch(function () { btn.textContent = 'não deu'; });
      setTimeout(function () { btn.textContent = 'copiar'; }, 1600);
    } else {
      var s = sessao();
      if (!s.repo) { alert('Escolha um repo neste chat (+ → Escolher repo) para aplicar o código com commit.'); return; }
      if (!state.settings.githubToken) { alert('Entre no GitHub para commitar (painel GitHub).'); abrirGithub(); return; }
      var caminho = prompt('Caminho do arquivo em ' + s.repo + ':', 'arquivo.' + (btn.dataset.linguagem || 'txt'));
      if (!caminho) return;
      btn.textContent = 'commitando…';
      gh.writeFile(state, s.repo, s.branch, caminho, codigo, 'Kaname Code: ' + caminho)
        .then(function (r) {
          btn.textContent = 'aplicado ✓';
          addMensagem({ role: 'system', content: 'Commit feito 🩷 ' + caminho + ' em ' + s.repo + (r.url ? '\n' + r.url : '') });
        })
        .catch(function (e) { btn.textContent = 'aplicar'; alert('Erro ao commitar: ' + e.message); });
    }
  });
  document.querySelectorAll('.sugestao-inicial').forEach(function (b) {
    b.onclick = function () { $('entrada').value = b.dataset.texto || b.textContent.trim(); autoResize(); $('entrada').focus(); };
  });

  /* ---------- topo / inicialização ---------- */
  $('btnChats').onclick = abrirDrawer;
  $('btnFecharChats').onclick = fecharDrawer;
  $('drawerOverlay').onclick = fecharDrawer;
  $('btnNovoChat').onclick = novoChat;
  $('btnNovoChat2').onclick = novoChat;
  $('btnExtensoes').onclick = abrirExtensoes;
  $('btnModelos').onclick = abrirModelos;
  $('btnGithub').onclick = abrirGithub;
  $('btnConfig').onclick = function () { abrirPainel('painelConfig'); renderConfig(); };
  $('pilulaModelo').onclick = abrirModelos;
  $('pilulaRepo').onclick = abrirGithub;

  renderMensagens();
  renderChats();
  renderConfig();
  renderExtensoes();
  renderGithub();
  autoResize();
})();
