// Cliente MCP (Model Context Protocol) do Kaname Code — roda 100% no
// navegador, direto para o servidor MCP configurado no connector (#).
// Suporta os dois transportes remotos: Streamable HTTP (atual) e SSE
// legado. Servidores só-stdio (comando local) não rodam no navegador;
// o connector precisa de uma URL https de um servidor MCP remoto.
//
// Verificado ao vivo em 2026-12-15 contra https://mcp.deepwiki.com/mcp
// e https://mcp.context7.com/mcp: initialize, tools/list e tools/call
// respondendo em SSE com CORS liberado (Access-Control-Allow-Origin: *).

export type McpTransport = "http" | "sse";

export interface McpTool {
  name: string;
  description: string;
  inputSchema: unknown;
}

export interface McpServerInfo {
  name: string;
  version: string;
  instructions: string;
  protocolVersion: string;
}

export interface McpConnection {
  serverInfo: McpServerInfo;
  tools: McpTool[];
}

interface JsonRpcResponse {
  jsonrpc?: string;
  id?: number | string | null;
  result?: Record<string, unknown>;
  error?: { code?: number; message?: string };
}

const PROTOCOL_VERSION = "2025-03-26";
const REQUEST_TIMEOUT_MS = 45_000;

function friendlyHttpError(status: number, url: string): string {
  if (status === 401 || status === 403) {
    return `o servidor MCP pediu autenticação (${status}) — confere o token do connector`;
  }
  if (status === 404) {
    return `servidor MCP não encontrado nessa URL (404) — confere o endereço (muitos terminam em /mcp ou /sse)`;
  }
  if (status === 405) {
    return `o servidor recusou o método (405) em ${url} — talvez o transporte seja SSE legado, ou a URL esteja incompleta`;
  }
  if (status === 429) return "o servidor MCP atingiu o limite de requisições (429) — espera um pouco";
  if (status >= 500) return `o servidor MCP caiu (${status}) — tenta de novo em instantes`;
  return `o servidor MCP respondeu ${status}`;
}

function networkError(url: string): string {
  return `não consegui alcançar o servidor MCP em ${url} — confere a URL e sua conexão. Para funcionar no navegador, o servidor precisa liberar CORS (a maioria dos MCP remotos libera).`;
}

/** Extrai as mensagens JSON-RPC de um corpo SSE (linhas data:). */
function parseSseMessages(body: string): JsonRpcResponse[] {
  const out: JsonRpcResponse[] = [];
  for (const block of body.split(/\r?\n\r?\n/)) {
    const dataLines = block
      .split(/\r?\n/)
      .filter((l) => l.startsWith("data:"))
      .map((l) => l.slice(5).trim());
    if (dataLines.length === 0) continue;
    try {
      out.push(JSON.parse(dataLines.join("\n")) as JsonRpcResponse);
    } catch {
      /* evento não-JSON: ignora */
    }
  }
  return out;
}

export class McpClient {
  private url: string;
  private transport: McpTransport;
  private headers: Record<string, string>;
  private sessionId: string | null = null;
  private nextId = 1;
  private abort: AbortController | null = null;
  // transporte SSE legado
  private ssePostUrl: string | null = null;
  private ssePending = new Map<number, { resolve: (r: JsonRpcResponse) => void; reject: (e: Error) => void }>();
  private sseReader: ReadableStreamDefaultReader<Uint8Array> | null = null;

  constructor(url: string, transport: McpTransport, headers: Record<string, string> = {}) {
    this.url = url.trim();
    this.transport = transport;
    this.headers = headers;
  }

  private timeoutSignal(external?: AbortSignal): AbortSignal {
    const controller = new AbortController();
    this.abort = controller;
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    const clear = () => clearTimeout(timer);
    controller.signal.addEventListener("abort", clear, { once: true });
    if (external) {
      if (external.aborted) controller.abort();
      else external.addEventListener("abort", () => controller.abort(), { once: true });
    }
    return controller.signal;
  }

  /** initialize + notifications/initialized + tools/list. */
  async connect(signal?: AbortSignal): Promise<McpConnection> {
    if (this.transport === "sse") await this.openSseStream(signal);
    const init = await this.request(
      "initialize",
      {
        protocolVersion: PROTOCOL_VERSION,
        capabilities: {},
        clientInfo: { name: "Kaname Code", version: "1.0.0" },
      },
      signal,
    );
    const serverInfoRaw = (init.serverInfo ?? {}) as { name?: string; version?: string };
    const serverInfo: McpServerInfo = {
      name: serverInfoRaw.name ?? "servidor MCP",
      version: serverInfoRaw.version ?? "",
      instructions: typeof init.instructions === "string" ? init.instructions : "",
      protocolVersion: typeof init.protocolVersion === "string" ? init.protocolVersion : PROTOCOL_VERSION,
    };
    await this.notify("notifications/initialized", {}, signal).catch(() => undefined);
    const tools = await this.listTools(signal);
    return { serverInfo, tools };
  }

