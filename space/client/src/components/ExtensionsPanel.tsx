// Painel de extensões do Kaname Code: Plugins (@), Skills (&) e
// Connectors MCP (#). Instalar de repositório do GitHub, criar na mão,
// configurar servidor MCP e testar a conexão de verdade.

import { useMemo, useState } from "react";
import {
  Activity,
  Cable,
  Check,
  Download,
Loader2,
  Pin,
  PinOff,
  PlugZap,
  Power,
RefreshCw,
  Search,
  ShieldCheck,
Trash2,
  Wrench,
} from "lucide-react";
import { actionFields } from "@hatch/space-sdk/fields" with { type: "macro" };
import type { Actions } from "../../../server/src/actions";
import { testConnector, type McpTransport } from "../lib/mcp";
import {
  isEmbeddedMcpApproved,
  setEmbeddedMcpApproved,
} from "../lib/extRuntime";

const FIELDS = actionFields<typeof Actions>();
import { BUILTIN_SLUGS } from "../lib/builtins";
import { ExtTile, KIND_ICON, KIND_SIGIL_ICON } from "./ExtTile";
import {
  analyzeExtension,
  capabilitiesSummary,
  ensureExtensionIndex,
  extensionChars,
  extensionContextTokens,
  formatExtSize,
  hasCapabilities,
  installFromSource,
  isHeavyExtension,
  KIND_LABEL,
  parseMcpConfigJson,
  reinstallSource,
  searchExtensionFiles,
  SIGIL,
  slugify,
  SUGGESTIONS,
  type ConnectorContent,
  type Extension,
  type ExtensionDraft,
  type ExtKind,
  type PluginContent,
  type SkillContent,
} from "../lib/extensions";
import {
  clearExtExecutions,
  loadExtExecutions,
  loadExtUsage,
} from "../lib/extLog";
import { fuzzyScore, initRustCore, rustCoreStatus } from "../lib/rustCore";

export interface ExtPanelContext {
  extensions: Extension[];
  saveExtension: (draft: ExtensionDraft) => Promise<Extension>;
  patchExtension: (
    id: number,
    patch: { enabled?: boolean; pinned?: boolean },
  ) => Promise<void>;
  /** Carrega o pacote inteiro sob demanda (listagem é só metadados). */
  loadExtensionContent: (ext: Extension) => Promise<Extension>;
  /** Reinstala da origem preservando menção/ajustes; devolve a mensagem. */
  reinstallExtension: (ext: Extension) => Promise<string>;
  deleteExtension: (id: number) => Promise<void>;
  ghToken: string;
  getConnectorToken: (slug: string) => string;
  setConnectorToken: (slug: string, token: string) => void;
  insertMention: (text: string) => void;
  note: (text: string, kind?: "info" | "warn" | "error" | "tool" | "success") => void;
  closePanel: () => void;
}

function authHeaders(
  authHeader: string,
  token: string,
): Record<string, string> {
  if (!token.trim()) return {};
  const value =
    authHeader.toLowerCase() === "authorization" && !/^bearer\s/i.test(token.trim())
      ? `Bearer ${token.trim()}`
      : token.trim();
  return { [authHeader || "Authorization"]: value };
}

const inputCls =
  "h-11 w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 text-[13px] text-[var(--text)] outline-none placeholder:text-[var(--faint)] focus:border-[var(--accent)]";
const textareaCls =
  "w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3 text-[13px] leading-relaxed text-[var(--text)] outline-none placeholder:text-[var(--faint)] focus:border-[var(--accent)]";
const primaryBtn =
  "flex items-center justify-center gap-2 rounded-xl bg-[var(--accent)] px-4 py-2.5 text-[13px] font-bold text-[var(--on-accent)] disabled:opacity-40";
const ghostBtn =
  "flex items-center justify-center gap-1.5 rounded-xl border border-[var(--border)] px-3 py-2 text-[12px] text-[var(--dim)] active:bg-[var(--surface-2)] disabled:opacity-40";

export function ExtensionsPanel({
  ctx,
  initialTab,
}: {
  ctx: ExtPanelContext;
  initialTab: ExtKind;
}) {
  const [tab, setTab] = useState<ExtKind>(initialTab);
  const counts = useMemo(() => {
    const c: Record<ExtKind, number> = { plugin: 0, skill: 0, connector: 0 };
    for (const e of ctx.extensions) c[e.kind] += 1;
    return c;
  }, [ctx.extensions]);

  const tabs: { kind: ExtKind; label: string }[] = [
    { kind: "plugin", label: "Plugins" },
    { kind: "skill", label: "Skills" },
    { kind: "connector", label: "Connectors" },
  ];

  return (
    <div>
      <div className="mb-3 grid grid-cols-3 gap-1.5" role="tablist" aria-label="Tipo de extensão">
        {tabs.map(({ kind, label }) => {
          const Icon = KIND_ICON[kind];
          const Sigil = KIND_SIGIL_ICON[kind];
          const active = tab === kind;
          return (
            <button
              key={kind}
              type="button"
              role="tab"
              aria-selected={active}
              aria-label={`${label}, usa ${SIGIL[kind]}nome, ${counts[kind]} instalados`}
              onClick={() => setTab(kind)}
              className={`flex flex-col items-center gap-0.5 rounded-xl border px-2 py-2.5 ${
                active
                  ? "border-[var(--accent)] bg-[rgb(var(--accent-rgb)/0.12)] text-[var(--accent-soft)]"
                  : "border-[var(--border)] bg-[var(--surface)] text-[var(--dim)]"
              }`}
            >
              <span className="flex items-center gap-1.5 text-[13px] font-bold">
                <Icon size={16} /> {label}
                <span className="rounded-full border border-current px-1.5 text-[10px] leading-tight opacity-80">
                  {counts[kind]}
                </span>
              </span>
              <span className="flex items-center gap-0.5 text-[11px] opacity-80">
                usa <Sigil size={12} /> nome
              </span>
            </button>
          );
        })}
      </div>

      {tab === "plugin" && (
        <p className="mb-3 text-[12.5px] leading-relaxed text-[var(--dim)]">
          Plugin é um pacote instalado de um repositório — e não é só instrução: vem o pacote
          inteiro (skills internas, comandos <span className="text-[var(--text)]">/nome</span>,
          agentes, <span className="text-[var(--text)]">scripts</span>, referências, templates e
          MCP embutido). Ao mencionar{" "}
          <span className="text-[var(--accent-soft)]">@nome-do-plugin faz isso pra mim</span>, o
          modelo ganha ferramentas de verdade: carregar a skill interna da etapa, executar script
          JavaScript do pacote numa caixa isolada com os arquivos do seu projeto, rodar código de
          análise, fazer o preflight do repo e chamar API. Script Python/shell e CLI de computador
          (asc, gplay, Xcode…) não rodam no navegador e ficam marcados no card como “precisa de
          computador”. Plugin muito pesado instala inteiro e lê sob demanda;{" "}
          <span className="text-[var(--text)]">reinstalar</span> atualiza da origem — e é assim
          que plugin antigo pega os scripts/comandos novos.
        </p>
      )}
      {tab === "skill" && (
        <p className="mb-3 text-[12.5px] leading-relaxed text-[var(--dim)]">
          Skill é um SKILL.md <span className="text-[var(--text)]">com a pasta inteira dela</span>{" "}
          (scripts/, references/, templates/): ao mencionar{" "}
          <span className="text-[var(--accent-soft)]">&amp;nome-da-skill faz isso pra mim</span> —
          ou digitar <span className="text-[var(--accent-soft)]">/nome-da-skill</span> — o modelo
          segue a skill e ganha as mesmas ferramentas de execução (script JavaScript na caixa
          isolada, código, preflight do repo, HTTP). Instala com{" "}
          <span className="text-[var(--accent-soft)]">instala dono/repo como skill</span> (cada
          SKILL.md do repo vira uma skill, com os arquivos vizinhos).
        </p>
      )}
      {tab === "connector" && (
        <p className="mb-3 text-[12.5px] leading-relaxed text-[var(--dim)]">
          Connector é um servidor <span className="text-[var(--text)]">MCP</span> remoto que você
          configura aqui (URL + transporte + token, se tiver). Para usar, menciona no prompt:{" "}
          <span className="text-[var(--accent-soft)]">#nome-do-connector busca isso pra mim</span> — o
          modelo chama as ferramentas do servidor de verdade. O token fica só neste aparelho.
        </p>
      )}

      <KindSection key={tab} ctx={ctx} kind={tab} />
      <ExecutionLog />
    </div>
  );
}

