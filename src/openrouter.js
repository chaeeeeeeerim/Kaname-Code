'use strict';
const fs = require('fs');
const { getApiKey, cachePath, ensureBase } = require('./config');

const BASE = 'https://openrouter.ai/api/v1';

class ProviderError extends Error {
  constructor(message, status, body) {
    super(message);
    this.status = status || 0;
    this.body = body || '';
  }
}
function isExhaustion(err) {
  if (!err) return false;
  const s = err.status;
  const text = `${err.message || ''} ${err.body || ''}`.toLowerCase();
  if ([429, 402, 404, 503].includes(s)) return true;
  if (s === 400 && /(context|token|too long|maximum|max_tokens|length)/.test(text)) return true;
  if (/(rate.?limit|insufficient|no credits|out of credits|quota|overloaded|capacity|model.*not found|context length)/.test(text)) return true;
  return false;
}
function headers(cfg) {
  const key = getApiKey(cfg);
  const h = { 'Content-Type': 'application/json', 'HTTP-Referer': 'https://github.com/', 'X-Title': 'Kaname Code' };
  if (key) h.Authorization = `Bearer ${key}`;
  return h;
}
async function fetchModels(cfg, force = false) {
  ensureBase();
  if (!force) {
    try {
      const cached = JSON.parse(fs.readFileSync(cachePath(), 'utf8'));
      if (cached && Date.now() - cached.at < 6 * 3600 * 1000 && Array.isArray(cached.models)) return cached.models;
    } catch (_) {}
  }
  const res = await fetch(`${BASE}/models`, { headers: headers(cfg) });
  const text = await res.text();
  if (!res.ok) throw new ProviderError(`OpenRouter /models respondeu ${res.status}: ${text.slice(0, 300)}`, res.status, text);
  const json = JSON.parse(text);
  const models = Array.isArray(json.data) ? json.data : [];
  try { fs.writeFileSync(cachePath(), JSON.stringify({ at: Date.now(), models }), { mode: 0o600 }); } catch (_) {}
  return models;
}

/**
 * Chat com streaming SSE + tool calling acumulado.
 * onToken(texto) é chamado conforme chega. Retorna {content, toolCalls, finishReason, usage}
 */
async function chat(cfg, { model, messages, tools, onToken, modalities }) {
  const key = getApiKey(cfg);
  if (!key) throw new ProviderError('Chave do OpenRouter não configurada. Rode `kaname token` ou defina OPENROUTER_API_KEY.', 401);
  const payload = { model, messages, stream: true };
  if (tools && tools.length) { payload.tools = tools; payload.tool_choice = 'auto'; }
  if (modalities) payload.modalities = modalities;
  const res = await fetch(`${BASE}/chat/completions`, {
    method: 'POST', headers: headers(cfg), body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new ProviderError(`OpenRouter respondeu ${res.status}: ${text.slice(0, 500)}`, res.status, text);
  }
  const ctype = res.headers.get('content-type') || '';
  if (!res.body || !ctype.includes('text/event-stream')) {
    const json = await res.json().catch(() => null);
    const msg = json && json.choices && json.choices[0] && json.choices[0].message;
    const content = (msg && msg.content) || '';
    if (content && onToken) onToken(typeof content === 'string' ? content : JSON.stringify(content));
    return { content: typeof content === 'string' ? content : '', toolCalls: (msg && msg.tool_calls) || [], finishReason: json && json.choices && json.choices[0] && json.choices[0].finish_reason, raw: json };
  }
  const decoder = new TextDecoder();
  let buffer = '';
  let content = '';
  const toolMap = new Map();
  let finishReason = null;
  let images = [];
  for await (const chunk of res.body) {
    buffer += decoder.decode(chunk, { stream: true });
    let idx;
    while ((idx = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, idx).trim();
      buffer = buffer.slice(idx + 1);
      if (!line.startsWith('data:')) continue;
      const data = line.slice(5).trim();
      if (!data || data === '[DONE]') continue;
      let json;
      try { json = JSON.parse(data); } catch (_) { continue; }
      if (json.error) {
        const e = json.error;
        throw new ProviderError(`OpenRouter: ${e.message || JSON.stringify(e).slice(0, 300)}`, e.code || 503, JSON.stringify(e));
      }
      const choice = json.choices && json.choices[0];
      if (!choice) continue;
      if (choice.finish_reason) finishReason = choice.finish_reason;
      const delta = choice.delta || choice.message || {};
      if (typeof delta.content === 'string' && delta.content) {
        content += delta.content;
        if (onToken) onToken(delta.content);
      }
      if (Array.isArray(delta.images)) images = images.concat(delta.images);
      if (Array.isArray(delta.tool_calls)) {
        for (const tc of delta.tool_calls) {
          const i = tc.index != null ? tc.index : toolMap.size;
          const cur = toolMap.get(i) || { id: tc.id || `call_${i}`, type: 'function', function: { name: '', arguments: '' } };
          if (tc.id) cur.id = tc.id;
          if (tc.function && tc.function.name) cur.function.name += tc.function.name;
          if (tc.function && tc.function.arguments) cur.function.arguments += tc.function.arguments;
          toolMap.set(i, cur);
        }
      }
    }
  }
  return { content, toolCalls: [...toolMap.values()].filter((t) => t.function.name), finishReason, images };
}

async function chatOnce(cfg, opts) {
  // Sem streaming (útil p/ visão/imagem): reaproveita chat() mas sem onToken.
  return chat(cfg, opts);
}
module.exports = { BASE, ProviderError, isExhaustion, fetchModels, chat, chatOnce };
