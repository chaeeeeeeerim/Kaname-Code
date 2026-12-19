// Ponte local do app standalone (APK/EXE) — substitui as actions do
// servidor do Space por
// uma implementação 100% no aparelho (IndexedDB). Mesmas assinaturas e
// formatos de retorno que a UI espera; nenhum dado sai do celular por
// aqui. O app começa vazio, como no Space.
//
// Limites honestos: a Kaname reserva depende do servidor da Muse e
// fica indisponível aqui (ninguém se passa por ela); busca/leitura web
// e login GitHub por código usam fetch direto e podem sofrer CORS —
// o token pessoal do GitHub continua funcionando.

import { EMBEDDED_SOURCE_FILES } from "./lib/embeddedSource";

export type ApiRequest<T> = T;
export type ApiResponse<T, K extends keyof T> = T[K] extends (
  args: never,
) => Promise<infer R>
  ? R
  : never;

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

const DB_NAME = "kaname-code-apk";
const STORES = [
  "sessions",
  "messages",
  "settings",
  "extensions",
  "artifacts",
  "workspaceFiles",
  "contexts",
  "magicallyExamples",
  "magicallyReadings",
  "magicallyRuns",
] as const;
type StoreName = (typeof STORES)[number];

let dbPromise: Promise<IDBDatabase> | null = null;
function openDb(): Promise<IDBDatabase> {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        for (const name of STORES) {
          if (!db.objectStoreNames.contains(name)) {
            db.createObjectStore(name, { keyPath: "id", autoIncrement: true });
          }
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  return dbPromise;
}

function tx<T>(
  store: StoreName,
  mode: IDBTransactionMode,
  run: (os: IDBObjectStore) => IDBRequest<T> | void,
): Promise<T> {
  return openDb().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const transaction = db.transaction(store, mode);
        const os = transaction.objectStore(store);
        let request: IDBRequest<T> | void;
        try {
          request = run(os);
        } catch (err) {
          reject(err);
          return;
        }
        transaction.oncomplete = () =>
          resolve((request as IDBRequest<T> | undefined)?.result as T);
        transaction.onerror = () => reject(transaction.error);
        transaction.onabort = () => reject(transaction.error);
      }),
  );
}

const getAll = <T>(store: StoreName): Promise<T[]> =>
  tx<T[]>(store, "readonly", (os) => os.getAll() as IDBRequest<T[]>);
const getOne = <T>(store: StoreName, id: number): Promise<T | undefined> =>
  tx<T | undefined>(store, "readonly", (os) => os.get(id) as IDBRequest<T>);
const put = <T extends object>(store: StoreName, value: T): Promise<number> =>
  tx<number>(store, "readwrite", (os) => os.put(value) as IDBRequest<number>);
const del = (store: StoreName, id: number): Promise<void> =>
  tx<void>(store, "readwrite", (os) => {
    os.delete(id);
  });
const now = () => new Date().toISOString();

interface SessionRow {
  id: number;
  title: string;
  repo: string | null;
  branch: string | null;
  mode: "kaname" | "code";
  createdAt: string;
  updatedAt: string;
}
interface MessageRow {
  id: number;
  sessionId: number;
  role: "user" | "assistant" | "note";
  content: string;
  meta: string | null;
  createdAt: string;
}
interface ExtensionRow {
  id: number;
  kind: string;
  slug: string;
  name: string;
  description: string;
  source: string;
  content: string;
  enabled: boolean;
  pinned: boolean;
  createdAt: string;
  updatedAt: string;
}
interface ArtifactRow {
  id: number;
  sessionId: number | null;
  title: string;
  kind: string;
  language: string;
  code: string;
  createdAt: string;
  updatedAt: string;
}
interface WorkspaceRow {
  id: number;
  sessionId: number;
  path: string;
  content: string;
  createdAt: string;
  updatedAt: string;
}
interface ExampleRow {
  id: number;
  kind: string;
  prompt: string;
  response: string;
  source: string;
  approved: boolean;
  createdAt: string;
  updatedAt: string;
}
interface ReadingRow {
  id: number;
  topic: string;
  title: string;
  url: string;
  excerpt: string;
  source: string;
  createdAt: string;
}
interface RunRow {
  id: number;
  kind: string;
  title: string;
  summary: string;
  detail: string;
  score: number | null;
  createdAt: string;
}