/** Últimas ferramentas de extensão que rodaram de verdade. */
function ExecutionLog() {
  const [entries, setEntries] = useState(() => loadExtExecutions());
  if (entries.length === 0) return null;
  return (
    <div className="mt-5">
      <div className="mb-2 flex items-center gap-2">
        <p className="flex flex-1 items-center gap-1.5 text-[12.5px] font-bold text-[var(--text)]">
          <Activity size={14} className="text-[var(--accent)]" />
          Ferramentas que rodaram
        </p>
        <button
          type="button"
          aria-label="Limpar registro de execução das extensões"
          onClick={() => {
            clearExtExecutions();
            setEntries([]);
          }}
          className="text-[11.5px] text-[var(--faint)] underline decoration-dotted"
        >
          Limpar
        </button>
      </div>
      <div className="space-y-1">
        {entries.slice(0, 12).map((entry, i) => (
          <p
            key={`${entry.at}-${i}`}
            className="flex items-center gap-2 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-[11.5px] text-[var(--dim)]"
          >
            <span
              aria-hidden
              className={`h-2 w-2 shrink-0 rounded-full ${
                entry.ok ? "bg-[var(--green)]" : "bg-[var(--red)]"
              }`}
            />
            <span className="min-w-0 flex-1 truncate">
              <span className="font-bold text-[var(--text)]">{entry.tool}</span>
              {entry.ext ? ` · ${entry.ext}` : ""}
            </span>
            <span className="shrink-0 text-[var(--faint)]">
              {entry.ms >= 1000
                ? `${(entry.ms / 1000).toFixed(1)}s`
                : `${entry.ms}ms`}{" "}
              ·{" "}
              {new Date(entry.at).toLocaleTimeString("pt-BR", {
                hour: "2-digit",
                minute: "2-digit",
              })}
            </span>
          </p>
        ))}
      </div>
    </div>
  );
}

function KindSection({ ctx, kind }: { ctx: ExtPanelContext; kind: ExtKind }) {
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<"nome" | "uso" | "tamanho">("nome");
  const usage = useMemo(() => loadExtUsage(), [ctx.extensions]);
  const list = useMemo(() => {
    const all = ctx.extensions.filter((e) => e.kind === kind);
    const q = query.trim();
    // busca fuzzy (núcleo Rust): "mbapp" acha mobile-app-skill
    const filtered = q
      ? all
          .map((ext) => ({
            ext,
            score: Math.max(
              fuzzyScore(q, ext.slug),
              fuzzyScore(q, ext.name),
              fuzzyScore(q, ext.description) - 20,
            ),
          }))
          .filter((entry) => entry.score >= 0)
          .sort((a, b) => b.score - a.score)
          .map((entry) => entry.ext)
      : all;
    if (q) return filtered;
    const sorted = [...filtered];
    if (sort === "uso") {
      sorted.sort(
        (a, b) =>
          (usage[`${SIGIL[b.kind]}${b.slug}`]?.uses ?? 0) -
          (usage[`${SIGIL[a.kind]}${a.slug}`]?.uses ?? 0),
      );
    } else if (sort === "tamanho") {
      sorted.sort((a, b) => extensionChars(b) - extensionChars(a));
    } else {
      sorted.sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
    }
    return sorted;
  }, [ctx.extensions, kind, query, sort, usage]);
  const totalOfKind = ctx.extensions.filter((e) => e.kind === kind).length;
  const suggestions = SUGGESTIONS.filter(
    (s) =>
      s.kind === kind &&
      !(s.draft && list.some((e) => e.slug === s.draft?.slug)) &&
      !(s.repo && list.some((e) => e.source === s.repo || e.source.startsWith(`${s.repo} ·`))),
  );
  const [busySuggestion, setBusySuggestion] = useState<string | null>(null);
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null);

  const installSuggestion = async (index: number) => {
    const suggestion = suggestions[index];
    if (!suggestion) return;
    setBusySuggestion(suggestion.title);
    setMessage(null);
    try {
      if (suggestion.repo) {
        const result = await installFromSource(kind, suggestion.repo, ctx.ghToken || null, (text) =>
          setMessage({ text, error: false }),
        );
        const saved: Extension[] = [];
        for (const draft of result.drafts) saved.push(await ctx.saveExtension(draft));
        const mentions = saved.map((e) => `${SIGIL[e.kind]}${e.slug}`).join(" ");
        setMessage({
          text: `instalado de ${suggestion.repo}: ${mentions}${result.warnings.length ? ` (${result.warnings.join("; ")})` : ""}`,
          error: false,
        });
        ctx.note(
          `⏺ Install(${suggestion.repo} como ${KIND_LABEL[kind]})\n⎿ ${saved.length} ${KIND_LABEL[kind]}(s): ${mentions}`,
          "tool",
        );
      } else if (suggestion.draft) {
        let draft = suggestion.draft;
        if (kind === "connector") {
          const c = draft.content as ConnectorContent;
          try {
            const conn = await testConnector(c.url, c.transport);
            draft = {
             ...draft,
              content: {
               ...c,
                serverName: conn.serverInfo.name,
                serverVersion: conn.serverInfo.version,
                instructions: conn.serverInfo.instructions,
                tools: conn.tools,
                lastTestedAt: new Date().toISOString(),
              },
            };
            setMessage({
              text: `connector #${draft.slug} conectado: ${conn.tools.length} ferramentas (${conn.tools.map((t) => t.name).join(", ")})`,
              error: false,
            });
          } catch (err) {
            setMessage({
              text: `connector #${draft.slug} salvo, mas o teste falhou agora: ${err instanceof Error ? err.message : "erro"}. Testa de novo no card dele.`,
              error: true,
            });
          }
        }
        const saved = await ctx.saveExtension(draft);
        if (kind !== "connector") {
          setMessage({ text: `instalado: ${SIGIL[kind]}${saved.slug} — menciona no prompt para usar`, error: false });
        }
        ctx.note(`⏺ Install(${SIGIL[kind]}${saved.slug})\n⎿ ${saved.name} pronto para usar`, "tool");
      }
    } catch (err) {
      setMessage({
        text: err instanceof Error ? err.message : "não consegui instalar a sugestão",
        error: true,
      });
    } finally {
      setBusySuggestion(null);
    }
  };

  return (
    <div className="space-y-4">
      {kind === "connector" ? (
        <ConnectorForm ctx={ctx} onMessage={setMessage} />
      ) : (
        <InstallFromRepo ctx={ctx} kind={kind} onMessage={setMessage} />
      )}

      {message && (
        <p
          className={`rounded-xl border p-3 text-[12.5px] leading-relaxed ${
            message.error
              ? "border-[rgba(255,122,122,0.4)] bg-[rgba(255,122,122,0.08)] text-[var(--red)]"
              : "border-[rgba(126,226,168,0.35)] bg-[rgba(126,226,168,0.06)] text-[var(--green)]"
          }`}
        >
          {message.text}
        </p>
      )}

      {suggestions.length > 0 && (
        <div>
          <p className="mb-2 text-[12.5px] font-bold text-[var(--text)]">Sugestões para instalar</p>
          <div className="space-y-1.5">
            {suggestions.map((s, i) => (
              <div
                key={s.title}
                className="flex items-center gap-2.5 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-2.5"
              >
                <span className="min-w-0 flex-1">
                  <span className="block text-[12.5px] font-bold text-[var(--text)]">{s.title}</span>
                  <span className="block text-[11.5px] leading-relaxed text-[var(--dim)]">{s.desc}</span>
                </span>
                <button
                  type="button"
                  disabled={busySuggestion !== null}
                  onClick={() => void installSuggestion(i)}
                  aria-label={`Instalar sugestão ${s.title}`}
                  className="flex shrink-0 items-center gap-1 rounded-xl border border-[var(--accent-deep)] px-2.5 py-2 text-[12px] font-bold text-[var(--accent-soft)] active:bg-[rgb(var(--accent-rgb)/0.1)] disabled:opacity-40"
                >
                  {busySuggestion === s.title ? (
                    <Loader2 size={13} className="animate-spin" />
                  ) : (
                    <Download size={13} />
                  )}
                  instalar
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      <div>
        <p className="mb-2 text-[12.5px] font-bold text-[var(--text)]">
          {kind === "plugin" ? "meus plugins" : kind === "skill" ? "minhas skills" : "meus connectors"}
          {totalOfKind > 0 && <span className="font-normal text-[var(--faint)]"> · {totalOfKind}</span>}
        </p>
        {totalOfKind > 3 && (
          <div className="mb-2 flex items-center gap-2">
            <span className="flex min-w-0 flex-1 items-center gap-2 rounded-full border border-[var(--border)] bg-[var(--surface)] px-3">
              <Search size={14} className="shrink-0 text-[var(--faint)]" />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Buscar extensão…"
                aria-label="Buscar extensão instalada"
                className="h-9 min-w-0 flex-1 bg-transparent text-[12.5px] text-[var(--text)] outline-none placeholder:text-[var(--faint)]"
              />
            </span>
            <span className="flex shrink-0 gap-1" role="group" aria-label="Ordenar extensões">
              {(
                [
                  ["nome", "Nome"],
                  ["uso", "Uso"],
                  ["tamanho", "Tamanho"],
                ] as const
              ).map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={sort === value}
                  aria-label={`Ordenar por ${label.toLowerCase()}`}
                  onClick={() => setSort(value)}
                  className={`rounded-full px-2.5 py-1.5 text-[11px] font-bold ${
                    sort === value
                      ? "bg-[var(--accent)] text-[var(--on-accent)]"
                      : "border border-[var(--border)] text-[var(--dim)]"
                  }`}
                >
                  {label}
                </button>
              ))}
            </span>
          </div>
        )}
        {list.length === 0 && query.trim() ? (
          <p className="rounded-xl border border-dashed border-[var(--border)] p-4 text-center text-[12.5px] text-[var(--dim)]">
            Nada encontrado para “{query.trim()}”.
          </p>
        ) : list.length === 0 ? (
          <p className="rounded-xl border border-dashed border-[var(--border)] p-4 text-center text-[12.5px] leading-relaxed text-[var(--dim)]">
            nenhum {KIND_LABEL[kind]} instalado ainda.
            <br />
            {kind === "connector"
              ? "Configura um servidor MCP acima ou instala uma sugestão — depois usa com #nome no prompt."
              : `Instala de um repositório acima, cria na mão ou pega uma sugestão — depois usa com ${SIGIL[kind]}nome no prompt.`}
          </p>
        ) : (
          <div className="space-y-1.5">
            {list.map((ext) => (
              <ExtensionCard key={ext.id} ctx={ctx} ext={ext} onMessage={setMessage} />
            ))}
          </div>
        )}
      </div>

      {kind !== "connector" && <ManualCreate ctx={ctx} kind={kind} onMessage={setMessage} />}
    </div>
  );
}

function InstallFromRepo({
  ctx,
  kind,
  onMessage,
}: {
  ctx: ExtPanelContext;
  kind: ExtKind;
  onMessage: (m: { text: string; error: boolean } | null) => void;
}) {
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<string | null>(null);

  const install = async () => {
    if (!input.trim() || busy) return;
    setBusy(true);
    setProgress(null);
    onMessage(null);
    try {
      const result = await installFromSource(kind, input.trim(), ctx.ghToken || null, setProgress);
      const saved: Extension[] = [];
      for (const draft of result.drafts) saved.push(await ctx.saveExtension(draft));
      const mentions = saved.map((e) => `${SIGIL[e.kind]}${e.slug}`).join(" ");
      onMessage({
        text: `instalado: ${mentions} — menciona no prompt para usar.${result.warnings.length ? ` Avisos: ${result.warnings.join("; ")}` : ""}`,
        error: false,
      });
      ctx.note(
        `⏺ Install(${input.trim()} como ${KIND_LABEL[kind]})\n⎿ ${saved.length} ${KIND_LABEL[kind]}(s) instalado(s): ${mentions}`,
        "tool",
      );
      setInput("");
    } catch (err) {
      onMessage({
        text: err instanceof Error ? err.message : "não consegui instalar",
        error: true,
      });
    } finally {
      setBusy(false);
      setProgress(null);
    }
  };

  return (
    <div className="rounded-xl border border-[var(--accent-deep)] bg-[rgb(var(--accent-rgb)/0.05)] p-3">
      <p className="mb-2 flex items-center gap-1.5 text-[13px] font-bold text-[var(--text)]">
        <Download size={15} className="text-[var(--accent)]" />
        instalar {KIND_LABEL[kind]} de um repositório
      </p>
      <div className="flex gap-2">
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") void install();
          }}
          placeholder={
            kind === "skill"
              ? "dono/repo com SKILL.md (ex.: anthropics/skills)"
              : "dono/repo ou URL do GitHub"
          }
          aria-label={`Repositório para instalar como ${KIND_LABEL[kind]}`}
          autoCapitalize="off"
          autoCorrect="off"
          className={`${inputCls} min-w-0 flex-1`}
        />
        <button
          type="button"
          disabled={busy || !input.trim()}
          onClick={() => void install()}
          className={`${primaryBtn} shrink-0`}
        >
          {busy ? <Loader2 size={15} className="animate-spin" /> : null}
          {busy ? "instalando…" : "instalar"}
        </button>
      </div>
      {busy && progress && (
        <p className="mt-2 flex items-center gap-1.5 text-[12px] text-[var(--accent-soft)]">
          <Loader2 size={13} className="animate-spin" /> {progress}
        </p>
      )}
      <p className="mt-2 text-[11.5px] leading-relaxed text-[var(--faint)]">
        {kind === "plugin"
          ? "Lê o manifesto, o README e TODOS os arquivos de skills/, commands/, agents/ e referências do repo — inclusive marketplace pesado (plugins/nome/…). Pode demorar um pouco se for gigante; repo público não precisa de token."
          : "Procura arquivos SKILL.md no repo (raiz, skills/nome/ ou aninhado em marketplace); cada um vira uma &skill. Sem SKILL.md, usa o README. Repo público não precisa de token."}
      </p>
    </div>
  );
}