  async listTools(signal?: AbortSignal): Promise<McpTool[]> {
    const tools: McpTool[] = [];
    let cursor: string | undefined;
    for (let page = 0; page < 10; page++) {
      const result = await this.request(
        "tools/list",
        cursor ? { cursor } : {},
        signal,
      );
      const rawTools = Array.isArray(result.tools) ? result.tools : [];
      for (const raw of rawTools as Record<string, unknown>[]) {
        if (typeof raw.name !== "string") continue;
        tools.push({
          name: raw.name,
          description: typeof raw.description === "string" ? raw.description : "",
          inputSchema: raw.inputSchema ?? { type: "object", properties: {} },
        });
      }
      cursor = typeof result.nextCursor === "string" ? result.nextCursor : undefined;
      if (!cursor) break;
    }
    return tools;
  }

  /** Chama uma ferramenta e devolve o resultado já como texto. */
  async callTool(
    name: string,
    args: Record<string, unknown>,
    signal?: AbortSignal,
  ): Promise<{ text: string; isError: boolean }> {
    const result = await this.request("tools/call", { name, arguments: args }, signal);
    const isError = result.isError === true;
    const parts: string[] = [];
    const content = Array.isArray(result.content) ? result.content : [];
    for (const item of content as Record<string, unknown>[]) {
      if (item.type === "text" && typeof item.text === "string") parts.push(item.text);
      else if (item.type === "image") parts.push("[imagem retornada pela ferramenta]");
      else if (item.type === "resource") {
        const resource = item.resource as { uri?: string; text?: string } | undefined;
        parts.push(resource?.text ?? `[recurso: ${resource?.uri ?? "?"}]`);
      } else if (item.type === "resource_link") {
        parts.push(`[link: ${String(item.uri ?? "")}]`);
      }
    }
    if (parts.length === 0 && result.structuredContent !== undefined) {
      parts.push(JSON.stringify(result.structuredContent, null, 2));
    }
    return { text: parts.join("\n") || "(ferramenta não retornou texto)", isError };
  }

  async close(): Promise<void> {
    try {
      this.abort?.abort();
    } catch {
      /* já fechado */
    }
    if (this.sseReader) {
      await this.sseReader.cancel().catch(() => undefined);
      this.sseReader = null;
    }
    for (const pending of this.ssePending.values()) {
      pending.reject(new Error("conexão MCP fechada"));
    }
    this.ssePending.clear();
    // encerra a sessão Streamable HTTP, se houver (melhor esforço)
    if (this.transport === "http" && this.sessionId) {
      await fetch(this.url, {
        method: "DELETE",
        headers: {...this.headers, "Mcp-Session-Id": this.sessionId },
      }).catch(() => undefined);
      this.sessionId = null;
    }
  }

  // ---------- transporte ----------

  private async request(
    method: string,
    params: Record<string, unknown>,
    signal?: AbortSignal,
  ): Promise<Record<string, unknown>> {
    const id = this.nextId++;
    const payload = { jsonrpc: "2.0", id, method, params };
    const response =
      this.transport === "sse"
        ? await this.sseRequest(id, payload, signal)
        : await this.httpRequest(payload, signal);
    if (response.error) {
      throw new Error(
        `o servidor MCP recusou ${method}: ${response.error.message ?? "erro desconhecido"}`,
      );
    }
    return response.result ?? {};
  }

  private async notify(
    method: string,
    params: Record<string, unknown>,
    signal?: AbortSignal,
  ): Promise<void> {
    const payload = { jsonrpc: "2.0", method, params };
    if (this.transport === "sse") {
      await this.ssePost(payload, signal);
    } else {
      await this.httpPost(payload, signal);
    }
  }

