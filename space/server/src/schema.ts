import { integer, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";

export const sessions = sqliteTable("sessions", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  title: text("title").notNull().default("Nova sessão"),
  // aba do app onde a conversa nasceu: "kaname" (padrão, sem GitHub e
  // sem extensões) ou "code" (Kaname Code completo). Conversas antigas
  // são do Kaname Code, por isso o padrão da coluna é "code".
  mode: text("mode", { enum: ["kaname", "code"] }).notNull().default("code"),
  // repo que ESTE chat trabalha (escolhido no + > Escolher repo)
  repo: text("repo"),
  branch: text("branch"),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const messages = sqliteTable("messages", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  sessionId: integer("session_id")
    .notNull()
    .references(() => sessions.id),
  // user | assistant | note (terminal notices: fallback, github, errors)
  role: text("role", { enum: ["user", "assistant", "note"] }).notNull(),
  content: text("content").notNull(),
  // JSON: { model?, promptTokens?, completionTokens?, costUsd?, kind? }
  meta: text("meta"),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

// Plugins (@), Skills (&) e Connectors MCP (#) instalados pelo usuário.
// `content` é JSON por tipo: plugin {instructions, files[]}, skill
// {instructions}, connector {url, transport, authHeader, tools[]...}.
// Tokens de connector NUNCA chegam aqui: ficam no localStorage do
// aparelho, igual às chaves do OpenRouter/GitHub.
export const extensions = sqliteTable(
  "extensions",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    kind: text("kind", { enum: ["plugin", "skill", "connector"] }).notNull(),
    slug: text("slug").notNull(),
    name: text("name").notNull(),
    description: text("description").notNull().default(""),
    // de onde veio: "dono/repo", URL, "manual", "sugestão"…
    source: text("source").notNull().default(""),
    content: text("content").notNull().default("{}"),
    enabled: integer("enabled", { mode: "boolean" }).notNull().default(true),
    // fixado = entra em toda mensagem sem precisar mencionar
    pinned: integer("pinned", { mode: "boolean" }).notNull().default(false),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .notNull()
      .$defaultFn(() => new Date()),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" })
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (t) => [uniqueIndex("extensions_kind_slug_idx").on(t.kind, t.slug)],
);

// context.md de cada sessão: o diário da tarefa (objetivo, progresso,
// arquivos, decisões, onde parou). É injetado no prompt de sistema de
// toda mensagem, então se um modelo esgotar no meio, o próximo da
// cadeia lê o context.md e continua de onde o anterior parou.
export const sessionContexts = sqliteTable("session_contexts", {
  sessionId: integer("session_id")
    .primaryKey()
    .references(() => sessions.id),
  content: text("content").notNull().default(""),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

// Artefatos: sites/apps/documentos que o agente cria e que abrem
// dentro do próprio app (igual aos artefatos do Claude). Guardam o
// código completo; a prévia roda isolada num iframe com sandbox.
export const artifacts = sqliteTable("artifacts", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  // conversa onde o artefato nasceu (pode ficar órfão se ela for apagada)
  sessionId: integer("session_id").references(() => sessions.id),
  title: text("title").notNull().default("Artefato"),
  // html | react | svg | markdown | codigo
  kind: text("kind", {
    enum: ["html", "react", "svg", "markdown", "codigo"],
  })
    .notNull()
    .default("html"),
  language: text("language").notNull().default("html"),
  code: text("code").notNull().default(""),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

// Ambiente interno (workspace) de cada conversa: arquivos que o agente
// cria/edita, executa em teste, roda testes e constrói build — tudo
// dentro do app, sem depender de repositório. Um arquivo por caminho.
export const workspaceFiles = sqliteTable(
  "workspace_files",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    sessionId: integer("session_id")
      .notNull()
      .references(() => sessions.id),
    path: text("path").notNull(),
    content: text("content").notNull().default(""),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .notNull()
      .$defaultFn(() => new Date()),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" })
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (t) => [uniqueIndex("workspace_files_session_path_idx").on(t.sessionId, t.path)],
);

// Ambiente separado do Kaname Magically Mini 1 (modelo local do
// usuário): exemplos de treino (código, diálogo, coragem, leitura,
// correção) que viram memória de exemplos na inferência local e
// dataset JSONL para fine-tune; leituras da web que ele acumula; e
// avaliações/sessões de treino registradas. Nada aqui é resposta do
// modelo: quem responde é o modelo local no aparelho.
export const magicallyExamples = sqliteTable("magically_examples", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  kind: text("kind", {
    enum: ["codigo", "dialogo", "coragem", "leitura", "correcao"],
  })
    .notNull()
    .default("codigo"),
  prompt: text("prompt").notNull(),
  response: text("response").notNull(),
  source: text("source").notNull().default(""),
  approved: integer("approved", { mode: "boolean" }).notNull().default(true),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const magicallyReadings = sqliteTable(
  "magically_readings",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    topic: text("topic").notNull().default(""),
    title: text("title").notNull(),
    url: text("url").notNull(),
    excerpt: text("excerpt").notNull().default(""),
    source: text("source").notNull().default(""),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (t) => [uniqueIndex("magically_readings_url_idx").on(t.url)],
);

export const magicallyRuns = sqliteTable("magically_runs", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  kind: text("kind", { enum: ["avaliacao", "treino", "leitura", "agente"] })
    .notNull()
    .default("avaliacao"),
  title: text("title").notNull().default(""),
  summary: text("summary").notNull().default(""),
  detail: text("detail").notNull().default(""),
  score: integer("score"),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

// Non-secret app settings as JSON. API keys never reach the server:
// they live only in the device's localStorage and go straight from the
// browser to OpenRouter / GitHub.
export const settings = sqliteTable("settings", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});
