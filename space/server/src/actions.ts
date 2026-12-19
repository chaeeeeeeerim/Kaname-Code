// Kaname Code server actions: persistence (sessions das duas abas —
// Kaname e Kaname Code —, messages, artefatos, arquivos do ambiente
// interno, non-secret settings, plugins/skills/connectors
// instalados), internet real para os agentes (webSearch/webFetch,
// sem o bloqueio de CORS do navegador), the GitHub device-flow code
// exchange, the extra "Kaname" model (kanameChat, via ctx.inference
// — no OpenRouter key involved; she runs only where the user put
// her in the chain, as primary or as fallback reserve), and the
// open-source code export
// (exportSourceCode/listSourceCode). AI/GitHub/MCP traffic goes
// directly from the browser to OpenRouter, GitHub and the MCP
// servers, with keys/tokens kept on the device.

import { defineAction, z, type ActionsModule } from "@hatch/space-sdk";
import { asc, count, desc, eq, like, sql } from "drizzle-orm";
import * as schema from "./schema";
import { SOURCE_FILES } from "./sourceCode";
import { webFetch, webSearch } from "./web";

const sessionShape = z.object({
  id: z.number(),
  title: z.string(),
  mode: z.enum(["kaname", "code"]),
  repo: z.string().nullable(),
  branch: z.string().nullable(),
  messageCount: z.number(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

const messageShape = z.object({
  id: z.number(),
  sessionId: z.number(),
  role: z.enum(["user", "assistant", "note"]),
  content: z.string(),
  meta: z.string().nullable(),
  createdAt: z.string(),
});

const extensionShape = z.object({
  id: z.number(),
  kind: z.enum(["plugin", "skill", "connector"]),
  slug: z.string(),
  name: z.string(),
  description: z.string(),
  source: z.string(),
  // conteúdo completo só quando pedido (getExtension/saveExtension);
  // na listagem vem "" e os metadados abaixo dizem o peso real
  content: z.string(),
  contentLoaded: z.boolean(),
  contentChars: z.number(),
  instructionsChars: z.number(),
  fileCount: z.number(),
  toolCount: z.number(),
  enabled: z.boolean(),
  pinned: z.boolean(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

function extensionMeta(content: string) {
  let instructionsChars = 0;
  let fileCount = 0;
  let toolCount = 0;
  try {
    const parsed = JSON.parse(content) as Record<string, unknown>;
    if (typeof parsed.instructions === "string") {
      instructionsChars = parsed.instructions.length;
    }
    if (Array.isArray(parsed.files)) fileCount = parsed.files.length;
    if (Array.isArray(parsed.tools)) toolCount = parsed.tools.length;
  } catch {
    /* conteúdo ilegível: metadados zerados */
  }
  return { contentChars: content.length, instructionsChars, fileCount, toolCount };
}

function toExtension(r: typeof schema.extensions.$inferSelect) {
  return {
    id: r.id,
    kind: r.kind,
    slug: r.slug,
    name: r.name,
    description: r.description,
    source: r.source,
    content: r.content,
    contentLoaded: true,
    ...extensionMeta(r.content),
    enabled: r.enabled,
    pinned: r.pinned,
    createdAt: r.createdAt.toISOString(),
    updatedAt: r.updatedAt.toISOString(),
  };
}

export const Actions = {
  listSessions: defineAction({
    description: "Lists Kaname Code chat sessions, most recently used first.",
    request: z.object({}),
    response: z.object({ sessions: z.array(sessionShape) }),
    async handler(ctx) {
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.sessions)
        .orderBy(desc(schema.sessions.updatedAt))
        .limit(100);
      const counts = await db
        .select({ sessionId: schema.messages.sessionId })
        .from(schema.messages);
      const countBy = new Map<number, number>();
      for (const c of counts) countBy.set(c.sessionId, (countBy.get(c.sessionId) ?? 0) + 1);
      return {
        sessions: rows.map((r) => ({
          id: r.id,
          title: r.title,
          mode: r.mode,
          repo: r.repo,
          branch: r.branch,
          messageCount: countBy.get(r.id) ?? 0,
          createdAt: r.createdAt.toISOString(),
          updatedAt: r.updatedAt.toISOString(),
        })),
      };
    },
  }),

  searchSessions: defineAction({
    description:
      "Searches Kaname Code conversations by title and message text, returning a snippet of the match.",
    request: z.object({ query: z.string().trim().min(1).max(120) }),
    response: z.object({
      results: z.array(
        z.object({
          session: sessionShape,
          snippet: z.string(),
        }),
      ),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const pattern = `%${args.query.replace(/[%_\\]/g, "\\$&")}%`;
      const byTitle = await db
        .select()
        .from(schema.sessions)
        .where(like(schema.sessions.title, pattern))
        .orderBy(desc(schema.sessions.updatedAt))
        .limit(30);
      const byMessage = await db
        .select({
          sessionId: schema.messages.sessionId,
          content: schema.messages.content,
        })
        .from(schema.messages)
        .where(like(schema.messages.content, pattern))
        .orderBy(desc(schema.messages.id))
        .limit(200);
      const snippetBy = new Map<number, string>();
      const lower = args.query.toLowerCase();
      for (const m of byMessage) {
        if (snippetBy.has(m.sessionId)) continue;
        const at = m.content.toLowerCase().indexOf(lower);
        if (at < 0) continue;
        const start = Math.max(0, at - 40);
        snippetBy.set(
          m.sessionId,
          `${start > 0 ? "…" : ""}${m.content.slice(start, at + args.query.length + 60).replace(/\s+/g, " ")}…`,
        );
      }
      const ids = [...new Set([...byTitle.map((s) => s.id),...snippetBy.keys()])].slice(0, 30);
      const rows = ids.length
        ? await db.select().from(schema.sessions).orderBy(desc(schema.sessions.updatedAt)).limit(100)
        : [];
      const counts = await db
        .select({ sessionId: schema.messages.sessionId })
        .from(schema.messages);
      const countBy = new Map<number, number>();
      for (const c of counts) countBy.set(c.sessionId, (countBy.get(c.sessionId) ?? 0) + 1);
      return {
        results: rows
          .filter((r) => ids.includes(r.id))
          .map((r) => ({
            session: {
              id: r.id,
              title: r.title,
              mode: r.mode,
              repo: r.repo,
              branch: r.branch,
              messageCount: countBy.get(r.id) ?? 0,
              createdAt: r.createdAt.toISOString(),
              updatedAt: r.updatedAt.toISOString(),
            },
            snippet: snippetBy.get(r.id) ?? "",
          })),
      };
    },
  }),

  createSession: defineAction({
    description:
      "Creates a new empty chat session in one of the two app tabs: Kaname (default, no GitHub/extensions) or Kaname Code (full).",
    request: z.object({
      title: z.string().trim().min(1).max(120).default("Nova sessão"),
      mode: z.enum(["kaname", "code"]).default("kaname"),
      repo: z.string().trim().max(200).nullable().default(null),
      branch: z.string().trim().max(200).nullable().default(null),
    }),
    response: z.object({ session: sessionShape }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const now = new Date();
      const [row] = await db
        .insert(schema.sessions)
        .values({ title: args.title, mode: args.mode, repo: args.mode === "code" ? args.repo : null, branch: args.mode === "code" ? args.branch : null, createdAt: now, updatedAt: now })
        .returning();
      if (!row) throw new Error("Não consegui criar a sessão.");
      ctx.invalidateQueries();
      return {
        session: {
          id: row.id,
          title: row.title,
          mode: row.mode,
          repo: row.repo,
          branch: row.branch,
          messageCount: 0,
          createdAt: row.createdAt.toISOString(),
          updatedAt: row.updatedAt.toISOString(),
        },
      };
    },
  }),

  updateSession: defineAction({
    description: "Renames a session or changes the GitHub repo/branch this chat works on.",
    request: z.object({
      id: z.number().int().positive(),
      title: z.string().trim().min(1).max(120).optional(),
      repo: z.string().trim().max(200).nullable().optional(),
      branch: z.string().trim().max(200).nullable().optional(),
    }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const patch: Partial<typeof schema.sessions.$inferInsert> = { updatedAt: new Date() };
      if (args.title !== undefined) patch.title = args.title;
      if (args.repo !== undefined) patch.repo = args.repo;
      if (args.branch !== undefined) patch.branch = args.branch;
      await db.update(schema.sessions).set(patch).where(eq(schema.sessions.id, args.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  deleteSession: defineAction({
    description:
      "Deletes a session, its messages and its internal workspace files; artifacts created in it are kept.",
    request: z.object({ id: z.number().int().positive() }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      await db.batch([
        db.delete(schema.messages).where(eq(schema.messages.sessionId, args.id)),
        db.delete(schema.sessionContexts).where(eq(schema.sessionContexts.sessionId, args.id)),
        db.delete(schema.workspaceFiles).where(eq(schema.workspaceFiles.sessionId, args.id)),
        db
          .update(schema.artifacts)
          .set({ sessionId: null })
          .where(eq(schema.artifacts.sessionId, args.id)),
        db.delete(schema.sessions).where(eq(schema.sessions.id, args.id)),
      ]);
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  getMessages: defineAction({
    description: "Returns every message of one session in chronological order.",
    request: z.object({ sessionId: z.number().int().positive() }),
    response: z.object({ messages: z.array(messageShape) }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.messages)
        .where(eq(schema.messages.sessionId, args.sessionId))
        .orderBy(asc(schema.messages.id))
        .limit(1000);
      return {
        messages: rows.map((r) => ({
          id: r.id,
          sessionId: r.sessionId,
          role: r.role,
          content: r.content,
          meta: r.meta,
          createdAt: r.createdAt.toISOString(),
        })),
      };
    },
  }),

  appendMessage: defineAction({
    description: "Appends one message (user, assistant or terminal note) to a session.",
    request: z.object({
      sessionId: z.number().int().positive(),
      role: z.enum(["user", "assistant", "note"]),
      content: z.string().max(200_000),
      meta: z.string().max(220_000).nullable().default(null),
    }),
    response: z.object({ message: messageShape }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const [row] = await db
        .insert(schema.messages)
        .values({
          sessionId: args.sessionId,
          role: args.role,
          content: args.content,
          meta: args.meta,
        })
        .returning();
      if (!row) throw new Error("Não consegui salvar a mensagem.");
      await db
        .update(schema.sessions)
        .set({ updatedAt: new Date() })
        .where(eq(schema.sessions.id, args.sessionId));
      ctx.invalidateQueries();
      return {
        message: {
          id: row.id,
          sessionId: row.sessionId,
          role: row.role,
          content: row.content,
          meta: row.meta,
          createdAt: row.createdAt.toISOString(),
        },
      };
    },
  }),

  clearMessages: defineAction({
    description: "Removes every message from a session, keeping the session itself.",
    request: z.object({ sessionId: z.number().int().positive() }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      await db.delete(schema.messages).where(eq(schema.messages.sessionId, args.sessionId));
      await db
        .update(schema.sessions)
        .set({ updatedAt: new Date() })
        .where(eq(schema.sessions.id, args.sessionId));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  getSettings: defineAction({
    description: "Returns the saved non-secret Kaname Code settings as JSON, or null.",
    request: z.object({}),
    response: z.object({ value: z.string().nullable() }),
    async handler(ctx) {
      const db = ctx.db<typeof schema>();
      const [row] = await db
        .select()
        .from(schema.settings)
        .where(eq(schema.settings.key, "main"))
        .limit(1);
      return { value: row?.value ?? null };
    },
  }),

  listExtensions: defineAction({
    description:
      "Lists installed Kaname Code extensions (plugins @, skills &, MCP connectors #) as light metadata only — id, slug, name, weight in chars/files/tools — without loading every package content; fetch one package on demand with getExtension.",
    request: z.object({
      limit: z.number().int().min(1).max(500).default(200),
      offset: z.number().int().min(0).default(0),
      kind: z.enum(["plugin", "skill", "connector"]).optional(),
    }),
    response: z.object({
      extensions: z.array(extensionShape),
      total: z.number(),
      hasMore: z.boolean(),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      // metadados calculados no SQLite: a listagem não carrega os
      // ~14,5 MB de conteúdo de todas as skills instaladas
      const rows = await db
        .select({
          id: schema.extensions.id,
          kind: schema.extensions.kind,
          slug: schema.extensions.slug,
          name: schema.extensions.name,
          description: schema.extensions.description,
          source: schema.extensions.source,
          contentChars: sql<number>`length(${schema.extensions.content})`,
          instructionsChars: sql<number>`coalesce(length(json_extract(${schema.extensions.content}, '$.instructions')), 0)`,
          fileCount: sql<number>`coalesce(json_array_length(json_extract(${schema.extensions.content}, '$.files')), 0)`,
          toolCount: sql<number>`coalesce(json_array_length(json_extract(${schema.extensions.content}, '$.tools')), 0)`,
          enabled: schema.extensions.enabled,
          pinned: schema.extensions.pinned,
          createdAt: schema.extensions.createdAt,
          updatedAt: schema.extensions.updatedAt,
        })
        .from(schema.extensions)
        .where(args.kind ? eq(schema.extensions.kind, args.kind) : undefined)
        .orderBy(asc(schema.extensions.kind), asc(schema.extensions.name))
        .limit(args.limit)
        .offset(args.offset);
      const [totalRow] = await db
        .select({ total: count() })
        .from(schema.extensions)
        .where(args.kind ? eq(schema.extensions.kind, args.kind) : undefined);
      const total = totalRow?.total ?? rows.length;
      return {
        extensions: rows.map((r) => ({
          id: r.id,
          kind: r.kind,
          slug: r.slug,
          name: r.name,
          description: r.description,
          source: r.source,
          content: "",
          contentLoaded: false,
          contentChars: r.contentChars ?? 0,
          instructionsChars: r.instructionsChars ?? 0,
          fileCount: r.fileCount ?? 0,
          toolCount: r.toolCount ?? 0,
          enabled: r.enabled,
          pinned: r.pinned,
          createdAt: r.createdAt.toISOString(),
          updatedAt: r.updatedAt.toISOString(),
        })),
        total,
        hasMore: args.offset + rows.length < total,
      };
    },
  }),

  getExtension: defineAction({
    description:
      "Returns one installed extension with its full package content, loaded on demand when it is mentioned, pinned, edited or tested.",
    request: z.object({ id: z.number().int().positive() }),
    response: z.object({ extension: extensionShape.nullable() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const [row] = await db
        .select()
        .from(schema.extensions)
        .where(eq(schema.extensions.id, args.id))
        .limit(1);
      return { extension: row ? toExtension(row) : null };
    },
  }),

  saveExtension: defineAction({
    description:
      "Installs or updates a plugin (@), skill (&) or MCP connector (#); reinstalling the same slug updates it.",
    request: z.object({
      id: z.number().int().positive().nullable().default(null),
      kind: z.enum(["plugin", "skill", "connector"]),
      slug: z
        .string()
        .trim()
        .min(1)
        .max(64)
        .regex(/^[a-z0-9][a-z0-9-]*$/, "slug só pode ter letras minúsculas, números e hífen"),
      name: z.string().trim().min(1).max(120),
      description: z.string().max(1_000).default(""),
      source: z.string().max(500).default(""),
      // JSON por tipo; tokens de connector nunca entram aqui.
      // Teto folgado de propósito: plugin MUITO PESADO (marketplace com
      // centenas de arquivos, vários MB) instala inteiro.
      content: z.string().max(12_000_000).default("{}"),
      enabled: z.boolean().default(true),
      pinned: z.boolean().default(false),
    }),
    response: z.object({ extension: extensionShape }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const now = new Date();
      const values = {
        kind: args.kind,
        slug: args.slug,
        name: args.name,
        description: args.description,
        source: args.source,
        content: args.content,
        enabled: args.enabled,
        pinned: args.pinned,
        updatedAt: now,
      };
      let row: typeof schema.extensions.$inferSelect | undefined;
      if (args.id) {
        [row] = await db
          .update(schema.extensions)
          .set(values)
          .where(eq(schema.extensions.id, args.id))
          .returning();
      }
      if (!row) {
        [row] = await db
          .insert(schema.extensions)
          .values({...values, createdAt: now })
          .onConflictDoUpdate({
            target: [schema.extensions.kind, schema.extensions.slug],
            set: values,
          })
          .returning();
      }
      if (!row) throw new Error("Não consegui salvar a extensão.");
      ctx.invalidateQueries();
      return { extension: toExtension(row) };
    },
  }),

  patchExtension: defineAction({
    description:
      "Turns an installed plugin/skill/connector on/off or pins/unpins it, without resending its (possibly very heavy) content.",
    request: z.object({
      id: z.number().int().positive(),
      enabled: z.boolean().optional(),
      pinned: z.boolean().optional(),
    }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const patch: Partial<typeof schema.extensions.$inferInsert> = {
        updatedAt: new Date(),
      };
      if (args.enabled !== undefined) patch.enabled = args.enabled;
      if (args.pinned !== undefined) patch.pinned = args.pinned;
      await db
        .update(schema.extensions)
        .set(patch)
        .where(eq(schema.extensions.id, args.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  deleteExtension: defineAction({
    description: "Uninstalls a plugin, skill or MCP connector by id.",
    request: z.object({ id: z.number().int().positive() }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      await db.delete(schema.extensions).where(eq(schema.extensions.id, args.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  getContext: defineAction({
    description: "Returns the saved context.md (task diary) of one session, or empty.",
    request: z.object({ sessionId: z.number().int().positive() }),
    response: z.object({ content: z.string(), updatedAt: z.string().nullable() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const [row] = await db
        .select()
        .from(schema.sessionContexts)
        .where(eq(schema.sessionContexts.sessionId, args.sessionId))
        .limit(1);
      return {
        content: row?.content ?? "",
        updatedAt: row ? row.updatedAt.toISOString() : null,
      };
    },
  }),

  saveContext: defineAction({
    description: "Saves (replaces) the context.md task diary of one session.",
    request: z.object({
      sessionId: z.number().int().positive(),
      content: z.string().max(120_000),
    }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      await db
        .insert(schema.sessionContexts)
        .values({ sessionId: args.sessionId, content: args.content, updatedAt: new Date() })
        .onConflictDoUpdate({
          target: schema.sessionContexts.sessionId,
          set: { content: args.content, updatedAt: new Date() },
        });
      return { ok: true };
    },
  }),

  // ---- Login do GitHub por código (OAuth device flow) ----
  // O navegador NÃO consegue falar com github.com/login/* (sem CORS),
  // então só a troca do código passa por aqui. O token que volta vai
  // direto para o aparelho do usuário (localStorage) e NUNCA é gravado
  // no banco nem em log. Escopo fixo no servidor: repo + workflow + read:user (workflow é o que permite criar o .github/workflows/build-apk.yml que compila o APK no GitHub Actions; login antigo sem esse escopo precisa entrar de novo).
  githubDeviceStart: defineAction({
    description:
      "Starts GitHub device-flow login: returns the user code to type at github.com/login/device.",
    request: z.object({
      clientId: z
        .string()
        .trim()
        .min(8)
        .max(64)
        .regex(/^[A-Za-z0-9._-]+$/, "Client ID inválido"),
    }),
    response: z.object({
      ok: z.boolean(),
      deviceCode: z.string().nullable(),
      userCode: z.string().nullable(),
      verificationUri: z.string().nullable(),
      verificationUriComplete: z.string().nullable(),
      expiresIn: z.number(),
      interval: z.number(),
      error: z.string().nullable(),
      message: z.string().nullable(),
    }),
    async handler(_ctx, args) {
      const fail = (error: string, message: string) => ({
        ok: false,
        deviceCode: null,
        userCode: null,
        verificationUri: null,
        verificationUriComplete: null,
        expiresIn: 0,
        interval: 5,
        error,
        message,
      });
      let data: Record<string, unknown>;
      try {
        const res = await fetch("https://github.com/login/device/code", {
          method: "POST",
          headers: {
            Accept: "application/json",
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            client_id: args.clientId,
            scope: "repo workflow read:user",
          }),
        });
        data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      } catch {
        return fail("network", "Não consegui falar com o GitHub. Confere a internet e tenta de novo.");
      }
      if (typeof data.device_code !== "string" || typeof data.user_code !== "string") {
        const err = typeof data.error === "string" ? data.error : "unknown";
        const message =
          err === "device_flow_disabled"
            ? "Esse OAuth App não tem o Device Flow ligado. Nas configurações do app no GitHub, marca “Enable Device Flow” e tenta de novo."
            : err === "incorrect_client_credentials" ||
                err.toLowerCase().includes("not found") ||
                err === "not_found"
              ? "Client ID não reconhecido pelo GitHub. Confere o Client ID do OAuth App."
              : `GitHub recusou o login (${err}). Tenta de novo em instantes.`;
        return fail(err, message);
      }
      return {
        ok: true,
        deviceCode: data.device_code,
        userCode: data.user_code,
        verificationUri:
          typeof data.verification_uri === "string"
            ? data.verification_uri
            : "https://github.com/login/device",
        verificationUriComplete:
          typeof data.verification_uri_complete === "string"
            ? data.verification_uri_complete
            : null,
        expiresIn: typeof data.expires_in === "number" ? data.expires_in : 900,
        interval: typeof data.interval === "number" ? data.interval : 5,
        error: null,
        message: null,
      };
    },
  }),

  githubDevicePoll: defineAction({
    description:
      "Polls GitHub device-flow login once; on success returns the access token to store only on the device.",
    request: z.object({
      clientId: z
        .string()
        .trim()
        .min(8)
        .max(64)
        .regex(/^[A-Za-z0-9._-]+$/, "Client ID inválido"),
      deviceCode: z.string().trim().min(8).max(200),
    }),
    response: z.object({
      status: z.enum(["pending", "slow_down", "expired", "denied", "ok", "error"]),
      accessToken: z.string().nullable(),
      refreshToken: z.string().nullable(),
      expiresIn: z.number().nullable(),
      scope: z.string().nullable(),
      message: z.string().nullable(),
    }),
    async handler(_ctx, args) {
      const out = (
        status: "pending" | "slow_down" | "expired" | "denied" | "ok" | "error",
        message: string | null = null,
      ) => ({
        status,
        accessToken: null,
        refreshToken: null,
        expiresIn: null,
        scope: null,
        message,
      });
      let data: Record<string, unknown>;
      try {
        const res = await fetch("https://github.com/login/oauth/access_token", {
          method: "POST",
          headers: {
            Accept: "application/json",
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            client_id: args.clientId,
            device_code: args.deviceCode,
            grant_type: "urn:ietf:params:oauth:grant-type:device_code",
          }),
        });
        data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      } catch {
        return out("error", "Sem conexão com o GitHub agora — continuo tentando…");
      }
      if (typeof data.access_token === "string") {
        return {
          status: "ok" as const,
          accessToken: data.access_token,
          refreshToken:
            typeof data.refresh_token === "string" ? data.refresh_token : null,
          expiresIn: typeof data.expires_in === "number" ? data.expires_in : null,
          scope: typeof data.scope === "string" ? data.scope : null,
          message: null,
        };
      }
      switch (data.error) {
        case "authorization_pending":
          return out("pending");
        case "slow_down":
          return out("slow_down");
        case "expired_token":
          return out("expired", "O código venceu (vale 15 min). Gera um novo e digita rapidinho.");
        case "access_denied":
          return out("denied", "Você recusou o acesso lá no GitHub. Se foi sem querer, gera outro código.");
        default:
          return out(
            "error",
            `GitHub respondeu ${typeof data.error === "string" ? data.error : "algo estranho"} — continuo tentando…`,
          );
      }
    },
  }),

  githubRefreshToken: defineAction({
    description:
      "Refreshes an expiring GitHub OAuth token; the new token is stored only on the device.",
    request: z.object({
      clientId: z
        .string()
        .trim()
        .min(8)
        .max(64)
        .regex(/^[A-Za-z0-9._-]+$/, "Client ID inválido"),
      refreshToken: z.string().trim().min(8).max(300),
    }),
    response: z.object({
      ok: z.boolean(),
      accessToken: z.string().nullable(),
      refreshToken: z.string().nullable(),
      expiresIn: z.number().nullable(),
      message: z.string().nullable(),
    }),
    async handler(_ctx, args) {
      try {
        const res = await fetch("https://github.com/login/oauth/access_token", {
          method: "POST",
          headers: {
            Accept: "application/json",
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            client_id: args.clientId,
            grant_type: "refresh_token",
            refresh_token: args.refreshToken,
          }),
        });
        const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
        if (typeof data.access_token === "string") {
          return {
            ok: true,
            accessToken: data.access_token,
            refreshToken:
              typeof data.refresh_token === "string" ? data.refresh_token : null,
            expiresIn: typeof data.expires_in === "number" ? data.expires_in : null,
            message: null,
          };
        }
        return {
          ok: false,
          accessToken: null,
          refreshToken: null,
          expiresIn: null,
          message: "A sessão do GitHub venceu — entra de novo pelo código.",
        };
      } catch {
        return {
          ok: false,
          accessToken: null,
          refreshToken: null,
          expiresIn: null,
          message: "Não consegui renovar a sessão do GitHub agora.",
        };
      }
    },
  }),

  // ---- Modelo extra: a própria Kaname ----
  // O usuário pode escolher a Kaname na seção "extras" dos modelos,
  // como principal ou como reserva do fallback — só entra na cadeia
  // se ele escolher, e só vira reserva se ele escolher a reserva.
  // O turno dela roda aqui, via
  // inferência do próprio app: sem chave do OpenRouter e sem gastar
  // créditos dele. As ferramentas (GitHub, plugins, connectors)
  // continuam executando no aparelho do usuário — aqui ela só decide
  // o texto e quais ferramentas chamar, pelo protocolo abaixo.
  kanameChat: defineAction({
    description:
      "Runs one turn of the extra Kaname model (the assistant herself, no OpenRouter key): returns reply text and any tool calls for the client to execute.",
    request: z.object({
      system: z.string().max(400_000),
      transcript: z.string().min(1).max(300_000),
      toolsText: z.string().max(200_000).default(""),
      images: z
        .array(
          z.object({
            dataBase64: z.string().min(1).max(2_500_000),
            mimeType: z.enum(["image/jpeg", "image/png"]),
          }),
        )
        .max(8)
        .default([]),
    }),
    response: z.object({
      ok: z.boolean(),
      text: z.string(),
      toolCalls: z.array(
        z.object({ name: z.string(), argumentsJson: z.string() }),
      ),
      message: z.string().nullable(),
    }),
    async handler(ctx, args) {
      const system = `${args.system}

---

## Você é a Kaname, o modelo extra deste app

Além do prompt acima, saiba: você é a própria Kaname, a assistente pessoal do Andrew, respondendo como modelo extra dentro do Kaname Code. Você NÃO é um modelo do OpenRouter e não usa a chave dele — se perguntarem qual modelo você é, diga que é a Kaname (o modelo extra do app). A conversa abaixo é a transcrição do terminal (usuário, respostas anteriores e resultados de ferramentas); responda ao último pedido do usuário, continuando a tarefa de onde ela parou, sem repetir o que já foi entregue. Nunca use emojis nas respostas e comece cada frase com letra maiúscula.

## Protocolo de ferramentas deste turno

${
  args.toolsText.trim()
    ? `Você tem ferramentas REAIS disponíveis, listadas no pedido. Para usar uma, devolva-a em toolCalls com o nome exato e argumentsJson sendo um JSON válido (string) com os argumentos conforme os parâmetros descritos. Pode chamar mais de uma no mesmo turno quando forem independentes. Enquanto chama ferramentas, o texto pode ser um plano curto do que você vai fazer (ele aparece para o usuário) ou vazio — nunca afirme que algo foi feito antes do resultado da ferramenta voltar na transcrição. Depois dos resultados, continue: chame mais ferramentas se precisar ou feche com a resposta final e toolCalls vazio. Nunca invente nome de ferramenta: só as listadas existem. Se nenhuma ferramenta for necessária, responda direto com toolCalls vazio.`
    : "Neste turno não há ferramentas disponíveis: responda direto, com toolCalls vazio. Se o pedido exigir mexer num repositório, explique que é preciso escolher o repo em + → escolher repo."
}

Imagens anexadas pelo usuário vão junto neste turno, na ordem marcada na transcrição — você enxerga elas de verdade.`;
      const prompt = `${
        args.toolsText.trim()
          ? `Ferramentas disponíveis neste turno (nome, descrição e parâmetros em JSON):

${args.toolsText}

---

`
          : ""
      }Conversa no terminal até aqui:

${args.transcript}

---

Responda agora ao último pedido do usuário, seguindo o prompt de sistema e o protocolo de ferramentas.`;
      try {
        const result = await ctx.inference.complete(prompt, {
          system,
          images: args.images.map((img, i) => ({
            dataBase64: img.dataBase64,
            mimeType: img.mimeType,
            filename: `anexo-${i + 1}.${img.mimeType === "image/png" ? "png" : "jpg"}`,
            caption: `imagem anexada nº ${i + 1}`,
          })),
          timeout_secs: 300,
          schema: z.object({
            text: z
              .string()
              .describe(
                "Texto da resposta em Markdown (português), ou plano curto enquanto chama ferramentas; pode ser vazio se só chamar ferramentas",
              ),
            toolCalls: z
              .array(
                z.object({
                  name: z.string().describe("Nome exato da ferramenta listada"),
                  argumentsJson: z
                    .string()
                    .describe("Argumentos da ferramenta como JSON válido em string"),
                }),
              )
              .max(8)
              .describe("Ferramentas para executar agora; vazio na resposta final"),
          }),
        });
        return {
          ok: true,
          text: result.text,
          toolCalls: result.toolCalls,
          message: null,
        };
      } catch (err) {
        const detail = err instanceof Error ? err.message : "erro desconhecido";
        return {
          ok: false,
          text: "",
          toolCalls: [],
          message: `a Kaname não conseguiu responder agora (${detail.slice(0, 200)}) — tenta de novo ou troca de modelo em /modelos`,
        };
      }
    },
  }),

  // ---- Código-fonte (open source) ----
  // O app é open source: nas Configurações dá para exportar o código
  // completo desta versão em .zip. Os arquivos vão embutidos no
  // servidor (sourceCode.ts, imports de texto do Bun) e o zip é
  // montado no aparelho. Nenhum dado do usuário entra: só código.
  exportSourceCode: defineAction({
    description:
      "Returns literally the whole Kaname Code source code — every client/server file, UI, design, migrations and docs — for the open-source ZIP export in Settings.",
    request: z.object({}),
    response: z.object({
      files: z.array(z.object({ path: z.string(), content: z.string() })),
      totalBytes: z.number(),
    }),
    async handler() {
      return {
        files: SOURCE_FILES,
        totalBytes: SOURCE_FILES.reduce(
          (sum, f) => sum + new TextEncoder().encode(f.content).length,
          0,
        ),
      };
    },
  }),

  // ---- Internet real para os agentes ----
  // Buscar, ler página e chamar API passam pelo servidor do app
  // (web.ts), sem o bloqueio de CORS do navegador e sem limite de
  // consultas. Nenhuma chave do usuário entra aqui.
  webSearch: defineAction({
    description:
      "Searches the real internet (DuckDuckGo, Bing, Wikipedia) and returns titles, URLs and snippets for the agent to read and cite.",
    request: z.object({
      query: z.string().trim().min(1).max(500),
      maxResults: z.number().int().min(1).max(20).default(8),
    }),
    response: z.object({
      results: z.array(
        z.object({
          title: z.string(),
          url: z.string(),
          snippet: z.string(),
          source: z.string(),
        }),
      ),
      providers: z.array(z.string()),
      error: z.string().nullable(),
    }),
    async handler(_ctx, args) {
      return webSearch(args.query, args.maxResults);
    },
  }),

  webFetch: defineAction({
    description:
      "Fetches any public http(s) URL through the app server (no browser CORS): reads pages as clean text or calls APIs with method/headers/body.",
    request: z.object({
      url: z.string().trim().min(4).max(4_000),
      method: z
        .enum(["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD"])
        .default("GET"),
      headers: z.record(z.string().max(200), z.string().max(4_000)).default({}),
      body: z.string().max(200_000).default(""),
      maxChars: z.number().int().min(1_000).max(400_000).default(120_000),
      extract: z.boolean().default(true),
    }),
    response: z.object({
      ok: z.boolean(),
      status: z.number(),
      statusText: z.string(),
      finalUrl: z.string(),
      contentType: z.string(),
      text: z.string(),
      truncated: z.boolean(),
      error: z.string().nullable(),
    }),
    async handler(_ctx, args) {
      return webFetch(args.url, {
        method: args.method,
        headers: args.headers,
        body: args.body || undefined,
        maxChars: args.maxChars,
        extract: args.extract,
      });
    },
  }),

  // ---- Artefatos (sites/apps que abrem dentro do app) ----
  listArtifacts: defineAction({
    description:
      "Lists saved artifacts (sites, apps and documents created in the app), most recently updated first.",
    request: z.object({
      sessionId: z.number().int().positive().nullable().default(null),
    }),
    response: z.object({
      artifacts: z.array(
        z.object({
          id: z.number(),
          sessionId: z.number().nullable(),
          title: z.string(),
          kind: z.enum(["html", "react", "svg", "markdown", "codigo"]),
          language: z.string(),
          code: z.string(),
          createdAt: z.string(),
          updatedAt: z.string(),
        }),
      ),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const rows = args.sessionId
        ? await db
            .select()
            .from(schema.artifacts)
            .where(eq(schema.artifacts.sessionId, args.sessionId))
            .orderBy(desc(schema.artifacts.updatedAt))
            .limit(200)
        : await db
            .select()
            .from(schema.artifacts)
            .orderBy(desc(schema.artifacts.updatedAt))
            .limit(200);
      return {
        artifacts: rows.map((r) => ({
          id: r.id,
          sessionId: r.sessionId,
          title: r.title,
          kind: r.kind,
          language: r.language,
          code: r.code,
          createdAt: r.createdAt.toISOString(),
          updatedAt: r.updatedAt.toISOString(),
        })),
      };
    },
  }),

  saveArtifact: defineAction({
    description:
      "Creates or updates an artifact (HTML/React/SVG/Markdown/code) that opens inside the app.",
    request: z.object({
      id: z.number().int().positive().nullable().default(null),
      sessionId: z.number().int().positive().nullable().default(null),
      title: z.string().trim().min(1).max(160),
      kind: z.enum(["html", "react", "svg", "markdown", "codigo"]),
      language: z.string().trim().min(1).max(40).default("html"),
      code: z.string().max(2_000_000),
    }),
    response: z.object({
      artifact: z.object({
        id: z.number(),
        sessionId: z.number().nullable(),
        title: z.string(),
        kind: z.enum(["html", "react", "svg", "markdown", "codigo"]),
        language: z.string(),
        code: z.string(),
        createdAt: z.string(),
        updatedAt: z.string(),
      }),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const now = new Date();
      let row: typeof schema.artifacts.$inferSelect | undefined;
      if (args.id) {
        [row] = await db
          .update(schema.artifacts)
          .set({
            title: args.title,
            kind: args.kind,
            language: args.language,
            code: args.code,
            updatedAt: now,
          })
          .where(eq(schema.artifacts.id, args.id))
          .returning();
      }
      if (!row) {
        [row] = await db
          .insert(schema.artifacts)
          .values({
            sessionId: args.sessionId,
            title: args.title,
            kind: args.kind,
            language: args.language,
            code: args.code,
            createdAt: now,
            updatedAt: now,
          })
          .returning();
      }
      if (!row) throw new Error("Não consegui salvar o artefato.");
      ctx.invalidateQueries();
      return {
        artifact: {
          id: row.id,
          sessionId: row.sessionId,
          title: row.title,
          kind: row.kind,
          language: row.language,
          code: row.code,
          createdAt: row.createdAt.toISOString(),
          updatedAt: row.updatedAt.toISOString(),
        },
      };
    },
  }),

  deleteArtifact: defineAction({
    description: "Deletes a saved artifact by id.",
    request: z.object({ id: z.number().int().positive() }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      await db.delete(schema.artifacts).where(eq(schema.artifacts.id, args.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  // ---- Ambiente interno (workspace da conversa) ----
  listWorkspaceFiles: defineAction({
    description:
      "Lists the internal workspace files of one chat session (the agent's own environment to create, test and build in).",
    request: z.object({ sessionId: z.number().int().positive() }),
    response: z.object({
      files: z.array(
        z.object({
          id: z.number(),
          path: z.string(),
          content: z.string(),
          updatedAt: z.string(),
        }),
      ),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.workspaceFiles)
        .where(eq(schema.workspaceFiles.sessionId, args.sessionId))
        .orderBy(asc(schema.workspaceFiles.path))
        .limit(500);
      return {
        files: rows.map((r) => ({
          id: r.id,
          path: r.path,
          content: r.content,
          updatedAt: r.updatedAt.toISOString(),
        })),
      };
    },
  }),

  saveWorkspaceFile: defineAction({
    description:
      "Creates or overwrites one file in the internal workspace of a chat session.",
    request: z.object({
      sessionId: z.number().int().positive(),
      path: z
        .string()
        .trim()
        .min(1)
        .max(300)
        .regex(/^[A-Za-z0-9._\-/]+$/, "caminho só pode ter letras, números, ponto, hífen, sublinhado e /"),
      content: z.string().max(1_000_000),
    }),
    response: z.object({
      file: z.object({
        id: z.number(),
        path: z.string(),
        content: z.string(),
        updatedAt: z.string(),
      }),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const path = args.path.replace(/^\/+/, "").replace(/\/{2,}/g, "/");
      if (!path || path.split("/").includes("..")) {
        throw new Error("Caminho de arquivo inválido no ambiente.");
      }
      const now = new Date();
      const [row] = await db
        .insert(schema.workspaceFiles)
        .values({
          sessionId: args.sessionId,
          path,
          content: args.content,
          createdAt: now,
          updatedAt: now,
        })
        .onConflictDoUpdate({
          target: [schema.workspaceFiles.sessionId, schema.workspaceFiles.path],
          set: { content: args.content, updatedAt: now },
        })
        .returning();
      if (!row) throw new Error("Não consegui salvar o arquivo do ambiente.");
      ctx.invalidateQueries();
      return {
        file: {
          id: row.id,
          path: row.path,
          content: row.content,
          updatedAt: row.updatedAt.toISOString(),
        },
      };
    },
  }),

  deleteWorkspaceFile: defineAction({
    description: "Deletes one file from the internal workspace of a chat session.",
    request: z.object({
      sessionId: z.number().int().positive(),
      path: z.string().trim().min(1).max(300),
    }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.workspaceFiles)
        .where(eq(schema.workspaceFiles.sessionId, args.sessionId));
      const target = rows.find((r) => r.path === args.path.replace(/^\/+/, ""));
      if (target) {
        await db
          .delete(schema.workspaceFiles)
          .where(eq(schema.workspaceFiles.id, target.id));
      }
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  listSourceCode: defineAction({
    description:
      "Lists every file included in the open-source ZIP export (paths and sizes), so nothing is hidden.",
    request: z.object({}),
    response: z.object({
      files: z.array(z.object({ path: z.string(), bytes: z.number() })),
      totalBytes: z.number(),
    }),
    async handler() {
      const files = SOURCE_FILES.map((f) => ({
        path: f.path,
        bytes: new TextEncoder().encode(f.content).length,
      }));
      return {
        files,
        totalBytes: files.reduce((sum, f) => sum + f.bytes, 0),
      };
    },
  }),

  // ---- Kaname Magically Mini 1: ambiente separado de treino ----
  // O modelo roda LOCAL no aparelho (GGUF quantizado, ~491 MB). Aqui
  // fica o ambiente dele: exemplos de treino (memória de exemplos na
  // inferência + dataset JSONL para fine-tune), leituras da web e
  // avaliações. Nenhuma ação daqui gera resposta no lugar dele.
  magicallyState: defineAction({
    description:
      "Returns the Kaname Magically Mini 1 training environment: examples, web readings, runs and counts.",
    request: z.object({}),
    response: z.object({
      examples: z.array(
        z.object({
          id: z.number(),
          kind: z.enum(["codigo", "dialogo", "coragem", "leitura", "correcao"]),
          prompt: z.string(),
          response: z.string(),
          source: z.string(),
          approved: z.boolean(),
          createdAt: z.string(),
          updatedAt: z.string(),
        }),
      ),
      readings: z.array(
        z.object({
          id: z.number(),
          topic: z.string(),
          title: z.string(),
          url: z.string(),
          excerpt: z.string(),
          source: z.string(),
          createdAt: z.string(),
        }),
      ),
      runs: z.array(
        z.object({
          id: z.number(),
          kind: z.enum(["avaliacao", "treino", "leitura", "agente"]),
          title: z.string(),
          summary: z.string(),
          detail: z.string(),
          score: z.number().nullable(),
          createdAt: z.string(),
        }),
      ),
    }),
    async handler(ctx) {
      const db = ctx.db<typeof schema>();
      const [examples, readings, runs] = await Promise.all([
        db
          .select()
          .from(schema.magicallyExamples)
          .orderBy(desc(schema.magicallyExamples.updatedAt))
          .limit(500),
        db
          .select()
          .from(schema.magicallyReadings)
          .orderBy(desc(schema.magicallyReadings.id))
          .limit(200),
        db
          .select()
          .from(schema.magicallyRuns)
          .orderBy(desc(schema.magicallyRuns.id))
          .limit(100),
      ]);
      return {
        examples: examples.map((r) => ({
          id: r.id,
          kind: r.kind,
          prompt: r.prompt,
          response: r.response,
          source: r.source,
          approved: r.approved,
          createdAt: r.createdAt.toISOString(),
          updatedAt: r.updatedAt.toISOString(),
        })),
        readings: readings.map((r) => ({
          id: r.id,
          topic: r.topic,
          title: r.title,
          url: r.url,
          excerpt: r.excerpt,
          source: r.source,
          createdAt: r.createdAt.toISOString(),
        })),
        runs: runs.map((r) => ({
          id: r.id,
          kind: r.kind,
          title: r.title,
          summary: r.summary,
          detail: r.detail,
          score: r.score,
          createdAt: r.createdAt.toISOString(),
        })),
      };
    },
  }),

  magicallySaveExample: defineAction({
    description:
      "Adds or updates one Kaname Magically Mini 1 training example (code, dialogue, courage, reading or correction).",
    request: z.object({
      id: z.number().int().positive().nullable().default(null),
      kind: z
        .enum(["codigo", "dialogo", "coragem", "leitura", "correcao"])
        .default("codigo"),
      prompt: z.string().trim().min(1).max(8_000),
      response: z.string().trim().min(1).max(16_000),
      source: z.string().trim().max(300).default(""),
      approved: z.boolean().default(true),
    }),
    response: z.object({ id: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const now = new Date();
      const values = {
        kind: args.kind,
        prompt: args.prompt,
        response: args.response,
        source: args.source,
        approved: args.approved,
        updatedAt: now,
      };
      let row: typeof schema.magicallyExamples.$inferSelect | undefined;
      if (args.id) {
        [row] = await db
          .update(schema.magicallyExamples)
          .set(values)
          .where(eq(schema.magicallyExamples.id, args.id))
          .returning();
      }
      if (!row) {
        [row] = await db
          .insert(schema.magicallyExamples)
          .values({ ...values, createdAt: now })
          .returning();
      }
      if (!row) throw new Error("Não consegui salvar o exemplo de treino.");
      ctx.invalidateQueries();
      return { id: row.id };
    },
  }),

  magicallyDeleteExample: defineAction({
    description: "Deletes one Kaname Magically Mini 1 training example by id.",
    request: z.object({ id: z.number().int().positive() }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      await db
        .delete(schema.magicallyExamples)
        .where(eq(schema.magicallyExamples.id, args.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  magicallySaveRun: defineAction({
    description:
      "Records a Kaname Magically Mini 1 evaluation, training session or agent-training run with its real outputs.",
    request: z.object({
      kind: z.enum(["avaliacao", "treino", "leitura", "agente"]).default("avaliacao"),
      title: z.string().trim().max(200).default(""),
      summary: z.string().trim().max(2_000).default(""),
      detail: z.string().max(60_000).default(""),
      score: z.number().int().min(0).max(100).nullable().default(null),
    }),
    response: z.object({ id: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const [row] = await db
        .insert(schema.magicallyRuns)
        .values({
          kind: args.kind,
          title: args.title,
          summary: args.summary,
          detail: args.detail,
          score: args.score,
        })
        .returning();
      if (!row) throw new Error("Não consegui registrar a sessão.");
      ctx.invalidateQueries();
      return { id: row.id };
    },
  }),

  magicallySeed: defineAction({
    description:
      "Seeds the initial Kaname Magically Mini 1 curriculum (code, dialogue and courage examples) once; editable and deletable afterwards.",
    request: z.object({}),
    response: z.object({ seeded: z.number(), total: z.number() }),
    async handler(ctx) {
      const db = ctx.db<typeof schema>();
      const existing = await db
        .select({ id: schema.magicallyExamples.id })
        .from(schema.magicallyExamples)
        .limit(1);
      if (existing.length > 0) {
        const all = await db
          .select({ id: schema.magicallyExamples.id })
          .from(schema.magicallyExamples);
        return { seeded: 0, total: all.length };
      }
      const now = new Date();
      const curriculum: {
        kind: "codigo" | "dialogo" | "coragem";
        prompt: string;
        response: string;
      }[] = [
        {
          kind: "dialogo",
          prompt: "Oi, quem é você?",
          response:
            "Oi! Eu sou o Kaname Magically Mini 1, o modelo local do Kaname Code. Eu rodo direto no seu aparelho, sem chave de API, e estou aprendendo a programar e conversar cada vez melhor com o meu ambiente de treino. O que a gente vai construir hoje?",
        },
        {
          kind: "dialogo",
          prompt: "Você é o Claude ou o ChatGPT?",
          response:
            "Não. Eu sou o Kaname Magically Mini 1, um modelo pequeno e próprio do Kaname Code, rodando local no seu aparelho. Não sou o Claude, o ChatGPT nem a Kaname assistente — sou o modelo em treinamento da casa, e respondo sempre como eu mesmo.",
        },
        {
          kind: "coragem",
          prompt: "Estou com medo de mostrar meu código porque acho que está ruim.",
          response:
            "Todo código começa imperfeito — o importante é que ele existe e você pode melhorar um pedaço de cada vez. Mostra uma parte pequena primeiro, pede uma opinião específica e lembra: quem critica o código não está criticando você. Coragem não é não sentir medo, é avançar mesmo com ele. Eu te ajudo a revisar antes de mostrar, se quiser.",
        },
        {
          kind: "coragem",
          prompt: "Não sei fazer isso, sou ruim em programação.",
          response:
            "Você ainda não sabe fazer isso — é diferente de ser ruim. Programação é uma sequência de passos pequenos: entender o problema, tentar, errar, ajustar. Me conta qual é o primeiro passo que está travando e a gente resolve ele junto, um de cada vez.",
        },
        {
          kind: "coragem",
          prompt: "E se eu errar na frente de todo mundo?",
          response:
            "Errar em público dói, mas quase todo mundo está ocupado demais com os próprios erros para guardar o seu. E erro mostrado vira aprendizado rápido: alguém aponta, você corrige e segue mais forte. Quem nunca erra em público geralmente nunca tentou nada novo em público.",
        },
        {
          kind: "dialogo",
          prompt: "Me explica o que é uma variável como se eu tivesse 10 anos.",
          response:
            "Imagina uma caixinha com uma etiqueta. A etiqueta é o nome da variável e dentro da caixa você guarda um valor, tipo um número ou um nome. Quando você escreve `let pontos = 10`, você criou a caixinha chamada pontos com o número 10 dentro. Depois pode trocar o conteúdo: `pontos = 20`. A caixa continua a mesma, só muda o que tem dentro.",
        },
        {
          kind: "codigo",
          prompt: "Cria uma função em JavaScript que soma dois números e testa ela.",
          response:
            "Claro! Função simples e testável:\n\n```js\nfunction somar(a, b) {\n  return a + b;\n}\n\nconsole.log(somar(2, 3)); // 5\nconsole.log(somar(-1, 1)); // 0\nconsole.log(somar(0.5, 0.5)); // 1\n```\n\nEla recebe dois números, devolve a soma com `return` e os três `console.log` confirmam casos normais e de borda.",
        },
        {
          kind: "codigo",
          prompt: "Meu código dá erro: Cannot read properties of undefined. O que significa?",
          response:
            "Significa que você tentou ler uma propriedade de algo que não existe. Exemplo: `usuario.nome` quando `usuario` é `undefined`. Para corrigir: 1) descobre de onde vem o valor (console.log antes da linha do erro); 2) protege com encadeamento opcional `usuario?.nome`; 3) ou garante um padrão `const nome = usuario?.nome ?? \"sem nome\"`. O erro quase sempre é dado que não chegou, não o lugar onde ele aparece.",
        },
        {
          kind: "codigo",
          prompt: "Como faço um loop que conta de 1 até 10 em JavaScript?",
          response:
            "Com `for`, que tem começo, condição e passo:\n\n```js\nfor (let i = 1; i <= 10; i++) {\n  console.log(i);\n}\n```\n\n`let i = 1` começa em 1, `i <= 10` continua enquanto for verdade e `i++` soma 1 a cada volta. Se quiser só os pares, troca o passo para `i += 2`.",
        },
        {
          kind: "codigo",
          prompt: "Cria um botão em HTML que conta cliques.",
          response:
            "HTML, CSS e JavaScript juntos, completo e funcionando:\n\n```html\n<!doctype html>\n<html lang=\"pt-BR\">\n<head><meta charset=\"utf-8\"><title>Contador</title></head>\n<body>\n  <button id=\"botao\">Cliques: 0</button>\n  <script>\n    let cliques = 0;\n    const botao = document.getElementById(\"botao\");\n    botao.addEventListener(\"click\", () => {\n      cliques += 1;\n      botao.textContent = `Cliques: ${cliques}`;\n    });\n  </script>\n</body>\n</html>\n```\n\nCada clique soma 1 na variável e atualiza o texto do botão na hora.",
        },
        {
          kind: "codigo",
          prompt: "Qual a diferença entre let, const e var?",
          response:
            "`const` é para valor que não muda depois de criado (use por padrão). `let` é para valor que muda, como um contador. `var` é o jeito antigo: vaza do bloco onde foi criado e causa bugs difíceis — evita. Regra prática: começa com `const`; se precisar mudar, troca para `let`.",
        },
        {
          kind: "codigo",
          prompt: "Escreve uma função em Python que verifica se um número é par.",
          response:
            "Em Python, o resto da divisão por 2 decide:\n\n```python\ndef eh_par(numero):\n    return numero % 2 == 0\n\nprint(eh_par(4))  # True\nprint(eh_par(7))  # False\n```\n\nO operador `%` devolve o resto: se o resto é 0, o número é par.",
        },
        {
          kind: "codigo",
          prompt: "Como centralizo uma div com CSS?",
          response:
            "O jeito moderno é flexbox no elemento pai:\n\n```css\n.pai {\n  display: flex;\n  justify-content: center; /* horizontal */\n  align-items: center;     /* vertical */\n  min-height: 100vh;\n}\n```\n\n`justify-content` alinha no eixo principal e `align-items` no cruzado. Com os dois em `center`, a div filha fica no meio da tela.",
        },
        {
          kind: "codigo",
          prompt: "O que é uma API? Explica simples.",
          response:
            "API é um garçom entre dois programas. Você (cliente) faz um pedido no formato combinado — por exemplo, `GET /clima?cidade=SaoPaulo` — e o servidor responde com os dados, geralmente em JSON: `{\"temperatura\": 24}`. Você não precisa saber como a cozinha funciona, só como pedir e como a resposta vem.",
        },
        {
          kind: "dialogo",
          prompt: "Estou cansado hoje, não quero programar.",
          response:
            "Tudo bem, descanso também faz parte do processo — cérebro cansado escreve bug. Se quiser, a gente só conversa, revisa algo leve ou planeja o próximo passo sem codar. E se preferir parar por hoje, eu guardo o ponto onde a gente estava para amanhã.",
        },
        {
          kind: "coragem",
          prompt: "Quero publicar meu primeiro app, mas tenho vergonha.",
          response:
            "Publicar a primeira versão é o passo que separa quem sonha de quem constrói. Ela não precisa ser perfeita: precisa existir. Publica para poucas pessoas primeiro, coleta o que elas dizem, melhora e publica de novo. Vergonha diminui com repetição — a segunda publicação é muito mais fácil que a primeira.",
        },
        {
          kind: "codigo",
          prompt: "Cria um script em Luau para o Roblox que dá pontos quando o jogador toca numa parte.",
          response:
            "Script no ServerScriptService, com a parte em Workspace chamada Moeda:\n\n```lua\nlocal moeda = workspace:WaitForChild(\"Moeda\")\nlocal debounce = false\n\nmoeda.Touched:Connect(function(hit)\n    if debounce then return end\n    local personagem = hit.Parent\n    local jogador = game.Players:GetPlayerFromCharacter(personagem)\n    if not jogador then return end\n    debounce = true\n    local pontos = jogador:WaitForChild(\"leaderstats\"):WaitForChild(\"Pontos\")\n    pontos.Value += 10\n    moeda:Destroy()\nend)\n```\n\nO `debounce` evita contar várias vezes no mesmo toque e a validação no servidor impede o cliente de forjar pontos.",
        },
        {
          kind: "codigo",
          prompt: "Como guardo dados no celular com JavaScript?",
          response:
            "Para dados pequenos, `localStorage` resolve:\n\n```js\n// salvar\nlocalStorage.setItem(\"pontos\", JSON.stringify({ total: 42 }));\n\n// ler de volta\nconst dados = JSON.parse(localStorage.getItem(\"pontos\") ?? \"{}\");\nconsole.log(dados.total); // 42\n```\n\nEle guarda texto por site, sem prazo de validade. Para muito dado ou arquivo, o caminho é IndexedDB.",
        },
        {
          kind: "dialogo",
          prompt: "Você consegue aprender comigo?",
          response:
            "Consigo melhorar de dois jeitos reais: meu ambiente de treino guarda exemplos bons de código, diálogo e coragem, e eu uso os mais parecidos com a sua pergunta quando respondo; além disso, esses exemplos viram um dataset para treinar versões futuras minhas. Se eu responder algo errado, me corrige que a correção entra no meu treino.",
        },
        {
          kind: "coragem",
          prompt: "Todo mundo parece melhor do que eu nisso.",
          response:
            "Você está comparando os seus bastidores com o palco dos outros. Todo mundo que hoje parece bom já travou no básico um dia — só não postou essa parte. Compara você com você de um mês atrás: é essa a régua que mostra progresso de verdade.",
        },
      ];
      for (const item of curriculum) {
        await db.insert(schema.magicallyExamples).values({
          kind: item.kind,
          prompt: item.prompt,
          response: item.response,
          source: "currículo inicial do Magically Mini 1",
          approved: true,
          createdAt: now,
          updatedAt: now,
        });
      }
      ctx.invalidateQueries();
      return { seeded: curriculum.length, total: curriculum.length };
    },
  }),

  magicallyAutoRead: defineAction({
    description:
      "Kaname Magically Mini 1 continuous reading: searches the web for the next study topic, reads the best articles and stores them in his training environment.",
    request: z.object({
      topic: z.string().trim().max(200).default(""),
      maxArticles: z.number().int().min(1).max(5).default(3),
    }),
    response: z.object({
      topic: z.string(),
      added: z.number(),
      titles: z.array(z.string()),
      message: z.string().nullable(),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const topics = [
        "JavaScript moderno boas práticas programação",
        "TypeScript dicas código limpo",
        "Android Kotlin desenvolvimento de apps",
        "Roblox Luau scripting tutorial",
        "React hooks boas práticas",
        "inteligência artificial modelos pequenos no aparelho",
        "como criar coragem confiança comunicação",
        "Python programação iniciantes projetos",
        "design de interface mobile boas práticas",
        "Git GitHub fluxo de trabalho",
        "CSS layout moderno flexbox grid",
        "testes automatizados JavaScript",
      ];
      const countRows = await db
        .select({ id: schema.magicallyReadings.id })
        .from(schema.magicallyReadings);
      const topic =
        args.topic ||
        (topics[Math.floor(countRows.length / 3) % topics.length] ?? topics[0] ?? "");
      const search = await webSearch(topic, 8);
      const existing = new Set(
        (
          await db
            .select({ url: schema.magicallyReadings.url })
            .from(schema.magicallyReadings)
        ).map((r) => r.url),
      );
      const titles: string[] = [];
      for (const result of search.results) {
        if (titles.length >= args.maxArticles) break;
        if (!/^https?:\/\//i.test(result.url) || existing.has(result.url)) continue;
        const page = await webFetch(result.url, {
          method: "GET",
          headers: {},
          maxChars: 24_000,
          extract: true,
        });
        const excerpt = (page.text || result.snippet || "")
          .replace(/\s+/g, " ")
          .trim()
          .slice(0, 6_000);
        if (excerpt.length < 200) continue;
        await db
          .insert(schema.magicallyReadings)
          .values({
            topic,
            title: result.title.slice(0, 300),
            url: result.url.slice(0, 2_000),
            excerpt,
            source: result.source,
          })
          .onConflictDoNothing();
        titles.push(result.title);
      }
      if (titles.length > 0) {
        await db.insert(schema.magicallyRuns).values({
          kind: "leitura",
          title: `Leitura: ${topic}`,
          summary: `${titles.length} artigo(s) lidos e guardados no ambiente de treino.`,
          detail: titles.map((t) => `- ${t}`).join("\n"),
          score: null,
        });
      }
      ctx.invalidateQueries();
      return {
        topic,
        added: titles.length,
        titles,
        message:
          titles.length === 0
            ? (search.error ??
              "Nenhum artigo novo agora (os encontrados já estavam lidos ou vieram vazios).")
            : null,
      };
    },
  }),

  saveSettings: defineAction({
    description: "Saves the non-secret Kaname Code settings JSON (never API keys).",
    request: z.object({ value: z.string().max(100_000) }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      await db
        .insert(schema.settings)
        .values({ key: "main", value: args.value, updatedAt: new Date() })
        .onConflictDoUpdate({
          target: schema.settings.key,
          set: { value: args.value, updatedAt: new Date() },
        });
      return { ok: true };
    },
  }),
} satisfies ActionsModule;
