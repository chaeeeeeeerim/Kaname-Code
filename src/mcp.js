'use strict';
// Connectors MCP via HTTP (JSON-RPC). SSE puro: tentamos POST e lemos eventos data: da resposta.
let nextId = 1;
async function rpc(connector, method, params) {
  const headers = { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' };
  if (connector.token) headers.Authorization = `Bearer ${connector.token}`;
  const res = await fetch(connector.url, {
    method: 'POST', headers,
    body: JSON.stringify({ jsonrpc: '2.0', id: nextId++, method, params: params || {} }),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`MCP respondeu ${res.status}: ${text.slice(0, 300)}`);
  let json = null;
  try { json = JSON.parse(text); } catch (_) {
    // Resposta SSE: pegar o último data: com JSON-RPC.
    for (const line of text.split('\n')) {
      if (line.startsWith('data:')) { try { json = JSON.parse(line.slice(5).trim()); } catch (_) {} }
    }
  }
  if (!json) throw new Error('MCP respondeu algo que não é JSON-RPC nem SSE legível. Servidor SSE puro (GET /sse + POST /messages) ainda não é suportado neste CLI — use um endpoint HTTP/streamable.');
  if (json.error) throw new Error(`MCP erro: ${json.error.message || JSON.stringify(json.error).slice(0, 300)}`);
  return json.result;
}
async function testConnector(connector) {
  const init = await rpc(connector, 'initialize', {
    protocolVersion: '2024-11-05', capabilities: {},
    clientInfo: { name: 'kaname-code', version: '1.0.0' },
  });
  const tools = await rpc(connector, 'tools/list', {}).catch(() => ({ tools: [] }));
  return { server: (init && init.serverInfo) || {}, tools: (tools && tools.tools) || [] };
}
async function listTools(connector) {
  await rpc(connector, 'initialize', { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 'kaname-code', version: '1.0.0' } }).catch(() => {});
  const r = await rpc(connector, 'tools/list', {});
  return (r && r.tools) || [];
}
async function callTool(connector, name, args) {
  const r = await rpc(connector, 'tools/call', { name, arguments: args || {} });
  return r;
}
module.exports = { rpc, testConnector, listTools, callTool };
