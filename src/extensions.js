'use strict';
// Plugins (@nome), Skills (&nome, SKILL.md) e builtin pré-instalados.
const fs = require('fs');
const path = require('path');
const { extensionsDir, ensureDir } = require('./config');
const github = require('./github');

const MAX_PLUGIN_BYTES = 7.5 * 1024 * 1024;
const MAX_PLUGIN_FILES = 1000;

const BUILTINS = {
  'recorta-e-cola': {
    kind: 'plugin', builtin: true,
    description: 'Recortar/colar trechos e regiões: orientação + ferramenta local simples (PPM e texto). PNG/JPEG sem dependências: limite honesto.',
    content: `# recorta-e-cola\nUse a ferramenta local recortar_texto para extrair trechos de arquivos de texto e recortar_ppm para recortar imagens PPM (P3/P6) sem dependências. Para PNG/JPEG, avise que sem bibliotecas externas não dá para recortar pixels com fidelidade e sugira converter para PPM (ex.: ImageMagick/ffmpeg se existirem) ou usar @olhos para descrever a região. Nunca finja que recortou.`,
  },
  olhos: {
    kind: 'plugin', builtin: true,
    description: 'Descreve imagem anexada usando modelo de visão do OpenRouter.',
    content: `# olhos\nQuando houver imagem anexada (ou caminho de imagem), use a ferramenta olhos_descrever para descrevê-la com o modelo de visão configurado. Se não houver chave/créditos, diga o erro claramente.`,
  },
  'gerar-imagem': {
    kind: 'plugin', builtin: true,
    description: 'Gera imagem chamando modelo de imagem do OpenRouter e salva o arquivo.',
    content: `# gerar-imagem\nUse a ferramenta gerar_imagem com um prompt detalhado. Ela chama o modelo de imagem configurado no OpenRouter e salva o arquivo localmente. Se o modelo/conta não suportar, reporte o erro sem fingir sucesso.`,
  },
  'codigo-para-midia': {
    kind: 'plugin', builtin: true,
    description: 'Transforma código/terminal em roteiro, HTML animado e, se houver modelo de áudio, narração.',
    content: `# codigo-para-midia\nUse codigo_para_midia para gerar um roteiro + HTML animado (terminal digitando) a partir de código. Áudio só se houver modelo de áudio configurado (config set audio <id>); senão entregue roteiro/HTML e avise o limite.`,
  },
};

