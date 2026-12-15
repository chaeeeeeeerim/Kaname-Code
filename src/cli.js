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

async function main(argv) {
  const args = argv.slice(2);
  const cfg = loadConfig();
  extensions.seedBuiltins(cfg, saveConfig);
  const first = args[0];
  if (first === '--help' || first === '-h' || first === 'help') { console.log(HELP); return; }
  if (first === '--version' || first === '-v' || first === 'version') { console.log('kaname-code ' + VERSION); return; }
  if (first === 'token') return tokenCommand(cfg, args.slice(1));
  if (first === 'config') return configCommand(cfg, args.slice(1));
  const { startRepl } = require('./repl');
  if (args.length) return startRepl(cfg, args.join(' '));
  return startRepl(cfg);
}

if (require.main === module) {
  main(process.argv).catch((e) => { console.error('Erro: ' + e.message); process.exitCode = 1; });
}
module.exports = { main, HELP };