function ManualCreate({
  ctx,
  kind,
  onMessage,
}: {
  ctx: ExtPanelContext;
  kind: ExtKind;
  onMessage: (m: { text: string; error: boolean } | null) => void;
}) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [instructions, setInstructions] = useState("");
  const [busy, setBusy] = useState(false);

  const create = async () => {
    if (!name.trim() || !instructions.trim() || busy) return;
    setBusy(true);
    try {
      const draft: ExtensionDraft = {
        id: null,
        kind,
        slug: slugify(name),
        name: name.trim(),
        description: description.trim(),
        source: "criado na mão",
        content:
          kind === "plugin"
            ? { instructions: instructions.trim(), files: [] }
            : { instructions: instructions.trim() },
        enabled: true,
        pinned: false,
      };
      const saved = await ctx.saveExtension(draft);
      onMessage({
        text: `${KIND_LABEL[kind]} criado: ${SIGIL[kind]}${saved.slug} — menciona no prompt para usar`,
        error: false,
      });
      ctx.note(`⏺ Create(${SIGIL[kind]}${saved.slug})\n⎿ ${saved.name} pronto para usar`, "tool");
      setName("");
      setDescription("");
      setInstructions("");
      setOpen(false);
    } catch (err) {
      onMessage({ text: err instanceof Error ? err.message : "não consegui criar", error: true });
    } finally {
      setBusy(false);
    }
  };

  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className={`${ghostBtn} w-full py-2.5`}>
        + criar {KIND_LABEL[kind]} na mão (nome + instruções)
      </button>
    );
  }
  return (
    <div className="space-y-2 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3">
      <p className="text-[13px] font-bold text-[var(--text)]">criar {KIND_LABEL[kind]} na mão</p>
      <input
        {...FIELDS.saveExtension.name}
        value={name}
        onChange={(e) => setName(e.target.value)}
        placeholder={`nome (vira ${SIGIL[kind]}${slugify(name || "nome")})`}
        aria-label={`Nome do ${KIND_LABEL[kind]}`}
        className={inputCls}
      />
      <input
        {...FIELDS.saveExtension.description}
        value={description}
        onChange={(e) => setDescription(e.target.value)}
        placeholder="descrição curta (quando usar)"
        aria-label="Descrição curta"
        className={inputCls}
      />
      <textarea
        value={instructions}
        onChange={(e) => setInstructions(e.target.value)}
        rows={6}
        placeholder={
          kind === "skill"
            ? "instruções da skill em Markdown: o que fazer, passo a passo, formato da resposta…"
            : "instruções do plugin em Markdown: contexto, regras, referências…"
        }
        aria-label="Instruções"
        className={textareaCls}
      />
      <div className="flex gap-2">
        <button
          type="button"
          disabled={busy || !name.trim() || !instructions.trim()}
          onClick={() => void create()}
          className={`${primaryBtn} flex-1`}
        >
          {busy ? <Loader2 size={15} className="animate-spin" /> : <Check size={15} />}
          criar {name.trim() ? `${SIGIL[kind]}${slugify(name)}` : KIND_LABEL[kind]}
        </button>
        <button type="button" onClick={() => setOpen(false)} className={ghostBtn}>
          voltar
        </button>
      </div>
    </div>
  );
}