  private async httpPost(
    payload: Record<string, unknown>,
    signal?: AbortSignal,
  ): Promise<Response> {
    let res: Response;
    try {
      res = await fetch(this.url, {
        method: "POST",
        signal: this.timeoutSignal(signal),
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json, text/event-stream",
         ...(this.sessionId ? { "Mcp-Session-Id": this.sessionId } : {}),
          "MCP-Protocol-Version": PROTOCOL_VERSION,
         ...this.headers,
        },
        body: JSON.stringify(payload),
      });
    } catch (err) {
      if (signal?.aborted) throw new Error("__aborted__");
      throw new Error(networkError(this.url));
    }
    const session = res.headers.get("mcp-session-id");
    if (session) this.sessionId = session;
    return res;
  }

  private async httpRequest(
    payload: { id: number },
    signal?: AbortSignal,
  ): Promise<JsonRpcResponse> {
    const res = await this.httpPost(payload, signal);
    if (!res.ok) {
      const detail = await res.text().catch(() => "");
      // alguns servidores devolvem o erro JSON-RPC mesmo com status HTTP
      const parsed = parseSseMessages(detail)[0] ?? safeJson(detail);
      if (parsed?.error) return parsed;
      throw new Error(friendlyHttpError(res.status, this.url));
    }
    const contentType = res.headers.get("content-type") ?? "";
    const body = await res.text();
    if (contentType.includes("text/event-stream") || body.trimStart().startsWith("event:")) {
      const messages = parseSseMessages(body);
      const match = messages.find((m) => m.id === payload.id) ?? messages[messages.length - 1];
      if (!match) throw new Error("o servidor MCP respondeu um stream vazio — tenta de novo");
      return match;
    }
    const json = safeJson(body);
    if (!json) throw new Error("o servidor MCP respondeu algo que não é JSON-RPC — confere a URL");
    return json;
  }

  // ----- SSE legado: GET abre o stream, POST vai para o endpoint -----

  private async openSseStream(signal?: AbortSignal): Promise<void> {
    let res: Response;
    try {
      res = await fetch(this.url, {
        method: "GET",
        signal: this.timeoutSignal(signal),
        headers: { Accept: "text/event-stream",...this.headers },
      });
    } catch {
      if (signal?.aborted) throw new Error("__aborted__");
      throw new Error(networkError(this.url));
    }
    if (!res.ok || !res.body) throw new Error(friendlyHttpError(res.status, this.url));
    this.sseReader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    const endpointGate: {
      resolve: (() => void) | null;
      reject: ((e: Error) => void) | null;
    } = { resolve: null, reject: null };
    const endpointReady = new Promise<void>((resolve, reject) => {
      endpointGate.resolve = resolve;
      endpointGate.reject = reject;
    });
    const endpointTimer = setTimeout(
      () => endpointGate.reject?.(new Error("o servidor SSE não mandou o endpoint de mensagens — talvez o transporte seja HTTP (Streamable)")),
      20_000,
    );
    void (async () => {
      try {
        for (;;) {
          const reader = this.sseReader;
          if (!reader) break;
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const blocks = buffer.split(/\r?\n\r?\n/);
          buffer = blocks.pop() ?? "";
          for (const block of blocks) {
            let event = "message";
            const dataLines: string[] = [];
            for (const line of block.split(/\r?\n/)) {
              if (line.startsWith("event:")) event = line.slice(6).trim();
              else if (line.startsWith("data:")) dataLines.push(line.slice(5).trim());
            }
            const data = dataLines.join("\n");
            if (event === "endpoint" && data) {
              this.ssePostUrl = new URL(data, this.url).toString();
              clearTimeout(endpointTimer);
              endpointGate.resolve?.();
            } else if (data) {
              const msg = safeJson(data);
              if (msg && typeof msg.id === "number") {
                const pending = this.ssePending.get(msg.id);
                if (pending) {
                  this.ssePending.delete(msg.id);
                  pending.resolve(msg);
                }
              }
            }
          }
        }
      } catch {
        /* stream fechou */
      }
      for (const pending of this.ssePending.values()) {
        pending.reject(new Error("o stream do servidor MCP fechou no meio da chamada"));
      }
      this.ssePending.clear();
    })();
    await endpointReady;
  }

  private async ssePost(payload: Record<string, unknown>, signal?: AbortSignal): Promise<void> {
    if (!this.ssePostUrl) throw new Error("conexão SSE com o servidor MCP ainda não abriu");
    let res: Response;
    try {
      res = await fetch(this.ssePostUrl, {
        method: "POST",
        signal: this.timeoutSignal(signal),
        headers: { "Content-Type": "application/json",...this.headers },
        body: JSON.stringify(payload),
      });
    } catch {
      if (signal?.aborted) throw new Error("__aborted__");
      throw new Error(networkError(this.ssePostUrl));
    }
    if (!res.ok) throw new Error(friendlyHttpError(res.status, this.ssePostUrl));
  }

  private async sseRequest(
    id: number,
    payload: Record<string, unknown>,
    signal?: AbortSignal,
  ): Promise<JsonRpcResponse> {
    const response = new Promise<JsonRpcResponse>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.ssePending.delete(id);
        reject(new Error("o servidor MCP demorou demais para responder (timeout)"));
      }, REQUEST_TIMEOUT_MS);
      this.ssePending.set(id, {
        resolve: (r) => {
          clearTimeout(timer);
          resolve(r);
        },
        reject: (e) => {
          clearTimeout(timer);
          reject(e);
        },
      });
    });
    await this.ssePost(payload, signal);
    return response;
  }
}

function safeJson(text: string): JsonRpcResponse | null {
  try {
    return JSON.parse(text) as JsonRpcResponse;
  } catch {
    return null;
  }
}

/** Testa um connector: conecta, lista as ferramentas e fecha. */
export async function testConnector(
  url: string,
  transport: McpTransport,
  headers: Record<string, string> = {},
): Promise<McpConnection> {
  const client = new McpClient(url, transport, headers);
  try {
    return await client.connect();
  } finally {
    await client.close();
  }
}
