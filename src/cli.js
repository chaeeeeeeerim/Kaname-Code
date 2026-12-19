#!/usr/bin/env node
'use strict';
const cfgMod = require('./config');
const { loadConfig, saveConfig, maskSecret, getApiKey, publicConfig, VERSION } = cfgMod;
const { promptHidden } = require('./input');
const extensions = require('./extensions');

const HELP = `
🩷 Kaname Code v${VERSION} — assistente de programação estilo terminal (OpenRouter)

Uso:
  kaname                      abre o chat no terminal (REPL)
  kaname "pergunta"           pergunta única (one-shot)
  kaname token                configurar chave do OpenRouter (leitura oculta)
  kaname token set <chave>    salvar chave
  kaname token show           mostrar chave mascarada
  kaname token remove         remover chave salva
  kaname doctor               testar chave, modelo e conexão (sem mostrar segredos)
  kaname update               baixar a versão mais nova do GitHub e reinstalar
  kaname web [porta]          abrir a interface web local (padrão: 8765)
  kaname config               mostrar configuração (sem segredos)
  kaname config set modelo <id>
  kaname config set fallback <id1,id2,...>   (vazio limpa)
  kaname config set visao <id> | imagem <id> | audio <id>
  kaname config set modo <padrao|roblox|web|revisor|professor>
  kaname config set repo <dono/repo>
  kaname --help | --version

Config: ~/.config/kaname-code/config.json (respeita XDG_CONFIG_HOME, permissão 600).
OPENROUTER_API_KEY, se definida, tem prioridade sobre a chave salva.
Nenhum modelo entra sozinho no fallback: só os que você escolher.
`.trim();

function saveToken(cfg, raw) {
  const key = cfgMod.sanitizeApiKey(raw);
  if (!key) { console.log('Nada salvo.'); return false; }
  if (!key.startsWith('sk-or-')) {
    console.error('⚠ Isso não parece uma chave do OpenRouter (ela começa com sk-or-). Nada foi salvo.');
    console.error('  Pegue a chave em https://openrouter.ai/settings/keys e cole de novo com `kaname token`.');
    process.exitCode = 1;
    return false;
  }
  cfg.openrouterApiKey = key;
  saveConfig(cfg);
  console.log('✅ Chave salva: ' + maskSecret(key) + ' (arquivo 600, nunca impressa inteira)');
  return true;
}

async function tokenCommand(cfg, args) {
  const sub = (args[0] || '').toLowerCase();
  if (!sub) {
    const key = await promptHidden('Cole a chave do OpenRouter (não aparece na tela): ');
    saveToken(cfg, key);
    return;
  }
  if (sub === 'set') {
    if (!args[1]) { console.error('Uso: kaname token set <chave>'); process.exitCode = 1; return; }
    saveToken(cfg, args.slice(1).join(' '));
    return;
  }
  if (sub === 'show') {
    console.log('Chave OpenRouter: ' + maskSecret(getApiKey(cfg)) + ` (${cfgMod.apiKeySource(cfg)})`);
    return;
  }
  if (sub === 'remove' || sub === 'remover') {
    cfg.openrouterApiKey = '';
    saveConfig(cfg);
    console.log('✅ Chave removida da config.' + (process.env.OPENROUTER_API_KEY ? ' (OPENROUTER_API_KEY ainda está definida no ambiente)' : ''));
    return;
  }
  console.error('Uso: kaname token [set <chave>|show|remove]');
  process.exitCode = 1;
}

function configCommand(cfg, args) {
  const sub = (args[0] || '').toLowerCase();
  if (!sub || sub === 'show' || sub === 'mostrar') {
    const pub = publicConfig(cfg);
    for (const [k, v] of Object.entries(pub)) console.log(`${k}: ${Array.isArray(v) ? (v.join(', ') || '(vazio)') : v}`);
    return;
  }
  if (sub === 'set') {
    const key = (args[1] || '').toLowerCase();
    const value = args.slice(2).join(' ').trim();
    const rejectSpecial = (id) => /^(muse|kaname)\b/i.test(id);
    switch (key) {
      case 'modelo': case 'model':
        if (!value || rejectSpecial(value)) { console.error('Informe um modelo do OpenRouter.'); process.exitCode = 1; return; }
        cfg.model = value; break;
      case 'fallback':
        cfg.fallback = value ? value.split(',').map((s) => s.trim()).filter(Boolean) : [];
        if (cfg.fallback.some(rejectSpecial)) { console.error('Só modelos do OpenRouter entram no fallback.'); process.exitCode = 1; return; }
        break;
      case 'visao': case 'visão': case 'vision': cfg.visionModel = value; break;
      case 'imagem': case 'image': cfg.imageModel = value; break;
      case 'audio': case 'áudio': cfg.audioModel = value; break;
      case 'modo': case 'mode': cfg.mode = require('./prompt').normalizeMode(value); break;
      case 'repo': cfg.repo = value; break;
      case 'branch': cfg.branch = value; break;
      default:
        console.error('Chaves: modelo, fallback, visao, imagem, audio, modo, repo, branch');
        process.exitCode = 1; return;
    }
    saveConfig(cfg);
    console.log('✅ Config atualizada.');
    configCommand(cfg, []);
    return;
  }
  console.error('Uso: kaname config [set <chave> <valor>]');
  process.exitCode = 1;
}