function extRoot(kind) { return path.join(extensionsDir(), kind === 'skill' ? 'skills' : 'plugins'); }
function safeName(name) {
  const n = String(name || '').trim().toLowerCase().replace(/[^a-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '');
  if (!n) throw new Error('Nome inválido.');
  return n;
}
function seedBuiltins(cfg, save) {
  ensureDir(extRoot('plugin')); ensureDir(extRoot('skill'));
  for (const [name, b] of Object.entries(BUILTINS)) {
    const dir = path.join(extRoot('plugin'), name);
    ensureDir(dir);
    const metaPath = path.join(dir, 'plugin.json');
    if (!fs.existsSync(metaPath)) {
      fs.writeFileSync(path.join(dir, 'PLUGIN.md'), b.content + '\n');
      fs.writeFileSync(metaPath, JSON.stringify({ name, kind: 'plugin', builtin: true, description: b.description, source: 'builtin' }, null, 2));
    }
    const key = `plugin:${name}`;
    if (!cfg.extensionState[key]) cfg.extensionState[key] = { enabled: true, pinned: false };
  }
  if (!cfg.seededBuiltins) { cfg.seededBuiltins = true; if (save) save(cfg); }
}
function readMeta(dir) {
  try { return JSON.parse(fs.readFileSync(path.join(dir, 'plugin.json'), 'utf8')); } catch (_) {}
  try { return JSON.parse(fs.readFileSync(path.join(dir, 'skill.json'), 'utf8')); } catch (_) {}
  return null;
}
function listExtensions(cfg, kind) {
  const root = extRoot(kind);
  ensureDir(root);
  const out = [];
  for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const meta = readMeta(path.join(root, entry.name)) || { name: entry.name, kind };
    const state = cfg.extensionState[`${kind}:${entry.name}`] || { enabled: true, pinned: false };
    out.push({ name: entry.name, kind, description: meta.description || '', source: meta.source || '', builtin: !!meta.builtin, enabled: state.enabled !== false, pinned: !!state.pinned });
  }
  return out.sort((a, b) => (b.pinned - a.pinned) || a.name.localeCompare(b.name));
}
function extDir(kind, name) { return path.join(extRoot(kind), safeName(name)); }
function exists(kind, name) { return fs.existsSync(extDir(kind, name)); }
function setState(cfg, save, kind, name, patch) {
  const key = `${kind}:${safeName(name)}`;
  cfg.extensionState[key] = { ...(cfg.extensionState[key] || { enabled: true, pinned: false }), ...patch };
  save(cfg);
  return cfg.extensionState[key];
}
function removeExtension(cfg, save, kind, name) {
  const dir = extDir(kind, name);
  if (!fs.existsSync(dir)) throw new Error(`${kind} "${name}" não encontrado.`);
  const meta = readMeta(dir);
  if (meta && meta.builtin) throw new Error(`"${name}" é pré-instalado; você pode desligar com /plugins desligar ${name}, mas não remover.`);
  fs.rmSync(dir, { recursive: true, force: true });
  delete cfg.extensionState[`${kind}:${safeName(name)}`];
  save(cfg);
}
function indexFiles(dir, base = dir, acc = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) indexFiles(p, base, acc);
    else acc.push(path.relative(base, p));
    if (acc.length > MAX_PLUGIN_FILES + 5) break;
  }
  return acc;
}
function readExtensionContext(kind, name, budget = 6000) {
  const dir = extDir(kind, name);
  if (!fs.existsSync(dir)) return null;
  const files = indexFiles(dir);
  const main = kind === 'skill' ? 'SKILL.md' : (files.find((f) => /^(PLUGIN|README)\.md$/i.test(f)) || files.find((f) => f.endsWith('.md')));
  let head = '';
  if (main) { try { head = fs.readFileSync(path.join(dir, main), 'utf8').slice(0, budget); } catch (_) {} }
  const sigil = kind === 'skill' ? '&' : '@';
  return `[${sigil}${name} ativo]\nArquivos (${files.length}): ${files.slice(0, 60).join(', ')}${files.length > 60 ? ' …' : ''}\nUse ler_plugin/ler_skill para ler arquivos sob demanda.\n${head}`;
}
function readExtensionFile(kind, name, rel) {
  const dir = extDir(kind, name);
  const target = path.resolve(dir, String(rel || ''));
  if (!target.startsWith(path.resolve(dir) + path.sep) && target !== path.resolve(dir)) throw new Error('Caminho fora da extensão.');
  const stat = fs.statSync(target);
  if (stat.isDirectory()) return { files: indexFiles(target) };
  return { path: rel, content: fs.readFileSync(target, 'utf8').slice(0, 60000) };
}
function parseFrontmatter(text) {
  const m = String(text).match(/^---\n([\s\S]*?)\n---\n?/);
  const meta = {};
  if (m) for (const line of m[1].split('\n')) {
    const kv = line.match(/^([\w-]+):\s*(.*)$/);
    if (kv) meta[kv[1].toLowerCase()] = kv[2].trim().replace(/^["']|["']$/g, '');
  }
  return meta;
}
async function downloadRepoTree(cfg, repo) {
  const info = await github.getRepo(cfg, repo);
  const branch = info.default_branch;
  let tree;
  try {
    const ref = await github.gh(cfg, 'GET', `/repos/${repo}/git/ref/heads/${encodeURIComponent(branch)}`);
    const data = await github.gh(cfg, 'GET', `/repos/${repo}/git/trees/${ref.object.sha}?recursive=1`);
    tree = (data.tree || []).filter((t) => t.type === 'blob');
  } catch (e) {
    if (github.isEmptyRepoErr(e)) throw new Error(`Repo ${repo} está vazio; nada para instalar.`);
    throw e;
  }
  if (tree.length > MAX_PLUGIN_FILES) throw new Error(`Repo tem ${tree.length} arquivos (limite ${MAX_PLUGIN_FILES}). Instalação cancelada.`);
  const total = tree.reduce((s, t) => s + (t.size || 0), 0);
  if (total > MAX_PLUGIN_BYTES) throw new Error(`Repo tem ${(total / 1048576).toFixed(1)} MB (limite ~7,5 MB). Instalação cancelada.`);
  const files = [];
  for (const item of tree) {
    if (/(^|\/)(node_modules|\.git)\//.test(item.path)) continue;
    const blob = await github.gh(cfg, 'GET', `/repos/${repo}/git/blobs/${item.sha}`);
    const buf = Buffer.from(String(blob.content || '').replace(/\n/g, ''), 'base64');
    files.push({ path: item.path, buf });
  }
  return { files, branch };
}
function writeFiles(dir, files) {
  ensureDir(dir);
  for (const f of files) {
    const target = path.resolve(dir, f.path);
    if (!target.startsWith(path.resolve(dir) + path.sep)) continue;
    ensureDir(path.dirname(target));
    fs.writeFileSync(target, f.buf);
  }
}
async function installPlugin(cfg, save, repo, asName) {
  const { full } = github.parseRepo(repo);
  const name = safeName(asName || full.split('/')[1]);
  const prevState = cfg.extensionState[`plugin:${name}`];
  const { files } = await downloadRepoTree(cfg, full);
  const dir = extDir('plugin', name);
  fs.rmSync(dir, { recursive: true, force: true });
  writeFiles(dir, files);
  let description = '';
  const readme = files.find((f) => /^README\.md$/i.test(f.path));
  if (readme) description = readme.buf.toString('utf8').split('\n').find((l) => l.trim() && !l.startsWith('#'))?.trim().slice(0, 160) || '';
  fs.writeFileSync(path.join(dir, 'plugin.json'), JSON.stringify({ name, kind: 'plugin', description, source: full, files: files.length }, null, 2));
  // Reinstalar preserva ligado/fixado.
  cfg.extensionState[`plugin:${name}`] = prevState || { enabled: true, pinned: false };
  save(cfg);
  return { name, files: files.length, source: full };
}
async function installSkillsFromRepo(cfg, save, repo) {
  const { full } = github.parseRepo(repo);
  const { files } = await downloadRepoTree(cfg, full);
  const skillFiles = files.filter((f) => /(^|\/)SKILL\.md$/i.test(f.path));
  if (!skillFiles.length) throw new Error(`Nenhum SKILL.md encontrado em ${full}.`);
  const installed = [];
  for (const sf of skillFiles) {
    const text = sf.buf.toString('utf8');
    const fm = parseFrontmatter(text);
    const folder = path.dirname(sf.path);
    const name = safeName(fm.name || (folder === '.' ? full.split('/')[1] : path.basename(folder)));
    const prevState = cfg.extensionState[`skill:${name}`];
    const dir = extDir('skill', name);
    fs.rmSync(dir, { recursive: true, force: true });
    const siblings = folder === '.' ? files : files.filter((f) => f.path.startsWith(folder + '/')).map((f) => ({ path: f.path.slice(folder.length + 1), buf: f.buf }));
    writeFiles(dir, siblings.length ? siblings : [{ path: 'SKILL.md', buf: sf.buf }]);
    fs.writeFileSync(path.join(dir, 'skill.json'), JSON.stringify({ name, kind: 'skill', description: fm.description || '', source: full }, null, 2));
    cfg.extensionState[`skill:${name}`] = prevState || { enabled: true, pinned: false };
    installed.push(name);
  }
  save(cfg);
  return installed;
}
function createSkill(cfg, save, name, description, body) {
  const n = safeName(name);
  const dir = extDir('skill', n);
  ensureDir(dir);
  const text = `---\nname: ${n}\ndescription: ${description || ''}\n---\n\n${body || `# ${n}\nDescreva aqui como esta skill deve orientar a Kaname.\n`}`;
  fs.writeFileSync(path.join(dir, 'SKILL.md'), text);
  fs.writeFileSync(path.join(dir, 'skill.json'), JSON.stringify({ name: n, kind: 'skill', description: description || '', source: 'local' }, null, 2));
  if (!cfg.extensionState[`skill:${n}`]) cfg.extensionState[`skill:${n}`] = { enabled: true, pinned: false };
  save(cfg);
  return n;
}
module.exports = {
  BUILTINS, MAX_PLUGIN_BYTES, MAX_PLUGIN_FILES, safeName, seedBuiltins,
  listExtensions, exists, setState, removeExtension, readExtensionContext,
  readExtensionFile, installPlugin, installSkillsFromRepo, createSkill, parseFrontmatter,
};
