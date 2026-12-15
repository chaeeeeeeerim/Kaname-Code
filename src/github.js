'use strict';
// GitHub: device flow + REST API (Contents / Git Data / branches / commits / PRs / issues).
const API = 'https://api.github.com';
// client_id público do GitHub CLI, usado pelo device flow público.
const DEVICE_CLIENT_ID = 'Iv1.b507a08c87ecfe98';

function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

async function deviceLogin(cfg, save, log = console.log) {
  const res = await fetch('https://github.com/login/device/code', {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify({ client_id: DEVICE_CLIENT_ID, scope: 'repo' }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.device_code) throw new Error(`Falha ao iniciar login no GitHub (${res.status}).`);
  log('');
  log('🩷 Login no GitHub (device flow)');
  log(`   Abra: ${data.verification_uri || 'https://github.com/login/device'}`);
  log(`   Código: ${data.user_code}`);
  log('   O app aparece como "GitHub CLI". O token fica só na sua config local (600).');
  log('   Aguardando você autorizar... (Ctrl+C para cancelar)');
  const interval = Math.max(5, data.interval || 5) * 1000;
  const deadline = Date.now() + (data.expires_in || 900) * 1000;
  while (Date.now() < deadline) {
    await sleep(interval);
    const r = await fetch('https://github.com/login/oauth/access_token', {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify({ client_id: DEVICE_CLIENT_ID, device_code: data.device_code, grant_type: 'urn:ietf:params:oauth:grant-type:device_code' }),
    });
    const t = await r.json().catch(() => ({}));
    if (t.access_token) {
      cfg.githubToken = t.access_token;
      try { const me = await gh(cfg, 'GET', '/user'); cfg.githubUser = me.login || ''; } catch (_) {}
      save(cfg);
      log(`✅ Logado no GitHub${cfg.githubUser ? ' como ' + cfg.githubUser : ''}.`);
      return cfg;
    }
    if (t.error === 'authorization_pending') continue;
    if (t.error === 'slow_down') { await sleep(5000); continue; }
    throw new Error(`Login no GitHub falhou: ${t.error_description || t.error || r.status}`);
  }
  throw new Error('Tempo esgotado aguardando autorização no GitHub. Tente /login de novo.');
}

async function gh(cfg, method, path, body, extraHeaders) {
  const headers = { Accept: 'application/vnd.github+json', 'User-Agent': 'kaname-code', 'X-GitHub-Api-Version': '2022-11-28', ...(extraHeaders || {}) };
  if (cfg && cfg.githubToken) headers.Authorization = `Bearer ${cfg.githubToken}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(API + path, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined });
  const text = await res.text();
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch (_) { json = text; }
  if (!res.ok) {
    const msg = (json && json.message) || text.slice(0, 300);
    const err = new Error(`GitHub ${res.status}: ${msg}`);
    err.status = res.status; err.body = json;
    throw err;
  }
  return json;
}
function isEmptyRepoErr(err) {
  return err && err.status === 409 && /empty/i.test(String(err.message || ''));
}
function parseRepo(repo) {
  const m = String(repo || '').trim().replace(/^https?:\/\/github\.com\//, '').replace(/\.git$/, '').match(/^([\w.-]+)\/([\w.-]+)$/);
  if (!m) throw new Error('Repo inválido. Use o formato dono/repo.');
  return { owner: m[1], name: m[2], full: `${m[1]}/${m[2]}` };
}
function requireLogin(cfg) {
  if (!cfg.githubToken) throw new Error('Isso exige login no GitHub. Rode /login primeiro (leitura de repo público funciona sem login).');
}
function encPath(p) { return String(p).split('/').map(encodeURIComponent).join('/'); }
function b64encode(str) { return Buffer.from(str, 'utf8').toString('base64'); }
function b64decode(b64) { return Buffer.from(String(b64).replace(/\n/g, ''), 'base64').toString('utf8'); }

async function listUserRepos(cfg) {
  requireLogin(cfg);
  const repos = await gh(cfg, 'GET', '/user/repos?per_page=100&sort=updated');
  return repos.map((r) => ({ full_name: r.full_name, private: r.private, default_branch: r.default_branch, description: r.description || '' }));
}
async function getRepo(cfg, repo) {
  const { full } = parseRepo(repo);
  return gh(cfg, 'GET', `/repos/${full}`);
}
async function listFiles(cfg, repo, dirPath = '', branch) {
  const { full } = parseRepo(repo);
  const q = branch ? `?ref=${encodeURIComponent(branch)}` : '';
  try {
    const data = await gh(cfg, 'GET', `/repos/${full}/contents/${encPath(dirPath)}${q}`);
    const arr = Array.isArray(data) ? data : [data];
    return arr.map((f) => ({ path: f.path, type: f.type, size: f.size }));
  } catch (e) {
    if (isEmptyRepoErr(e)) return []; // repo vazio: lista vazia, não é conflito
    if (e.status === 404 && !dirPath) return [];
    throw e;
  }
}
async function readFile(cfg, repo, filePath, branch) {
  const { full } = parseRepo(repo);
  const q = branch ? `?ref=${encodeURIComponent(branch)}` : '';
  const data = await gh(cfg, 'GET', `/repos/${full}/contents/${encPath(filePath)}${q}`);
  if (Array.isArray(data)) throw new Error(`"${filePath}" é uma pasta, não um arquivo.`);
  return { path: data.path, sha: data.sha, content: data.encoding === 'base64' ? b64decode(data.content) : String(data.content || '') };
}
async function searchCode(cfg, repo, query) {
  const { full } = parseRepo(repo);
  const q = encodeURIComponent(`${query} repo:${full}`);
  const data = await gh(cfg, 'GET', `/search/code?q=${q}&per_page=30`);
  return (data.items || []).map((i) => ({ path: i.path, url: i.html_url }));
}
async function listBranches(cfg, repo) {
  const { full } = parseRepo(repo);
  try {
    const data = await gh(cfg, 'GET', `/repos/${full}/branches?per_page=100`);
    return data.map((b) => ({ name: b.name, sha: b.commit && b.commit.sha }));
  } catch (e) { if (isEmptyRepoErr(e)) return []; throw e; }
}
async function createBranch(cfg, repo, name, fromBranch) {
  requireLogin(cfg);
  const { full } = parseRepo(repo);
  let sha;
  if (fromBranch) {
    const ref = await gh(cfg, 'GET', `/repos/${full}/git/ref/heads/${encPath(fromBranch)}`);
    sha = ref.object.sha;
  } else {
    const info = await getRepo(cfg, repo);
    const ref = await gh(cfg, 'GET', `/repos/${full}/git/ref/heads/${encPath(info.default_branch)}`);
    sha = ref.object.sha;
  }
  return gh(cfg, 'POST', `/repos/${full}/git/refs`, { ref: `refs/heads/${name}`, sha });
}
async function deleteBranch(cfg, repo, name) {
  requireLogin(cfg);
  const { full } = parseRepo(repo);
  await gh(cfg, 'DELETE', `/repos/${full}/git/refs/heads/${encPath(name)}`);
  return { deleted: name };
}
async function compareBranches(cfg, repo, base, head) {
  const { full } = parseRepo(repo);
  const data = await gh(cfg, 'GET', `/repos/${full}/compare/${encodeURIComponent(base)}...${encodeURIComponent(head)}`);
  return { status: data.status, ahead_by: data.ahead_by, behind_by: data.behind_by, files: (data.files || []).map((f) => ({ filename: f.filename, status: f.status, additions: f.additions, deletions: f.deletions })) };
}
async function listCommits(cfg, repo, branch, limit = 20) {
  const { full } = parseRepo(repo);
  const q = `?per_page=${Math.min(100, limit)}${branch ? '&sha=' + encodeURIComponent(branch) : ''}`;
  try {
    const data = await gh(cfg, 'GET', `/repos/${full}/commits${q}`);
    return data.map((c) => ({ sha: c.sha.slice(0, 7), message: (c.commit.message || '').split('\n')[0], author: c.commit.author && c.commit.author.name, date: c.commit.author && c.commit.author.date }));
  } catch (e) { if (isEmptyRepoErr(e)) return []; throw e; }
}
async function getCommit(cfg, repo, sha) {
  const { full } = parseRepo(repo);
  const data = await gh(cfg, 'GET', `/repos/${full}/commits/${encodeURIComponent(sha)}`);
  return { sha: data.sha, message: data.commit.message, files: (data.files || []).map((f) => ({ filename: f.filename, status: f.status, additions: f.additions, deletions: f.deletions, patch: (f.patch || '').slice(0, 4000) })) };
}
async function writeFile(cfg, repo, filePath, content, message, branch) {
  requireLogin(cfg);
  const { full } = parseRepo(repo);
  let sha;
  try {
    const cur = await readFile(cfg, repo, filePath, branch);
    sha = cur.sha;
  } catch (e) {
    if (!(e.status === 404 || isEmptyRepoErr(e))) throw e;
    // 404/409 repo vazio: escrever via Contents API inicializa o repo (primeiro commit).
  }
  const body = { message: message || `kaname: atualizar ${filePath}`, content: b64encode(content) };
  if (sha) body.sha = sha;
  if (branch) body.branch = branch;
  const data = await gh(cfg, 'PUT', `/repos/${full}/contents/${encPath(filePath)}`, body);
  return { path: filePath, commit: data.commit && data.commit.sha, url: data.content && data.content.html_url };
}
async function editFile(cfg, repo, filePath, oldText, newText, message, branch) {
  const cur = await readFile(cfg, repo, filePath, branch);
  if (!cur.content.includes(oldText)) throw new Error(`Trecho não encontrado em ${filePath}; nada foi alterado.`);
  return writeFile(cfg, repo, filePath, cur.content.replace(oldText, newText), message || `kaname: editar ${filePath}`, branch);
}
async function deleteFile(cfg, repo, filePath, message, branch) {
  requireLogin(cfg);
  const { full } = parseRepo(repo);
  const cur = await readFile(cfg, repo, filePath, branch);
  const body = { message: message || `kaname: apagar ${filePath}`, sha: cur.sha };
  if (branch) body.branch = branch;
  const data = await gh(cfg, 'DELETE', `/repos/${full}/contents/${encPath(filePath)}`, body);
  return { deleted: filePath, commit: data.commit && data.commit.sha };
}
async function moveFile(cfg, repo, from, to, message, branch) {
  const cur = await readFile(cfg, repo, from, branch);
  const written = await writeFile(cfg, repo, to, cur.content, message || `kaname: mover ${from} -> ${to}`, branch);
  await deleteFile(cfg, repo, from, message || `kaname: mover ${from} -> ${to}`, branch);
  return { moved: { from, to }, commit: written.commit };
}
async function listPRs(cfg, repo, state = 'open') {
  const { full } = parseRepo(repo);
  const data = await gh(cfg, 'GET', `/repos/${full}/pulls?state=${encodeURIComponent(state)}&per_page=30`);
  return data.map((p) => ({ number: p.number, title: p.title, state: p.state, head: p.head.ref, base: p.base.ref, url: p.html_url }));
}
async function createPR(cfg, repo, title, head, base, body) {
  requireLogin(cfg);
  const { full } = parseRepo(repo);
  const data = await gh(cfg, 'POST', `/repos/${full}/pulls`, { title, head, base, body: body || '' });
  return { number: data.number, url: data.html_url };
}
async function listIssues(cfg, repo, state = 'open') {
  const { full } = parseRepo(repo);
  const data = await gh(cfg, 'GET', `/repos/${full}/issues?state=${encodeURIComponent(state)}&per_page=30`);
  return data.filter((i) => !i.pull_request).map((i) => ({ number: i.number, title: i.title, state: i.state, url: i.html_url }));
}
async function createIssue(cfg, repo, title, body) {
  requireLogin(cfg);
  const { full } = parseRepo(repo);
  const data = await gh(cfg, 'POST', `/repos/${full}/issues`, { title, body: body || '' });
  return { number: data.number, url: data.html_url };
}
module.exports = {
  deviceLogin, gh, parseRepo, requireLogin, isEmptyRepoErr,
  listUserRepos, getRepo, listFiles, readFile, searchCode,
  listBranches, createBranch, deleteBranch, compareBranches,
  listCommits, getCommit, writeFile, editFile, deleteFile, moveFile,
  listPRs, createPR, listIssues, createIssue,
};