async function doctorCommand(cfg) {
  console.log('🩷 Kaname Code — diagnóstico');
  console.log('Node: ' + process.version + (parseInt(process.versions.node, 10) >= 18 ? ' ✅' : ' ⚠ precisa ser >= 18'));
  console.log('Modelo: ' + cfg.model);
  console.log('Fallback: ' + (cfg.fallback.length ? cfg.fallback.join(', ') : '(nenhum — só troca se você adicionar)'));
  const key = getApiKey(cfg);
  if (!key) {
    console.log('Chave OpenRouter: ❌ não configurada. Rode `kaname token` e cole a chave de https://openrouter.ai/settings/keys');
    process.exitCode = 1;
    return;
  }
  console.log('Chave OpenRouter: ' + maskSecret(key) + ' (' + cfgMod.apiKeySource(cfg) + ')');
  if (!key.startsWith('sk-or-')) {
    console.log('❌ Essa chave não começa com sk-or-, então não é uma chave do OpenRouter. Rode `kaname token` e cole a certa.');
    process.exitCode = 1;
    return;
  }
  try {
    const res = await fetch('https://openrouter.ai/api/v1/auth/key', {
      headers: { Authorization: 'Bearer ' + key },
    });
    if (res.ok) {
      const data = await res.json().catch(() => ({}));
      const info = (data && data.data) || {};
      console.log('Conexão com o OpenRouter: ✅ chave aceita' + (info.label ? ' (' + info.label + ')' : ''));
      if (typeof info.usage === 'number') console.log('Uso até agora: US$ ' + info.usage.toFixed(4));
      if (typeof info.limit === 'number') console.log('Limite da chave: US$ ' + info.limit.toFixed(2));
      console.log('Tudo certo — é só rodar `kaname` e conversar 🩷');
      return;
    }
    console.log('Conexão com o OpenRouter: ❌ respondeu ' + res.status + (res.status === 401
      ? ' — chave recusada. Pegue uma nova em https://openrouter.ai/settings/keys e rode `kaname token` de novo.'
      : ' — tenta de novo daqui a pouco.'));
    process.exitCode = 1;
  } catch (e) {
    console.log('Conexão com o OpenRouter: ❌ sem internet ou site inacessível (' + e.message + ')');
    process.exitCode = 1;
  }
}

