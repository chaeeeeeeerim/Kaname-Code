'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');

const VERSION = '1.2.2';
const DEFAULT_MODEL = 'anthropic/claude-sonnet-4.5';
const DEFAULT_VISION_MODEL = 'google/gemini-2.5-flash';
const DEFAULT_IMAGE_MODEL = 'google/gemini-2.5-flash-image';

function configDir() {
  const xdg = process.env.XDG_CONFIG_HOME;
  const base = xdg && xdg.trim() ? xdg : path.join(os.homedir(), '.config');
  return path.join(base, 'kaname-code');
}
function configPath() { return path.join(configDir(), 'config.json'); }
function systemPath() { return path.join(configDir(), 'system.md'); }
function extensionsDir() { return path.join(configDir(), 'extensions'); }
function sessionsDir() { return path.join(configDir(), 'sessions'); }
function cachePath() { return path.join(configDir(), 'models-cache.json'); }

function ensureDir(dir, mode = 0o700) {
  fs.mkdirSync(dir, { recursive: true, mode });
  try { fs.chmodSync(dir, mode); } catch (_) {}
}
function ensureBase() {
  ensureDir(configDir(), 0o700);
  ensureDir(extensionsDir(), 0o700);
  ensureDir(sessionsDir(), 0o700);
}
function defaults() {
  return {
    openrouterApiKey: '',
    githubToken: '',
    githubUser: '',
    model: DEFAULT_MODEL,
    fallback: [],
    visionModel: DEFAULT_VISION_MODEL,
    imageModel: DEFAULT_IMAGE_MODEL,
    audioModel: '',
    mode: 'padrao',
    repo: '',
    branch: '',
    connectors: {}, // nome -> {url, token}
    extensionState: {}, // "plugin:nome" -> {enabled, pinned}
    seededBuiltins: false,
  };
}
function loadConfig() {
  ensureBase();
  let data = {};
  try { data = JSON.parse(fs.readFileSync(configPath(), 'utf8')); } catch (_) { data = {}; }
  const cfg = Object.assign(defaults(), data && typeof data === 'object' ? data : {});
  if (!Array.isArray(cfg.fallback)) cfg.fallback = [];
  if (!cfg.connectors || typeof cfg.connectors !== 'object') cfg.connectors = {};
  if (!cfg.extensionState || typeof cfg.extensionState !== 'object') cfg.extensionState = {};
  // Nenhum modelo muse/kaname entra sozinho: remove qualquer resíduo inválido.
  cfg.fallback = cfg.fallback.filter((m) => typeof m === 'string' && m && !/^(muse|kaname)\b/i.test(m));
  if (/^(muse|kaname)\b/i.test(String(cfg.model || ''))) cfg.model = DEFAULT_MODEL;
  return cfg;
}
function saveConfig(cfg) {
  ensureBase();
  const tmp = configPath() + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(cfg, null, 2) + '\n', { mode: 0o600 });
  try { fs.chmodSync(tmp, 0o600); } catch (_) {}
  fs.renameSync(tmp, configPath());
  try { fs.chmodSync(configPath(), 0o600); } catch (_) {}
}
function sanitizeApiKey(raw) {
  if (!raw) return '';
  // Remove sequências de colagem do terminal (bracketed paste), ANSI, aspas e espaços.
  let s = String(raw).replace(/\u001b\[[0-9;~]*[A-Za-z~]/g, '').replace(/[\u0000-\u001f\u007f]/g, '').trim();
  s = s.replace(/^['"]|['"]$/g, '').trim();
  const m = s.match(/sk-or-[A-Za-z0-9_-]+/);
  if (m) return m[0];
  return s.replace(/\s+/g, '');
}
function getApiKey(cfg) {
  const env = process.env.OPENROUTER_API_KEY;
  if (env && env.trim()) return sanitizeApiKey(env);
  return sanitizeApiKey(cfg && cfg.openrouterApiKey);
}
function apiKeySource(cfg) {
  if (process.env.OPENROUTER_API_KEY && process.env.OPENROUTER_API_KEY.trim()) return 'variável de ambiente OPENROUTER_API_KEY';
  if (cfg && cfg.openrouterApiKey) return 'arquivo de configuração';
  return 'nenhuma';
}
function maskSecret(secret) {
  if (!secret) return '(não configurada)';
  const s = String(secret);
  if (s.length <= 8) return '••••';
  const prefix = s.startsWith('sk-or-') ? 'sk-or-...' : s.slice(0, 3) + '...';
  return prefix + s.slice(-4);
}
function publicConfig(cfg) {
  return {
    modelo: cfg.model,
    fallback: cfg.fallback,
    modeloVisao: cfg.visionModel,
    modeloImagem: cfg.imageModel,
    modeloAudio: cfg.audioModel || '(não configurado)',
    modo: cfg.mode,
    repo: cfg.repo || '(nenhum)',
    branch: cfg.branch || '(padrão do repo)',
    chaveOpenRouter: maskSecret(getApiKey(cfg)),
    fonteChave: apiKeySource(cfg),
    github: cfg.githubToken ? `logado${cfg.githubUser ? ' como ' + cfg.githubUser : ''} (token oculto)` : 'não logado',
    connectors: Object.keys(cfg.connectors || {}),
    arquivo: configPath(),
  };
}
module.exports = {
  VERSION, DEFAULT_MODEL, DEFAULT_VISION_MODEL, DEFAULT_IMAGE_MODEL,
  configDir, configPath, systemPath, extensionsDir, sessionsDir, cachePath,
  ensureDir, ensureBase, loadConfig, saveConfig, getApiKey, sanitizeApiKey, apiKeySource,
  maskSecret, publicConfig,
};