// ---------- web direto (sem servidor) ----------

interface SearchResult {
  title: string;
  url: string;
  snippet: string;
}

async function webSearchLocal(query: string, maxResults: number) {
  const results: SearchResult[] = [];
  const providers: string[] = [];
  try {
    const url =
      "https://pt.wikipedia.org/w/api.php?action=query&list=search&format=json&origin=*&srlimit=" +
      Math.min(10, maxResults) +
      "&srsearch=" +
      encodeURIComponent(query);
    const res = await fetch(url);
    if (res.ok) {
      const data = (await res.json()) as {
        query?: { search?: { title: string; snippet: string }[] };
      };
      for (const item of data.query?.search ?? []) {
        results.push({
          title: item.title,
          url:
            "https://pt.wikipedia.org/wiki/" +
            encodeURIComponent(item.title.replace(/ /g, "_")),
          snippet: item.snippet.replace(/<[^>]+>/g, ""),
        });
      }
      if (results.length) providers.push("Wikipédia (pt)");
    }
  } catch {
    /* próxima fonte */
  }
  try {
    const res = await fetch(
      "https://api.duckduckgo.com/?format=json&no_html=1&skip_disambig=1&q=" +
        encodeURIComponent(query),
    );
    if (res.ok) {
      const data = (await res.json()) as {
        AbstractText?: string;
        AbstractURL?: string;
        Heading?: string;
        RelatedTopics?: { Text?: string; FirstURL?: string }[];
      };
      if (data.AbstractText && data.AbstractURL) {
        results.unshift({
          title: data.Heading || query,
          url: data.AbstractURL,
          snippet: data.AbstractText,
        });
        providers.push("DuckDuckGo");
      }
      for (const topic of data.RelatedTopics ?? []) {
        if (topic.Text && topic.FirstURL && results.length < maxResults) {
          results.push({
            title: topic.Text.slice(0, 90),
            url: topic.FirstURL,
            snippet: topic.Text,
          });
        }
      }
    }
  } catch {
    /* erro honesto no retorno */
  }
  return {
    results: results.slice(0, maxResults),
    providers,
    error:
      results.length === 0
        ? "Busca direta sem resultados agora (no APK não há servidor de busca; fontes com CORS podem bloquear). Tenta reformular ou colar a URL para leitura direta."
        : null,
  };
}

function extractText(html: string): string {
  try {
    const doc = new DOMParser().parseFromString(html, "text/html");
    doc
      .querySelectorAll("script,style,noscript,svg,nav,footer,header")
      .forEach((el) => el.remove());
    return (doc.body?.innerText ?? "")
      .replace(/\n{3,}/g, "\n\n")
      .trim();
  } catch {
    return html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
  }
}

async function webFetchLocal(args: {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: string;
  maxChars: number;
  extract: boolean;
}) {
  try {
    const res = await fetch(args.url, {
      method: args.method || "GET",
      headers: args.headers,
      body: args.method && args.method !== "GET" ? args.body : undefined,
    });
    const raw = await res.text();
    const contentType = res.headers.get("content-type") ?? "";
    const text =
      args.extract && contentType.includes("html") ? extractText(raw) : raw;
    return {
      ok: res.ok,
      status: res.status,
      text: text.slice(0, args.maxChars),
      truncated: text.length > args.maxChars,
      finalUrl: res.url || args.url,
      contentType,
      error: res.ok ? null : `HTTP ${res.status}`,
    };
  } catch (err) {
    return {
      ok: false,
      status: 0,
      text: "",
      truncated: false,
      finalUrl: args.url,
      contentType: "",
      error:
        "Não consegui acessar direto do aparelho (rede ou CORS — no APK não há servidor para contornar). " +
        (err instanceof Error ? err.message : String(err)),
    };
  }
}