// Extrai um .zip (métodos store/deflate) sem dependências externas.
function extractZip(buffer, destDir) {
  const fs = require('fs');
  const path = require('path');
  const zlib = require('zlib');
  let eocd = -1;
  for (let i = buffer.length - 22; i >= 0 && i >= buffer.length - 22 - 65536; i--) {
    if (buffer.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('arquivo baixado não é um zip válido');
  const count = buffer.readUInt16LE(eocd + 10);
  let off = buffer.readUInt32LE(eocd + 16);
  let written = 0;
  for (let n = 0; n < count; n++) {
    if (buffer.readUInt32LE(off) !== 0x02014b50) throw new Error('zip corrompido');
    const method = buffer.readUInt16LE(off + 10);
    const compSize = buffer.readUInt32LE(off + 20);
    const nameLen = buffer.readUInt16LE(off + 28);
    const extraLen = buffer.readUInt16LE(off + 30);
    const commentLen = buffer.readUInt16LE(off + 32);
    const localOff = buffer.readUInt32LE(off + 42);
    const name = buffer.toString('utf8', off + 46, off + 46 + nameLen);
    off += 46 + nameLen + extraLen + commentLen;
    // Remove a pasta de topo do zip do GitHub (Kaname-Code-main/).
    const rel = name.replace(/^[^/]+\//, '');
    if (!rel || rel.endsWith('/')) continue;
    const target = path.resolve(destDir, rel);
    if (!target.startsWith(path.resolve(destDir) + path.sep)) continue; // nunca sair da pasta
    const lNameLen = buffer.readUInt16LE(localOff + 26);
    const lExtraLen = buffer.readUInt16LE(localOff + 28);
    const dataStart = localOff + 30 + lNameLen + lExtraLen;
    const comp = buffer.subarray(dataStart, dataStart + compSize);
    const data = method === 0 ? comp : zlib.inflateRawSync(comp);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, data);
    written++;
  }
  return written;
}

async function updateCommand(args) {
  const fs = require('fs');
  const os = require('os');
  const path = require('path');
  const url = process.env.KANAME_UPDATE_URL
    || 'https://github.com/chaeeeeeeerim/Kaname-Code/archive/refs/heads/main.zip';
  const destDir = process.env.KANAME_UPDATE_DIR || path.join(os.homedir(), 'Kaname-Code-main');
  console.log('🩷 Baixando a versão mais nova do Kaname Code...');
  const res = await fetch(url, { headers: { 'User-Agent': 'kaname-code' } });
  if (!res.ok) throw new Error('download falhou (HTTP ' + res.status + ')');
  const buffer = Buffer.from(await res.arrayBuffer());
  fs.mkdirSync(destDir, { recursive: true });
  const written = extractZip(buffer, destDir);
  console.log('✅ ' + written + ' arquivos atualizados em ' + destDir + ' (sua chave e config ficam intactas)');
  if (args.includes('--sem-instalar')) return;
  const { spawnSync } = require('child_process');
  const run = spawnSync('bash', ['install.sh'], { cwd: destDir, stdio: 'inherit' });
  if (run.status !== 0) throw new Error('o instalador falhou; rode `bash install.sh` dentro de ' + destDir);
  console.log('Pronto! Rode `kaname doctor` para conferir e `kaname` para abrir 🩷');
}

// Serve a interface web/ só neste aparelho, para abrir no navegador do
// celular sem caçar o index.html nos arquivos. Nada sai da rede local:
// o servidor escuta apenas em 127.0.0.1.
function webCommand(args) {
  const fs = require('fs');
  const http = require('http');
  const os = require('os');
  const path = require('path');
  const port = args[0] ? Number(args[0]) : 8765;
  if (!Number.isInteger(port) || port < 1024 || port > 65535) {
    console.error('Uso: kaname web [porta entre 1024 e 65535]');
    process.exitCode = 1;
    return;
  }
  // Interface nova (bundle standalone compilado) se existir; senao a
  // web/ legada que acompanha o repo. `kaname web` continua igual.
  const candidates = [
    path.join(__dirname, '..', 'standalone', 'app', 'dist'),
    path.join(__dirname, '..', 'web'),
    path.join(os.homedir(), 'Kaname-Code-main', 'standalone', 'app', 'dist'),
    path.join(os.homedir(), 'Kaname-Code-main', 'web'),
    path.join(os.homedir(), 'Kaname-Code', 'web'),
    path.join(process.cwd(), 'web'),
  ];
  const root = candidates.find((dir) => fs.existsSync(path.join(dir, 'index.html')));
  if (!root) {
    console.error('Não achei a pasta web/ do Kaname Code. Rode `kaname update` e tente de novo.');
    process.exitCode = 1;
    return;
  }
  const types = {
    '.html': 'text/html; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.svg': 'image/svg+xml',
    '.png': 'image/png',
    '.ico': 'image/x-icon',
    '.webp': 'image/webp',
    '.wasm': 'application/wasm',
  };
  const server = http.createServer((req, res) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Método não permitido');
      return;
    }
    let pathname;
    try { pathname = decodeURIComponent(new URL(req.url, 'http://127.0.0.1').pathname); }
    catch (e) { res.writeHead(400); res.end(); return; }
    if (pathname === '/') pathname = '/index.html';
    const target = path.resolve(root, '.' + pathname);
    if (!target.startsWith(path.resolve(root) + path.sep) || !fs.existsSync(target) || !fs.statSync(target).isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Não encontrado');
      return;
    }
    res.writeHead(200, {
      'Content-Type': types[path.extname(target).toLowerCase()] || 'application/octet-stream',
      'Cache-Control': 'no-store',
      // COOP/COEP: o runtime local do Magically (wllama) usa
      // SharedArrayBuffer quando disponivel; sem isso ele cai para
      // single-thread sozinho.
      'Cross-Origin-Opener-Policy': 'same-origin',
      'Cross-Origin-Embedder-Policy': 'require-corp',
    });
    if (req.method === 'HEAD') { res.end(); return; }
    fs.createReadStream(target).pipe(res);
  });
  server.on('error', (e) => {
    if (e.code === 'EADDRINUSE') {
      console.error('A porta ' + port + ' já está em uso. Tente outra: kaname web ' + (port + 1));
    } else {
      console.error('Erro ao abrir a interface web: ' + e.message);
    }
    process.exitCode = 1;
  });
  server.listen(port, '127.0.0.1', () => {
    console.log('🩷 Kaname Code web rodando neste aparelho:');
    console.log('   http://127.0.0.1:' + port);
    console.log('Abre esse endereço no navegador. Para parar, volta aqui e aperta Ctrl+C.');
  });
  return server;
}

async function main(argv) {
  const args = argv.slice(2);
  const cfg = loadConfig();
  extensions.seedBuiltins(cfg, saveConfig);
  const first = args[0];
  if (first === '--help' || first === '-h' || first === 'help') { console.log(HELP); return; }
  if (first === '--version' || first === '-v' || first === 'version') { console.log('kaname-code ' + VERSION); return; }
  if (first === 'token') return tokenCommand(cfg, args.slice(1));
  if (first === 'doctor' || first === 'testar' || first === 'diagnostico') return doctorCommand(cfg);
  if (first === 'update' || first === 'atualizar') return updateCommand(args.slice(1));
  if (first === 'web' || first === 'interface') return webCommand(args.slice(1));
  if (first === 'config') return configCommand(cfg, args.slice(1));
  const { startRepl } = require('./repl');
  if (args.length) return startRepl(cfg, args.join(' '));
  return startRepl(cfg);
}

if (require.main === module) {
  main(process.argv).catch((e) => { console.error('Erro: ' + e.message); process.exitCode = 1; });
}
module.exports = { main, HELP };
