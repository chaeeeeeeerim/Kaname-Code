/* Kaname Code — GitHub na versão web (navegador/WebView, file://).
   Script clássico, sem módulos ES, sem CDN e sem dependências.
   Expõe window.KC.github. Mensagens ao usuário em português brasileiro.
   Leitura de repo público funciona sem login; escrita exige token.
   Repo vazio (409 "Git Repository is empty") nunca é tratado como conflito:
   a primeira escrita inicializa o repo. */
(function () {
  'use strict';

  var root = typeof window !== 'undefined' ? window : globalThis;
  root.KC = root.KC || {};

  var API = 'https://api.github.com';
  // client_id público do GitHub CLI, usado pelo device flow público
  // (o app aparece como "GitHub CLI" na tela de autorização).
  // Pode ser sobrescrito em deviceStart(clientId)/devicePoll(codigo, clientId).
  var DEVICE_CLIENT_ID = '178c6fc778ccc68e1d6a';
  var ultimoClientId = DEVICE_CLIENT_ID;

  function texto(v) { return v == null ? '' : String(v); }
  function numero(v, padrao) {
    var n = Number(v);
    return isFinite(n) ? n : (padrao || 0);
  }
  function tokenDe(state) {
    if (!state) return '';
    if (typeof state === 'string') return state.trim();
    return texto(
      (state.settings && state.settings.githubToken) ||
      state.githubToken || state.token || '').trim();
  }
  function encPath(p) {
    return texto(p).split('/').filter(function (parte) { return parte !== ''; })
      .map(encodeURIComponent).join('/');
  }
  function truncar(s, limite) {
    s = texto(s);
    if (s.length <= limite) return s;
    return s.slice(0, limite) + '\n[...truncado: ' + s.length + ' caracteres no total...]';
  }

  // Base64 <-> UTF-8 sem Buffer (navegador/WebView).
  function b64encode(str) {
    var bytes = new TextEncoder().encode(texto(str));
    var binario = '';
    var pedaco = 0x8000;
    for (var i = 0; i < bytes.length; i += pedaco) {
      binario += String.fromCharCode.apply(null, bytes.subarray(i, i + pedaco));
    }
    return btoa(binario);
  }
  function b64decode(b64) {
    var binario = atob(texto(b64).replace(/\s/g, ''));
    var bytes = new Uint8Array(binario.length);
    for (var i = 0; i < binario.length; i++) bytes[i] = binario.charCodeAt(i);
    return new TextDecoder('utf-8').decode(bytes);
  }

  /* ---------------- repo ---------------- */

  // Aceita "dono/repo", URL do GitHub (com ou sem .git/caminho extra)
  // e SSH "git@github.com:dono/repo.git". Inválido -> null.
  function parseRepo(entrada) {
    var s = texto(entrada).trim();
    if (!s) return null;
    s = s.replace(/^git@github\.com:/i, '')
      .replace(/^https?:\/\/github\.com\//i, '')
      .replace(/^github\.com\//i, '');
    var partes = s.split('/').filter(Boolean);
    if (partes.length < 2) return null;
    var owner = partes[0];
    var repo = partes[1].replace(/\.git$/i, '');
    if (!/^[\w.-]+$/.test(owner) || !/^[\w.-]+$/.test(repo)) return null;
    return { owner: owner, repo: repo, name: repo, full: owner + '/' + repo };
  }
  function repoOuErro(repo) {
    var parsed = parseRepo(repo);
    if (!parsed) {
      var err = new Error('Repo inválido: "' + texto(repo) + '". Use o formato dono/repo (ex.: chaeeeeeeerim/Kaname-Code).');
      err.status = 400;
      throw err;
    }
    return parsed;
  }
  function exigirLogin(state, acao) {
    if (!tokenDe(state)) {
      var err = new Error('Isso exige login no GitHub (' + (acao || 'escrita') +
        '). Faça login em ⚙ → GitHub ou cole um token pessoal. Leitura de repo público funciona sem login.');
      err.status = 401;
      err.precisaLogin = true;
      throw err;
    }
  }

  /* ---------------- chamada base à API ---------------- */

  function mensagemErro(status, mensagemApi, vazio) {
    if (vazio) return 'O repositório ainda está vazio (sem nenhum commit). Escrever o primeiro arquivo inicializa o repo.';
    if (status === 401) return 'GitHub recusou o login (401): token inválido ou expirado. Faça login de novo em ⚙ → GitHub.';
    if (status === 403 && /rate limit/i.test(mensagemApi)) {
      return 'Limite de requisições do GitHub atingido (403). Espere alguns minutos' +
        ' — logado, o limite é bem maior.';
    }
    if (status === 403) return 'GitHub negou o acesso (403): ' + mensagemApi + ' Confira as permissões do token/conta neste repo.';
    if (status === 404) return 'Não encontrado no GitHub (404): ' + mensagemApi + ' Confira dono/repo, branch e caminho — repo privado sem login também aparece como 404.';
    if (status === 409) return 'Conflito no GitHub (409): ' + mensagemApi;
    if (status === 422) return 'GitHub recusou os dados (422): ' + mensagemApi;
    return 'GitHub respondeu ' + status + ': ' + mensagemApi;
  }

  /* api(state, path, opts) — opts: {method, body, headers, signal}.
     Erros lançam Error em pt-BR com .status, .body e .vazio (409 repo vazio). */
  function api(state, path, opts) {
    opts = opts || {};
    if (typeof opts === 'string') opts = { method: opts };
    var method = texto(opts.method || 'GET').toUpperCase();
    var url = /^https?:\/\//i.test(texto(path)) ? texto(path)
      : API + (texto(path).charAt(0) === '/' ? texto(path) : '/' + texto(path));
    var headers = {
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28'
    };
    var token = tokenDe(state);
    if (token) headers.Authorization = 'Bearer ' + token;
    if (opts.headers) {
      Object.keys(opts.headers).forEach(function (k) { headers[k] = opts.headers[k]; });
    }
    var init = { method: method, headers: headers, signal: opts.signal };
    if (opts.body !== undefined) {
      headers['Content-Type'] = 'application/json';
      init.body = typeof opts.body === 'string' ? opts.body : JSON.stringify(opts.body);
    }
    return fetch(url, init).then(function (res) {
      if (res.status === 204) return null;
      return res.text().then(function (corpo) {
        var json = null;
        try { json = corpo ? JSON.parse(corpo) : null; } catch (e) { json = corpo; }
        if (!res.ok) {
          var mensagemApi = texto((json && json.message) || corpo).slice(0, 300);
          var vazio = res.status === 409 && /empty/i.test(mensagemApi);
          var err = new Error(mensagemErro(res.status, mensagemApi, vazio));
          err.status = res.status;
          err.body = json;
          err.vazio = vazio;
          if (res.status === 403 && /rate limit/i.test(mensagemApi)) err.rateLimit = true;
          throw err;
        }
        return json;
      });
    }, function (errRede) {
      if (errRede && errRede.name === 'AbortError') throw errRede;
      var err = new Error('Não consegui falar com o GitHub (rede/CORS). Confira a internet do aparelho e tente de novo.');
      err.status = 0;
      err.cors = true;
      err.cause = errRede;
      throw err;
    });
  }

  function ehVazio(err) {
    return !!(err && (err.vazio || (err.status === 409 && /empty/i.test(texto(err.message)))));
  }

  /* ---------------- leitura ---------------- */

  function me(state) {
    exigirLogin(state, 'ver a conta');
    return api(state, '/user').then(function (u) {
      u.nome = u.name || u.login;
      u.avatarUrl = u.avatar_url;
      u.url = u.html_url;
      return u;
    });
  }

  function normalizarRepo(r) {
    return {
      full_name: r.full_name,
      owner: r.owner && r.owner.login,
      repo: r.name,
      name: r.name,
      private: !!r.private,
      privado: !!r.private,
      default_branch: r.default_branch,
      description: r.description || '',
      descricao: r.description || '',
      language: r.language || '',
      linguagem: r.language || '',
      html_url: r.html_url,
      url: r.html_url,
      updated_at: r.updated_at,
      atualizadoEm: r.updated_at,
      size: r.size
    };
  }

  function listRepos(state) {
    if (!tokenDe(state)) {
      var err = new Error('Para listar os seus repositórios é preciso login no GitHub. Faça login em ⚙ → GitHub (ou informe dono/repo manualmente para ler um repo público).');
      err.status = 401;
      err.precisaLogin = true;
      return Promise.reject(err);
    }
    return api(state, '/user/repos?per_page=100&sort=updated').then(function (repos) {
      return (Array.isArray(repos) ? repos : []).map(normalizarRepo);
    });
  }

  function repoInfo(state, repo) {
    var r = repoOuErro(repo);
    return api(state, '/repos/' + r.full).then(function (info) {
      var saida = normalizarRepo(info);
      saida.stars = info.stargazers_count;
      saida.forks = info.forks_count;
      saida.openIssues = info.open_issues_count;
      saida.criadoEm = info.created_at;
      return saida;
    });
  }

  function listBranches(state, repo) {
    var r = repoOuErro(repo);
    return api(state, '/repos/' + r.full + '/branches?per_page=100')
      .then(function (branches) {
        return (Array.isArray(branches) ? branches : []).map(function (b) {
          return {
            name: b.name, nome: b.name,
            sha: b.commit && b.commit.sha,
            protected: !!b.protected, protegida: !!b.protected
          };
        });
      })
      .catch(function (err) {
        if (ehVazio(err)) return [];
        throw err;
      });
  }

  function listCommits(state, repo, branch, n) {
    if (typeof branch === 'number') { n = branch; branch = ''; }
    var r = repoOuErro(repo);
    var limite = Math.min(100, Math.max(1, numero(n, 20)));
    var q = '?per_page=' + limite + (branch ? '&sha=' + encodeURIComponent(branch) : '');
    return api(state, '/repos/' + r.full + '/commits' + q)
      .then(function (commits) {
        return (Array.isArray(commits) ? commits : []).map(function (c) {
          var autor = (c.commit && c.commit.author) || {};
          return {
            sha: c.sha,
            shaCurto: texto(c.sha).slice(0, 7),
            message: texto(c.commit && c.commit.message).split('\n')[0],
            mensagem: texto(c.commit && c.commit.message).split('\n')[0],
            author: autor.name || (c.author && c.author.login) || '',
            autor: autor.name || (c.author && c.author.login) || '',
            date: autor.date || '',
            data: autor.date || '',
            url: c.html_url
          };
        });
      })
      .catch(function (err) {
        if (ehVazio(err)) return [];
        throw err;
      });
  }

  /* Árvore recursiva do repo (ou de um prefixo). Repo vazio -> [].
     O array devolvido pode trazer .truncated=true se o GitHub cortou a lista. */
  function getTree(state, repo, branch, path) {
    var r = repoOuErro(repo);
    var ref = texto(branch) || 'HEAD';
    return api(state, '/repos/' + r.full + '/git/trees/' + encPath(ref) + '?recursive=1')
      .then(function (tree) {
        var prefixo = texto(path).replace(/^\/|\/$/g, '');
        var itens = (tree && Array.isArray(tree.tree) ? tree.tree : [])
          .filter(function (item) {
            return !prefixo || item.path === prefixo || item.path.indexOf(prefixo + '/') === 0;
          })
          .map(function (item) {
            return {
              path: item.path,
              type: item.type === 'tree' ? 'dir' : 'file',
              tipo: item.type === 'tree' ? 'pasta' : 'arquivo',
              size: item.size,
              sha: item.sha
            };
          });
        itens.truncated = !!(tree && tree.truncated);
        return itens;
      })
      .catch(function (err) {
        if (ehVazio(err)) return [];
        throw err;
      });
  }

  /* Sem `path`: árvore recursiva inteira. Com `path`: conteúdo daquela pasta
     (um nível). Repo vazio -> []. */
  function listFiles(state, repo, branch, path) {
    var r = repoOuErro(repo);
    if (!texto(path)) return getTree(state, repo, branch);
    var q = branch ? '?ref=' + encodeURIComponent(branch) : '';
    return api(state, '/repos/' + r.full + '/contents/' + encPath(path) + q)
      .then(function (data) {
        var arr = Array.isArray(data) ? data : [data];
        return arr.map(function (f) {
          return {
            path: f.path,
            type: f.type === 'dir' ? 'dir' : 'file',
            tipo: f.type === 'dir' ? 'pasta' : 'arquivo',
            size: f.size,
            sha: f.sha,
            url: f.html_url
          };
        });
      })
      .catch(function (err) {
        if (ehVazio(err)) return [];
        if (err.status === 404 && !texto(path)) return [];
        throw err;
      });
  }

  function readFile(state, repo, branch, path) {
    var r = repoOuErro(repo);
    if (!texto(path)) {
      return Promise.reject(new Error('Informe o caminho do arquivo para ler (ex.: src/index.js).'));
    }
    var q = branch ? '?ref=' + encodeURIComponent(branch) : '';
    return api(state, '/repos/' + r.full + '/contents/' + encPath(path) + q)
      .then(function (data) {
        if (Array.isArray(data)) {
          throw new Error('"' + path + '" é uma pasta, não um arquivo. Liste a pasta para ver o conteúdo.');
        }
        var resultado = {
          path: data.path, sha: data.sha, size: data.size, url: data.html_url
        };
        if (data.encoding === 'base64' && data.content) {
          resultado.content = b64decode(data.content);
          resultado.conteudo = resultado.content;
          return resultado;
        }
        // Arquivo grande: a Contents API não manda o conteúdo; busca o blob.
        if (data.sha) {
          return api(state, '/repos/' + r.full + '/git/blobs/' + encodeURIComponent(data.sha))
            .then(function (blob) {
              resultado.content = blob.encoding === 'base64'
                ? b64decode(blob.content) : texto(blob.content);
              resultado.conteudo = resultado.content;
              return resultado;
            });
        }
        resultado.content = texto(data.content);
        resultado.conteudo = resultado.content;
        return resultado;
      });
  }

  function searchCode(state, repo, q) {
    var r = repoOuErro(repo);
    if (!texto(q).trim()) return Promise.reject(new Error('Informe o termo para buscar no código.'));
    var consulta = encodeURIComponent(texto(q).trim() + ' repo:' + r.full);
    return api(state, '/search/code?q=' + consulta + '&per_page=30', {
      headers: { Accept: 'application/vnd.github.text-match+json' }
    }).then(function (data) {
      return ((data && data.items) || []).map(function (item) {
        var trechos = (item.text_matches || []).map(function (t) { return t.fragment; })
          .filter(Boolean);
        return {
          path: item.path,
          url: item.html_url,
          trecho: trechos.join('\n---\n').slice(0, 1200)
        };
      });
    });
  }

  /* ---------------- escrita ---------------- */

  function validarCaminho(path) {
    var p = texto(path).trim().replace(/^\.\//, '').replace(/^\//, '');
    if (!p || p.split('/').indexOf('..') >= 0) {
      throw new Error('Caminho de arquivo inválido: "' + texto(path) + '". Use caminho relativo dentro do repo (ex.: src/index.js).');
    }
    return p;
  }
  function urlCommit(r, sha) {
    return sha ? 'https://github.com/' + r.full + '/commit/' + sha : 'https://github.com/' + r.full;
  }

  /* Inicialização via Contents API, arquivo a arquivo. Serve para repo vazio
     (o primeiro PUT cria o primeiro commit/branch) e para ref inexistente.
     Se o arquivo já existir naquele branch, reaproveita o sha (sobrescreve). */
  function escreverViaContents(state, r, branch, files, message) {
    var ultimo = null;
    var cadeia = Promise.resolve();
    files.forEach(function (file) {
      cadeia = cadeia.then(function () {
        var path = validarCaminho(file.path);
        var q = branch ? '?ref=' + encodeURIComponent(branch) : '';
        return api(state, '/repos/' + r.full + '/contents/' + encPath(path) + q)
          .then(function (atual) {
            return Array.isArray(atual) ? null : atual.sha;
          })
          .catch(function (err) {
            if (err.status === 404 || ehVazio(err)) return null; // ainda não existe / repo vazio
            throw err;
          })
          .then(function (sha) {
            var body = {
              message: message || 'kaname: atualizar ' + path,
              content: b64encode(file.content)
            };
            if (sha) body.sha = sha;
            if (branch) body.branch = branch;
            return api(state, '/repos/' + r.full + '/contents/' + encPath(path), {
              method: 'PUT', body: body
            });
          })
          .then(function (data) {
            ultimo = {
              sha: data && data.commit && data.commit.sha,
              url: (data && data.commit && data.commit.html_url) ||
                (data && data.content && data.content.html_url)
            };
          });
      });
    });
    return cadeia.then(function () {
      return {
        sha: ultimo && ultimo.sha,
        url: (ultimo && ultimo.url) || urlCommit(r, ultimo && ultimo.sha),
        branch: branch || '',
        files: files.map(function (f) { return validarCaminho(f.path); }),
        inicializou: true
      };
    });
  }

  /* Vários arquivos num commit só, via Git Data API:
     ref -> commit -> tree -> commit -> update ref.
     Repo vazio/409 ou ref inexistente: inicializa via Contents API.
     Conflito de fast-forward: relê a ref e tenta de novo 1 vez. */
  function writeFiles(state, repo, branch, files, message) {
    var r;
    try {
      exigirLogin(state, 'escrever no repo');
      r = repoOuErro(repo);
      if (!Array.isArray(files) || !files.length) {
        throw new Error('Nenhum arquivo para escrever. Informe files: [{path, content}].');
      }
      files = files.map(function (f) {
        return { path: validarCaminho(f && f.path), content: texto(f && f.content) };
      });
    } catch (err) {
      return Promise.reject(err);
    }
    var branchAlvo = texto(branch).trim();
    var mensagem = texto(message).trim() ||
      'kaname: atualizar ' + files.map(function (f) { return f.path; }).join(', ');

    function branchEfetiva() {
      if (branchAlvo) return Promise.resolve(branchAlvo);
      return repoInfo(state, r.full)
        .then(function (info) { return info.default_branch || 'main'; })
        .catch(function () { return 'main'; });
    }

    function tentarGitData(nomeBranch, tentativa) {
      return api(state, '/repos/' + r.full + '/git/ref/heads/' + encPath(nomeBranch))
        .then(function (ref) {
          var headSha = ref && ref.object && ref.object.sha;
          return api(state, '/repos/' + r.full + '/git/commits/' + encodeURIComponent(headSha))
            .then(function (commit) {
              return api(state, '/repos/' + r.full + '/git/trees', {
                method: 'POST',
                body: {
                  base_tree: commit.tree && commit.tree.sha,
                  tree: files.map(function (f) {
                    return { path: f.path, mode: '100644', type: 'blob', content: f.content };
                  })
                }
              });
            })
            .then(function (tree) {
              return api(state, '/repos/' + r.full + '/git/commits', {
                method: 'POST',
                body: { message: mensagem, tree: tree.sha, parents: [headSha] }
              });
            })
            .then(function (novoCommit) {
              return api(state, '/repos/' + r.full + '/git/refs/heads/' + encPath(nomeBranch), {
                method: 'PATCH',
                body: { sha: novoCommit.sha, force: false }
              }).then(function () {
                return {
                  sha: novoCommit.sha,
                  url: novoCommit.html_url || urlCommit(r, novoCommit.sha),
                  branch: nomeBranch,
                  files: files.map(function (f) { return f.path; })
                };
              });
            });
        })
        .catch(function (err) {
          // Repo vazio ou branch ainda inexistente: inicializa via Contents.
          // Nunca tratar 409 de repo vazio como conflito.
          if (ehVazio(err) || err.status === 404) {
            return escreverViaContents(state, r, nomeBranch, files, mensagem)
              .catch(function (errContents) {
                // Branch nova num repo que já tem commits: a Contents API pode
                // recusar branch inexistente. Cria a branch a partir da padrão
                // e tenta o caminho Git Data uma vez.
                if ((errContents.status === 404 || errContents.status === 422) && tentativa === 0) {
                  return repoInfo(state, r.full).then(function (info) {
                    if (!info.default_branch || info.default_branch === nomeBranch) throw errContents;
                    return createBranch(state, r.full, nomeBranch, info.default_branch)
                      .then(function () { return tentarGitData(nomeBranch, tentativa + 1); });
                  });
                }
                throw errContents;
              });
          }
          // Alguém commitou no meio (fast-forward recusado): relê e tenta 1 vez.
          var conflito = err.status === 422 || err.status === 409;
          if (conflito && tentativa === 0) return tentarGitData(nomeBranch, tentativa + 1);
          throw err;
        });
    }

    return branchEfetiva().then(function (nomeBranch) {
      return tentarGitData(nomeBranch, 0);
    });
  }

  function writeFile(state, repo, branch, path, content, message) {
    return writeFiles(state, repo, branch, [{ path: path, content: content }], message)
      .then(function (resultado) {
        resultado.path = validarCaminho(path);
        return resultado;
      });
  }

  function editFile(state, repo, branch, path, oldText, newText, message) {
    try { exigirLogin(state, 'editar arquivo'); } catch (err) { return Promise.reject(err); }
    if (!texto(oldText)) return Promise.reject(new Error('Informe o trecho antigo exato para substituir.'));
    return readFile(state, repo, branch, path).then(function (atual) {
      if (atual.content.indexOf(oldText) < 0) {
        throw new Error('Trecho não encontrado em ' + path + '; nada foi alterado. Leia o arquivo de novo e copie o trecho exato.');
      }
      var novo = atual.content.replace(oldText, texto(newText));
      return writeFile(state, repo, branch, path, novo,
        message || 'kaname: editar ' + path);
    });
  }

  function deleteFile(state, repo, branch, path, message) {
    var r;
    try {
      exigirLogin(state, 'apagar arquivo');
      r = repoOuErro(repo);
      path = validarCaminho(path);
    } catch (err) { return Promise.reject(err); }
    return readFile(state, repo, branch, path).then(function (atual) {
      var body = { message: message || 'kaname: apagar ' + path, sha: atual.sha };
      if (branch) body.branch = branch;
      return api(state, '/repos/' + r.full + '/contents/' + encPath(path), {
        method: 'DELETE', body: body
      }).then(function (data) {
        var sha = data && data.commit && data.commit.sha;
        return { deleted: path, apagado: path, sha: sha, url: urlCommit(r, sha), branch: branch || '' };
      });
    });
  }

  // Ler + escrever no destino + apagar a origem (dois commits).
  function moveFile(state, repo, branch, from, to, message) {
    try { exigirLogin(state, 'mover arquivo'); } catch (err) { return Promise.reject(err); }
    var destino;
    try { destino = validarCaminho(to); } catch (err) { return Promise.reject(err); }
    return readFile(state, repo, branch, from).then(function (atual) {
      var msg = message || 'kaname: mover ' + from + ' -> ' + destino;
      return writeFile(state, repo, branch, destino, atual.content, msg)
        .then(function (escrito) {
          return deleteFile(state, repo, branch, from, msg).then(function () {
            return {
              moved: { from: from, to: destino },
              movido: { de: from, para: destino },
              sha: escrito.sha, url: escrito.url, branch: branch || ''
            };
          });
        });
    });
  }

  function createBranch(state, repo, nome, fromBranch) {
    var r;
    try {
      exigirLogin(state, 'criar branch');
      r = repoOuErro(repo);
      if (!texto(nome).trim()) throw new Error('Informe o nome da nova branch.');
    } catch (err) { return Promise.reject(err); }
    var origem = texto(fromBranch).trim()
      ? Promise.resolve(texto(fromBranch).trim())
      : repoInfo(state, r.full).then(function (info) { return info.default_branch; });
    return origem.then(function (branchOrigem) {
      if (!branchOrigem) {
        throw new Error('O repo ainda está vazio: escreva o primeiro arquivo para criar a branch inicial antes de criar outra.');
      }
      return api(state, '/repos/' + r.full + '/git/ref/heads/' + encPath(branchOrigem))
        .then(function (ref) {
          return api(state, '/repos/' + r.full + '/git/refs', {
            method: 'POST',
            body: { ref: 'refs/heads/' + texto(nome).trim(), sha: ref.object.sha }
          });
        })
        .then(function () {
          return { name: texto(nome).trim(), nome: texto(nome).trim(), from: branchOrigem, aPartirDe: branchOrigem };
        })
        .catch(function (err) {
          if (ehVazio(err)) {
            throw new Error('O repo ainda está vazio: escreva o primeiro arquivo para criar a branch inicial antes de criar outra.');
          }
          if (err.status === 422 && /already exists/i.test(texto(err.body && err.body.message))) {
            throw new Error('A branch "' + texto(nome).trim() + '" já existe neste repo.');
          }
          throw err;
        });
    });
  }

  function deleteBranch(state, repo, nome) {
    var r;
    try {
      exigirLogin(state, 'apagar branch');
      r = repoOuErro(repo);
      if (!texto(nome).trim()) throw new Error('Informe o nome da branch para apagar.');
    } catch (err) { return Promise.reject(err); }
    return api(state, '/repos/' + r.full + '/git/refs/heads/' + encPath(texto(nome).trim()), {
      method: 'DELETE'
    }).then(function () {
      return { deleted: texto(nome).trim(), apagada: texto(nome).trim() };
    });
  }

  function compareBranches(state, repo, base, head) {
    var r = repoOuErro(repo);
    if (!texto(base) || !texto(head)) {
      return Promise.reject(new Error('Informe as duas branches para comparar (base e head).'));
    }
    return api(state, '/repos/' + r.full + '/compare/' +
      encodeURIComponent(base) + '...' + encodeURIComponent(head))
      .then(function (data) {
        return {
          status: data.status,
          ahead_by: data.ahead_by, aFrente: data.ahead_by,
          behind_by: data.behind_by, atras: data.behind_by,
          total_commits: data.total_commits,
          url: data.html_url,
          files: (data.files || []).map(function (f) {
            return {
              filename: f.filename, path: f.filename, status: f.status,
              additions: f.additions, deletions: f.deletions,
              patch: truncar(f.patch || '', 4000)
            };
          })
        };
      });
  }

  function getCommitDiff(state, repo, sha) {
    var r = repoOuErro(repo);
    if (!texto(sha).trim()) return Promise.reject(new Error('Informe o sha do commit.'));
    return api(state, '/repos/' + r.full + '/commits/' + encodeURIComponent(texto(sha).trim()))
      .then(function (data) {
        var files = (data.files || []).map(function (f) {
          return {
            filename: f.filename, path: f.filename, status: f.status,
            additions: f.additions, deletions: f.deletions,
            patch: truncar(f.patch || '', 6000)
          };
        });
        return {
          sha: data.sha,
          message: data.commit && data.commit.message,
          mensagem: data.commit && data.commit.message,
          author: data.commit && data.commit.author && data.commit.author.name,
          date: data.commit && data.commit.author && data.commit.author.date,
          url: data.html_url,
          files: files,
          diff: truncar(files.map(function (f) {
            return '--- ' + f.filename + ' (' + f.status + ', +' + f.additions +
              ' -' + f.deletions + ')\n' + (f.patch || '(sem patch — arquivo binário ou grande)');
          }).join('\n\n'), 30000)
        };
      });
  }

  function createPR(state, repo, tituloOuOpcoes, head, base, body) {
    var opcoes = (tituloOuOpcoes && typeof tituloOuOpcoes === 'object')
      ? tituloOuOpcoes
      : { title: tituloOuOpcoes, head: head, base: base, body: body };
    var r;
    try {
      exigirLogin(state, 'abrir pull request');
      r = repoOuErro(repo);
      if (!texto(opcoes.title || opcoes.titulo).trim()) throw new Error('Informe o título do pull request.');
      if (!texto(opcoes.head).trim()) throw new Error('Informe a branch de origem (head) do pull request.');
    } catch (err) { return Promise.reject(err); }
    var basePromise = texto(opcoes.base).trim()
      ? Promise.resolve(texto(opcoes.base).trim())
      : repoInfo(state, r.full).then(function (info) { return info.default_branch; });
    return basePromise.then(function (baseFinal) {
      return api(state, '/repos/' + r.full + '/pulls', {
        method: 'POST',
        body: {
          title: texto(opcoes.title || opcoes.titulo).trim(),
          head: texto(opcoes.head).trim(),
          base: baseFinal,
          body: texto(opcoes.body || opcoes.corpo)
        }
      });
    }).then(function (data) {
      return { number: data.number, numero: data.number, url: data.html_url, title: data.title };
    });
  }

  function createIssue(state, repo, tituloOuOpcoes, body) {
    var opcoes = (tituloOuOpcoes && typeof tituloOuOpcoes === 'object')
      ? tituloOuOpcoes
      : { title: tituloOuOpcoes, body: body };
    var r;
    try {
      exigirLogin(state, 'criar issue');
      r = repoOuErro(repo);
      if (!texto(opcoes.title || opcoes.titulo).trim()) throw new Error('Informe o título da issue.');
    } catch (err) { return Promise.reject(err); }
    var payload = {
      title: texto(opcoes.title || opcoes.titulo).trim(),
      body: texto(opcoes.body || opcoes.corpo)
    };
    if (Array.isArray(opcoes.labels) && opcoes.labels.length) payload.labels = opcoes.labels;
    return api(state, '/repos/' + r.full + '/issues', { method: 'POST', body: payload })
      .then(function (data) {
        return { number: data.number, numero: data.number, url: data.html_url, title: data.title };
      });
  }

  function listPRs(state, repo, estadoPr) {
    var r = repoOuErro(repo);
    return api(state, '/repos/' + r.full + '/pulls?state=' +
      encodeURIComponent(estadoPr || 'open') + '&per_page=30')
      .then(function (prs) {
        return (Array.isArray(prs) ? prs : []).map(function (p) {
          return {
            number: p.number, title: p.title, state: p.state,
            head: p.head && p.head.ref, base: p.base && p.base.ref, url: p.html_url
          };
        });
      });
  }

  function listIssues(state, repo, estadoIssue) {
    var r = repoOuErro(repo);
    return api(state, '/repos/' + r.full + '/issues?state=' +
      encodeURIComponent(estadoIssue || 'open') + '&per_page=30')
      .then(function (issues) {
        return (Array.isArray(issues) ? issues : [])
          .filter(function (i) { return !i.pull_request; })
          .map(function (i) {
            return { number: i.number, title: i.title, state: i.state, url: i.html_url };
          });
      });
  }

  /* ---------------- login por device flow ----------------
     Atenção honesta: github.com/login/* nem sempre libera CORS para páginas
     web; se o navegador bloquear, lançamos erro com err.cors = true e a
     interface deve oferecer colar um token pessoal como alternativa. */

  function erroCorsDevice(causa) {
    var err = new Error('O navegador bloqueou o login por código do GitHub (CORS/rede) — ' +
      'isso é limitação do github.com/login para páginas web, não erro seu. ' +
      'Alternativa: crie um token pessoal no GitHub (Settings → Developer settings → ' +
      'Personal access tokens, permissão de repo) e cole em ⚙ → GitHub.');
    err.cors = true;
    err.status = 0;
    err.cause = causa;
    return err;
  }

  function postDevice(url, campos) {
    var corpo = new URLSearchParams();
    Object.keys(campos).forEach(function (k) { corpo.append(k, campos[k]); });
    return fetch(url, {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/x-www-form-urlencoded' },
      body: corpo.toString()
    }).then(function (res) {
      return res.text().then(function (textoResposta) {
        var json = null;
        try { json = textoResposta ? JSON.parse(textoResposta) : null; } catch (e) { json = null; }
        return { res: res, json: json, texto: textoResposta };
      });
    }, function (errRede) {
      throw erroCorsDevice(errRede);
    });
  }

  // deviceStart(clientId?) -> {userCode, verificationUri, deviceCode, interval, expiresIn, clientId}
  function deviceStart(clientId) {
    var opcoes = (clientId && typeof clientId === 'object') ? clientId : { clientId: clientId };
    var id = texto(opcoes.clientId || DEVICE_CLIENT_ID).trim();
    ultimoClientId = id;
    return postDevice('https://github.com/login/device/code', {
      client_id: id,
      scope: texto(opcoes.scope || 'repo')
    }).then(function (r) {
      if (!r.res.ok || !r.json || !r.json.device_code) {
        var err = new Error('Falha ao iniciar o login no GitHub (' + r.res.status + ')' +
          (r.json && (r.json.error_description || r.json.error)
            ? ': ' + (r.json.error_description || r.json.error) : '') +
          '. Tente de novo ou cole um token pessoal em ⚙ → GitHub.');
        err.status = r.res.status;
        err.body = r.json || r.texto;
        throw err;
      }
      return {
        userCode: r.json.user_code,
        user_code: r.json.user_code,
        verificationUri: r.json.verification_uri || 'https://github.com/login/device',
        verification_uri: r.json.verification_uri || 'https://github.com/login/device',
        deviceCode: r.json.device_code,
        device_code: r.json.device_code,
        interval: numero(r.json.interval, 5),
        expiresIn: numero(r.json.expires_in, 900),
        clientId: id
      };
    });
  }

  /* devicePoll(deviceCode, clientId?) — uma tentativa por chamada.
     -> {token, tokenType, scope} quando autorizado
     -> {pending:true, interval} enquanto aguarda (slowDown quando o GitHub pede calma)
     Lança erro em pt-BR se expirar/recusar; err.cors=true se o navegador bloquear. */
  function devicePoll(deviceCode, clientId) {
    var codigo = deviceCode;
    var id = clientId;
    if (deviceCode && typeof deviceCode === 'object') {
      codigo = deviceCode.deviceCode || deviceCode.device_code;
      id = deviceCode.clientId || clientId;
    }
    id = texto(id || ultimoClientId || DEVICE_CLIENT_ID).trim();
    if (!texto(codigo).trim()) {
      return Promise.reject(new Error('Código de dispositivo ausente: inicie o login de novo.'));
    }
    return postDevice('https://github.com/login/oauth/access_token', {
      client_id: id,
      device_code: texto(codigo).trim(),
      grant_type: 'urn:ietf:params:oauth:grant-type:device_code'
    }).then(function (r) {
      var json = r.json || {};
      if (json.access_token) {
        return {
          token: json.access_token,
          tokenType: json.token_type || 'bearer',
          scope: json.scope || ''
        };
      }
      if (json.error === 'authorization_pending') {
        return { pending: true, interval: 5 };
      }
      if (json.error === 'slow_down') {
        return { pending: true, slowDown: true, interval: numero(json.interval, 10) };
      }
      if (json.error === 'expired_token') {
        throw new Error('O código de login expirou. Toque em "Entrar com GitHub" de novo para gerar outro.');
      }
      if (json.error === 'access_denied') {
        throw new Error('Autorização recusada no GitHub. Se foi sem querer, tente o login de novo.');
      }
      var err = new Error('Login no GitHub falhou: ' +
        (json.error_description || json.error || ('HTTP ' + r.res.status)) +
        '. Tente de novo ou cole um token pessoal em ⚙ → GitHub.');
      err.status = r.res.status;
      err.body = json;
      throw err;
    });
  }

  /* ---------------- ferramentas para o modelo ---------------- */

  function fn(name, description, properties, required) {
    var props = {
      repo: { type: 'string', description: 'Repo dono/repo (opcional; padrão: repo escolhido neste chat)' },
      branch: { type: 'string', description: 'Branch (opcional; padrão: branch do chat ou a padrão do repo)' }
    };
    Object.keys(properties || {}).forEach(function (k) { props[k] = properties[k]; });
    return {
      type: 'function',
      function: {
        name: name,
        description: description,
        parameters: { type: 'object', properties: props, required: required || [] }
      }
    };
  }
  function str(description) { return { type: 'string', description: description }; }

  function tools() {
    return [
      fn('github_repo_info', 'Ver informações do repo (branch padrão, descrição, visibilidade). Use antes de assumir qualquer coisa sobre o repo.', {}),
      fn('github_list_files', 'Listar arquivos do repo (árvore recursiva) ou de uma pasta com path. Repo vazio devolve lista vazia.', {
        path: str('Pasta opcional, ex.: src (sem path, lista o repo inteiro)')
      }),
      fn('github_read_file', 'Ler o conteúdo completo de um arquivo do repo. Leia antes de editar ou afirmar o que há nele.', {
        path: str('Caminho do arquivo, ex.: src/index.js')
      }, ['path']),
      fn('github_search_code', 'Buscar um termo no código do repo e devolver arquivos/trechos encontrados.', {
        query: str('Termo ou trecho de código para buscar')
      }, ['query']),
      fn('github_list_branches', 'Listar as branches do repo.', {}),
      fn('github_create_branch', 'Criar uma branch nova (exige login no GitHub).', {
        name: str('Nome da nova branch'),
        from_branch: str('Branch de origem (opcional; padrão: branch padrão do repo)')
      }, ['name']),
      fn('github_delete_branch', 'Apagar uma branch (exige login). Confira o nome antes: é destrutivo.', {
        name: str('Nome da branch para apagar')
      }, ['name']),
      fn('github_switch_branch', 'Trocar a branch ativa deste chat (as próximas leituras/escritas usam ela).', {
        name: str('Nome da branch para ativar neste chat')
      }, ['name']),
      fn('github_compare_branches', 'Comparar duas branches (base...head): commits à frente/atrás e arquivos alterados com patch.', {
        base: str('Branch base'), head: str('Branch comparada')
      }, ['base', 'head']),
      fn('github_list_commits', 'Listar commits recentes da branch.', {
        limit: { type: 'number', description: 'Quantidade (padrão 20, máximo 100)' }
      }),
      fn('github_get_commit', 'Ver um commit e o diff (patch) dos arquivos dele.', {
        sha: str('Sha do commit (pode ser o curto)')
      }, ['sha']),
      fn('github_write_file', 'Criar ou sobrescrever um arquivo commitando (exige login; em repo vazio, inicializa o repo). Envie o conteúdo completo.', {
        path: str('Caminho do arquivo'),
        content: str('Conteúdo completo do arquivo'),
        message: str('Mensagem do commit (opcional)')
      }, ['path', 'content']),
      fn('github_write_files', 'Criar/sobrescrever vários arquivos num commit só (exige login; em repo vazio, inicializa o repo). Prefira esta ao entregar vários arquivos.', {
        files: {
          type: 'array',
          description: 'Arquivos do commit',
          items: {
            type: 'object',
            properties: { path: str('Caminho'), content: str('Conteúdo completo') },
            required: ['path', 'content']
          }
        },
        message: str('Mensagem do commit (opcional)')
      }, ['files']),
      fn('github_edit_file', 'Substituir um trecho exato de um arquivo commitando (exige login). O trecho antigo precisa existir igualzinho; leia o arquivo antes.', {
        path: str('Caminho do arquivo'),
        old_text: str('Trecho exato atual'),
        new_text: str('Trecho novo que entra no lugar'),
        message: str('Mensagem do commit (opcional)')
      }, ['path', 'old_text', 'new_text']),
      fn('github_delete_file', 'Apagar um arquivo commitando (exige login). Confira o caminho antes: é destrutivo.', {
        path: str('Caminho do arquivo para apagar'),
        message: str('Mensagem do commit (opcional)')
      }, ['path']),
      fn('github_move_file', 'Mover/renomear um arquivo commitando (exige login).', {
        from: str('Caminho atual'), to: str('Caminho novo'),
        message: str('Mensagem do commit (opcional)')
      }, ['from', 'to']),
      fn('github_create_pull_request', 'Abrir pull request (exige login).', {
        title: str('Título do PR'),
        head: str('Branch de origem'),
        base: str('Branch de destino (opcional; padrão: branch padrão do repo)'),
        body: str('Descrição do PR (opcional)')
      }, ['title', 'head']),
      fn('github_create_issue', 'Criar uma issue no repo (exige login).', {
        title: str('Título da issue'),
        body: str('Descrição da issue (opcional)')
      }, ['title'])
    ];
  }

  // Aceita também os nomes em português do CLI e sem o prefixo github_.
  var ALIASES = {
    listar_arquivos: 'github_list_files', github_listar_arquivos: 'github_list_files',
    ler_arquivo: 'github_read_file', github_ler_arquivo: 'github_read_file',
    buscar_codigo: 'github_search_code', github_buscar_codigo: 'github_search_code',
    listar_branches: 'github_list_branches', github_listar_branches: 'github_list_branches',
    criar_branch: 'github_create_branch', github_criar_branch: 'github_create_branch',
    apagar_branch: 'github_delete_branch', github_apagar_branch: 'github_delete_branch',
    trocar_branch: 'github_switch_branch', github_trocar_branch: 'github_switch_branch',
    comparar_branches: 'github_compare_branches', github_comparar_branches: 'github_compare_branches',
    listar_commits: 'github_list_commits', github_listar_commits: 'github_list_commits',
    ver_commit: 'github_get_commit', github_ver_commit: 'github_get_commit',
    escrever_arquivo: 'github_write_file', github_escrever_arquivo: 'github_write_file',
    escrever_arquivos: 'github_write_files', github_escrever_arquivos: 'github_write_files',
    editar_arquivo: 'github_edit_file', github_editar_arquivo: 'github_edit_file',
    apagar_arquivo: 'github_delete_file', github_apagar_arquivo: 'github_delete_file',
    mover_arquivo: 'github_move_file', github_mover_arquivo: 'github_move_file',
    criar_pr: 'github_create_pull_request', github_criar_pr: 'github_create_pull_request',
    criar_issue: 'github_create_issue', github_criar_issue: 'github_create_issue',
    info_repo: 'github_repo_info', github_info_repo: 'github_repo_info'
  };
  var ESCRITA = {
    github_write_file: true, github_write_files: true, github_edit_file: true,
    github_delete_file: true, github_move_file: true, github_create_branch: true,
    github_delete_branch: true, github_create_pull_request: true, github_create_issue: true
  };

  function pegar(args, nomes) {
    for (var i = 0; i < nomes.length; i++) {
      if (args[nomes[i]] !== undefined && args[nomes[i]] !== null && args[nomes[i]] !== '') {
        return args[nomes[i]];
      }
    }
    return undefined;
  }

  /* Executa uma ferramenta github_* usando repo/branch da sessão
     (args.repo/args.branch sobrescrevem). Devolve string (máx. ~12000
     caracteres) para voltar ao modelo; lança erro em pt-BR. */
  function execTool(state, sessao, name, args) {
    var nome = ALIASES[texto(name)] || texto(name);
    if (nome.indexOf('github_') !== 0 && ALIASES['github_' + nome]) nome = ALIASES['github_' + nome];
    if (typeof args === 'string') {
      try { args = JSON.parse(args || '{}'); } catch (e) {
        return Promise.reject(new Error('Argumentos da ferramenta ' + nome + ' vieram em JSON inválido.'));
      }
    }
    args = args || {};
    var repo = texto(pegar(args, ['repo']) || (sessao && sessao.repo) || '').trim();
    var branch = texto(pegar(args, ['branch']) || (sessao && sessao.branch) || '').trim();

    function resultado(valor) {
      var s = typeof valor === 'string' ? valor : JSON.stringify(valor, null, 2);
      return truncar(s, 12000);
    }
    function semRepo() {
      return Promise.reject(new Error('Nenhum repo escolhido neste chat. Peça para a pessoa escolher o repo no botão + / configurações, ou informe repo no formato dono/repo.'));
    }

    var conhecida = tools().some(function (t) { return t.function.name === nome; });
    if (!conhecida) {
      return Promise.reject(new Error('Ferramenta desconhecida: ' + texto(name) + '.'));
    }
    if (!repo) return semRepo();
    if (ESCRITA[nome]) {
      try { exigirLogin(state, 'usar ' + nome); } catch (err) { return Promise.reject(err); }
    }

    var path = pegar(args, ['path', 'caminho', 'arquivo']);
    var message = pegar(args, ['message', 'mensagem']);
    var promessa;

    switch (nome) {
      case 'github_repo_info':
        promessa = repoInfo(state, repo);
        break;
      case 'github_list_files':
        promessa = listFiles(state, repo, branch, path).then(function (itens) {
          if (!itens.length) return 'O repo ' + repo + ' está vazio (ou a pasta não tem itens). Escrever o primeiro arquivo inicializa o repo.';
          return itens.map(function (i) {
            return (i.type === 'dir' ? '📁 ' : '📄 ') + i.path +
              (i.size != null && i.type === 'file' ? ' (' + i.size + ' bytes)' : '');
          }).join('\n') + (itens.truncated ? '\n[lista truncada pelo GitHub]' : '');
        });
        break;
      case 'github_read_file':
        promessa = readFile(state, repo, branch, path).then(function (arquivo) {
          return 'Arquivo: ' + arquivo.path + (branch ? ' (branch ' + branch + ')' : '') +
            '\n---\n' + arquivo.content;
        });
        break;
      case 'github_search_code':
        promessa = searchCode(state, repo, pegar(args, ['query', 'consulta', 'termo', 'q']))
          .then(function (achados) {
            if (!achados.length) return 'Nada encontrado para essa busca em ' + repo + '.';
            return achados.map(function (a) {
              return a.path + (a.trecho ? '\n' + a.trecho : '');
            }).join('\n\n');
          });
        break;
      case 'github_list_branches':
        promessa = listBranches(state, repo).then(function (branches) {
          if (!branches.length) return 'O repo ' + repo + ' ainda não tem branches (está vazio).';
          return branches.map(function (b) {
            return '- ' + b.name + (b.name === branch ? ' (branch do chat)' : '');
          }).join('\n');
        });
        break;
      case 'github_create_branch':
        promessa = createBranch(state, repo,
          pegar(args, ['name', 'nome', 'branch_nova']),
          pegar(args, ['from_branch', 'a_partir_de', 'from', 'base']))
          .then(function (b) { return 'Branch "' + b.name + '" criada a partir de "' + b.from + '" em ' + repo + '.'; });
        break;
      case 'github_delete_branch':
        promessa = deleteBranch(state, repo, pegar(args, ['name', 'nome']))
          .then(function (b) { return 'Branch "' + b.deleted + '" apagada de ' + repo + '.'; });
        break;
      case 'github_switch_branch': {
        var destino = texto(pegar(args, ['name', 'nome', 'branch_destino']) || '').trim();
        if (!destino) {
          promessa = Promise.reject(new Error('Informe o nome da branch para ativar neste chat.'));
          break;
        }
        promessa = listBranches(state, repo).then(function (branches) {
          var existe = branches.some(function (b) { return b.name === destino; });
          if (!existe && branches.length) {
            throw new Error('A branch "' + destino + '" não existe em ' + repo +
              '. Branches existentes: ' + branches.map(function (b) { return b.name; }).join(', ') + '.');
          }
          if (sessao) {
            sessao.branch = destino;
            if (pegar(args, ['repo'])) sessao.repo = repo;
            sessao.atualizadaEm = Date.now();
          }
          return 'Branch do chat agora é "' + destino + '" em ' + repo + '.' +
            (existe ? '' : ' (repo vazio: ela nasce na primeira escrita)');
        });
        break;
      }
      case 'github_compare_branches':
        promessa = compareBranches(state, repo,
          pegar(args, ['base']), pegar(args, ['head']));
        break;
      case 'github_list_commits':
        promessa = listCommits(state, repo, branch,
          numero(pegar(args, ['limit', 'limite', 'n']), 20))
          .then(function (commits) {
            if (!commits.length) return 'Nenhum commit ainda em ' + repo + (branch ? ' na branch ' + branch : '') + ' (repo vazio).';
            return commits.map(function (c) {
              return c.shaCurto + ' · ' + c.message + ' — ' + c.author + ' (' + c.data + ')';
            }).join('\n');
          });
        break;
      case 'github_get_commit':
        promessa = getCommitDiff(state, repo, pegar(args, ['sha', 'commit']))
          .then(function (commit) {
            return 'Commit ' + commit.sha + ': ' + commit.message + '\n' + commit.url + '\n\n' + commit.diff;
          });
        break;
      case 'github_write_file':
        promessa = writeFile(state, repo, branch, path,
          pegar(args, ['content', 'conteudo']), message)
          .then(function (r) {
            return 'Arquivo ' + r.path + ' commitado em ' + repo +
              (r.branch ? ' na branch ' + r.branch : '') +
              '.\nCommit: ' + (r.sha || '(sem sha)') + '\n' + r.url;
          });
        break;
      case 'github_write_files': {
        var files = pegar(args, ['files', 'arquivos']);
        if (typeof files === 'string') {
          try { files = JSON.parse(files); } catch (e) { files = null; }
        }
        promessa = writeFiles(state, repo, branch, files, message)
          .then(function (r) {
            return r.files.length + ' arquivo(s) commitado(s) em ' + repo +
              (r.branch ? ' na branch ' + r.branch : '') + ': ' + r.files.join(', ') +
              '.\nCommit: ' + (r.sha || '(sem sha)') + '\n' + r.url;
          });
        break;
      }
      case 'github_edit_file':
        promessa = editFile(state, repo, branch, path,
          pegar(args, ['old_text', 'trecho_antigo', 'oldText']),
          pegar(args, ['new_text', 'trecho_novo', 'newText']), message)
          .then(function (r) {
            return 'Arquivo ' + path + ' editado e commitado em ' + repo +
              '.\nCommit: ' + (r.sha || '(sem sha)') + '\n' + r.url;
          });
        break;
      case 'github_delete_file':
        promessa = deleteFile(state, repo, branch, path, message)
          .then(function (r) {
            return 'Arquivo ' + r.deleted + ' apagado de ' + repo +
              '.\nCommit: ' + (r.sha || '(sem sha)') + '\n' + r.url;
          });
        break;
      case 'github_move_file':
        promessa = moveFile(state, repo, branch,
          pegar(args, ['from', 'de', 'origem']), pegar(args, ['to', 'para', 'destino']), message)
          .then(function (r) {
            return 'Arquivo movido de ' + r.moved.from + ' para ' + r.moved.to + ' em ' + repo + '.\n' + r.url;
          });
        break;
      case 'github_create_pull_request':
        promessa = createPR(state, repo, {
          title: pegar(args, ['title', 'titulo']),
          head: pegar(args, ['head']),
          base: pegar(args, ['base']) || branch,
          body: pegar(args, ['body', 'corpo'])
        }).then(function (pr) {
          return 'Pull request #' + pr.number + ' aberto: ' + pr.title + '\n' + pr.url;
        });
        break;
      case 'github_create_issue':
        promessa = createIssue(state, repo, {
          title: pegar(args, ['title', 'titulo']),
          body: pegar(args, ['body', 'corpo'])
        }).then(function (issue) {
          return 'Issue #' + issue.number + ' criada: ' + issue.title + '\n' + issue.url;
        });
        break;
      default:
        promessa = Promise.reject(new Error('Ferramenta desconhecida: ' + texto(name) + '.'));
    }
    return promessa.then(resultado);
  }

  /* ---------------- API exposta ---------------- */

  root.KC.github = {
    DEVICE_CLIENT_ID: DEVICE_CLIENT_ID,
    parseRepo: parseRepo,
    api: api,
    me: me,
    listRepos: listRepos,
    repoInfo: repoInfo,
    listBranches: listBranches,
    listCommits: listCommits,
    getTree: getTree,
    listFiles: listFiles,
    readFile: readFile,
    searchCode: searchCode,
    writeFile: writeFile,
    writeFiles: writeFiles,
    editFile: editFile,
    deleteFile: deleteFile,
    moveFile: moveFile,
    createBranch: createBranch,
    deleteBranch: deleteBranch,
    compareBranches: compareBranches,
    createPR: createPR,
    createIssue: createIssue,
    listPRs: listPRs,
    listIssues: listIssues,
    getCommitDiff: getCommitDiff,
    deviceStart: deviceStart,
    devicePoll: devicePoll,
    tools: tools,
    execTool: execTool
  };
})();