function ConnectorForm({
  ctx,
  onMessage,
}: {
  ctx: ExtPanelContext;
  onMessage: (m: { text: string; error: boolean } | null) => void;
}) {
  const [name, setName] = useState("");
  const [url, setUrl] = useState("");
  const [transport, setTransport] = useState<McpTransport>("http");
  const [authHeader, setAuthHeader] = useState("Authorization");
  const [token, setToken] = useState("");
  const [jsonConfig, setJsonConfig] = useState("");
  const [showJson, setShowJson] = useState(false);
  const [busy, setBusy] = useState<null | "test" | "save" | "json">(null);
  const [testResult, setTestResult] = useState<string | null>(null);
  const [saveAnyway, setSaveAnyway] = useState(false);

  const slug = slugify(name || "connector");

  const buildDraft = (extra: Partial<ConnectorContent>): ExtensionDraft => ({
    id: null,
    kind: "connector",
    slug,
    name: name.trim(),
    description: "",
    source: "configurado na mão",
    content: {
      url: url.trim(),
      transport,
      authHeader: authHeader.trim() || "Authorization",
      tools: [],
     ...extra,
    },
    enabled: true,
    pinned: false,
  });

  const validate = (): string | null => {
    if (!name.trim()) return "dá um nome para o connector (vira #nome)";
    if (!/^https?:\/\//i.test(url.trim())) return "a URL do servidor MCP precisa começar com https://";
    return null;
  };

  const test = async () => {
    const problem = validate();
    if (problem) {
      onMessage({ text: problem, error: true });
      return;
    }
    setBusy("test");
    setTestResult(null);
    onMessage(null);
    try {
      const conn = await testConnector(url.trim(), transport, authHeaders(authHeader, token));
      setTestResult(
        `conectou em ${conn.serverInfo.name}${conn.serverInfo.version ? ` ${conn.serverInfo.version}` : ""} · ${conn.tools.length} ferramentas: ${conn.tools.map((t) => t.name).join(", ") || "nenhuma"}`,
      );
    } catch (err) {
      onMessage({ text: err instanceof Error ? err.message : "teste falhou", error: true });
    } finally {
      setBusy(null);
    }
  };

  const save = async (skipTest: boolean) => {
    const problem = validate();
    if (problem) {
      onMessage({ text: problem, error: true });
      return;
    }
    setBusy("save");
    onMessage(null);
    try {
      let extra: Partial<ConnectorContent> = {};
      if (!skipTest) {
        const conn = await testConnector(url.trim(), transport, authHeaders(authHeader, token));
        extra = {
          serverName: conn.serverInfo.name,
          serverVersion: conn.serverInfo.version,
          instructions: conn.serverInfo.instructions,
          tools: conn.tools,
          lastTestedAt: new Date().toISOString(),
        };
      }
      const saved = await ctx.saveExtension(buildDraft(extra));
      if (token.trim()) ctx.setConnectorToken(saved.slug, token.trim());
      onMessage({
        text: `connector #${saved.slug} salvo${extra.tools ? ` com ${extra.tools.length} ferramentas` : ""} — usa com #${saved.slug} no prompt`,
        error: false,
      });
      ctx.note(
        `⏺ Connector(#${saved.slug})\n⎿ ${url.trim()}${extra.tools ? ` · ${extra.tools.length} ferramentas` : ""}`,
        "tool",
      );
      setName("");
      setUrl("");
      setToken("");
      setTestResult(null);
      setSaveAnyway(false);
    } catch (err) {
      setSaveAnyway(true);
      onMessage({
        text: `${err instanceof Error ? err.message : "não consegui conectar"} — se a URL estiver certa, salva mesmo assim e testa depois no card.`,
        error: true,
      });
    } finally {
      setBusy(null);
    }
  };

  const importJson = async () => {
    if (!jsonConfig.trim() || busy) return;
    setBusy("json");
    onMessage(null);
    try {
      const entries = parseMcpConfigJson(jsonConfig);
      const savedNames: string[] = [];
      const warnings: string[] = [];
      for (const entry of entries) {
        if (!entry.url) {
          warnings.push(`"${entry.name}" é servidor local (command) e não roda no navegador — pulei`);
          continue;
        }
        const saved = await ctx.saveExtension({
          id: null,
          kind: "connector",
          slug: slugify(entry.name),
          name: entry.name,
          description: "",
          source: "config MCP colada",
          content: {
            url: entry.url,
            transport: entry.transport,
            authHeader: entry.authHeader,
            tools: [],
          },
          enabled: true,
          pinned: false,
        });
        savedNames.push(`#${saved.slug}`);
      }
      if (savedNames.length === 0) {
        onMessage({ text: warnings.join("; ") || "nenhum connector remoto nessa config", error: true });
      } else {
        onMessage({
          text: `connectors importados: ${savedNames.join(" ")} — testa cada um no card para carregar as ferramentas.${warnings.length ? ` Avisos: ${warnings.join("; ")}` : ""}`,
          error: false,
        });
        ctx.note(`⏺ Connector(${savedNames.join(" ")})\n⎿ importado da config MCP`, "tool");
        setJsonConfig("");
        setShowJson(false);
      }
    } catch (err) {
      onMessage({ text: err instanceof Error ? err.message : "config inválida", error: true });
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="space-y-2 rounded-xl border border-[var(--accent-deep)] bg-[rgb(var(--accent-rgb)/0.05)] p-3">
      <p className="flex items-center gap-1.5 text-[13px] font-bold text-[var(--text)]">
        <Cable size={15} className="text-[var(--accent)]" />
        configurar servidor MCP
      </p>
      <div className="flex gap-2">
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="nome (ex.: github)"
          aria-label="Nome do connector"
          autoCapitalize="off"
          autoCorrect="off"
          className={`${inputCls} min-w-0 flex-1`}
        />
        <span className="flex shrink-0 items-center rounded-xl border border-[var(--border)] bg-[var(--surface)] px-2.5 text-[12px] text-[var(--accent-soft)]">
          #{slug}
        </span>
      </div>
      <input
        value={url}
        onChange={(e) => {
          setUrl(e.target.value);
          if (/\/sse\/?$/.test(e.target.value.trim())) setTransport("sse");
        }}
        placeholder="URL do servidor MCP (ex.: https://mcp.exemplo.com/mcp)"
        aria-label="URL do servidor MCP"
        autoCapitalize="off"
        autoCorrect="off"
        inputMode="url"
        className={inputCls}
      />
      <div className="flex gap-2">
        <div className="min-w-0 flex-1">
          <label className="mb-1 block text-[11px] text-[var(--faint)]" htmlFor="mcp-transport">
            transporte
          </label>
          <select
            id="mcp-transport"
            value={transport}
            onChange={(e) => setTransport(e.target.value as McpTransport)}
            className="h-11 w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] px-2 text-[13px] text-[var(--text)]"
          >
            <option value="http">HTTP (Streamable) — padrão atual</option>
            <option value="sse">SSE legado (URL termina em /sse)</option>
          </select>
        </div>
        <div className="w-36 shrink-0">
          <label className="mb-1 block text-[11px] text-[var(--faint)]" htmlFor="mcp-auth-header">
            header do token
          </label>
          <input
            id="mcp-auth-header"
            value={authHeader}
            onChange={(e) => setAuthHeader(e.target.value)}
            aria-label="Header de autenticação"
            autoCapitalize="off"
            autoCorrect="off"
            className={inputCls}
          />
        </div>
      </div>
      <input
        value={token}
        onChange={(e) => setToken(e.target.value)}
        placeholder="token do servidor MCP (opcional, fica só neste aparelho)"
        aria-label="Token do servidor MCP"
        autoCapitalize="off"
        autoCorrect="off"
        type="password"
        className={inputCls}
      />
      {testResult && (
        <p className="rounded-xl border border-[rgba(126,226,168,0.35)] bg-[rgba(126,226,168,0.06)] p-2.5 text-[12px] leading-relaxed text-[var(--green)]">
          {testResult}
        </p>
      )}
      <div className="flex gap-2">
        <button
          type="button"
          disabled={busy !== null}
          onClick={() => void test()}
          className={`${ghostBtn} flex-1 py-2.5`}
        >
          {busy === "test" ? <Loader2 size={14} className="animate-spin" /> : <PlugZap size={14} />}
          testar conexão
        </button>
        <button
          type="button"
          disabled={busy !== null}
          onClick={() => void save(false)}
          className={`${primaryBtn} flex-1`}
        >
          {busy === "save" ? <Loader2 size={15} className="animate-spin" /> : <Check size={15} />}
          salvar #{slug}
        </button>
      </div>
      {saveAnyway && (
        <button
          type="button"
          disabled={busy !== null}
          onClick={() => void save(true)}
          className={`${ghostBtn} w-full py-2.5 text-[var(--amber)]`}
        >
          salvar mesmo assim, sem testar
        </button>
      )}
      <button
        type="button"
        onClick={() => setShowJson((v) => !v)}
        aria-expanded={showJson}
        className="text-[12px] text-[var(--accent-soft)] underline decoration-dotted"
      >
        {showJson ? "▾" : "▸"} importar colando a config MCP (JSON mcpServers)
      </button>
      {showJson && (
        <div className="space-y-2">
          <textarea
            value={jsonConfig}
            onChange={(e) => setJsonConfig(e.target.value)}
            rows={5}
            placeholder={'{\n  "mcpServers": {\n    "meu-servidor": { "url": "https://.../mcp" }\n  }\n}'}
            aria-label="Config MCP em JSON"
            autoCapitalize="off"
            autoCorrect="off"
            className={textareaCls}
          />
          <button
            type="button"
            disabled={busy !== null || !jsonConfig.trim()}
            onClick={() => void importJson()}
            className={`${primaryBtn} w-full`}
          >
            {busy === "json" ? <Loader2 size={15} className="animate-spin" /> : <Download size={15} />}
            importar connectors da config
          </button>
          <p className="text-[11.5px] leading-relaxed text-[var(--faint)]">
            Servidores com <span className="text-[var(--dim)]">command</span> (locais, stdio) não
            rodam no navegador — só os com <span className="text-[var(--dim)]">url</span> remota.
          </p>
        </div>
      )}
    </div>
  );
}

function ExtensionCard({
  ctx,
  ext,
  onMessage,
}: {
  ctx: ExtPanelContext;
  ext: Extension;
  onMessage: (m: { text: string; error: boolean } | null) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [showCaps, setShowCaps] = useState(false);
  const [, setMcpApprovalTick] = useState(0);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [confirmReinstall, setConfirmReinstall] = useState(false);
  const [reinstalling, setReinstalling] = useState(false);
  const [testing, setTesting] = useState(false);
  const [quickTest, setQuickTest] = useState<string | null>(null);
  const mention = `${SIGIL[ext.kind]}${ext.slug}`;
  const usage = useMemo(() => loadExtUsage()[mention], [mention]);
  const lastExecution = useMemo(
    () =>
      loadExtExecutions().find(
        (entry) => entry.ext === mention || entry.ext?.startsWith(`${mention} `),
      ),
    [mention],
  );
  const [loadedExt, setLoadedExt] = useState<Extension | null>(
    ext.contentLoaded === false ? null : ext,
  );
  const effective = loadedExt ?? ext;
  const ensureLoaded = async (): Promise<Extension> => {
    if (loadedExt) return loadedExt;
    const loaded = await ctx.loadExtensionContent(ext);
    setLoadedExt(loaded);
    return loaded;
  };
  const chars = extensionChars(ext);
  const heavy = isHeavyExtension(ext);
  const connector =
    effective.kind === "connector" && loadedExt
      ? (effective.content as ConnectorContent)
      : null;
  const plugin =
    effective.kind === "plugin" && loadedExt
      ? (effective.content as PluginContent)
      : null;
  const caps = useMemo(
    () =>
      effective.kind === "connector" || !loadedExt
        ? null
        : analyzeExtension(effective),
    [effective, loadedExt],
  );
  const capsSummary = caps ? capabilitiesSummary(caps) : "";
  const permissions: string[] = (() => {
    if (connector) {
      const host = connector.url.replace(/^https?:\/\//i, "").split("/")[0] ?? connector.url;
      return [`Rede: ${host}`, "Ferramentas MCP chamáveis pelo modelo"];
    }
    if (!caps) {
      return ext.kind === "connector"
        ? ["Ferramentas MCP chamáveis pelo modelo"]
        : ["Pacote sob demanda", "HTTP público pela ferramenta http_requisicao"];
    }
    const list: string[] = ["Lê os arquivos do próprio pacote"];
    if (caps.scripts.some((script) => script.runnable))
      list.push("Executa script JS em caixa isolada (sem suas chaves)");
    if (caps.scripts.some((script) => !script.runnable))
      list.push("Scripts de computador marcados, não fingidos");
    if (caps.mcpServers.length > 0)
      list.push("MCP embutido só com sua aprovação");
    if (caps.subSkills.length > 0 || caps.commands.length > 0)
      list.push("Skills internas/comandos carregáveis");
    list.push("HTTP público pela ferramenta http_requisicao");
    return list;
  })();

  // Teste rápido de verdade: indexa o pacote no núcleo Rust, busca um
  // termo real nos arquivos e mede — prova que a ferramenta responde.
  const runQuickTest = async () => {
    if (testing) return;
    setTesting(true);
    setQuickTest(null);
    try {
      const loaded = await ensureLoaded();
      const started = performance.now();
      await initRustCore();
      const indexed = ensureExtensionIndex(loaded) !== null;
      const probe = searchExtensionFiles(loaded, ext.slug.split("-")[0] ?? ext.slug);
      const ms = Math.max(1, Math.round(performance.now() - started));
      const found = !probe.startsWith("Nenhum arquivo");
      setQuickTest(
        `${indexed ? "Índice Rust ativo" : `Busca em ${rustCoreStatus() === "rust" ? "Rust" : "JavaScript"}`} · ` +
          `${formatExtSize(chars)} indexados · busca de teste ${found ? "achou trechos" : "sem trechos do termo"} em ${ms}ms · ` +
          `custo real ao invocar: ~${extensionContextTokens(ext).toLocaleString("pt-BR")} tokens de instruções${heavy ? " + só o relevante do pacote (resto sob demanda)" : ""}`,
      );
    } catch (err) {
      setQuickTest(
        `Teste falhou: ${err instanceof Error ? err.message : "erro desconhecido"}`,
      );
    } finally {
      setTesting(false);
    }
  };
  const canReinstall =
    reinstallSource(ext) !== null ||
    BUILTIN_SLUGS.includes(ext.slug) ||
    SUGGESTIONS.some((sg) => sg.draft?.kind === ext.kind && sg.draft.slug === ext.slug);

  // ligar/desligar e fixar vão pelo patch: plugin pesado não reenvia MBs
  const toggle = async (patch: { enabled?: boolean; pinned?: boolean }) => {
    try {
      await ctx.patchExtension(ext.id, patch);
    } catch (err) {
      onMessage({ text: err instanceof Error ? err.message : "não consegui salvar", error: true });
    }
  };

  const reinstall = async () => {
    if (reinstalling) return;
    setReinstalling(true);
    onMessage(null);
    try {
      const message = await ctx.reinstallExtension(ext);
      onMessage({ text: message, error: false });
      setConfirmReinstall(false);
    } catch (err) {
      onMessage({
        text: `não consegui reinstalar ${mention}: ${err instanceof Error ? err.message : "erro desconhecido"} — a versão atual continua instalada`,
        error: true,
      });
    } finally {
      setReinstalling(false);
    }
  };

  const test = async () => {
    if (ext.kind !== "connector" || testing) return;
    setTesting(true);
    onMessage(null);
    try {
      const loaded = await ensureLoaded();
      const connector = loaded.content as ConnectorContent;
      const conn = await testConnector(
        connector.url,
        connector.transport,
        authHeaders(connector.authHeader, ctx.getConnectorToken(ext.slug)),
      );
      await ctx.saveExtension({
        id: ext.id,
        kind: ext.kind,
        slug: ext.slug,
        name: ext.name,
        description: ext.description,
        source: ext.source,
        content: {
         ...connector,
          serverName: conn.serverInfo.name,
          serverVersion: conn.serverInfo.version,
          instructions: conn.serverInfo.instructions,
          tools: conn.tools,
          lastTestedAt: new Date().toISOString(),
        },
        enabled: ext.enabled,
        pinned: ext.pinned,
      });
      onMessage({
        text: `#${ext.slug} conectado: ${conn.tools.length} ferramentas (${conn.tools.map((t) => t.name).join(", ")})`,
        error: false,
      });
    } catch (err) {
      onMessage({
        text: `#${ext.slug}: ${err instanceof Error ? err.message : "teste falhou"}`,
        error: true,
      });
    } finally {
      setTesting(false);
    }
  };

  return (
    <div
      className={`rounded-xl border p-2.5 ${
        ext.enabled
          ? "border-[var(--border)] bg-[var(--surface)]"
          : "border-[var(--border)] bg-[var(--surface)] opacity-55"
      }`}
    >
      <div className="flex items-start gap-2.5">
        <ExtTile ext={ext} size={40} />
        <div className="min-w-0 flex-1">
          <p className="truncate text-[13px] font-bold text-[var(--text)]">
            {ext.name}{" "}
            <span className="font-normal text-[var(--accent-soft)]">{mention}</span>
            {plugin?.version && <span className="text-[11px] font-normal text-[var(--faint)]"> v{plugin.version}</span>}
          </p>
          {ext.description && (
            <p className="mt-0.5 line-clamp-2 text-[11.5px] leading-relaxed text-[var(--dim)]">
              {ext.description}
            </p>
          )}
          <p className="mt-0.5 truncate text-[10.5px] text-[var(--faint)]">
            {ext.source && <>{ext.source} · </>}
            {ext.kind === "connector"
              ? `${ext.toolCount ?? connector?.tools.length ?? 0} ferramentas${connector ? ` · ${connector.transport === "sse" ? "SSE" : "HTTP"}${connector.lastTestedAt ? "" : " · nunca testado"}` : " · conteúdo sob demanda"}`
              : `${formatExtSize(chars)}${(ext.fileCount ?? plugin?.files.length ?? 0) > 0 ? ` · ${ext.fileCount ?? plugin?.files.length} arquivos` : ""} · custo ao invocar ~${extensionContextTokens(ext).toLocaleString("pt-BR")} tokens${heavy ? " · pesado, lê sob demanda" : ""}`}
            {ext.pinned && " · fixado"}
            {!ext.enabled && " · desligado"}
          </p>
          {connector && (
            <p className="truncate text-[10.5px] text-[var(--faint)]">{connector.url}</p>
          )}
          {capsSummary ? (
            <p className="mt-1 text-[11px] leading-relaxed text-[var(--accent-soft)]">
              pacote: {capsSummary}
            </p>
          ) : ext.kind !== "connector" && !loadedExt ? (
            <p className="mt-1 text-[11px] leading-relaxed text-[var(--faint)]">
              Inventário sob demanda: toca em ferramentas para carregar só este pacote.
            </p>
          ) : null}
          {(usage || lastExecution) && (
            <p className="mt-1 text-[11px] leading-relaxed text-[var(--faint)]">
              {usage &&
                `Usado ${usage.uses} ${usage.uses === 1 ? "vez" : "vezes"} · última em ${new Date(usage.lastAt).toLocaleDateString("pt-BR")}`}
              {usage && lastExecution ? " · " : ""}
              {lastExecution &&
                `última ferramenta ${lastExecution.tool} ${lastExecution.ok ? "funcionou" : "falhou"}`}
            </p>
          )}
          {permissions.length > 0 && (
            <p className="mt-1.5 flex flex-wrap gap-1">
              {permissions.map((permission) => (
                <span
                  key={permission}
                  className="inline-flex items-center gap-1 rounded-full border border-[var(--border)] px-2 py-0.5 text-[10.5px] text-[var(--dim)]"
                >
                  <ShieldCheck size={11} className="text-[var(--accent)]" />
                  {permission}
                </span>
              ))}
            </p>
          )}
          {quickTest && (
            <p className="mt-1.5 rounded-xl border border-[rgba(126,226,168,0.35)] bg-[rgba(126,226,168,0.06)] p-2 text-[11px] leading-relaxed text-[var(--green)]">
              {quickTest}
            </p>
          )}
          {caps && loadedExt && !hasCapabilities(caps) && reinstallSource(ext) && (
            <p className="mt-1 text-[11px] leading-relaxed text-[var(--amber)]">
              pacote sem scripts/comandos guardados — reinstala para baixar o pacote completo
              (scripts, comandos, referências) e destravar as ferramentas.
            </p>
          )}
        </div>
      </div>

      <div className="mt-2 flex flex-wrap gap-1.5">
        <button
          type="button"
          disabled={!ext.enabled}
          onClick={() => ctx.insertMention(`${mention} `)}
          aria-label={`Usar ${mention} no prompt`}
          className="flex items-center gap-1 rounded-xl bg-[var(--accent)] px-2.5 py-1.5 text-[11.5px] font-bold text-[var(--on-accent)] disabled:opacity-40"
        >
          usar {mention}
        </button>
        {ext.kind !== "connector" && (
          <button
            type="button"
            onClick={() => {
              if (showCaps) setShowCaps(false);
              else void ensureLoaded().then(() => setShowCaps(true));
            }}
            aria-expanded={showCaps}
            aria-label={`${showCaps ? "Esconder" : "Ver"} ferramentas e partes de ${mention}`}
            className={`flex items-center gap-1 rounded-xl border px-2.5 py-1.5 text-[11.5px] ${
              showCaps
                ? "border-[var(--accent)] text-[var(--accent-soft)]"
                : "border-[var(--border)] text-[var(--dim)]"
            }`}
          >
            <Wrench size={12} /> ferramentas
          </button>
        )}
        <button
          type="button"
          onClick={() => void toggle({ pinned: !ext.pinned })}
          aria-pressed={ext.pinned}
          aria-label={ext.pinned ? `Desfixar ${mention}` : `Fixar ${mention} (sempre ativo)`}
          className={`flex items-center gap-1 rounded-xl border px-2.5 py-1.5 text-[11.5px] ${
            ext.pinned
              ? "border-[var(--accent)] text-[var(--accent-soft)]"
              : "border-[var(--border)] text-[var(--dim)]"
          }`}
        >
          {ext.pinned ? <PinOff size={12} /> : <Pin size={12} />}
          {ext.pinned ? "fixado" : "fixar"}
        </button>
        <button
          type="button"
          onClick={() => void toggle({ enabled: !ext.enabled })}
          aria-pressed={ext.enabled}
          aria-label={ext.enabled ? `Desligar ${mention}` : `Ligar ${mention}`}
          className="flex items-center gap-1 rounded-xl border border-[var(--border)] px-2.5 py-1.5 text-[11.5px] text-[var(--dim)]"
        >
          <Power size={12} />
          {ext.enabled ? "ligado" : "desligado"}
        </button>
        {ext.kind !== "connector" && (
          <button
            type="button"
            disabled={testing}
            onClick={() => void runQuickTest()}
            aria-label={`Testar ferramentas de ${mention}`}
            className="flex items-center gap-1 rounded-xl border border-[var(--border)] px-2.5 py-1.5 text-[11.5px] text-[var(--dim)] disabled:opacity-40"
          >
            {testing ? <Loader2 size={12} className="animate-spin" /> : <Activity size={12} />}
            testar
          </button>
        )}
        {ext.kind === "connector" && (
          <button
            type="button"
            disabled={testing}
            onClick={() => void test()}
            aria-label={`Testar conexão do connector ${mention}`}
            className="flex items-center gap-1 rounded-xl border border-[var(--border)] px-2.5 py-1.5 text-[11.5px] text-[var(--dim)] disabled:opacity-40"
          >
            {testing ? <Loader2 size={12} className="animate-spin" /> : <PlugZap size={12} />}
            testar
          </button>
        )}
        {canReinstall &&
          (confirmReinstall ? (
            <>
              <button
                type="button"
                disabled={reinstalling}
                onClick={() => void reinstall()}
                aria-label={`Confirmar reinstalação de ${mention} da origem, sobrescrevendo edições`}
                className="flex items-center gap-1 rounded-xl bg-[var(--accent)] px-2.5 py-1.5 text-[11.5px] font-bold text-[var(--on-accent)] disabled:opacity-40"
              >
                {reinstalling ? (
                  <Loader2 size={12} className="animate-spin" />
                ) : (
                  <RefreshCw size={12} />
                )}
                {reinstalling ? "reinstalando…" : "reinstalar da origem"}
              </button>
              <button
                type="button"
                disabled={reinstalling}
                onClick={() => setConfirmReinstall(false)}
                className="rounded-xl border border-[var(--border)] px-2.5 py-1.5 text-[11.5px] text-[var(--dim)] disabled:opacity-40"
              >
                voltar
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmReinstall(true)}
              aria-label={`Reinstalar ${mention} da origem`}
              className="flex items-center gap-1 rounded-xl border border-[var(--border)] px-2.5 py-1.5 text-[11.5px] text-[var(--dim)]"
            >
              <RefreshCw size={12} /> reinstalar
            </button>
          ))}
        <button
          type="button"
          onClick={() => {
            if (editing) setEditing(false);
            else void ensureLoaded().then(() => setEditing(true));
          }}
          aria-expanded={editing}
          aria-label={`Editar ${mention}`}
          className="flex items-center gap-1 rounded-xl border border-[var(--border)] px-2.5 py-1.5 text-[11.5px] text-[var(--dim)]"
        >
          <Wrench size={12} /> editar
        </button>
        {confirmDelete ? (
          <>
            <button
              type="button"
              onClick={async () => {
                await ctx.deleteExtension(ext.id).catch(() => undefined);
                if (ext.kind === "connector") ctx.setConnectorToken(ext.slug, "");
                ctx.note(`${mention} desinstalado.`, "info");
              }}
              className="rounded-xl bg-[var(--red)] px-2.5 py-1.5 text-[11.5px] font-bold text-[#2a0e0e]"
            >
              desinstalar
            </button>
            <button
              type="button"
              onClick={() => setConfirmDelete(false)}
              className="rounded-xl border border-[var(--border)] px-2.5 py-1.5 text-[11.5px] text-[var(--dim)]"
            >
              voltar
            </button>
          </>
        ) : (
          <button
            type="button"
            onClick={() => setConfirmDelete(true)}
            aria-label={`Desinstalar ${mention}`}
            className="flex items-center gap-1 rounded-xl border border-[var(--border)] px-2.5 py-1.5 text-[11.5px] text-[var(--red)]"
          >
            <Trash2 size={12} /> apagar
          </button>
        )}
      </div>

      {confirmReinstall && !reinstalling && (
        <p className="mt-1.5 text-[11px] leading-relaxed text-[var(--amber)]">
          reinstalar baixa a versão atual da origem ({ext.source}) e sobrescreve edições feitas
          aqui — a menção {mention}, o ligado/desligado e o fixado ficam como estão.
        </p>
      )}

      {showCaps && caps && (
        <div className="mt-2 space-y-2.5 rounded-xl border border-[var(--border)] bg-[var(--bg)] p-2.5 text-[11.5px] leading-relaxed text-[var(--dim)]">
          <p>
            Ao usar {mention}, o modelo ganha: carregar a parte certa do pacote, executar script
            JavaScript e código numa caixa isolada (sem suas chaves, com os arquivos do projeto),
            preflight do repo e chamadas HTTP
            {caps.mcpServers.length > 0 ? ", além do MCP embutido" : ""}.
          </p>
          {caps.subSkills.length > 0 && (
            <div>
              <p className="font-bold text-[var(--text)]">
                skills internas ({caps.subSkills.length}) — toca para usar
              </p>
              <div className="mt-1 flex flex-wrap gap-1">
                {caps.subSkills.slice(0, 60).map((skill) => (
                  <button
                    key={skill.slug}
                    type="button"
                    disabled={!ext.enabled}
                    onClick={() =>
                      ctx.insertMention(
                        `${mention} use a skill interna ${skill.slug} para `,
                      )
                    }
                    aria-label={`Usar skill interna ${skill.slug} de ${mention}`}
                    title={skill.description}
                    className="rounded-lg border border-[var(--border)] px-2 py-1 text-[11px] text-[var(--dim)] active:bg-[var(--surface-2)] disabled:opacity-40"
                  >
                    /{skill.slug}
                  </button>
                ))}
                {caps.subSkills.length > 60 && (
                  <span className="px-1 py-1 text-[var(--faint)]">
                    …e mais {caps.subSkills.length - 60}
                  </span>
                )}
              </div>
            </div>
          )}
          {caps.commands.length > 0 && (
            <div>
              <p className="font-bold text-[var(--text)]">Comandos</p>
              <div className="mt-1 flex flex-wrap gap-1">
                {caps.commands.map((command) => (
                  <button
                    key={command.name}
                    type="button"
                    disabled={!ext.enabled}
                    onClick={() => ctx.insertMention(`/${command.name} `)}
                    aria-label={`Usar comando /${command.name} de ${mention}`}
                    title={command.description}
                    className="rounded-lg border border-[var(--border)] px-2 py-1 text-[11px] text-[var(--accent-soft)] active:bg-[var(--surface-2)] disabled:opacity-40"
                  >
                    /{command.name}
                    {command.argumentHint ? ` ${command.argumentHint}` : ""}
                  </button>
                ))}
              </div>
            </div>
          )}
          {caps.agents.length > 0 && (
            <p>
              <span className="font-bold text-[var(--text)]">Agentes:</span>{" "}
              {caps.agents.map((a) => a.name).join(", ")}
            </p>
          )}
          {caps.scripts.length > 0 && (
            <div>
              <p className="font-bold text-[var(--text)]">Scripts ({caps.scripts.length})</p>
              <ul className="mt-1 space-y-0.5">
                {caps.scripts.slice(0, 30).map((script) => (
                  <li key={script.path} className="break-all">
                    <span className={script.runnable ? "text-[var(--green)]" : "text-[var(--amber)]"}>
                      {script.runnable ? "Roda aqui" : "Precisa de computador"}
                    </span>{" "}
                    <span className="text-[var(--dim)]">{script.path}</span>
                  </li>
                ))}
                {caps.scripts.length > 30 && (
                  <li className="text-[var(--faint)]">…e mais {caps.scripts.length - 30} scripts</li>
                )}
              </ul>
            </div>
          )}
          {caps.mcpServers.length > 0 && (
            <div>
              <p className="font-bold text-[var(--text)]">MCP embutido no pacote</p>
              <p className="mt-0.5">
                Servidor que veio dentro do pacote: só conecta com a sua aprovação para este
                destino, e as ferramentas dele podem receber dados da conversa/projeto.
              </p>
              {caps.mcpServers.map((server) => {
                const approved = isEmbeddedMcpApproved(ext.slug, server.url);
                return (
                  <div
                    key={server.url}
                    className="mt-1.5 flex items-center gap-2 rounded-lg border border-[var(--border)] px-2 py-1.5"
                  >
                    <span className="min-w-0 flex-1 break-all">
                      <span className="font-bold text-[var(--text)]">{server.name}</span>{" "}
                      <span className="text-[var(--faint)]">{server.url}</span>
                      <span className={approved ? "text-[var(--green)]" : "text-[var(--amber)]"}>
                        {" "}
                        · {approved ? "aprovado" : "aguardando aprovação"}
                      </span>
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setEmbeddedMcpApproved(ext.slug, server.url, !approved);
                        setMcpApprovalTick((v) => v + 1);
                        onMessage({
                          text: approved
                            ? `MCP embutido ${server.name} revogado — não conecta mais.`
                            : `MCP embutido ${server.name} aprovado — conecta ao usar ${mention}.`,
                          error: false,
                        });
                      }}
                      aria-label={
                        approved
                          ? `Revogar aprovação do MCP embutido ${server.name} (${server.url})`
                          : `Aprovar conexão com o MCP embutido ${server.name} (${server.url})`
                      }
                      className={`shrink-0 rounded-lg border px-2 py-1 text-[11px] font-bold ${
                        approved
                          ? "border-[var(--border)] text-[var(--red)]"
                          : "border-[var(--accent-deep)] text-[var(--accent-soft)]"
                      }`}
                    >
                      {approved ? "revogar" : "aprovar conexão"}
                    </button>
                  </div>
                );
              })}
            </div>
          )}
          {caps.mcpLocal.length > 0 && (
            <p>
              <span className="font-bold text-[var(--text)]">MCP local:</span>{" "}
              {caps.mcpLocal.join(", ")} — servidor de computador (stdio), não conecta no
              navegador.
            </p>
          )}
          {(caps.references > 0 || caps.templates > 0 || caps.hooks > 0) && (
            <p className="text-[var(--faint)]">
              {caps.references > 0 && `${caps.references} referências · `}
              {caps.templates > 0 && `${caps.templates} templates/assets · `}
              {caps.hooks > 0 && `${caps.hooks} hooks (rodam no computador, não aqui) · `}
              {caps.totalFiles} arquivos no pacote
            </p>
          )}
        </div>
      )}

      {editing && loadedExt && (
        <ExtensionEditor
          ctx={ctx}
          ext={loadedExt}
          onDone={() => setEditing(false)}
          onMessage={onMessage}
        />
      )}
    </div>
  );
}

function ExtensionEditor({
  ctx,
  ext,
  onDone,
  onMessage,
}: {
  ctx: ExtPanelContext;
  ext: Extension;
  onDone: () => void;
  onMessage: (m: { text: string; error: boolean } | null) => void;
}) {
  const connector = ext.kind === "connector" ? (ext.content as ConnectorContent) : null;
  const plugin = ext.kind === "plugin" ? (ext.content as PluginContent) : null;
  const skill = ext.kind === "skill" ? (ext.content as SkillContent) : null;

  const [name, setName] = useState(ext.name);
  const [description, setDescription] = useState(ext.description);
  const [instructions, setInstructions] = useState(
    plugin?.instructions ?? skill?.instructions ?? "",
  );
  const [files, setFiles] = useState(plugin?.files ?? skill?.files ?? []);
  const [url, setUrl] = useState(connector?.url ?? "");
  const [transport, setTransport] = useState<McpTransport>(connector?.transport ?? "http");
  const [authHeader, setAuthHeader] = useState(connector?.authHeader ?? "Authorization");
  const [token, setToken] = useState("");
  const hasToken = ctx.getConnectorToken(ext.slug).length > 0;
  const [busy, setBusy] = useState(false);

  const save = async () => {
    setBusy(true);
    try {
      const content =
        ext.kind === "connector"
          ? {...(connector as ConnectorContent), url: url.trim(), transport, authHeader: authHeader.trim() || "Authorization" }
          : ext.kind === "plugin"
            ? {...(plugin as PluginContent), instructions, files }
            : {...(skill as SkillContent), instructions, files };
      await ctx.saveExtension({
        id: ext.id,
        kind: ext.kind,
        slug: ext.slug,
        name: name.trim() || ext.name,
        description: description.trim(),
        source: ext.source,
        content,
        enabled: ext.enabled,
        pinned: ext.pinned,
      });
      if (ext.kind === "connector" && token.trim()) {
        ctx.setConnectorToken(ext.slug, token.trim());
      }
      onMessage({ text: `${SIGIL[ext.kind]}${ext.slug} atualizado`, error: false });
      onDone();
    } catch (err) {
      onMessage({ text: err instanceof Error ? err.message : "não consegui salvar", error: true });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mt-2.5 space-y-2 border-t border-[var(--border)] pt-2.5">
      <input
        {...FIELDS.saveExtension.name}
        value={name}
        onChange={(e) => setName(e.target.value)}
        aria-label="Nome"
        className={inputCls}
      />
      <input
        {...FIELDS.saveExtension.description}
        value={description}
        onChange={(e) => setDescription(e.target.value)}
        placeholder="descrição curta (quando usar)"
        aria-label="Descrição curta"
        className={inputCls}
      />
      {ext.kind !== "connector" &&
        (instructions.length > 60_000 ? (
          <p className="rounded-xl border border-[var(--border)] bg-[var(--bg)] p-2.5 text-[11.5px] leading-relaxed text-[var(--dim)]">
            instruções pesadas ({formatExtSize(instructions.length)}) — não edito aqui para não
            travar o aparelho. Para atualizar, usa <span className="text-[var(--text)]">reinstalar</span>{" "}
            no card; o conteúdo continua inteiro para o modelo ler sob demanda.
          </p>
        ) : (
          <textarea
            value={instructions}
            onChange={(e) => setInstructions(e.target.value)}
            rows={7}
            aria-label="Instruções"
            className={textareaCls}
          />
        ))}
      {ext.kind !== "connector" && files.length > 0 && (
        <div className="space-y-1">
          <p className="text-[11.5px] font-bold text-[var(--text)]">
            arquivos do pacote ({files.length}) — scripts, referências, comandos…
          </p>
          {files.slice(0, 100).map((f) => (
            <div
              key={f.path}
              className="flex items-center gap-2 rounded border border-[var(--border)] bg-[var(--bg)] px-2 py-1.5"
            >
              <span className="min-w-0 flex-1 truncate text-[11.5px] text-[var(--dim)]">{f.path}</span>
              <span className="text-[10.5px] text-[var(--faint)]">
                {Math.max(1, Math.round(f.content.length / 1024))}k
              </span>
              <button
                type="button"
                onClick={() => setFiles(files.filter((x) => x.path !== f.path))}
                aria-label={`Remover arquivo ${f.path} do plugin`}
                className="text-[var(--red)]"
              >
                <Trash2 size={13} />
              </button>
            </div>
          ))}
          {files.length > 100 && (
            <p className="text-[11px] text-[var(--faint)]">
              …e mais {files.length - 100} arquivos (plugin pesado — para atualizar, reinstala da
              origem)
            </p>
          )}
        </div>
      )}
      {connector && (
        <>
          <input
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            aria-label="URL do servidor MCP"
            autoCapitalize="off"
            autoCorrect="off"
            inputMode="url"
            className={inputCls}
          />
          <div className="flex gap-2">
            <select
              value={transport}
              onChange={(e) => setTransport(e.target.value as McpTransport)}
              aria-label="Transporte MCP"
              className="h-11 min-w-0 flex-1 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-2 text-[13px] text-[var(--text)]"
            >
              <option value="http">HTTP (Streamable)</option>
              <option value="sse">SSE legado</option>
            </select>
            <input
              value={authHeader}
              onChange={(e) => setAuthHeader(e.target.value)}
              aria-label="Header de autenticação"
              autoCapitalize="off"
              autoCorrect="off"
              className={`${inputCls} w-36 shrink-0`}
            />
          </div>
          <input
            value={token}
            onChange={(e) => setToken(e.target.value)}
            placeholder={
              hasToken
                ? "token salvo neste aparelho — cola outro para trocar"
                : "token do servidor MCP (opcional, só neste aparelho)"
            }
            aria-label="Token do servidor MCP"
            autoCapitalize="off"
            autoCorrect="off"
            type="password"
            className={inputCls}
          />
          {hasToken && (
            <button
              type="button"
              onClick={() => ctx.setConnectorToken(ext.slug, "")}
              className="text-[12px] text-[var(--red)]"
            >
              remover token salvo
            </button>
          )}
          {connector.tools.length > 0 && (
            <div className="rounded-xl border border-[var(--border)] bg-[var(--bg)] p-2.5">
              <p className="mb-1 text-[11.5px] font-bold text-[var(--text)]">
                ferramentas ({connector.tools.length})
                {connector.serverName && (
                  <span className="font-normal text-[var(--faint)]">
                    {" "}· {connector.serverName}
                    {connector.serverVersion ? ` ${connector.serverVersion}` : ""}
                  </span>
                )}
              </p>
              {connector.tools.map((t) => (
                <p key={t.name} className="text-[11.5px] leading-relaxed text-[var(--dim)]">
                  <span className="text-[var(--accent-soft)]">{t.name}</span>
                  {t.description ? ` — ${t.description.split("\n")[0]}` : ""}
                </p>
              ))}
            </div>
          )}
        </>
      )}
      <div className="flex gap-2">
        <button type="button" disabled={busy} onClick={() => void save()} className={`${primaryBtn} flex-1`}>
          {busy ? <Loader2 size={15} className="animate-spin" /> : <Check size={15} />}
          salvar alterações
        </button>
        <button type="button" onClick={onDone} className={ghostBtn}>
          voltar
        </button>
      </div>
    </div>
  );
}