// ---------- GitHub device flow direto ----------

async function githubForm(url: string, params: Record<string, string>) {
  const res = await fetch(url, {
    method: "POST",
    headers: {
      Accept: "application/json",
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: new URLSearchParams(params).toString(),
  });
  return (await res.json()) as Record<string, unknown>;
}

const GH_CORS_MESSAGE =
  "O GitHub bloqueou o login por código direto do aparelho (CORS). Cola um token pessoal do GitHub no painel GitHub que funciona igual.";

// ---------- currículo inicial do Magically (editável/apagável) ----------

const MAGICALLY_SEED: { kind: string; prompt: string; response: string }[] = [
  { kind: "codigo", prompt: "Escreve uma função em JavaScript que soma uma lista de números.", response: "```js\nfunction somar(numeros) {\n  return numeros.reduce((total, n) => total + n, 0);\n}\n```\nO `reduce` percorre a lista acumulando a soma a partir de 0." },
  { kind: "codigo", prompt: "Como eu leio um arquivo em Python?", response: "```python\nwith open(\"arquivo.txt\", encoding=\"utf-8\") as f:\n    conteudo = f.read()\nprint(conteudo)\n```\nO `with` fecha o arquivo sozinho no fim do bloco." },
  { kind: "codigo", prompt: "O que é uma variável?", response: "Variável é um nome que guarda um valor para usar depois. Em JavaScript: `let pontos = 10;` guarda o número 10 no nome `pontos`, e você pode mudar depois com `pontos = 20;`." },
  { kind: "codigo", prompt: "Faz um loop que conta de 1 até 5 em Lua.", response: "```lua\nfor i = 1, 5 do\n  print(i)\nend\n```\nO `for` numérico do Lua já inclui o 5 no fim." },
  { kind: "codigo", prompt: "Meu código deu erro de sintaxe. O que eu faço?", response: "Lê a mensagem de erro com calma: ela diz a linha e o problema. Confere parênteses, chaves e vírgulas perto daquela linha. Corrige um de cada vez e roda de novo." },
  { kind: "codigo", prompt: "Qual a diferença entre == e === em JavaScript?", response: "`==` compara com conversão de tipo (`\"5\" == 5` é verdadeiro). `===` compara sem converter (`\"5\" === 5` é falso). Prefira `===` para evitar surpresa." },
  { kind: "codigo", prompt: "Cria uma página HTML simples com um botão.", response: "```html\n<!doctype html>\n<html lang=\"pt-BR\">\n<head><meta charset=\"utf-8\"><title>Oi</title></head>\n<body>\n  <button onclick=\"alert('Oi!')\">Clica aqui</button>\n</body>\n</html>\n```" },
  { kind: "codigo", prompt: "Como centralizo uma div com CSS?", response: "```css\n.pai {\n  display: flex;\n  align-items: center;\n  justify-content: center;\n  min-height: 100vh;\n}\n```\nFlexbox no pai centraliza o filho nos dois eixos." },
  { kind: "dialogo", prompt: "Oi, quem é você?", response: "Oi! Eu sou o Kaname Magically Mini 1, o modelo próprio e local do Kaname Code. Rodo direto no seu aparelho e estou em treinamento para programar cada vez melhor." },
  { kind: "dialogo", prompt: "Você é o ChatGPT?", response: "Não. Eu sou o Kaname Magically Mini 1, um modelo pequeno e local do Kaname Code. Não sou o ChatGPT, o Claude nem o Gemini." },
  { kind: "dialogo", prompt: "Você consegue me ajudar a estudar?", response: "Consigo. Me diz a matéria e o que você já sabe dela, que eu explico em partes pequenas, com exemplo, e te faço perguntas para fixar." },
  { kind: "dialogo", prompt: "Não sei o que perguntar.", response: "Sem problema. Você pode me pedir um código, uma explicação, ajuda para corrigir um erro ou só conversar. O que você está construindo hoje?" },
  { kind: "dialogo", prompt: "Responde bem curtinho: qual a capital do Brasil?", response: "Brasília." },
  { kind: "coragem", prompt: "Tenho medo de mostrar meu projeto para os outros.", response: "Medo de mostrar é normal — significa que você se importa. Mostra primeiro para uma pessoa de confiança e lembra: projeto mostrado recebe ajuda, projeto escondido não. Você já fez a parte difícil, que é construir." },
  { kind: "coragem", prompt: "Acho que sou ruim em programar.", response: "Você não é ruim: você está aprendendo, e aprender programação é errar muito no começo. Escolhe um problema pequeno, resolve, e repete. É assim que se fica bom." },
  { kind: "coragem", prompt: "Quero desistir do meu jogo.", response: "Antes de desistir, faz uma pausa e olha o quanto já existe: ele não existia e agora existe porque você fez. Se estiver travado num problema só, me mostra o erro que a gente destrava junto." },
  { kind: "coragem", prompt: "Tenho vergonha de perguntar dúvida boba.", response: "Pergunta boba não existe para quem quer aprender — existe dúvida guardada que vira bloqueio. Pergunta do seu jeito." },
  { kind: "coragem", prompt: "Todo mundo é melhor que eu.", response: "Você está comparando seu começo com o meio do caminho dos outros. Compara com você de um mês atrás: se aprendeu uma coisa nova, está avançando." },
  { kind: "codigo", prompt: "Escreve uma função que verifica se um número é par.", response: "```js\nfunction ehPar(n) {\n  return n % 2 === 0;\n}\n```\nO `%` devolve o resto da divisão; resto 0 significa par." },
  { kind: "dialogo", prompt: "Obrigado pela ajuda!", response: "Por nada! Se travar em outra parte, me chama que a gente continua de onde parou." },
];

const READING_TOPICS = [
  "programação JavaScript boas práticas",
  "algoritmos e estruturas de dados",
  "desenvolvimento Android",
  "inteligência artificial modelos de linguagem",
  "design de interfaces",
  "Lua linguagem de programação",
  "segurança em aplicações web",
  "história da computação",
];

// ---------- a API local ----------

export const api = {
  async listSessions(_args: object) {
    const sessions = await getAll<SessionRow>("sessions");
    const messages = await getAll<MessageRow>("messages");
    const counts = new Map<number, number>();
    for (const m of messages)
      counts.set(m.sessionId, (counts.get(m.sessionId) ?? 0) + 1);
    return {
      sessions: sessions
        .map((s) => ({ ...s, messageCount: counts.get(s.id) ?? 0 }))
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
    };
  },
  async createSession(args: {
    title: string;
    mode: "kaname" | "code";
    repo: string | null;
    branch: string | null;
  }) {
    const row: Omit<SessionRow, "id"> = {
      title: args.title || "Nova sessão",
      mode: args.mode ?? "code",
      repo: args.repo ?? null,
      branch: args.branch ?? null,
      createdAt: now(),
      updatedAt: now(),
    };
    const id = await put("sessions", row);
    return { session: { ...row, id, messageCount: 0 } };
  },
  async updateSession(args: {
    id: number;
    title?: string;
    repo?: string | null;
    branch?: string | null;
  }) {
    const current = await getOne<SessionRow>("sessions", args.id);
    if (!current) return { session: null };
    const next = { ...current, updatedAt: now() };
    if (args.title !== undefined) next.title = args.title;
    if (args.repo !== undefined) next.repo = args.repo;
    if (args.branch !== undefined) next.branch = args.branch;
    await put("sessions", next);
    const messages = await getAll<MessageRow>("messages");
    return {
      session: {
        ...next,
        messageCount: messages.filter((m) => m.sessionId === next.id).length,
      },
    };
  },
  async deleteSession(args: { id: number }) {
    for (const m of await getAll<MessageRow>("messages"))
      if (m.sessionId === args.id) await del("messages", m.id);
    for (const f of await getAll<WorkspaceRow>("workspaceFiles"))
      if (f.sessionId === args.id) await del("workspaceFiles", f.id);
    for (const c of await getAll<{ id: number; sessionId: number }>("contexts"))
      if (c.sessionId === args.id) await del("contexts", c.id);
    for (const a of await getAll<ArtifactRow>("artifacts"))
      if (a.sessionId === args.id)
        await put("artifacts", { ...a, sessionId: null });
    await del("sessions", args.id);
    return { ok: true };
  },
  async getMessages(args: { sessionId: number }) {
    const messages = await getAll<MessageRow>("messages");
    return {
      messages: messages
        .filter((m) => m.sessionId === args.sessionId)
        .sort((a, b) => a.id - b.id),
    };
  },
  async appendMessage(args: {
    sessionId: number;
    role: MessageRow["role"];
    content: string;
    meta: string | null;
  }) {
    const row: Omit<MessageRow, "id"> = { ...args, createdAt: now() };
    const id = await put("messages", row);
    const session = await getOne<SessionRow>("sessions", args.sessionId);
    if (session) await put("sessions", { ...session, updatedAt: now() });
    return { message: { ...row, id } };
  },
  async clearMessages(args: { sessionId: number }) {
    for (const m of await getAll<MessageRow>("messages"))
      if (m.sessionId === args.sessionId) await del("messages", m.id);
    return { ok: true };
  },
  async searchSessions(args: { query: string }) {
    const q = args.query.trim().toLowerCase();
    if (!q) return { results: [] };
    const sessions = await getAll<SessionRow>("sessions");
    const messages = await getAll<MessageRow>("messages");
    const results: {
      session: SessionRow & { messageCount: number };
      snippet: string;
    }[] = [];
    for (const session of sessions) {
      const own = messages.filter((m) => m.sessionId === session.id);
      const hit = own.find((m) => m.content.toLowerCase().includes(q));
      if (session.title.toLowerCase().includes(q) || hit) {
        const at = hit ? hit.content.toLowerCase().indexOf(q) : 0;
        results.push({
          session: { ...session, messageCount: own.length },
          snippet: hit
            ? hit.content.slice(Math.max(0, at - 60), at + q.length + 90)
            : session.title,
        });
      }
    }
    return { results: results.slice(0, 30) };
  },
  async getSettings(_args: object) {
    const rows =
      await getAll<{ id: number; key: string; value: string }>("settings");
    return { value: rows.find((r) => r.key === "kaname-code")?.value ?? null };
  },
  async saveSettings(args: { value: string }) {
    const rows =
      await getAll<{ id: number; key: string; value: string }>("settings");
    const row = rows.find((r) => r.key === "kaname-code");
    await put("settings", {
      ...(row ?? {}),
      key: "kaname-code",
      value: args.value,
    });
    return { ok: true };
  },
  async getContext(args: { sessionId: number }) {
    const rows =
      await getAll<{ id: number; sessionId: number; content: string }>(
        "contexts",
      );
    return {
      content: rows.find((r) => r.sessionId === args.sessionId)?.content ?? "",
    };
  },
  async saveContext(args: { sessionId: number; content: string }) {
    const rows =
      await getAll<{ id: number; sessionId: number; content: string }>(
        "contexts",
      );
    const row = rows.find((r) => r.sessionId === args.sessionId);
    await put("contexts", {
      ...(row ?? {}),
      sessionId: args.sessionId,
      content: args.content,
    });
    return { ok: true };
  },
  async listExtensions(_args: object) {
    const extensions = await getAll<ExtensionRow>("extensions");
    return { extensions: extensions.sort((a, b) => a.id - b.id) };
  },
  async saveExtension(args: {
    id: number | null;
    kind: string;
    slug: string;
    name: string;
    description: string;
    source: string;
    content: string;
    enabled: boolean;
    pinned: boolean;
  }) {
    const all = await getAll<ExtensionRow>("extensions");
    const existing =
      (args.id ? all.find((e) => e.id === args.id) : undefined) ??
      all.find((e) => e.kind === args.kind && e.slug === args.slug);
    const row: ExtensionRow = {
      id: existing?.id ?? 0,
      kind: args.kind,
      slug: args.slug,
      name: args.name,
      description: args.description ?? "",
      source: args.source ?? "",
      content: args.content ?? "{}",
      enabled: args.enabled ?? true,
      pinned: args.pinned ?? false,
      createdAt: existing?.createdAt ?? now(),
      updatedAt: now(),
    };
    if (!existing) delete (row as { id?: number }).id;
    const id = await put("extensions", row);
    return { extension: { ...row, id } };
  },
  async patchExtension(args: {
    id: number;
    enabled?: boolean;
    pinned?: boolean;
  }) {
    const current = await getOne<ExtensionRow>("extensions", args.id);
    if (current) {
      await put("extensions", {
        ...current,
        enabled: args.enabled ?? current.enabled,
        pinned: args.pinned ?? current.pinned,
        updatedAt: now(),
      });
    }
    return { ok: true };
  },
  async deleteExtension(args: { id: number }) {
    await del("extensions", args.id);
    return { ok: true };
  },
  async listArtifacts(args: { sessionId: number | null }) {
    const artifacts = await getAll<ArtifactRow>("artifacts");
    return {
      artifacts: artifacts
        .filter((a) => args.sessionId === null || a.sessionId === args.sessionId)
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
    };
  },
  async saveArtifact(args: {
    id: number | null;
    sessionId: number | null;
    title: string;
    kind: string;
    language: string;
    code: string;
  }) {
    const existing = args.id
      ? await getOne<ArtifactRow>("artifacts", args.id)
      : undefined;
    const row: ArtifactRow = {
      id: existing?.id ?? 0,
      sessionId: args.sessionId ?? existing?.sessionId ?? null,
      title: args.title || "Artefato",
      kind: args.kind || "html",
      language: args.language || args.kind || "html",
      code: args.code ?? "",
      createdAt: existing?.createdAt ?? now(),
      updatedAt: now(),
    };
    if (!existing) delete (row as { id?: number }).id;
    const id = await put("artifacts", row);
    return { artifact: { ...row, id } };
  },
  async deleteArtifact(args: { id: number }) {
    await del("artifacts", args.id);
    return { ok: true };
  },
  async listWorkspaceFiles(args: { sessionId: number }) {
    const files = await getAll<WorkspaceRow>("workspaceFiles");
    return {
      files: files
        .filter((f) => f.sessionId === args.sessionId)
        .sort((a, b) => a.path.localeCompare(b.path)),
    };
  },
  async saveWorkspaceFile(args: {
    sessionId: number;
    path: string;
    content: string;
  }) {
    const all = await getAll<WorkspaceRow>("workspaceFiles");
    const existing = all.find(
      (f) => f.sessionId === args.sessionId && f.path === args.path,
    );
    const row: WorkspaceRow = {
      id: existing?.id ?? 0,
      sessionId: args.sessionId,
      path: args.path,
      content: args.content ?? "",
      createdAt: existing?.createdAt ?? now(),
      updatedAt: now(),
    };
    if (!existing) delete (row as { id?: number }).id;
    const id = await put("workspaceFiles", row);
    return { file: { ...row, id } };
  },
  async deleteWorkspaceFile(args: { sessionId: number; path: string }) {
    const all = await getAll<WorkspaceRow>("workspaceFiles");
    const existing = all.find(
      (f) => f.sessionId === args.sessionId && f.path === args.path,
    );
    if (existing) await del("workspaceFiles", existing.id);
    return { ok: true };
  },
  async webSearch(args: { query: string; maxResults: number }) {
    return webSearchLocal(args.query, args.maxResults ?? 8);
  },
  async webFetch(args: {
    url: string;
    method: string;
    headers: Record<string, string>;
    body: string;
    maxChars: number;
    extract: boolean;
  }) {
    return webFetchLocal(args);
  },
  async githubDeviceStart(args: { clientId: string }) {
    try {
      const data = await githubForm("https://github.com/login/device/code", {
        client_id: args.clientId,
        scope: "repo workflow",
      });
      if (!data.device_code) {
        return {
          ok: false,
          deviceCode: null,
          userCode: null,
          verificationUri: null,
          interval: 5,
          expiresIn: 900,
          message: String(
            data.error_description ?? data.error ?? GH_CORS_MESSAGE,
          ),
        };
      }
      return {
        ok: true,
        deviceCode: String(data.device_code),
        userCode: String(data.user_code ?? ""),
        verificationUri: String(
          data.verification_uri ?? "https://github.com/login/device",
        ),
        interval: Number(data.interval ?? 5),
        expiresIn: Number(data.expires_in ?? 900),
        message: null,
      };
    } catch {
      return {
        ok: false,
        deviceCode: null,
        userCode: null,
        verificationUri: null,
        interval: 5,
        expiresIn: 900,
        message: GH_CORS_MESSAGE,
      };
    }
  },
  async githubDevicePoll(args: { clientId: string; deviceCode: string }) {
    try {
      const data = await githubForm(
        "https://github.com/login/oauth/access_token",
        {
          client_id: args.clientId,
          device_code: args.deviceCode,
          grant_type: "urn:ietf:params:oauth:grant-type:device_code",
        },
      );
      if (data.access_token) {
        return {
          status: "ok",
          accessToken: String(data.access_token),
          refreshToken: data.refresh_token ? String(data.refresh_token) : null,
          expiresIn: data.expires_in ? Number(data.expires_in) : null,
          message: null,
        };
      }
      const error = String(data.error ?? "");
      return {
        status:
          error === "authorization_pending"
            ? "pending"
            : error === "slow_down"
              ? "slow_down"
              : "error",
        accessToken: null,
        refreshToken: null,
        expiresIn: null,
        message: String(data.error_description ?? error ?? GH_CORS_MESSAGE),
      };
    } catch {
      return {
        status: "error",
        accessToken: null,
        refreshToken: null,
        expiresIn: null,
        message: GH_CORS_MESSAGE,
      };
    }
  },
  async githubRefreshToken(args: { clientId: string; refreshToken: string }) {
    try {
      const data = await githubForm(
        "https://github.com/login/oauth/access_token",
        {
          client_id: args.clientId,
          grant_type: "refresh_token",
          refresh_token: args.refreshToken,
        },
      );
      return {
        ok: Boolean(data.access_token),
        accessToken: data.access_token ? String(data.access_token) : null,
        refreshToken: data.refresh_token ? String(data.refresh_token) : null,
        expiresIn: data.expires_in ? Number(data.expires_in) : null,
        message: data.access_token ? null : GH_CORS_MESSAGE,
      };
    } catch {
      return {
        ok: false,
        accessToken: null,
        refreshToken: null,
        expiresIn: null,
        message: GH_CORS_MESSAGE,
      };
    }
  },
  // Kaname (principal ou reserva): depende do servidor da Muse —
  // indisponível neste app standalone, sem fingir com outro modelo.
  // O fallback passa para o próximo da cadeia.
  async kanameChat(_args: object) {
    return {
      ok: false,
      text: "",
      toolCalls: [] as { name: string; argumentsJson: string }[],
      message:
        "A Kaname como modelo (principal ou reserva) só existe no app do Space (depende do servidor da Muse) e está indisponível neste app. O fallback segue para o próximo modelo da cadeia.",
    };
  },
  async listSourceCode(_args: object) {
    const encoder = new TextEncoder();
    const files = EMBEDDED_SOURCE_FILES.map((f) => ({
      path: f.path,
      bytes: encoder.encode(f.content).length,
    }));
    return { files, totalBytes: files.reduce((s, f) => s + f.bytes, 0) };
  },
  async exportSourceCode(_args: object) {
    const encoder = new TextEncoder();
    return {
      files: EMBEDDED_SOURCE_FILES,
      totalBytes: EMBEDDED_SOURCE_FILES.reduce(
        (s, f) => s + encoder.encode(f.content).length,
        0,
      ),
    };
  },
  async magicallySeed(_args: object) {
    const existing = await getAll<ExampleRow>("magicallyExamples");
    if (existing.length > 0) return { ok: true, seeded: 0 };
    for (const seed of MAGICALLY_SEED) {
      await put("magicallyExamples", {
        ...seed,
        source: "currículo inicial",
        approved: true,
        createdAt: now(),
        updatedAt: now(),
      });
    }
    return { ok: true, seeded: MAGICALLY_SEED.length };
  },
  async magicallyState(_args: object) {
    const [examples, readings, runs] = await Promise.all([
      getAll<ExampleRow>("magicallyExamples"),
      getAll<ReadingRow>("magicallyReadings"),
      getAll<RunRow>("magicallyRuns"),
    ]);
    return {
      examples: examples.sort((a, b) => a.id - b.id),
      readings: readings.sort((a, b) =>
        b.createdAt.localeCompare(a.createdAt),
      ),
      runs: runs.sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
      counts: {
        examples: examples.length,
        readings: readings.length,
        runs: runs.length,
      },
    };
  },
  async magicallySaveExample(args: {
    id: number | null;
    kind: string;
    prompt: string;
    response: string;
    source: string;
    approved: boolean;
  }) {
    const existing = args.id
      ? await getOne<ExampleRow>("magicallyExamples", args.id)
      : undefined;
    const row: ExampleRow = {
      id: existing?.id ?? 0,
      kind: args.kind || "codigo",
      prompt: args.prompt,
      response: args.response,
      source: args.source ?? "",
      approved: args.approved ?? true,
      createdAt: existing?.createdAt ?? now(),
      updatedAt: now(),
    };
    if (!existing) delete (row as { id?: number }).id;
    const id = await put("magicallyExamples", row);
    return { id, example: { ...row, id } };
  },
  async magicallyDeleteExample(args: { id: number }) {
    await del("magicallyExamples", args.id);
    return { ok: true };
  },
  async magicallySaveRun(args: {
    kind: string;
    title: string;
    summary: string;
    detail: string;
    score: number | null;
  }) {
    const id = await put("magicallyRuns", { ...args, createdAt: now() });
    return { id };
  },
  async magicallyAutoRead(args: { topic: string; maxArticles: number }) {
    const readings = await getAll<ReadingRow>("magicallyReadings");
    const topic =
      args.topic?.trim() ||
      READING_TOPICS[readings.length % READING_TOPICS.length] ||
      READING_TOPICS[0]!;
    const { results } = await webSearchLocal(topic, 8);
    const known = new Set(readings.map((r) => r.url));
    let added = 0;
    for (const result of results) {
      if (added >= (args.maxArticles ?? 3)) break;
      if (known.has(result.url)) continue;
      const page = await webFetchLocal({
        url: result.url,
        method: "GET",
        headers: {},
        body: "",
        maxChars: 6000,
        extract: true,
      });
      const excerpt = (page.text || result.snippet).slice(0, 4000);
      if (!excerpt) continue;
      await put("magicallyReadings", {
        topic,
        title: result.title,
        url: result.url,
        excerpt,
        source: "leitura automática no aparelho",
        createdAt: now(),
      });
      known.add(result.url);
      added += 1;
    }
    return {
      ok: true,
      added,
      topic,
      message:
        added > 0 ? null : "Nenhum artigo novo agora (rede ou CORS no aparelho).",
    };
  },
};

export type LocalApi = typeof api;
