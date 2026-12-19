// Painéis do Kaname Code (folhas sobre o terminal): biblioteca de
// modelos, provedores e chaves, fallback, GitHub, prompt de sistema,
// sessões e ajuda.

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
ArrowDown,
ArrowUp,
Check,
ChevronRight,
Copy,
Download,
ExternalLink,
FileCode2,
FolderGit2,
GitBranch,
KeyRound,
LayoutGrid,
Loader2,
Moon,
Palette,
Lock,
LogIn,
LogOut,
Paperclip,
Pencil,
Plus,
RefreshCw,
Search,
Sun,
Trash2,
X,
} from "lucide-react";
import {
assessChain,
cleanChainRefs,
displayModelId,
prettyModelName,
formatContext,
formatPricePerMillion,
chainWithNewPrimary,
clearModelHealth,
isKanameModelId,
isMagicallyModelId,
isMuseModelId,
KANAME_MODEL,
KANAME_MODEL_ID,
MAGICALLY_MODEL,
MAGICALLY_MODEL_ID,
modelScore,
modelTier,
organizeChain,
TIER_LABEL,
tierOfRef,
parseModelRef,
type KeyInfo,
type ORModel,
} from "../lib/openrouter";
import { Marshmallow } from "./Marshmallow";
import {
createBranch,
DEFAULT_GH_CLIENT_ID,
fetchCommits,
fetchMyRepos,
GH_DEVICE_URL,
looksLikeTextFile,
parseRepoInput,
validateBranchName,
type GHCommitSummary,
type GHRepo,
type GHTreeItem,
type GHUser,
} from "../lib/github";
import { PRESETS } from "../lib/prompt";
import { ModelIcon, ProviderIcon, providerLabel, providerOf } from "./ModelIcon";
import {
  allProviderDefs,
  maskKey,
  providerDisplayName,
  providerRuntime,
  type ProviderDef,
} from "../lib/providers";
import type { AppMode, AttachedFile, PanelId, Settings } from "../lib/types";
import {
  ACCENT_PRESETS,
  applyAppPreferences,
  DEFAULT_ACCENT,
  hasAndroidLauncherIconBridge,
  nearestAccentPreset,
} from "../lib/appPreferences";
import { fuzzyScore, rustCoreStatus } from "../lib/rustCore";

export interface DeviceLoginStart {
  deviceCode: string;
  userCode: string;
  verificationUri: string;
  verificationUriComplete: string | null;
  expiresIn: number;
  interval: number;
}

export interface DeviceLoginPoll {
  status: "pending" | "slow_down" | "expired" | "denied" | "ok" | "error";
  message: string | null;
}

export interface PanelContext {
  /** Aba atual do app: Kaname (padrão) ou Kaname Code (completa). */
  mode: AppMode;
  settings: Settings;
  updateSettings: (patch: Partial<Settings>) => void;
  models: ORModel[];
  modelsLoading: boolean;
  modelsError: string | null;
  refreshModels: () => void;
  catalogs: Record<
    string,
    { models: ORModel[]; loading: boolean; error: string | null; updatedAt: number | null }
  >;
  providerKeys: Record<string, string>;
  setProviderKey: (providerId: string, key: string) => void;
  loadProviderCatalog: (providerId: string, force?: boolean) => Promise<ORModel[]>;
  useProvider: (providerId: string) => Promise<void>;
  testProvider: (
    providerId: string,
    keyOverride?: string,
  ) => Promise<{ modelCount: number; thumbnailCount: number }>;
  addCustomProvider: (input: {
    name: string;
    baseUrl: string;
    apiKey: string;
  }) => Promise<{ id: string; modelCount: number; thumbnailCount: number }>;
  updateCustomProvider: (
    id: string,
    input: { name: string; baseUrl: string; apiKey?: string },
  ) => Promise<{ modelCount: number; thumbnailCount: number }>;
  deleteCustomProvider: (id: string) => void;
  orKey: string;
  setOrKey: (key: string) => void;
  keyInfo: KeyInfo | null;
  keyChecking: boolean;
  keyError: string | null;
  checkKey: (key: string) => void;
  ghToken: string;
  setGhToken: (token: string) => void;
  ghUser: GHUser | null;
  ghUserError: string | null;
  /** Client ID próprio do OAuth App ("" = padrão). */
  ghClientId: string;
  setGhClientId: (clientId: string) => void;
  ghLogout: () => void;
  startGithubLogin: () => Promise<DeviceLoginStart>;
  pollGithubLogin: (deviceCode: string) => Promise<DeviceLoginPoll>;
  repoInfo: GHRepo | null;
  branches: string[];
  connectRepo: (fullName: string) => Promise<void>;
  disconnectRepo: () => void;
  setBranch: (branch: string) => void;
  activeSessionTitle: string;
  tree: GHTreeItem[];
  treeLoading: boolean;
  treeError: string | null;
  loadTree: () => void;
  attached: AttachedFile[];
  attachFile: (path: string) => Promise<void>;
  detachFile: (path: string) => void;
  sessions: { id: number; title: string; repo: string | null; branch: string | null; messageCount: number; updatedAt: string }[];
  activeSessionId: number | null;
  openSession: (id: number) => void;
  renameSession: (id: number, title: string) => void;
  searchSessions: (
    query: string,
  ) => Promise<{ session: PanelContext["sessions"][number]; snippet: string }[]>;
  newSession: () => void;
  deleteSession: (id: number) => void;
  closePanel: () => void;
  openPanel: (panel: PanelId) => void;
  note: (text: string, kind?: "info" | "warn" | "error" | "tool" | "success") => void;
  /** Lista tudo que vai no .zip do código-fonte (nada escondido). */
  listSourceFiles: () => Promise<{ path: string; bytes: number }[]>;
  /** Baixa o código-fonte COMPLETO do app em .zip. */
  exportSourceCode: () => Promise<{ fileCount: number; zipBytes: number }>;
}

export function Sheet({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  return (
    <div className="kc-scrim fixed inset-0 z-40 flex items-end justify-center bg-black/55 sm:items-center" role="dialog" aria-label={title}>
      <div className="kc-sheet kc-glass-strong flex max-h-[92dvh] w-full max-w-2xl flex-col overflow-hidden rounded-t-[30px] pb-safe sm:rounded-[30px]">
        <div className="flex items-center gap-2 px-4 pb-1 pt-3.5">
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar painel"
            className="kc-glass-lite flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[var(--dim)]"
          >
            <X size={19} />
          </button>
          <h2 className="min-w-0 flex-1 truncate text-center text-[14.5px] font-bold text-[var(--text)]">{title}</h2>
          <span className="flex h-9 w-9 shrink-0 items-center justify-center"><Marshmallow size={20} /></span>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3">{children}</div>
      </div>
    </div>
  );
}

function Badge({ children, tone = "dim" }: { children: ReactNode; tone?: "dim" | "pink" | "green" | "amber" | "cyan" }) {
  const colors = {
    dim: "border-[var(--border)] text-[var(--dim)]",
    pink: "border-[var(--accent-deep)] text-[var(--accent-soft)]",
    green: "border-[rgba(126,226,168,0.4)] text-[var(--green)]",
    amber: "border-[rgba(255,212,121,0.4)] text-[var(--amber)]",
    cyan: "border-[rgba(143,216,232,0.4)] text-[var(--cyan)]",
  } as const;
  return (
    <span className={`inline-block rounded border px-1 py-px text-[10px] leading-tight ${colors[tone]}`}>
      {children}
    </span>
  );
}

export function modelBadges(m: ORModel): ReactNode {
  return (
    <span className="flex flex-wrap gap-1">
      {m.free ? (
        <Badge tone="green">GRÁTIS</Badge>
      ) : m.priceKnown ? (
        <Badge>{formatPricePerMillion(m.promptPrice)} in</Badge>
      ) : (
        <Badge>Preço não informado</Badge>
      )}
      {!m.free && m.priceKnown && <Badge>{formatPricePerMillion(m.completionPrice)} out</Badge>}
      <Badge tone={modelTier(m) === "elite" ? "pink" : modelTier(m) === "intermediario" ? "amber" : "dim"}>
        {TIER_LABEL[modelTier(m)]}
      </Badge>
      <Badge tone="cyan">ctx {formatContext(m.contextLength)}</Badge>
      {m.inputModalities.includes("image") && <Badge tone="pink">Visão</Badge>}
      {m.supportedParameters.includes("tools") && <Badge>Ferramentas</Badge>}
      {m.reasoningEfforts && m.reasoningEfforts.length > 0 && <Badge tone="amber">Raciocínio</Badge>}
    </span>
  );
}

// ---------- Modelos: biblioteca + provedores ----------

type ModelFilter = "todos" | "extras" | "gratis" | "codigo" | "rapidos" | "visao" | "baratos";

function ProviderTabs({
  tab,
  setTab,
}: {
  tab: "biblioteca" | "provedores";
  setTab: (tab: "biblioteca" | "provedores") => void;
}) {
  return (
    <div
      className="mb-3 grid grid-cols-2 gap-1 rounded-full bg-[var(--surface)] p-1"
      role="tablist"
      aria-label="Biblioteca de modelos e provedores"
    >
      {(
        [
          ["biblioteca", "Biblioteca"],
          ["provedores", "Provedores"],
        ] as const
      ).map(([id, label]) => (
        <button
          key={id}
          type="button"
          role="tab"
          aria-selected={tab === id}
          onClick={() => setTab(id)}
          className={`min-h-0 rounded-full px-3 py-2 text-[12.5px] font-bold ${
            tab === id
              ? "bg-[rgb(var(--accent-rgb)/0.18)] text-[var(--accent-soft)]"
              : "text-[var(--dim)] active:bg-[var(--surface-2)]"
          }`}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

export function ModelsPanel({ ctx }: { ctx: PanelContext }) {
  const [tab, setTab] = useState<"biblioteca" | "provedores">("biblioteca");
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<ModelFilter>("todos");
  const [family, setFamily] = useState<string | null>(null);
  const [apiProvider, setApiProvider] = useState<string | null>(null);
  const [limit, setLimit] = useState(240);
  const chain = ctx.settings.chain;
  const defs = useMemo(
    () => allProviderDefs(ctx.settings.customProviders),
    [ctx.settings.customProviders],
  );

  useEffect(() => {
    setLimit(240);
  }, [query, filter, family, apiProvider]);

  // todas as famílias do catálogo agregado, sem corte arbitrário
  const families = useMemo(() => {
    const counts = new Map<string, number>();
    for (const m of ctx.models.filter((x) => x.outputModalities.includes("text"))) {
      const p = providerOf(m.id, m.ownedBy);
      counts.set(p, (counts.get(p) ?? 0) + 1);
    }
    return [...counts.entries()]
      .map(([slug, count]) => ({ slug, count, label: providerLabel(slug) }))
      .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
  }, [ctx.models]);

  const filtered = useMemo(() => {
    if (filter === "extras") return [];
    let list = ctx.models.filter((m) => m.outputModalities.includes("text"));
    if (apiProvider) list = list.filter((m) => m.providerId === apiProvider);
    if (family) list = list.filter((m) => providerOf(m.id, m.ownedBy) === family);
    if (filter === "gratis") list = list.filter((m) => m.free);
    if (filter === "visao") list = list.filter((m) => m.inputModalities.includes("image"));
    if (filter === "baratos") {
      list = list.filter((m) => m.priceKnown && !m.free && m.promptPrice * 1_000_000 <= 1);
    }
    if (filter === "rapidos") {
      list = [...list].sort(
        (a, b) => (b.speedScore ?? 0) - (a.speedScore ?? 0) || modelScore(b) - modelScore(a),
      );
    } else if (filter === "codigo") {
      list = [...list].sort((a, b) => modelScore(b) - modelScore(a));
    } else {
      list = [...list].sort((a, b) => {
        const chainDiff =
          (chain.includes(a.id) ? chain.indexOf(a.id) : 999) -
          (chain.includes(b.id) ? chain.indexOf(b.id) : 999);
        if (chainDiff !== 0) return chainDiff;
        if (a.free !== b.free) return a.free ? -1 : 1;
        return modelScore(b) - modelScore(a);
      });
    }
    const q = query.trim().toLowerCase();
    if (q) {
      // trecho exato primeiro; fuzzy (núcleo Rust) depois — "glm53"
      // acha GLM 5.3, "cldops" acha Claude Opus
      list = list
        .map((m) => {
          const hay =
            `${m.id} ${m.remoteId ?? ""} ${m.name} ${prettyModelName(m)} ${m.providerLabel ?? ""} ${providerLabel(m.id, m.ownedBy)}`.toLowerCase();
          const exact = hay.includes(q);
          return { m, score: exact ? 10_000 : fuzzyScore(q, hay) };
        })
        .filter((entry) => entry.score >= 0)
        .sort((a, b) => b.score - a.score)
        .map((entry) => entry.m);
    }
    return list;
  }, [ctx.models, filter, family, apiProvider, query, chain]);

  const setPrimary = (model: ORModel) => {
    ctx.updateSettings({
      chain: chainWithNewPrimary(chain, model.id),
      // Kaname/Magically não são provedor de API: o provedor atual
      // continua o último conectado, para a biblioteca não quebrar
      ...(isKanameModelId(model.id) || isMagicallyModelId(model.id)
        ? {}
        : {
            activeProviderId:
              model.providerId ?? parseModelRef(model.id).providerId,
          }),
      onboarded: true,
    });
    ctx.note(
      isKanameModelId(model.id)
        ? "Kaname agora é o modelo principal (sem chave de provedor)."
        : `Modelo principal: ${prettyModelName(model)} (${providerDisplayName(model.providerId ?? "openrouter", ctx.settings.customProviders)})`,
      "success",
    );
    ctx.closePanel();
  };
  const toggleFallback = (id: string) => {
    if (chain.includes(id)) {
      if (chain.length <= 1) return;
      ctx.updateSettings({ chain: chain.filter((c) => c !== id) });
    } else {
      ctx.updateSettings({ chain: [...chain, id] });
    }
  };
  // A Kaname só vira reserva por este toque explícito: fora da cadeia,
  // entra no fim; já reserva, sai; principal, desce para o fim.
  const toggleKanameReserve = () => {
    const pos = chain.indexOf(KANAME_MODEL_ID);
    if (pos < 0) {
      if (chain.length === 0) return;
      ctx.updateSettings({ chain: [...chain, KANAME_MODEL_ID], onboarded: true });
      ctx.note("Kaname adicionada como reserva do fallback.", "success");
    } else if (pos === 0) {
      if (chain.length <= 1) return;
      ctx.updateSettings({
        chain: [...chain.filter((c) => c !== KANAME_MODEL_ID), KANAME_MODEL_ID],
      });
      ctx.note("Kaname agora fica de reserva do fallback.", "success");
    } else {
      ctx.updateSettings({ chain: chain.filter((c) => c !== KANAME_MODEL_ID) });
      ctx.note("Kaname removida da reserva do fallback.", "success");
    }
  };

  const filters: { id: ModelFilter; label: string }[] = [
    { id: "todos", label: "Todos" },
    { id: "extras", label: "Extras" },
    { id: "gratis", label: "Grátis" },
    { id: "codigo", label: "Bons para código" },
    { id: "rapidos", label: "Rápidos" },
    { id: "baratos", label: "Baratos" },
    { id: "visao", label: "Visão" },
  ];

  const kanamePos = chain.indexOf(KANAME_MODEL_ID);
  const magicallyPos = chain.indexOf(MAGICALLY_MODEL_ID);
  const q = query.trim().toLowerCase();
  const showKaname =
    filter !== "baratos" &&
    filter !== "rapidos" &&
    (!family || family === "kaname") &&
    (!apiProvider || apiProvider === "kaname") &&
    (!q || "kaname extra assistente".includes(q) || q.includes("kaname"));

  if (tab === "provedores") {
    return (
      <div>
        <ProviderTabs tab={tab} setTab={setTab} />
        <ProvidersSection ctx={ctx} />
      </div>
    );
  }

  return (
    <div>
      <ProviderTabs tab={tab} setTab={setTab} />
      <div className="mb-3 flex items-center justify-between rounded-[20px] bg-[var(--surface)] px-4 py-3">
        <span className="text-[13.5px] font-bold text-[var(--text)]">Esforço</span>
        <span className="flex items-center gap-1" role="group" aria-label="Esforço de raciocínio">
          {(
            [
              ["", "Padrão"],
              ["low", "Baixo"],
              ["medium", "Médio"],
              ["high", "Alto"],
            ] as const
          ).map(([value, label]) => (
            <button
              key={value || "padrao"}
              type="button"
              onClick={() => ctx.updateSettings({ reasoningEffort: value })}
              aria-pressed={ctx.settings.reasoningEffort === value}
              aria-label={`Esforço ${label}`}
              className={`min-h-0 rounded-full px-2.5 py-1.5 text-[11.5px] ${
                ctx.settings.reasoningEffort === value
                  ? "bg-[rgb(var(--accent-rgb)/0.18)] font-bold text-[var(--accent-soft)]"
                  : "text-[var(--dim)] active:bg-[var(--surface-2)]"
              }`}
            >
              {label}
            </button>
          ))}
        </span>
      </div>
      <p className="mb-3 text-[12px] leading-relaxed text-[var(--faint)]">
        Bate-papo simples responde no modo rápido, sem ferramentas. A cadeia pode misturar
        provedores: se um falhar, o próximo assume na hora.
      </p>
      {showKaname && (
        <div className="mb-3">
          <p className="mb-1.5 text-[11px] font-bold uppercase tracking-wide text-[var(--accent)]">
            Extras
          </p>
          <div className="rounded-[20px] border border-[var(--accent-deep)] bg-[rgb(var(--accent-rgb)/0.06)] p-3.5">
            <div className="flex items-start gap-3">
              <Marshmallow size={52} className="shrink-0" />
              <div className="min-w-0 flex-1">
                <p className="flex flex-wrap items-center gap-1.5 text-[14.5px] font-bold text-[var(--text)]">
                  Kaname
                  <Badge tone="pink">EXTRA</Badge>
                  <Badge tone="green">Sem chave</Badge>
                  {kanamePos === 0 ? (
                    <span className="rounded-full bg-[var(--accent)] px-1.5 py-0.5 text-[9.5px] font-bold text-[var(--on-accent)]">
                      Principal
                    </span>
                  ) : kanamePos > 0 ? (
                    <span className="rounded-full border border-[var(--amber)] px-1.5 py-0.5 text-[9.5px] font-bold text-[var(--amber)]">
                      Reserva {kanamePos}
                    </span>
                  ) : (
                    <Badge>Você escolhe</Badge>
                  )}
                </p>
                <p className="mt-1 text-[12.5px] leading-relaxed text-[var(--dim)]">
                  Respondo direto aqui no app, sem chave de provedor. Posso ser a modelo
                  principal ou ficar de reserva — só entro na cadeia se você escolher, e
                  só viro reserva se você tocar em reserva.
                </p>
                <span className="mt-2 flex flex-wrap gap-1">
                  <Badge tone="cyan">ctx {formatContext(KANAME_MODEL.contextLength)}</Badge>
                  <Badge tone="pink">Visão</Badge>
                  <Badge>Ferramentas</Badge>
                  <Badge tone="green">Não gasta créditos</Badge>
                </span>
              </div>
            </div>
            <div className="mt-3 grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setPrimary(KANAME_MODEL)}
                disabled={kanamePos === 0}
                aria-label="Usar a Kaname como modelo principal"
                aria-pressed={kanamePos === 0}
                className="flex items-center justify-center gap-1.5 rounded-full bg-[var(--accent)] px-3 py-2.5 text-[12.5px] font-bold text-[var(--on-accent)] disabled:opacity-60"
              >
                {kanamePos === 0 ? (
                  <>
                    <Check size={14} strokeWidth={3} /> Principal agora
                  </>
                ) : (
                  "Usar como principal"
                )}
              </button>
              <button
                type="button"
                onClick={toggleKanameReserve}
                disabled={
                  (kanamePos < 0 && chain.length === 0) ||
                  (kanamePos === 0 && chain.length <= 1)
                }
                aria-label={
                  kanamePos > 0
                    ? "Remover a Kaname da reserva do fallback"
                    : kanamePos === 0
                      ? "Mover a Kaname de principal para reserva do fallback"
                      : "Adicionar a Kaname como reserva do fallback"
                }
                aria-pressed={kanamePos > 0}
                className={`flex items-center justify-center gap-1.5 rounded-full px-3 py-2.5 text-[12.5px] font-bold disabled:opacity-40 ${
                  kanamePos > 0
                    ? "border border-[var(--amber)] text-[var(--amber)]"
                    : "border border-[var(--accent-deep)] text-[var(--accent-soft)]"
                }`}
              >
                {kanamePos > 0 ? (
                  <>
                    <Check size={14} strokeWidth={3} /> Reserva {kanamePos}
                  </>
                ) : kanamePos === 0 ? (
                  "Mover para reserva"
                ) : chain.length === 0 ? (
                  "Reserva (escolha um principal)"
                ) : (
                  <>
                    <Plus size={14} /> Adicionar como reserva
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}
      {showKaname && (
        <div className="mb-3">
          <div className="rounded-[20px] border border-[var(--accent)] bg-[rgb(var(--accent-rgb)/0.1)] p-3.5">
            <div className="flex items-start gap-3">
              <Marshmallow size={52} className="shrink-0" />
              <div className="min-w-0 flex-1">
                <p className="flex flex-wrap items-center gap-1.5 text-[14.5px] font-bold text-[var(--text)]">
                  Kaname Magically Mini 1
                  <Badge tone="pink">MODELO PRÓPRIO</Badge>
                  <Badge tone="green">Local · Sem chave</Badge>
                  <Badge>271–491 MB</Badge>
                  {magicallyPos >= 0 && (
                    <span className="rounded-full border border-[var(--amber)] px-1.5 py-0.5 text-[9.5px] font-bold text-[var(--amber)]">
                      {magicallyPos === 0 ? "Principal" : `Reserva ${magicallyPos}`}
                    </span>
                  )}
                </p>
                <p className="mt-1 text-[12.5px] leading-relaxed text-[var(--dim)]">
                  O modelo da casa: roda 100% no seu aparelho, adaptado pelo ambiente de
                  treino dele (código, diálogo, coragem e leituras da web). Pode ser o
                  principal.
                </p>
              </div>
            </div>
            <div className="mt-3 grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => {
                  ctx.updateSettings({
                    chain: chainWithNewPrimary(chain, MAGICALLY_MODEL_ID),
                  });
                  ctx.note("Kaname Magically Mini 1 agora é o modelo principal (local).", "success");
                }}
                aria-label="Usar o Kaname Magically Mini 1 como modelo principal"
                className="flex items-center justify-center gap-1.5 rounded-full bg-[var(--accent)] px-3 py-2.5 text-[12.5px] font-bold text-[var(--on-accent)]"
              >
                Usar como principal
              </button>
              <button
                type="button"
                onClick={() => ctx.openPanel("magically")}
                aria-label="Abrir o ambiente do Kaname Magically Mini 1"
                className="flex items-center justify-center gap-1.5 rounded-full border border-[var(--accent-deep)] px-3 py-2.5 text-[12.5px] font-bold text-[var(--accent-soft)]"
              >
                Baixar e treinar
              </button>
            </div>
            {magicallyPos > 0 && (
              <button
                type="button"
                onClick={() => toggleFallback(MAGICALLY_MODEL_ID)}
                aria-label="Remover o Kaname Magically Mini 1 da cadeia"
                className="mt-2 w-full rounded-full border border-[var(--border)] px-3 py-2 text-[12px] font-bold text-[var(--dim)]"
              >
                Remover da cadeia
              </button>
            )}
          </div>
        </div>
      )}
      <div className="mb-2 flex items-center gap-2 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3">
        <Search size={15} className="shrink-0 text-[var(--faint)]" />
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Buscar modelo, família ou provedor…"
          aria-label="Buscar modelo"
          className="h-10 min-w-0 flex-1 bg-transparent text-[13px] text-[var(--text)] outline-none placeholder:text-[var(--faint)]"
        />
        <button
          type="button"
          onClick={ctx.refreshModels}
          aria-label="Atualizar catálogos de modelos"
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded text-[var(--dim)] active:bg-[var(--surface-2)]"
        >
          <RefreshCw size={15} className={ctx.modelsLoading ? "animate-spin" : ""} />
        </button>
      </div>
      <div className="mb-2 flex flex-wrap gap-1.5">
        {filters.map((f) => (
          <button
            key={f.id}
            type="button"
            onClick={() => setFilter(f.id)}
            aria-pressed={filter === f.id}
            className={`rounded-full border px-3 py-1.5 text-[12px] ${
              filter === f.id
                ? "border-[var(--accent)] bg-[rgb(var(--accent-rgb)/0.15)] text-[var(--accent-soft)]"
                : "border-[var(--border)] text-[var(--dim)]"
            }`}
          >
            {f.label}
          </button>
        ))}
      </div>
      <p className="mb-1.5 text-[11px] font-bold uppercase tracking-wide text-[var(--faint)]">
        Provedor de API
      </p>
      <div className="mb-3 flex flex-wrap gap-1.5" aria-label="Filtrar por provedor de API">
        <button
          type="button"
          onClick={() => setApiProvider(null)}
          aria-pressed={apiProvider === null}
          className={`flex items-center gap-1.5 rounded-full border py-1 pl-2 pr-2.5 text-[11.5px] ${
            apiProvider === null
              ? "border-[var(--accent)] bg-[rgb(var(--accent-rgb)/0.15)] text-[var(--accent-soft)]"
              : "border-[var(--border)] text-[var(--dim)]"
          }`}
        >
          <LayoutGrid size={13} /> Todos
          <span className="text-[var(--faint)]">{ctx.models.length}</span>
        </button>
        {defs.map((def) => {
          const catalog = ctx.catalogs[def.id];
          const count = catalog?.models.length ?? 0;
          const active = ctx.settings.activeProviderId === def.id;
          return (
            <button
              key={def.id}
              type="button"
              onClick={() => {
                setApiProvider(apiProvider === def.id ? null : def.id);
                if (count === 0) {
                  void ctx.loadProviderCatalog(def.id).catch(() => undefined);
                }
              }}
              aria-pressed={apiProvider === def.id}
              aria-label={`Mostrar só modelos do ${def.label}${count ? ` (${count})` : ""}${active ? ", provedor atual" : ""}`}
              className={`flex items-center gap-1.5 rounded-full border py-1 pl-1 pr-2.5 text-[11.5px] ${
                apiProvider === def.id
                  ? "border-[var(--accent)] bg-[rgb(var(--accent-rgb)/0.15)] text-[var(--accent-soft)]"
                  : "border-[var(--border)] text-[var(--dim)]"
              }`}
            >
              <ProviderIcon providerId={def.id} slug={def.iconSlug} size={18} />
              {def.shortLabel}
              {catalog?.loading ? (
                <Loader2 size={11} className="animate-spin" />
              ) : count > 0 ? (
                <span className="text-[var(--faint)]">{count}</span>
              ) : ctx.providerKeys[def.id] ? (
                <span className="text-[var(--green)]">chave</span>
              ) : null}
            </button>
          );
        })}
      </div>
      {families.length > 0 && (
        <>
          <p className="mb-1.5 text-[11px] font-bold uppercase tracking-wide text-[var(--faint)]">
            Família do modelo
          </p>
          <div className="mb-3 flex flex-wrap gap-1.5" aria-label="Filtrar por família do modelo">
            <button
              type="button"
              onClick={() => setFamily(null)}
              aria-pressed={family === null}
              className={`flex items-center gap-1.5 rounded-full border py-1 pl-2 pr-2.5 text-[11.5px] ${
                family === null
                  ? "border-[var(--accent)] bg-[rgb(var(--accent-rgb)/0.15)] text-[var(--accent-soft)]"
                  : "border-[var(--border)] text-[var(--dim)]"
              }`}
            >
              <LayoutGrid size={13} /> Todas
            </button>
            {families.map((p) => (
              <button
                key={p.slug}
                type="button"
                onClick={() => setFamily(family === p.slug ? null : p.slug)}
                aria-pressed={family === p.slug}
                aria-label={`Mostrar só modelos da família ${p.label} (${p.count})`}
                className={`flex items-center gap-1.5 rounded-full border py-1 pl-1 pr-2.5 text-[11.5px] ${
                  family === p.slug
                    ? "border-[var(--accent)] bg-[rgb(var(--accent-rgb)/0.15)] text-[var(--accent-soft)]"
                    : "border-[var(--border)] text-[var(--dim)]"
                }`}
              >
                <ProviderIcon slug={p.slug} size={18} />
                {p.label}
                <span className="text-[var(--faint)]">{p.count}</span>
              </button>
            ))}
          </div>
        </>
      )}
      {ctx.modelsLoading && ctx.models.length === 0 && (
        <p className="flex items-center gap-2 py-6 text-[13px] text-[var(--dim)]">
          <Loader2 size={15} className="animate-spin text-[var(--accent)]" /> Buscando catálogos…
        </p>
      )}
      {ctx.modelsError && ctx.models.length === 0 && (
        <p className="rounded-xl border border-[rgba(255,122,122,0.4)] bg-[rgba(255,122,122,0.08)] p-3 text-[12.5px] text-[var(--red)]">
          {ctx.modelsError}
        </p>
      )}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {filtered.slice(0, limit).map((m) => {
          const pos = chain.indexOf(m.id);
          const isPrimary = pos === 0;
          const providerName = providerDisplayName(
            m.providerId ?? "openrouter",
            ctx.settings.customProviders,
          );
          return (
            <div
              key={m.id}
              className={`flex flex-col rounded-xl border p-2.5 [contain-intrinsic-size:auto_170px] [content-visibility:auto] ${
                isPrimary
                  ? "border-[var(--accent)] bg-[rgb(var(--accent-rgb)/0.1)]"
                  : pos > 0
                    ? "border-[var(--accent-deep)] bg-[var(--surface)]"
                    : "border-[var(--border)] bg-[var(--surface)]"
              }`}
            >
              <button
                type="button"
                onClick={() => setPrimary(m)}
                aria-label={`Usar ${prettyModelName(m)} do ${providerName} como modelo principal`}
                aria-pressed={isPrimary}
                className="flex min-w-0 flex-1 flex-col text-left"
              >
                <span className="flex items-start justify-between gap-1">
                  <ModelIcon model={m} size={42} />
                  {isPrimary ? (
                    <span className="flex items-center gap-0.5 rounded-full bg-[var(--accent)] px-1.5 py-0.5 text-[9.5px] font-bold text-[var(--on-accent)]">
                      <Check size={10} strokeWidth={3.5} /> Usando
                    </span>
                  ) : pos > 0 ? (
                    <span className="rounded-full border border-[var(--amber)] px-1.5 py-0.5 text-[9.5px] font-bold text-[var(--amber)]">
                      Reserva {pos}
                    </span>
                  ) : m.free ? (
                    <span className="rounded-full border border-[rgba(126,226,168,0.5)] px-1.5 py-0.5 text-[9.5px] font-bold text-[var(--green)]">
                      GRÁTIS
                    </span>
                  ) : null}
                </span>
                <span className="mt-2 line-clamp-2 min-h-[32px] text-[12.5px] font-bold leading-tight text-[var(--text)]">
                  {prettyModelName(m)}
                </span>
                <span className="mt-0.5 flex items-center gap-1 text-[10.5px] text-[var(--faint)]">
                  <ProviderIcon
                    providerId={m.providerId}
                    slug={defs.find((d) => d.id === m.providerId)?.iconSlug}
                    size={14}
                  />
                  <span className="truncate">{providerName}</span>
                </span>
                <span className="mt-1.5 flex flex-wrap gap-1">
                  <Badge tone="cyan">ctx {formatContext(m.contextLength)}</Badge>
                  {m.priceKnown && !m.free && (
                    <Badge>{formatPricePerMillion(m.promptPrice)} in</Badge>
                  )}
                  {(m.speedScore ?? 0) >= 28 && <Badge tone="green">Rápido</Badge>}
                  {m.inputModalities.includes("image") && <Badge tone="pink">Visão</Badge>}
                  {m.supportedParameters.includes("tools") && <Badge>Ferramentas</Badge>}
                  {m.reasoningEfforts && m.reasoningEfforts.length > 0 && (
                    <Badge tone="amber">Raciocínio</Badge>
                  )}
                </span>
              </button>
              <button
                type="button"
                onClick={() => toggleFallback(m.id)}
                aria-label={pos >= 0 ? `Remover ${prettyModelName(m)} da cadeia` : `Adicionar ${prettyModelName(m)} como fallback`}
                className={`mt-2 flex w-full items-center justify-center gap-1 rounded-xl border px-2 py-1.5 text-[11px] ${
                  pos >= 0
                    ? "border-[var(--border)] text-[var(--dim)]"
                    : "border-[var(--accent-deep)] text-[var(--accent-soft)] active:bg-[rgb(var(--accent-rgb)/0.1)]"
                }`}
              >
                {pos >= 0 ? (
                  <>
                    <Check size={12} /> Na cadeia
                  </>
                ) : (
                  <>
                    <Plus size={12} /> Fallback
                  </>
                )}
              </button>
            </div>
          );
        })}
      </div>
      {filtered.length > limit && (
        <button
          type="button"
          onClick={() => setLimit((value) => value + 240)}
          aria-label={`Mostrar mais modelos (${filtered.length - limit} restantes)`}
          className="mt-3 w-full rounded-full border border-[var(--border)] px-3 py-2.5 text-[12.5px] font-bold text-[var(--dim)] active:bg-[var(--surface)]"
        >
          Mostrar mais ({filtered.length - limit} restantes)
        </button>
      )}
      {filtered.length === 0 && !showKaname && !ctx.modelsLoading && (
        <div className="py-6 text-center">
          <p className="text-[13px] text-[var(--dim)]">
            {apiProvider && !ctx.providerKeys[apiProvider]
              ? "Esse provedor ainda não tem chave conectada neste aparelho."
              : "Nenhum modelo bate com essa busca."}
          </p>
          <button
            type="button"
            onClick={() => setTab("provedores")}
            className="mt-2 text-[12.5px] font-bold text-[var(--accent-soft)] underline decoration-dotted"
          >
            Abrir provedores
          </button>
        </div>
      )}
    </div>
  );
}

// ---------- Provedores e chaves ----------

function ProviderCard({ ctx, def }: { ctx: PanelContext; def: ProviderDef }) {
  const active = ctx.settings.activeProviderId === def.id;
  const savedKey = ctx.providerKeys[def.id] ?? "";
  const catalog = ctx.catalogs[def.id];
  const custom = ctx.settings.customProviders.find((p) => p.id === def.id);
  const [draft, setDraft] = useState("");
  const [nameDraft, setNameDraft] = useState(custom?.name ?? def.label);
  const [baseDraft, setBaseDraft] = useState(custom?.baseUrl ?? def.baseUrl);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirmRemoveKey, setConfirmRemoveKey] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [editing, setEditing] = useState(false);

  useEffect(() => {
    setNameDraft(custom?.name ?? def.label);
    setBaseDraft(custom?.baseUrl ?? def.baseUrl);
  }, [custom?.name, custom?.baseUrl, def.label, def.baseUrl]);

  const run = async (action: () => Promise<string>) => {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      setMessage(await action());
    } catch (err) {
      setError(err instanceof Error ? err.message : "Não consegui concluir.");
    } finally {
      setBusy(false);
    }
  };

  const saveAndTest = () =>
    run(async () => {
      const key = draft.trim();
      if (!key && def.requiresKey) throw new Error("Cole a chave primeiro.");
      if (key) ctx.setProviderKey(def.id, key);
      setDraft("");
      const result = await ctx.testProvider(def.id, key || undefined);
      return `Chave guardada neste aparelho. ${result.modelCount} modelos carregados${result.thumbnailCount ? `, ${result.thumbnailCount} com thumbnail` : ""}.`;
    });

  const testOnly = () =>
    run(async () => {
      const result = await ctx.testProvider(def.id);
      return `Conexão ok: ${result.modelCount} modelos${result.thumbnailCount ? `, ${result.thumbnailCount} com thumbnail` : ""}.`;
    });

  return (
    <div
      className={`rounded-[22px] border p-3.5 ${
        active
          ? "border-[var(--accent)] bg-[rgb(var(--accent-rgb)/0.07)]"
          : "border-[var(--border)] bg-[var(--surface)]"
      }`}
    >
      <div className="flex items-start gap-3">
        <ProviderIcon providerId={def.id} slug={def.iconSlug} size={44} />
        <div className="min-w-0 flex-1">
          <p className="flex flex-wrap items-center gap-1.5 text-[14.5px] font-bold text-[var(--text)]">
            {def.label}
            {active && <Badge tone="pink">Atual</Badge>}
            {savedKey ? (
              <Badge tone="green">Chave conectada</Badge>
            ) : def.requiresKey ? (
              <Badge tone="amber">Sem chave</Badge>
            ) : (
              <Badge>Chave opcional</Badge>
            )}
            {catalog?.models.length ? (
              <Badge tone="cyan">{catalog.models.length} modelos</Badge>
            ) : null}
          </p>
          <p className="mt-1 text-[12.5px] leading-relaxed text-[var(--dim)]">
            {def.description}
          </p>
          <p className="mt-1 break-all text-[11px] text-[var(--faint)]">
            {def.baseUrl}
            {savedKey ? ` · chave ${maskKey(savedKey)}` : ""}
          </p>
          {catalog?.error && (
            <p className="mt-1.5 text-[12px] leading-relaxed text-[var(--red)]">
              {catalog.error}
            </p>
          )}
        </div>
      </div>

      {custom && editing && (
        <div className="mt-3 space-y-2">
          <input
            value={nameDraft}
            onChange={(e) => setNameDraft(e.target.value)}
            placeholder="Nome do provedor"
            aria-label={`Nome do provedor ${def.label}`}
            className="h-11 w-full rounded-full border border-[var(--border)] bg-[var(--bg)] px-4 text-[13px] text-[var(--text)] outline-none placeholder:text-[var(--faint)] focus:border-[var(--accent)]"
          />
          <input
            value={baseDraft}
            onChange={(e) => setBaseDraft(e.target.value)}
            placeholder="https://api.exemplo.com/v1"
            aria-label={`Base URL do provedor ${def.label}`}
            autoCapitalize="off"
            autoCorrect="off"
            inputMode="url"
            className="h-11 w-full rounded-full border border-[var(--border)] bg-[var(--bg)] px-4 text-[13px] text-[var(--text)] outline-none placeholder:text-[var(--faint)] focus:border-[var(--accent)]"
          />
        </div>
      )}

      <div className="mt-3 flex gap-2">
        <input
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder={savedKey ? "Colar outra chave para trocar…" : def.keyPlaceholder}
          aria-label={`Chave de API do ${def.label}`}
          autoCapitalize="off"
          autoCorrect="off"
          type="password"
          className="h-11 min-w-0 flex-1 rounded-full border border-[var(--border)] bg-[var(--bg)] px-4 text-[13px] text-[var(--text)] outline-none placeholder:text-[var(--faint)] focus:border-[var(--accent)]"
        />
        <button
          type="button"
          disabled={busy || (!draft.trim() && def.requiresKey)}
          onClick={() => void saveAndTest()}
          aria-label={`Salvar e testar a chave do ${def.label}`}
          className="shrink-0 rounded-full bg-[var(--accent)] px-4 text-[12.5px] font-bold text-[var(--on-accent)] disabled:opacity-40"
        >
          {busy ? "Testando…" : "Salvar"}
        </button>
      </div>

      {message && <p className="mt-2 text-[12.5px] text-[var(--green)]">{message}</p>}
      {error && <p className="mt-2 text-[12.5px] leading-relaxed text-[var(--red)]">{error}</p>}

      <div className="mt-3 flex flex-wrap gap-1.5">
        <button
          type="button"
          disabled={busy || active}
          onClick={() =>
            void run(async () => {
              await ctx.useProvider(def.id);
              return `${def.label} agora é o provedor atual. As outras chaves continuam guardadas.`;
            })
          }
          aria-label={`Usar ${def.label} como provedor atual`}
          className="rounded-full border border-[var(--accent-deep)] px-3 py-2 text-[12px] font-bold text-[var(--accent-soft)] disabled:opacity-40"
        >
          {active ? "Provedor atual" : "Usar este provedor"}
        </button>
        <button
          type="button"
          disabled={busy || (def.requiresKey && !savedKey)}
          onClick={() => void testOnly()}
          aria-label={`Testar conexão com ${def.label} e atualizar modelos`}
          className="flex items-center gap-1.5 rounded-full border border-[var(--border)] px-3 py-2 text-[12px] text-[var(--dim)] disabled:opacity-40"
        >
          <RefreshCw size={13} className={busy || catalog?.loading ? "animate-spin" : ""} />
          Testar e atualizar
        </button>
        {def.keyUrl && (
          <a
            href={def.keyUrl}
            target="_blank"
            rel="noreferrer"
            aria-label={`Criar chave do ${def.label} no site oficial`}
            className="flex items-center gap-1.5 rounded-full border border-[var(--border)] px-3 py-2 text-[12px] text-[var(--cyan)]"
          >
            Criar chave <ExternalLink size={12} />
          </a>
        )}
        {custom && (
          <button
            type="button"
            onClick={() => setEditing((value) => !value)}
            aria-label={`Editar nome e Base URL do ${def.label}`}
            className="flex items-center gap-1.5 rounded-full border border-[var(--border)] px-3 py-2 text-[12px] text-[var(--dim)]"
          >
            <Pencil size={13} /> Editar
          </button>
        )}
        {savedKey &&
          (confirmRemoveKey ? (
            <>
              <button
                type="button"
                onClick={() => {
                  ctx.setProviderKey(def.id, "");
                  setConfirmRemoveKey(false);
                  setMessage("Chave removida só deste provedor.");
                }}
                aria-label={`Confirmar remover a chave do ${def.label}`}
                className="rounded-full bg-[var(--red)] px-3 py-2 text-[12px] font-bold text-[#2a0e0e]"
              >
                Remover chave
              </button>
              <button
                type="button"
                onClick={() => setConfirmRemoveKey(false)}
                className="rounded-full border border-[var(--border)] px-3 py-2 text-[12px] text-[var(--dim)]"
              >
                Voltar
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmRemoveKey(true)}
              aria-label={`Remover a chave do ${def.label}`}
              className="rounded-full border border-[var(--border)] px-3 py-2 text-[12px] text-[var(--red)]"
            >
              Remover chave
            </button>
          ))}
        {custom &&
          (confirmDelete ? (
            <>
              <button
                type="button"
                onClick={() => ctx.deleteCustomProvider(def.id)}
                aria-label={`Confirmar excluir o provedor ${def.label}`}
                className="rounded-full bg-[var(--red)] px-3 py-2 text-[12px] font-bold text-[#2a0e0e]"
              >
                Excluir provedor
              </button>
              <button
                type="button"
                onClick={() => setConfirmDelete(false)}
                className="rounded-full border border-[var(--border)] px-3 py-2 text-[12px] text-[var(--dim)]"
              >
                Voltar
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmDelete(true)}
              aria-label={`Excluir o provedor personalizado ${def.label}`}
              className="flex items-center gap-1.5 rounded-full border border-[var(--border)] px-3 py-2 text-[12px] text-[var(--red)]"
            >
              <Trash2 size={13} /> Excluir
            </button>
          ))}
      </div>

      {custom && editing && (
        <button
          type="button"
          disabled={busy}
          onClick={() =>
            void run(async () => {
              const result = await ctx.updateCustomProvider(def.id, {
                name: nameDraft,
                baseUrl: baseDraft,
                apiKey: draft.trim() || undefined,
              });
              setDraft("");
              setEditing(false);
              return `Provedor atualizado: ${result.modelCount} modelos${result.thumbnailCount ? `, ${result.thumbnailCount} com thumbnail` : ""}.`;
            })
          }
          aria-label={`Salvar alterações do provedor ${def.label}`}
          className="mt-2.5 w-full rounded-full bg-[var(--accent)] px-3 py-2.5 text-[12.5px] font-bold text-[var(--on-accent)] disabled:opacity-40"
        >
          {busy ? "Testando…" : "Salvar alterações e testar"}
        </button>
      )}
    </div>
  );
}

function AddCustomProvider({ ctx }: { ctx: PanelContext }) {
  const [name, setName] = useState("");
  const [baseUrl, setBaseUrl] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const add = async () => {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const result = await ctx.addCustomProvider({ name, baseUrl, apiKey });
      setMessage(
        `Provedor adicionado e ativo: ${result.modelCount} modelos puxados${result.thumbnailCount ? `, ${result.thumbnailCount} com thumbnail` : " (sem thumbnails no catálogo; uso a marca da família)"}.`,
      );
      setName("");
      setBaseUrl("");
      setApiKey("");
    } catch (err) {
      setError(
        err instanceof Error
          ? `${err.message} O provedor precisa ser compatível com a API da OpenAI e liberar acesso do navegador (CORS).`
          : "Não consegui adicionar o provedor.",
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="rounded-[22px] border border-dashed border-[var(--accent-deep)] bg-[rgb(var(--accent-rgb)/0.05)] p-3.5">
      <div className="flex items-start gap-3">
        <ProviderIcon slug="custom" size={44} />
        <div className="min-w-0 flex-1">
          <p className="text-[14.5px] font-bold text-[var(--text)]">
            Provedor personalizado
          </p>
          <p className="mt-1 text-[12.5px] leading-relaxed text-[var(--dim)]">
            Qualquer API compatível com a OpenAI. Eu puxo os modelos e as thumbnails que o
            catálogo informar.
          </p>
        </div>
      </div>
      <div className="mt-3 space-y-2">
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Nome, ex.: Meu servidor"
          aria-label="Nome do provedor personalizado"
          className="h-11 w-full rounded-full border border-[var(--border)] bg-[var(--bg)] px-4 text-[13px] text-[var(--text)] outline-none placeholder:text-[var(--faint)] focus:border-[var(--accent)]"
        />
        <input
          value={baseUrl}
          onChange={(e) => setBaseUrl(e.target.value)}
          placeholder="Base URL, ex.: https://api.exemplo.com/v1"
          aria-label="Base URL do provedor personalizado"
          autoCapitalize="off"
          autoCorrect="off"
          inputMode="url"
          className="h-11 w-full rounded-full border border-[var(--border)] bg-[var(--bg)] px-4 text-[13px] text-[var(--text)] outline-none placeholder:text-[var(--faint)] focus:border-[var(--accent)]"
        />
        <input
          value={apiKey}
          onChange={(e) => setApiKey(e.target.value)}
          placeholder="API key (se o provedor pedir)"
          aria-label="API key do provedor personalizado"
          autoCapitalize="off"
          autoCorrect="off"
          type="password"
          className="h-11 w-full rounded-full border border-[var(--border)] bg-[var(--bg)] px-4 text-[13px] text-[var(--text)] outline-none placeholder:text-[var(--faint)] focus:border-[var(--accent)]"
        />
      </div>
      <p className="mt-2 text-[11.5px] leading-relaxed text-[var(--faint)]">
        A chave vai direto deste aparelho para a Base URL informada. Só use provedor em que
        você confia.
      </p>
      {message && <p className="mt-2 text-[12.5px] text-[var(--green)]">{message}</p>}
      {error && <p className="mt-2 text-[12.5px] leading-relaxed text-[var(--red)]">{error}</p>}
      <button
        type="button"
        disabled={busy || !baseUrl.trim()}
        onClick={() => void add()}
        aria-label="Adicionar provedor personalizado e puxar os modelos"
        className="mt-3 flex w-full items-center justify-center gap-1.5 rounded-full bg-[var(--accent)] px-3 py-2.5 text-[12.5px] font-bold text-[var(--on-accent)] disabled:opacity-40"
      >
        {busy ? <Loader2 size={14} className="animate-spin" /> : <Plus size={14} />}
        {busy ? "Puxando modelos…" : "Adicionar e puxar modelos"}
      </button>
    </div>
  );
}

export function ProvidersSection({ ctx }: { ctx: PanelContext }) {
  const defs = allProviderDefs(ctx.settings.customProviders);
  return (
    <div>
      <p className="mb-3 text-[12.5px] leading-relaxed text-[var(--dim)]">
        Cada provedor guarda a própria chave neste aparelho. Trocar o provedor atual não
        apaga nenhuma chave: voltar encontra tudo do jeitinho que estava. O fallback mistura
        provedores e troca na hora quando um modelo falha.
      </p>
      <div className="space-y-2.5">
        {defs.map((def) => (
          <ProviderCard key={def.id} ctx={ctx} def={def} />
        ))}
        <AddCustomProvider ctx={ctx} />
      </div>
    </div>
  );
}

export function ProvedoresPanel({ ctx }: { ctx: PanelContext }) {
  return (
    <div>
      <ProvidersSection ctx={ctx} />
      {ctx.mode === "code" && (
        <button
          type="button"
          onClick={() => ctx.openPanel("conta")}
          aria-label="Abrir conta e GitHub"
          className="mt-3 flex w-full items-center gap-3 rounded-[22px] bg-[var(--surface)] p-3.5 text-left active:bg-[var(--surface-2)]"
        >
          <ProviderIcon slug="github" size={40} />
          <span className="min-w-0 flex-1">
            <span className="block text-[13.5px] font-bold text-[var(--text)]">
              Conta e GitHub
            </span>
            <span className="block text-[12px] text-[var(--dim)]">
              {ctx.ghUser ? `@${ctx.ghUser.login} conectado` : "Entrar com o GitHub"}
            </span>
          </span>
          <ChevronRight size={17} className="shrink-0 text-[var(--faint)]" />
        </button>
      )}
    </div>
  );
}

// ---------- Fallback ----------

export function FallbackPanel({ ctx }: { ctx: PanelContext }) {
  const chain = ctx.settings.chain;
  const byId = useMemo(
    () =>
      new Map<string, ORModel>([
        [KANAME_MODEL_ID, KANAME_MODEL],
        [MAGICALLY_MODEL_ID, MAGICALLY_MODEL],
        ...ctx.models.map((m) => [m.id, m] as [string, ORModel]),
      ]),
    [ctx.models],
  );

  const move = (index: number, dir: -1 | 1) => {
    const next = [...chain];
    const target = index + dir;
    if (target < 0 || target >= next.length) return;
    const [item] = next.splice(index, 1);
    if (!item) return;
    next.splice(target, 0, item);
    ctx.updateSettings({ chain: next });
  };
  const remove = (id: string) => {
    if (chain.length <= 1) return;
    ctx.updateSettings({ chain: chain.filter((c) => c !== id) });
  };

  const catalogLoadedProviders = Object.entries(ctx.catalogs)
    .filter(([, c]) => c.updatedAt !== null && c.models.length > 0)
    .map(([providerId]) => providerId);
  const catalogUpdatedAt = Object.fromEntries(
    Object.entries(ctx.catalogs).map(([providerId, c]) => [providerId, c.updatedAt]),
  );
  const resolveProvider = (model: ORModel) =>
    providerRuntime(
      model.providerId ?? parseModelRef(model.id).providerId,
      ctx.settings.customProviders,
      ctx.providerKeys,
    );
  const chainModelsForHealth = chain.map((id) => {
    const known = byId.get(id);
    if (known) return { ...known, inCatalog: true };
    const { providerId, remoteId } = parseModelRef(id);
    return {
      id,
      remoteId,
      providerId,
      name: displayModelId(id),
      description: "",
      contextLength: 128_000,
      maxCompletionTokens: null,
      promptPrice: 0,
      completionPrice: 0,
      priceKnown: false,
      inputModalities: ["text"],
      outputModalities: ["text"],
      supportedParameters: ["tools"],
      reasoningEfforts: null,
      free: remoteId.endsWith(":free"),
      inCatalog: false,
    } satisfies ORModel;
  });
  const health = assessChain(chainModelsForHealth, {
    catalogLoadedProviders,
    catalogUpdatedAt,
    resolveProvider,
    requireTools: true,
    complex: true,
  });
  const healthById = new Map(health.map((h) => [h.model.id, h]));
  const sickCount = health.filter((h) => !h.eligible).length;

  const cleanOneTouch = () => {
    const result = cleanChainRefs(chain, byId, {
      catalogLoadedProviders,
      catalogUpdatedAt,
      resolveProvider,
    });
    if (result.removed.length === 0) {
      ctx.note(
        "Nada para limpar: nenhum modelo fora do catálogo, batch, roteador ou duplicado na cadeia. Quem está sem chave ou de castigo continua salvo e volta sozinho.",
        "info",
      );
      return;
    }
    ctx.updateSettings({ chain: result.chain });
    ctx.note(
      `Limpeza feita por você: saíram ${result.removed.length} entrada(s) — ${result.removed
        .map((r) => `${displayModelId(r.ref)} (${r.reason})`)
        .join("; ")}. Principal utilizável, Kaname no papel escolhido e suas outras escolhas ficaram.`,
      "success",
    );
  };

  const organize = (dropMuse: boolean) => {
    const result = organizeChain(chain, byId, { keepPrimary: !dropMuse, dropMuse });
    clearModelHealth();
    ctx.updateSettings({ chain: result.chain, chainTierCleaned: true });
    ctx.note(
      result.removed.length > 0
        ? `Cadeia organizada por nível (elite → intermediário → leve). Saíram ${result.removed.length} modelo(s) que não conversam, repetidos ou Muse.`
        : "Cadeia organizada por nível: melhores primeiro, intermediários depois, levinhos por último.",
      "success",
    );
  };

  return (
    <div>
      <p className="mb-3 text-[12.5px] leading-relaxed text-[var(--dim)]">
        Troca lisa por nível: primeiro os melhores (elite), depois os intermediários,
        por último os levinhos. Antes de cada mensagem o pré-voo pula quem está fora do
        catálogo, sem chave, sem ferramentas, batch, duplicado ou de castigo — sem apagar
        sua cadeia salva e com um resumo compacto só. A cascata tem orçamento de
        tentativas e tempo, e sempre termina com resposta ou explicação + continuar.
        {sickCount > 0
          ? ` Agora ${sickCount} entrada(s) seriam puladas numa tarefa de código.`
          : " Agora todas as entradas estão utilizáveis."}
      </p>
      <button
        type="button"
        onClick={cleanOneTouch}
        aria-label="Limpeza em um toque: tirar fora do catálogo, batch, roteadores e duplicados, preservando principal e suas escolhas"
        className="mb-2 w-full rounded-full bg-[var(--accent)] px-3 py-2.5 text-[12.5px] font-bold text-[var(--on-accent)]"
      >
        Limpeza em um toque (preserva principal e suas escolhas)
      </button>
      <div className="mb-3 grid grid-cols-2 gap-2">
        <button
          type="button"
          onClick={() => organize(false)}
          aria-label="Organizar a cadeia: melhores primeiro, depois intermediários, depois levinhos"
          className="rounded-full bg-[var(--accent)] px-3 py-2.5 text-[12.5px] font-bold text-[var(--on-accent)]"
        >
          Organizar por nível
        </button>
        <button
          type="button"
          onClick={() => organize(true)}
          aria-label="Limpar a cadeia: tirar Muse, modelos de música ou áudio e repetidos, e organizar por nível"
          className="rounded-full border border-[var(--accent-deep)] px-3 py-2.5 text-[12.5px] font-bold text-[var(--accent-soft)]"
        >
          Limpar e organizar
        </button>
      </div>
      <div className="space-y-1.5">
        {chain.map((id, i) => {
          const m = byId.get(id);
          const providerId = m?.providerId ?? parseModelRef(id).providerId;
          const providerName = providerDisplayName(
            providerId,
            ctx.settings.customProviders,
          );
          return (
            <div
              key={id}
              className={`flex items-center gap-2 rounded-xl border p-2.5 ${
                i === 0 ? "border-[var(--accent)] bg-[rgb(var(--accent-rgb)/0.08)]" : "border-[var(--border)] bg-[var(--surface)]"
              }`}
            >
              {m ? <ModelIcon model={m} size={36} /> : <ModelIcon modelId={id} size={36} />}
              <span className={`w-14 shrink-0 text-[11px] font-bold ${i === 0 ? "text-[var(--accent)]" : "text-[var(--amber)]"}`}>
                {i === 0 ? "Principal" : `Reserva ${i}`}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[13px] text-[var(--text)]">
                  {m ? prettyModelName(m) : prettyModelName(id)}
                </span>
                <span className="block text-[11px] leading-relaxed text-[var(--faint)]">
                  {isKanameModelId(id)
                    ? i === 0
                      ? "Extra · Sem chave · Principal escolhida por você"
                      : "Extra · Sem chave · Reserva escolhida por você"
                    : isMagicallyModelId(id)
                      ? "Modelo próprio · Local no aparelho · Sem chave"
                      : `${TIER_LABEL[m ? modelTier(m) : tierOfRef(id)]} · ${providerName}${m ? ` · Contexto ${formatContext(m.contextLength)} · ${m.free ? "Grátis" : m.priceKnown ? formatPricePerMillion(m.promptPrice) : "Preço não informado"}` : catalogLoadedProviders.includes(id.split("::")[0] ?? "") ? " · Fora do catálogo atual" : " · catálogo do provedor ainda não carregado"}${isMuseModelId(id) ? " · Muse (sai no Limpar)" : ""}`}
                </span>
                {(() => {
                  const entry = healthById.get(id);
                  if (!entry || entry.issues.length === 0) {
                    return (
                      <span className="mt-0.5 block text-[10.5px] font-bold text-[var(--green)]">
                        Saúde: utilizável
                      </span>
                    );
                  }
                  return (
                    <span
                      className={`mt-0.5 block text-[10.5px] font-bold ${
                        entry.eligible ? "text-[var(--amber)]" : "text-[var(--red)]"
                      }`}
                    >
                      Saúde: {entry.eligible ? "último recurso" : "pulado no pré-voo"} —{" "}
                      {entry.issues.map((issue) => issue.label).join("; ")}
                    </span>
                  );
                })()}
              </span>
              <button type="button" onClick={() => move(i, -1)} disabled={i === 0} aria-label={`Subir ${displayModelId(id)} na cadeia`} className="flex h-9 w-8 items-center justify-center rounded text-[var(--dim)] disabled:opacity-30 active:bg-[var(--surface-2)]">
                <ArrowUp size={15} />
              </button>
              <button type="button" onClick={() => move(i, 1)} disabled={i === chain.length - 1} aria-label={`Descer ${displayModelId(id)} na cadeia`} className="flex h-9 w-8 items-center justify-center rounded text-[var(--dim)] disabled:opacity-30 active:bg-[var(--surface-2)]">
                <ArrowDown size={15} />
              </button>
              <button type="button" onClick={() => remove(id)} disabled={chain.length <= 1} aria-label={`Remover ${displayModelId(id)} da cadeia`} className="flex h-9 w-8 items-center justify-center rounded text-[var(--red)] disabled:opacity-30 active:bg-[var(--surface-2)]">
                <Trash2 size={15} />
              </button>
            </div>
          );
        })}
        {chain.length === 0 && (
          <p className="py-4 text-[13px] text-[var(--dim)]">Cadeia vazia. Escolha modelos na biblioteca.</p>
        )}
      </div>
      <button
        type="button"
        onClick={() => ctx.openPanel("modelos")}
        className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl border border-[var(--accent-deep)] px-3 py-2.5 text-[13px] font-bold text-[var(--accent-soft)] active:bg-[rgb(var(--accent-rgb)/0.1)]"
      >
        <Plus size={15} /> Adicionar modelo
      </button>
    </div>
  );
}

// ---------- Login do GitHub por código (device flow) ----------

export function GithubLogin({ ctx }: { ctx: PanelContext }) {
  const [starting, setStarting] = useState(false);
  const [waiting, setWaiting] = useState<{
    deviceCode: string;
    userCode: string;
    url: string;
    expiresAt: number;
    interval: number;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [now, setNow] = useState(Date.now());
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [clientDraft, setClientDraft] = useState(ctx.ghClientId);
  const pollRef = useRef<{ cancelled: boolean }>({ cancelled: false });

  // contagem regressiva do código
  useEffect(() => {
    if (!waiting) return;
    const t = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(t);
  }, [waiting]);

  // fica perguntando ao GitHub se você já digitou o código
  useEffect(() => {
    if (!waiting) return;
    const state = { cancelled: false };
    pollRef.current = state;
    let interval = Math.max(5, waiting.interval);
    let timer: ReturnType<typeof setTimeout> | null = null;
    const tick = async () => {
      if (state.cancelled) return;
      if (Date.now() > waiting.expiresAt) {
        setWaiting(null);
        setError("O código venceu (vale 15 min). Gera um novo e digita rapidinho.");
        return;
      }
      try {
        const r = await ctx.pollGithubLogin(waiting.deviceCode);
        if (state.cancelled) return;
        if (r.status === "ok") {
          setWaiting(null);
          setError(null);
          return;
        }
        if (r.status === "expired" || r.status === "denied") {
          setWaiting(null);
          setError(r.message);
          return;
        }
        if (r.status === "slow_down") interval += 5;
        if (r.status === "error" && r.message) setError(r.message);
      } catch {
        /* rede falhou: tenta de novo no próximo ciclo */
      }
      if (!state.cancelled) timer = setTimeout(() => void tick(), interval * 1000);
    };
    timer = setTimeout(() => void tick(), interval * 1000);
    return () => {
      state.cancelled = true;
      if (timer) clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [waiting]);

  const start = async () => {
    setStarting(true);
    setError(null);
    setCopied(false);
    try {
      const r = await ctx.startGithubLogin();
      setNow(Date.now());
      setWaiting({
        deviceCode: r.deviceCode,
        userCode: r.userCode,
        url: r.verificationUriComplete ?? r.verificationUri ?? GH_DEVICE_URL,
        expiresAt: Date.now() + r.expiresIn * 1000,
        interval: r.interval,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Não consegui gerar o código de login.");
    } finally {
      setStarting(false);
    }
  };

  const cancel = () => {
    pollRef.current.cancelled = true;
    setWaiting(null);
    setError(null);
  };

  if (ctx.ghToken && !waiting) {
    return (
      <div className="mb-3 rounded-xl border border-[rgba(126,226,168,0.35)] bg-[rgba(126,226,168,0.06)] p-3">
        {ctx.ghUser ? (
          <p className="flex items-center gap-2 text-[12.5px] text-[var(--dim)]">
            <img src={ctx.ghUser.avatarUrl} alt="" className="h-7 w-7 rounded-full" />
            <span>
              conta Kaname Code ativa:{" "}
              <span className="font-bold text-[var(--text)]">@{ctx.ghUser.login}</span>
              <span className="block text-[11px] text-[var(--faint)]">
                via GitHub · {ctx.ghUser.publicRepos} repos públicos · privados e commit liberados
              </span>
            </span>
          </p>
        ) : (
          <p className="flex items-center gap-2 text-[12.5px] text-[var(--dim)]">
            <Loader2 size={15} className="animate-spin text-[var(--accent)]" />
            conferindo sua conta do GitHub…
          </p>
        )}
        {ctx.ghUserError && (
          <p className="mt-1.5 text-[12.5px] text-[var(--red)]">
            {ctx.ghUserError} Sai e entra de novo pelo código.
          </p>
        )}
        <button
          type="button"
          onClick={ctx.ghLogout}
          className="mt-2 flex items-center gap-1.5 text-[12px] text-[var(--red)]"
        >
          <LogOut size={13} /> sair da conta neste aparelho
        </button>
      </div>
    );
  }

  const remaining = waiting ? Math.max(0, Math.round((waiting.expiresAt - now) / 1000)) : 0;
  const mm = String(Math.floor(remaining / 60)).padStart(2, "0");
  const ss = String(remaining % 60).padStart(2, "0");

  return (
    <div className="mb-3 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3">
      <p className="flex items-center gap-2 text-[13px] font-bold text-[var(--text)]">
        <LogIn size={15} className="text-[var(--accent)]" /> Entrar com o GitHub
      </p>
      {!waiting ? (
        <>
          <p className="mt-1 text-[12.5px] leading-relaxed text-[var(--dim)]">
            Sem cadastro e sem colar token: o Kaname gera um{" "}
            <span className="text-[var(--text)]">código</span>, você abre o link no navegador,
            digita o código lá e pronto —{" "}
            <span className="text-[var(--text)]">
              sua conta do GitHub vira sua conta Kaname Code
            </span>
            , com seus repos (inclusive privados) e commits liberados.
          </p>
          <button
            type="button"
            onClick={() => void start()}
            disabled={starting}
            className="mt-2.5 flex w-full items-center justify-center gap-2 rounded-xl bg-[var(--accent)] px-3 py-3 text-[13.5px] font-bold text-[var(--on-accent)] disabled:opacity-50"
          >
            {starting ? <Loader2 size={16} className="animate-spin" /> : <LogIn size={16} />}
            {starting ? "gerando código…" : "entrar com GitHub (código)"}
          </button>
        </>
      ) : (
        <div className="mt-2">
          <p className="text-[12.5px] leading-relaxed text-[var(--dim)]">
            1. Abre o link no navegador e entra na sua conta do GitHub.
            <br />
            2. Digita este código lá:
          </p>
          <div className="mt-2 flex items-center gap-2">
            <p
              aria-label={`Código de login do GitHub: ${waiting.userCode}`}
              className="min-w-0 flex-1 rounded-xl border border-[var(--accent-deep)] bg-[rgb(var(--accent-rgb)/0.08)] px-3 py-3 text-center text-[26px] font-bold tracking-[0.18em] text-[var(--text)]"
            >
              {waiting.userCode}
            </p>
            <button
              type="button"
              aria-label="Copiar código de login"
              onClick={() => {
                void navigator.clipboard
                  ?.writeText(waiting.userCode)
                  .then(() => {
                    setCopied(true);
                    setTimeout(() => setCopied(false), 1600);
                  })
                  .catch(() => undefined);
              }}
              className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-[var(--border)] text-[var(--dim)] active:bg-[var(--surface-2)]"
            >
              {copied ? <Check size={17} className="text-[var(--green)]" /> : <Copy size={17} />}
            </button>
          </div>
          <a
            href={waiting.url}
            target="_blank"
            rel="noreferrer"
            className="mt-2 flex w-full items-center justify-center gap-2 rounded-xl bg-[var(--accent)] px-3 py-3 text-[13.5px] font-bold text-[var(--on-accent)]"
          >
            abrir github.com/login/device <ExternalLink size={15} />
          </a>
          <p className="mt-2 flex items-center gap-2 text-[12px] text-[var(--dim)]">
            <Loader2 size={13} className="animate-spin text-[var(--accent)]" />
            esperando você autorizar lá… o código vale por {mm}:{ss}
          </p>
          <button type="button" onClick={cancel} className="mt-1.5 text-[12px] text-[var(--faint)]">
            cancelar
          </button>
        </div>
      )}
      {error && <p className="mt-2 text-[12.5px] leading-relaxed text-[var(--red)]">{error}</p>}
      <button
        type="button"
        onClick={() => setShowAdvanced((v) => !v)}
        aria-expanded={showAdvanced}
        className="mt-2.5 text-[11.5px] text-[var(--faint)]"
      >
        {showAdvanced ? "▾" : "▸"} avançado: meu próprio OAuth App
      </button>
      {showAdvanced && (
        <div className="mt-1.5 text-[12px] leading-relaxed text-[var(--dim)]">
          <p>
            Por padrão o login usa o Client ID público do GitHub CLI, então na tela do GitHub o
            app aparece como <span className="text-[var(--text)]">“GitHub CLI”</span>. Se preferir
            ver <span className="text-[var(--text)]">Kaname Code</span>, cria um OAuth App em{" "}
            <a
              href="https://github.com/settings/applications/new"
              target="_blank"
              rel="noreferrer"
              className="text-[var(--cyan)] underline decoration-dotted"
            >
              github.com/settings/applications/new
            </a>{" "}
            (nome Kaname Code, URLs podem ser https://github.com), marca{" "}
            <span className="text-[var(--text)]">Enable Device Flow</span> e cola o Client ID
            aqui — uma vez só, fica neste aparelho.
          </p>
          <div className="mt-2 flex gap-2">
            <input
              value={clientDraft}
              onChange={(e) => setClientDraft(e.target.value)}
              placeholder={`Client ID (padrão: ${DEFAULT_GH_CLIENT_ID.slice(0, 8)}…)`}
              aria-label="Client ID do seu OAuth App do GitHub"
              autoCapitalize="off"
              autoCorrect="off"
              className="h-10 min-w-0 flex-1 rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 text-[12.5px] text-[var(--text)] outline-none placeholder:text-[var(--faint)] focus:border-[var(--accent)]"
            />
            <button
              type="button"
              onClick={() => ctx.setGhClientId(clientDraft.trim())}
              className="shrink-0 rounded-xl border border-[var(--accent-deep)] px-3 text-[12.5px] font-bold text-[var(--accent-soft)]"
            >
              salvar
            </button>
          </div>
          <p className="mt-1.5 text-[11.5px] text-[var(--faint)]">
            {ctx.ghClientId
              ? `usando seu Client ID ${ctx.ghClientId.slice(0, 8)}… — apaga e salva para voltar ao padrão.`
              : "usando o Client ID padrão (GitHub CLI)."}
          </p>
        </div>
      )}
    </div>
  );
}

// ---------- Lista dos meus repos (escolher repo) ----------

function MyReposPicker({
  ctx,
  onPick,
}: {
  ctx: PanelContext;
  onPick: (fullName: string) => Promise<void>;
}) {
  const [repos, setRepos] = useState<GHRepo[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [picking, setPicking] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      setRepos(await fetchMyRepos(ctx.ghToken));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Não consegui listar seus repos.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (ctx.ghToken) void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ctx.ghToken]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!repos) return [];
    return q
      ? repos.filter((r) =>
          `${r.fullName} ${r.description ?? ""} ${r.language ?? ""}`.toLowerCase().includes(q),
        )
      : repos;
  }, [repos, query]);

  if (!ctx.ghToken) return null;

  return (
    <div>
      <div className="mb-2 flex items-center gap-2">
        <p className="min-w-0 flex-1 text-[12.5px] font-bold text-[var(--text)]">
          meus repositórios{" "}
          {repos && <span className="font-normal text-[var(--faint)]">({repos.length})</span>}
        </p>
        <button
          type="button"
          onClick={() => void load()}
          disabled={loading}
          aria-label="Atualizar lista de repositórios"
          className="flex h-9 w-9 items-center justify-center rounded text-[var(--dim)] active:bg-[var(--surface-2)]"
        >
          <RefreshCw size={15} className={loading ? "animate-spin" : ""} />
        </button>
      </div>
      <div className="mb-2 flex items-center gap-2 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3">
        <Search size={15} className="shrink-0 text-[var(--faint)]" />
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Buscar repo…"
          aria-label="Buscar nos meus repositórios"
          autoCapitalize="off"
          autoCorrect="off"
          className="h-10 min-w-0 flex-1 bg-transparent text-[13px] text-[var(--text)] outline-none placeholder:text-[var(--faint)]"
        />
      </div>
      {loading && !repos && (
        <p className="flex items-center gap-2 py-4 text-[13px] text-[var(--dim)]">
          <Loader2 size={15} className="animate-spin text-[var(--accent)]" /> buscando seus repos
          no GitHub…
        </p>
      )}
      {error && (
        <p className="mb-2 rounded-xl border border-[rgba(255,122,122,0.4)] bg-[rgba(255,122,122,0.08)] p-3 text-[12.5px] text-[var(--red)]">
          {error}
        </p>
      )}
      <div className="max-h-[46dvh] space-y-1 overflow-y-auto pr-0.5">
        {filtered.map((r) => {
          const current = ctx.settings.repo === r.fullName;
          return (
            <button
              key={r.fullName}
              type="button"
              disabled={picking !== null}
              onClick={async () => {
                setPicking(r.fullName);
                setError(null);
                try {
                  await onPick(r.fullName);
                } catch (err) {
                  setError(
                    err instanceof Error ? err.message : "Não consegui escolher esse repo.",
                  );
                } finally {
                  setPicking(null);
                }
              }}
              aria-label={`Trabalhar no repo ${r.fullName} neste chat`}
              aria-pressed={current}
              className={`flex w-full items-center gap-2 rounded-xl border px-3 py-2.5 text-left disabled:opacity-60 ${
                current
                  ? "border-[var(--accent)] bg-[rgb(var(--accent-rgb)/0.1)]"
                  : "border-[var(--border)] bg-[var(--surface)] active:border-[var(--accent-deep)]"
              }`}
            >
              <FolderGit2
                size={16}
                className={`shrink-0 ${current ? "text-[var(--accent)]" : "text-[var(--faint)]"}`}
              />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[13px] font-bold text-[var(--text)]">
                  {r.fullName}{" "}
                  {r.private && <Lock size={11} className="inline text-[var(--amber)]" />}
                  {current && (
                    <span className="ml-1 rounded-full bg-[var(--accent)] px-1.5 py-0.5 text-[9.5px] font-bold text-[var(--on-accent)]">
                      neste chat
                    </span>
                  )}
                </span>
                <span className="block truncate text-[11px] text-[var(--faint)]">
                  {r.language ?? "—"} · {r.stars} estrelas · Branch {r.defaultBranch}
                  {r.description ? ` · ${r.description}` : ""}
                </span>
              </span>
              {picking === r.fullName ? (
                <Loader2 size={15} className="shrink-0 animate-spin text-[var(--accent)]" />
              ) : current ? (
                <Check size={15} className="shrink-0 text-[var(--accent)]" />
              ) : (
                <ChevronRight size={15} className="shrink-0 text-[var(--faint)]" />
              )}
            </button>
          );
        })}
        {repos && filtered.length === 0 && !loading && (
          <p className="py-4 text-center text-[12.5px] text-[var(--dim)]">
            nenhum repo bate com essa busca
          </p>
        )}
      </div>
    </div>
  );
}

// ---------- Escolher repo deste chat (botão +) ----------

export function RepoPickerPanel({ ctx }: { ctx: PanelContext }) {
  const [repoInput, setRepoInput] = useState("");
  const [connecting, setConnecting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const pick = async (fullName: string) => {
    await ctx.connectRepo(fullName);
    ctx.closePanel();
  };

  const pickManual = async () => {
    const fullName = parseRepoInput(repoInput);
    if (!fullName) {
      setError("Formato esperado: dono/repo (ou cole a URL do GitHub).");
      return;
    }
    setConnecting(true);
    setError(null);
    try {
      await pick(fullName);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Não consegui conectar nesse repo.");
    } finally {
      setConnecting(false);
    }
  };

  return (
    <div>
      <p className="mb-3 text-[12.5px] leading-relaxed text-[var(--dim)]">
        Escolhe o repo que <span className="text-[var(--text)]">este chat</span>
        {ctx.activeSessionTitle ? (
          <>
            {" "}
            (<span className="text-[var(--accent-soft)]">{ctx.activeSessionTitle}</span>)
          </>
        ) : null}{" "}
        vai trabalhar: o modelo lê os arquivos que você anexar dele e o botão aplicar commita
        nele. Cada chat guarda o seu repo — trocar de chat troca o repo junto.
      </p>

      {ctx.settings.repo ? (
        <div className="mb-3 rounded-xl border border-[var(--accent-deep)] bg-[rgb(var(--accent-rgb)/0.06)] p-3">
          <p className="flex items-center gap-2 text-[13.5px] font-bold text-[var(--text)]">
            <FolderGit2 size={16} className="text-[var(--accent)]" />
            <span className="min-w-0 truncate">{ctx.settings.repo}</span>
            {ctx.repoInfo?.private && <Lock size={13} className="shrink-0 text-[var(--amber)]" />}
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <label className="text-[11px] text-[var(--faint)]" htmlFor="repo-picker-branch">
              branch
            </label>
            <select
              id="repo-picker-branch"
              value={ctx.settings.branch ?? ctx.repoInfo?.defaultBranch ?? "main"}
              onChange={(e) => ctx.setBranch(e.target.value)}
              className="h-9 rounded border border-[var(--border)] bg-[var(--surface)] px-2 text-[12.5px] text-[var(--text)]"
            >
              {(ctx.branches.length > 0
                ? ctx.branches
                : [ctx.settings.branch ?? ctx.repoInfo?.defaultBranch ?? "main"]
              ).map((b) => (
                <option key={b} value={b}>
                  {b}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => ctx.openPanel("github")}
              className="text-[12px] text-[var(--cyan)]"
            >
              ver arquivos
            </button>
            <button
              type="button"
              onClick={() => {
                ctx.disconnectRepo();
                ctx.closePanel();
              }}
              className="ml-auto text-[12px] text-[var(--red)]"
            >
              trabalhar sem repo
            </button>
          </div>
        </div>
      ) : (
        <p className="mb-3 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3 text-[12.5px] text-[var(--dim)]">
          Este chat ainda está <span className="text-[var(--text)]">sem repo</span>. Escolhe um
          abaixo para ele trabalhar nele.
        </p>
      )}

      {ctx.ghToken ? (
        <MyReposPicker ctx={ctx} onPick={pick} />
      ) : (
        <div className="mb-3">
          <p className="mb-2 text-[12.5px] leading-relaxed text-[var(--dim)]">
            Entra no GitHub para ver <span className="text-[var(--text)]">seus repos</span> aqui
            (inclusive privados) e escolher com um toque. Sem entrar, dá para digitar um repo
            público abaixo.
          </p>
          <button
            type="button"
            onClick={() => ctx.openPanel("github")}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-[var(--accent)] px-3 py-3 text-[13.5px] font-bold text-[var(--on-accent)]"
          >
            <LogIn size={16} /> entrar com GitHub (código)
          </button>
        </div>
      )}

      <p className="mb-2 mt-4 text-[12.5px] font-bold text-[var(--text)]">
        ou digita um repo {ctx.ghToken ? "" : "público"}
      </p>
      <div className="flex gap-2">
        <input
          value={repoInput}
          onChange={(e) => setRepoInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") void pickManual();
          }}
          placeholder="dono/repo ou URL do GitHub"
          aria-label="Repositório do GitHub para este chat"
          autoCapitalize="off"
          autoCorrect="off"
          className="h-11 min-w-0 flex-1 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 text-[13px] text-[var(--text)] outline-none placeholder:text-[var(--faint)] focus:border-[var(--accent)]"
        />
        <button
          type="button"
          onClick={() => void pickManual()}
          disabled={connecting || !repoInput.trim()}
          className="shrink-0 rounded-xl bg-[var(--accent)] px-4 text-[13px] font-bold text-[var(--on-accent)] disabled:opacity-40"
        >
          {connecting ? "…" : "escolher"}
        </button>
      </div>
      {error && (
        <p className="mt-2 rounded-xl border border-[rgba(255,122,122,0.4)] bg-[rgba(255,122,122,0.08)] p-3 text-[12.5px] text-[var(--red)]">
          {error}
        </p>
      )}
    </div>
  );
}

// ---------- GitHub ----------

export function GithubPanel({ ctx }: { ctx: PanelContext }) {
  const [repoInput, setRepoInput] = useState("");
  const [connecting, setConnecting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fileQuery, setFileQuery] = useState("");
  const [attaching, setAttaching] = useState<string | null>(null);
  const [commits, setCommits] = useState<GHCommitSummary[]>([]);
  const [newBranch, setNewBranch] = useState("");
  const [creatingBranch, setCreatingBranch] = useState(false);

  const currentBranch = ctx.settings.branch ?? ctx.repoInfo?.defaultBranch ?? "main";
  const repoName = ctx.repoInfo?.fullName ?? null;
  useEffect(() => {
    if (!repoName) {
      setCommits([]);
      return;
    }
    let alive = true;
    fetchCommits(repoName, currentBranch, ctx.ghToken || null, 10)
      .then((rows) => {
        if (alive) setCommits(rows);
      })
      .catch(() => {
        if (alive) setCommits([]);
      });
    return () => {
      alive = false;
    };
  }, [repoName, currentBranch, ctx.ghToken]);

  const createNewBranch = async () => {
    if (!repoName) return;
    const name = newBranch.trim();
    const invalid = validateBranchName(name);
    if (invalid) {
      setError(`Branch inválida: ${invalid}`);
      return;
    }
    if (!ctx.ghToken) {
      setError("Para criar branch, entra no GitHub pelo código aqui em cima (/login).");
      return;
    }
    setCreatingBranch(true);
    setError(null);
    try {
      await createBranch(repoName, name, currentBranch, ctx.ghToken);
      setNewBranch("");
      ctx.setBranch(name);
      ctx.note(`⏺ GitHubCreateBranch(${name})\n⎿ criada a partir de ${currentBranch} e selecionada neste chat`, "success");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Não consegui criar a branch.");
    } finally {
      setCreatingBranch(false);
    }
  };

  const connect = async (input: string) => {
    const fullName = parseRepoInput(input);
    if (!fullName) {
      setError("Formato esperado: dono/repo (ou cole a URL do GitHub).");
      return;
    }
    setConnecting(true);
    setError(null);
    try {
      await ctx.connectRepo(fullName);
      setRepoInput("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Não consegui conectar nesse repo.");
      throw err;
    } finally {
      setConnecting(false);
    }
  };

  const files = useMemo(() => {
    const blobs = ctx.tree.filter((t) => t.type === "blob");
    const q = fileQuery.trim().toLowerCase();
    const list = q ? blobs.filter((t) => t.path.toLowerCase().includes(q)) : blobs;
    return list.slice(0, 200);
  }, [ctx.tree, fileQuery]);

  const attachedPaths = new Set(ctx.attached.map((a) => a.path));

  return (
    <div>
      <GithubLogin ctx={ctx} />

      {ctx.repoInfo ? (
        <div className="mb-3 rounded-xl border border-[var(--accent-deep)] bg-[rgb(var(--accent-rgb)/0.06)] p-3">
          <p className="flex items-center gap-2 text-[13.5px] font-bold text-[var(--text)]">
            <FolderGit2 size={16} className="text-[var(--accent)]" />
            {ctx.repoInfo.fullName}
            {ctx.repoInfo.private && <Lock size={13} className="text-[var(--amber)]" />}
          </p>
          {ctx.repoInfo.description && (
            <p className="mt-1 text-[12px] text-[var(--dim)]">{ctx.repoInfo.description}</p>
          )}
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <label className="text-[11px] text-[var(--faint)]" htmlFor="branch-select">Branch</label>
            <select
              id="branch-select"
              value={ctx.settings.branch ?? ctx.repoInfo.defaultBranch}
              onChange={(e) => ctx.setBranch(e.target.value)}
              className="h-9 rounded border border-[var(--border)] bg-[var(--surface)] px-2 text-[12.5px] text-[var(--text)]"
            >
              {(ctx.branches.length > 0 ? ctx.branches : [ctx.repoInfo.defaultBranch]).map((b) => (
                <option key={b} value={b}>{b}</option>
              ))}
            </select>
            <a
              href={`https://github.com/${ctx.repoInfo.fullName}`}
              target="_blank"
              rel="noreferrer"
              className="flex items-center gap-1 text-[12px] text-[var(--cyan)]"
            >
              abrir no GitHub <ExternalLink size={12} />
            </a>
            <button
              type="button"
              onClick={ctx.disconnectRepo}
              className="ml-auto text-[12px] text-[var(--red)]"
            >
              tirar deste chat
            </button>
          </div>
        </div>
      ) : null}

      {ctx.repoInfo && (
        <div className="mb-3 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3">
          <p className="flex items-center gap-2 text-[12.5px] font-bold text-[var(--text)]">
            <GitBranch size={14} className="text-[var(--accent)]" />
            branches e commits de {currentBranch}
          </p>
          <p className="mt-1 text-[11.5px] leading-relaxed text-[var(--faint)]">
            {ctx.branches.length > 0
              ? ctx.branches
                  .map((b) => `${b}${b === currentBranch ? " (atual)" : ""}${b === ctx.repoInfo?.defaultBranch ? " (padrão)" : ""}`)
                  .join(" · ")
              : "carregando branches…"}
          </p>
          <div className="mt-2 flex gap-2">
            <input
              value={newBranch}
              onChange={(e) => setNewBranch(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter") void createNewBranch(); }}
              placeholder="nova branch (ex.: feat/combate)"
              aria-label="Nome da nova branch"
              autoCapitalize="off"
              autoCorrect="off"
              className="h-10 min-w-0 flex-1 rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 text-[12.5px] text-[var(--text)] outline-none placeholder:text-[var(--faint)] focus:border-[var(--accent)]"
            />
            <button
              type="button"
              onClick={() => void createNewBranch()}
              disabled={creatingBranch || !newBranch.trim()}
              className="shrink-0 rounded-xl bg-[var(--accent)] px-3 text-[12.5px] font-bold text-[var(--on-accent)] disabled:opacity-40"
            >
              {creatingBranch ? "…" : "Criar branch"}
            </button>
          </div>
          {commits.length > 0 && (
            <div className="mt-3 space-y-1">
              <p className="text-[11px] font-bold text-[var(--dim)]">Commits recentes</p>
              {commits.map((c) => (
                <p key={c.sha} className="truncate text-[11.5px] text-[var(--dim)]">
                  <a href={c.htmlUrl} target="_blank" rel="noreferrer" className="text-[var(--cyan)]">
                    {c.sha.slice(0, 7)}
                  </a>{" "}
                  {c.message.split("\n")[0]} <span className="text-[var(--faint)]">· {c.author}</span>
                </p>
              ))}
            </div>
          )}
          <p className="mt-2 text-[11.5px] leading-relaxed text-[var(--faint)]">
            Na conversa, o modelo trabalha neste repo de verdade: pede para listar/ler
            arquivos, ver branches e commits, escrever, editar e commitar.
          </p>
        </div>
      )}

      <div className="mb-2 flex gap-2">
        <input
          value={repoInput}
          onChange={(e) => setRepoInput(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter") void connect(repoInput).catch(() => undefined); }}
          placeholder="dono/repo ou URL do GitHub"
          aria-label="Repositório do GitHub"
          autoCapitalize="off"
          autoCorrect="off"
          className="h-11 min-w-0 flex-1 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 text-[13px] text-[var(--text)] outline-none placeholder:text-[var(--faint)] focus:border-[var(--accent)]"
        />
        <button
          type="button"
          onClick={() => void connect(repoInput).catch(() => undefined)}
          disabled={connecting || !repoInput.trim()}
          className="shrink-0 rounded-xl bg-[var(--accent)] px-4 text-[13px] font-bold text-[var(--on-accent)] disabled:opacity-40"
        >
          {connecting ? "…" : "conectar"}
        </button>
      </div>

      {ctx.ghToken && (
        <div className="mb-3">
          <MyReposPicker ctx={ctx} onPick={connect} />
        </div>
      )}

      {error && (
        <p className="mb-2 rounded-xl border border-[rgba(255,122,122,0.4)] bg-[rgba(255,122,122,0.08)] p-3 text-[12.5px] text-[var(--red)]">
          {error}
        </p>
      )}

      {ctx.repoInfo && (
        <div>
          <p className="mb-2 mt-4 text-[12.5px] font-bold text-[var(--text)]">
            arquivos do repo{" "}
            <span className="font-normal text-[var(--faint)]">
              — toque em <Paperclip size={11} className="inline" /> para anexar ao contexto da conversa
            </span>
          </p>
          <div className="mb-2 flex items-center gap-2 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3">
            <Search size={15} className="shrink-0 text-[var(--faint)]" />
            <input
              value={fileQuery}
              onChange={(e) => setFileQuery(e.target.value)}
              placeholder="Filtrar arquivos…"
              aria-label="Filtrar arquivos do repositório"
              autoCapitalize="off"
              className="h-10 min-w-0 flex-1 bg-transparent text-[13px] text-[var(--text)] outline-none placeholder:text-[var(--faint)]"
            />
            <button
              type="button"
              onClick={ctx.loadTree}
              aria-label="Recarregar árvore de arquivos"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded text-[var(--dim)] active:bg-[var(--surface-2)]"
            >
              <RefreshCw size={15} className={ctx.treeLoading ? "animate-spin" : ""} />
            </button>
          </div>
          {ctx.treeLoading && (
            <p className="flex items-center gap-2 py-4 text-[13px] text-[var(--dim)]">
              <Loader2 size={15} className="animate-spin text-[var(--accent)]" /> lendo a árvore do repo…
            </p>
          )}
          {ctx.treeError && <p className="py-2 text-[12.5px] text-[var(--red)]">{ctx.treeError}</p>}
          <div className="space-y-0.5">
            {files.map((f) => {
              const isAttached = attachedPaths.has(f.path);
              const textOk = looksLikeTextFile(f.path, f.size);
              return (
                <div
                  key={f.path}
                  className={`flex items-center gap-2 rounded px-2 py-1.5 ${
                    isAttached ? "bg-[rgb(var(--accent-rgb)/0.1)]" : ""
                  }`}
                >
                  <FileCode2 size={14} className={`shrink-0 ${isAttached ? "text-[var(--accent)]" : "text-[var(--faint)]"}`} />
                  <span className="min-w-0 flex-1 truncate text-[12.5px] text-[var(--text)]">{f.path}</span>
                  <span className="shrink-0 text-[10.5px] text-[var(--faint)]">
                    {f.size !== null ? `${Math.max(1, Math.round(f.size / 1024))}k` : ""}
                  </span>
                  {isAttached ? (
                    <button
                      type="button"
                      onClick={() => ctx.detachFile(f.path)}
                      aria-label={`Desanexar ${f.path}`}
                      className="flex shrink-0 items-center gap-1 rounded border border-[var(--accent-deep)] px-2 py-1 text-[11px] text-[var(--accent-soft)]"
                    >
                      <Check size={12} /> anexado
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={!textOk || attaching === f.path}
                      onClick={async () => {
                        setAttaching(f.path);
                        try {
                          await ctx.attachFile(f.path);
                        } catch (err) {
                          setError(err instanceof Error ? err.message : "Não consegui anexar.");
                        } finally {
                          setAttaching(null);
                        }
                      }}
                      aria-label={`Anexar ${f.path} ao contexto`}
                      className="flex shrink-0 items-center gap-1 rounded border border-[var(--border)] px-2 py-1 text-[11px] text-[var(--dim)] disabled:opacity-35"
                    >
                      {attaching === f.path ? <Loader2 size={12} className="animate-spin" /> : <Paperclip size={12} />}
                      {textOk ? "anexar" : "binário"}
                    </button>
                  )}
                </div>
              );
            })}
            {!ctx.treeLoading && files.length === 0 && (
              <p className="py-4 text-center text-[12.5px] text-[var(--dim)]">Nenhum arquivo encontrado.</p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

// ---------- Sistema (prompt) ----------

export function SistemaPanel({ ctx }: { ctx: PanelContext }) {
  const s = ctx.settings;
  const [showCustom, setShowCustom] = useState(s.customPrompt.trim().length > 0);
  const activePreset = PRESETS.find((p) => p.id === s.presetId) ?? PRESETS[0];

  return (
    <div className="space-y-4">
      <div>
        <p className="mb-2 text-[12.5px] font-bold text-[var(--text)]">Modo do agente</p>
        <div className="space-y-1.5">
          {PRESETS.map((p) => {
            const active = s.presetId === p.id && !s.customPrompt.trim();
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => ctx.updateSettings({ presetId: p.id, customPrompt: "" })}
                aria-pressed={active}
                className={`w-full rounded-xl border p-2.5 text-left ${
                  active
                    ? "border-[var(--accent)] bg-[rgb(var(--accent-rgb)/0.08)]"
                    : "border-[var(--border)] bg-[var(--surface)]"
                }`}
              >
                <span className="block text-[13px] font-bold text-[var(--text)]">
                  {active && <span className="text-[var(--accent)]">● </span>}
                  {p.nome}
                </span>
                <span className="block text-[11.5px] text-[var(--dim)]">{p.desc}</span>
              </button>
            );
          })}
        </div>
        <details className="mt-2 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3">
          <summary className="cursor-pointer text-[12px] text-[var(--accent-soft)]">
            ver o prompt de sistema atual ({(s.customPrompt.trim() || activePreset?.prompt || "").length.toLocaleString("pt-BR")} caracteres)
          </summary>
          <pre className="mt-2 max-h-72 overflow-y-auto whitespace-pre-wrap text-[11.5px] leading-relaxed text-[var(--dim)]">
            {s.customPrompt.trim() || activePreset?.prompt}
          </pre>
        </details>
      </div>

      <div>
        <label className="mb-1 block text-[12.5px] font-bold text-[var(--text)]" htmlFor="extra-instructions">
          instruções extras
        </label>
        <p className="mb-1.5 text-[11.5px] text-[var(--faint)]">
          Entram no fim do prompt de sistema, em toda conversa. Ex.: “responde sempre com exemplos em Luau”, “meu projeto usa Rojo”.
        </p>
        <textarea
          id="extra-instructions"
          value={s.extraInstructions}
          onChange={(e) => ctx.updateSettings({ extraInstructions: e.target.value })}
          rows={3}
          placeholder="instruções suas para o agente…"
          className="w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3 text-[13px] text-[var(--text)] outline-none placeholder:text-[var(--faint)] focus:border-[var(--accent)]"
        />
      </div>

      <div>
        <label className="mb-1 block text-[12.5px] font-bold text-[var(--text)]" htmlFor="kaname-md">
          KANAME.md — memória do projeto
        </label>
        <p className="mb-1.5 text-[11.5px] text-[var(--faint)]">
          Igual ao CLAUDE.md: descreva seu projeto, convenções e o que o agente nunca deve fazer. Vai junto em toda mensagem.
        </p>
        <textarea
          id="kaname-md"
          value={s.kanameMd}
          onChange={(e) => ctx.updateSettings({ kanameMd: e.target.value })}
          rows={5}
          placeholder={"# Meu projeto\n- Stack:...\n- Convenções:...\n- Nunca:..."}
          className="w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3 text-[13px] text-[var(--text)] outline-none placeholder:text-[var(--faint)] focus:border-[var(--accent)]"
        />
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div>
          <label className="mb-1 block text-[12px] font-bold text-[var(--text)]" htmlFor="temperature">
            criatividade (temperature): {s.temperature.toFixed(2)}
          </label>
          <input
            id="temperature"
            type="range"
            min={0}
            max={1.5}
            step={0.05}
            value={s.temperature}
            onChange={(e) => ctx.updateSettings({ temperature: Number(e.target.value) })}
            className="w-full accent-[#f27dab]"
          />
          <p className="text-[10.5px] text-[var(--faint)]">0 = preciso · 1+ = inventivo. P/ código, 0.2–0.7.</p>
        </div>
        <div>
          <label className="mb-1 block text-[12px] font-bold text-[var(--text)]" htmlFor="max-tokens">
            teto de saída (tokens)
          </label>
          <select
            id="max-tokens"
            value={s.maxTokens}
            onChange={(e) => ctx.updateSettings({ maxTokens: Number(e.target.value) })}
            className="h-10 w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] px-2 text-[13px] text-[var(--text)]"
          >
            <option value={0}>Automático (teto do modelo)</option>
            <option value={2048}>2.048</option>
            <option value={4096}>4.096</option>
            <option value={8192}>8.192</option>
            <option value={16384}>16.384</option>
            <option value={32768}>32.768</option>
          </select>
        </div>
        <div>
          <label className="mb-1 block text-[12px] font-bold text-[var(--text)]" htmlFor="reasoning">
            Esforço de raciocínio
          </label>
          <select
            id="reasoning"
            value={s.reasoningEffort}
            onChange={(e) => ctx.updateSettings({ reasoningEffort: e.target.value })}
            className="h-10 w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] px-2 text-[13px] text-[var(--text)]"
          >
            <option value="">Padrão do modelo</option>
            <option value="low">Baixo (rápido)</option>
            <option value="medium">Médio</option>
            <option value="high">Alto (pensa mais)</option>
          </select>
          <p className="text-[10.5px] text-[var(--faint)]">Só em modelos com raciocínio.</p>
        </div>
      </div>

      <div>
        <button
          type="button"
          onClick={() => setShowCustom((v) => !v)}
          aria-expanded={showCustom}
          className="text-[12.5px] font-bold text-[var(--accent-soft)]"
        >
          {showCustom ? "▾" : "▸"} prompt de sistema personalizado (substitui o modo)
        </button>
        {showCustom && (
          <div className="mt-2">
            <textarea
              value={s.customPrompt}
              onChange={(e) => ctx.updateSettings({ customPrompt: e.target.value })}
              rows={8}
              placeholder="Escreva seu prompt de sistema inteiro aqui. Apague tudo para voltar ao modo escolhido acima."
              aria-label="Prompt de sistema personalizado"
              className="w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3 text-[12.5px] text-[var(--text)] outline-none placeholder:text-[var(--faint)] focus:border-[var(--accent)]"
            />
            {s.customPrompt.trim() && (
              <button
                type="button"
                onClick={() => ctx.updateSettings({ customPrompt: "" })}
                className="mt-1 text-[12px] text-[var(--red)]"
              >
                apagar e voltar ao modo {activePreset?.nome}
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

// ---------- Sessões ----------

// ---------- Conta Kaname Code (= conta do GitHub) ----------

export function ContaPanel({ ctx }: { ctx: PanelContext }) {
  const accountLogin = ctx.ghUser?.login ?? ctx.settings.accountLogin;
  const accountName = ctx.ghUser?.name ?? ctx.settings.accountName;
  const accountAvatar = ctx.ghUser?.avatarUrl ?? ctx.settings.accountAvatar;
  return (
    <div>
      {ctx.ghToken && accountLogin ? (
        <div className="mb-3 flex items-center gap-3.5 rounded-[24px] bg-[var(--surface)] p-4">
          {accountAvatar && (
            <img src={accountAvatar} alt="" className="h-14 w-14 shrink-0 rounded-full object-cover" />
          )}
          <div className="min-w-0 flex-1">
            <p className="truncate text-[16px] font-bold text-[var(--text)]">
              {accountName ?? accountLogin}
            </p>
            <p className="truncate text-[12.5px] text-[var(--dim)]">
              @{accountLogin} · conta Kaname Code via GitHub
            </p>
            {ctx.ghUser && (
              <p className="mt-0.5 text-[11.5px] text-[var(--faint)]">
                {ctx.ghUser.publicRepos} repos públicos · {ctx.ghUser.followers} seguidores
              </p>
            )}
          </div>
          <Marshmallow size={40} className="shrink-0" />
        </div>
      ) : (
        <div className="mb-3 flex flex-col items-center rounded-[24px] bg-[var(--surface)] p-5 text-center">
          <Marshmallow size={56} />
          <p className="mt-3 text-[15px] font-bold text-[var(--text)]">Sua conta Kaname Code</p>
          <p className="mt-1 max-w-[300px] text-[12.5px] leading-relaxed text-[var(--dim)]">
            Não tem cadastro separado: conectou o GitHub, essa vira sua conta Kaname Code —
            avatar, nome, seus repositórios e commits, tudo com a mesma conta.
          </p>
        </div>
      )}

      <GithubLogin ctx={ctx} />

      <div className="space-y-1.5">
        <button
          type="button"
          onClick={() => ctx.openPanel("repo")}
          aria-label="Escolher repositório deste chat"
          className="flex w-full items-center gap-3 rounded-[20px] bg-[var(--surface)] px-4 py-3.5 text-left text-[13.5px] font-bold text-[var(--text)] active:bg-[var(--surface-2)]"
        >
          <FolderGit2 size={17} className="text-[var(--accent)]" />
          <span className="min-w-0 flex-1">
            Meus repositórios
            <span className="block truncate text-[11.5px] font-normal text-[var(--faint)]">
              {ctx.settings.repo
                ? `este chat: ${ctx.settings.repo}`
                : "escolher o repo que este chat trabalha"}
            </span>
          </span>
          <ChevronRight size={16} className="text-[var(--faint)]" />
        </button>
        <button
          type="button"
          onClick={() => ctx.openPanel("provedores")}
          aria-label="Provedores e chaves"
          className="flex w-full items-center gap-3 rounded-[20px] bg-[var(--surface)] px-4 py-3.5 text-left text-[13.5px] font-bold text-[var(--text)] active:bg-[var(--surface-2)]"
        >
          <KeyRound size={17} className="text-[var(--accent)]" />
          <span className="min-w-0 flex-1">
            Provedores e chaves
            <span className="block text-[11.5px] font-normal text-[var(--faint)]">
              {providerDisplayName(ctx.settings.activeProviderId, ctx.settings.customProviders)} atual
              {Object.values(ctx.providerKeys).filter(Boolean).length > 0
                ? ` · ${Object.values(ctx.providerKeys).filter(Boolean).length} chave(s) guardada(s)`
                : " · nenhuma chave conectada"}
            </span>
          </span>
          <ChevronRight size={16} className="text-[var(--faint)]" />
        </button>
        {ctx.ghUser && (
          <a
            href={ctx.ghUser.htmlUrl}
            target="_blank"
            rel="noreferrer"
            aria-label={`Abrir perfil @${ctx.ghUser.login} no GitHub`}
            className="flex w-full items-center gap-3 rounded-[20px] bg-[var(--surface)] px-4 py-3.5 text-[13.5px] font-bold text-[var(--text)] active:bg-[var(--surface-2)]"
          >
            <ExternalLink size={17} className="text-[var(--accent)]" />
            <span className="flex-1">Ver perfil no GitHub</span>
            <ChevronRight size={16} className="text-[var(--faint)]" />
          </a>
        )}
      </div>
      <p className="mt-3 px-1 text-[11.5px] leading-relaxed text-[var(--faint)]">
        O acesso do GitHub e as chaves dos provedores ficam só neste aparelho. Sair da conta aqui
        não apaga suas conversas.
      </p>
    </div>
  );
}

// ---------- Configurações ----------


// ---------- App Preferences (tema, Liquid Glass, cor) ----------

function AppPreferencesSection({ ctx }: { ctx: PanelContext }) {
  const { settings, updateSettings } = ctx;
  const [customColor, setCustomColor] = useState(settings.accentColor);
  const [rustStatus, setRustStatus] = useState(rustCoreStatus());

  useEffect(() => {
    setCustomColor(settings.accentColor);
  }, [settings.accentColor]);

  useEffect(() => {
    const timer = setTimeout(() => setRustStatus(rustCoreStatus()), 600);
    return () => clearTimeout(timer);
  }, []);

  const themeButton = (theme: "escuro" | "claro", label: string, Icon: typeof Moon) => {
    const active = settings.appTheme === theme;
    return (
      <button
        type="button"
        aria-pressed={active}
        aria-label={`Tema ${label.toLowerCase()}`}
        onClick={() => updateSettings({ appTheme: theme })}
        className={`flex flex-1 items-center justify-center gap-2 rounded-full px-3 py-2.5 text-[13px] font-bold ${
          active
            ? "bg-[var(--accent)] text-[var(--on-accent)]"
            : "text-[var(--dim)] active:bg-[var(--surface-2)]"
        }`}
      >
        <Icon size={16} /> {label}
      </button>
    );
  };

  return (
    <div className="mb-3 rounded-[24px] border border-[var(--border)] bg-[var(--surface)] p-4">
      <p className="flex items-center gap-2 text-[14.5px] font-bold text-[var(--text)]">
        <Palette size={18} className="text-[var(--accent)]" />
        App Preferences
      </p>
      <p className="mt-1 text-[12.5px] leading-relaxed text-[var(--dim)]">
        Tema, vidro e cor do app inteiro. Fica salvo entre aberturas.
      </p>

      <p className="mt-4 text-[12px] font-bold text-[var(--dim)]">Tema</p>
      <div
        className="mt-1.5 flex gap-1 rounded-full border border-[var(--border)] bg-[var(--bg)] p-1"
        role="group"
        aria-label="Tema do app"
      >
        {themeButton("escuro", "Escuro", Moon)}
        {themeButton("claro", "Claro", Sun)}
      </div>

      <div className="mt-4 flex items-center gap-3">
        <span className="min-w-0 flex-1">
          <span className="block text-[13px] font-bold text-[var(--text)]">Liquid Glass</span>
          <span className="block text-[11.5px] leading-relaxed text-[var(--faint)]">
            {settings.liquidGlass
              ? "Vidro translúcido com desfoque nos elementos flutuantes."
              : "Desligado: superfícies sólidas, sem desfoque — bem mais leve."}
          </span>
        </span>
        <button
          type="button"
          role="switch"
          aria-checked={settings.liquidGlass}
          aria-label="Liquid Glass"
          onClick={() => updateSettings({ liquidGlass: !settings.liquidGlass })}
          className={`relative h-8 w-14 shrink-0 rounded-full transition-colors ${
            settings.liquidGlass ? "bg-[var(--accent)]" : "bg-[var(--surface-2)]"
          }`}
        >
          <span
            aria-hidden
            className="absolute top-1 h-6 w-6 rounded-full bg-white shadow transition-all"
            style={{ left: settings.liquidGlass ? 26 : 4 }}
          />
        </button>
      </div>

      <p className="mt-4 text-[12px] font-bold text-[var(--dim)]">Cor de destaque</p>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        {ACCENT_PRESETS.map((preset) => {
          const active = settings.accentColor.toLowerCase() === preset.hex;
          return (
            <button
              key={preset.hex}
              type="button"
              aria-pressed={active}
              aria-label={`Cor ${preset.name}`}
              title={preset.name}
              onClick={() => updateSettings({ accentColor: preset.hex })}
              className="flex h-10 w-10 items-center justify-center rounded-full"
              style={{
                background: preset.hex,
                boxShadow: active
                  ? "0 0 0 2px var(--bg), 0 0 0 4px var(--text)"
                  : "inset 0 0 0 1px rgba(0,0,0,0.15)",
              }}
            >
              {active && <Check size={16} strokeWidth={3} className="text-black/60" />}
            </button>
          );
        })}
        <label
          className="relative flex h-10 w-10 cursor-pointer items-center justify-center overflow-hidden rounded-full border border-dashed border-[var(--faint)]"
          aria-label="Escolher cor personalizada"
          title="Cor personalizada"
        >
          <Palette size={16} className="pointer-events-none text-[var(--dim)]" />
          <input
            type="color"
            aria-label="Cor personalizada de destaque"
            value={customColor}
            onChange={(e) => {
              setCustomColor(e.target.value);
              // prévia ao vivo sem salvar a cada movimento do seletor
              // (o ícone do APK só troca quando a cor é salva, no blur)
              applyAppPreferences(
                { ...settings, accentColor: e.target.value },
                { syncLauncherIcon: false },
              );
            }}
            onBlur={(e) => updateSettings({ accentColor: e.target.value })}
            className="absolute inset-0 cursor-pointer opacity-0"
          />
        </label>
        <span className="text-[12px] text-[var(--faint)]">
          {settings.accentColor.toLowerCase() === DEFAULT_ACCENT
            ? "Rosa Kaname"
            : settings.accentColor}
        </span>
      </div>

      {hasAndroidLauncherIconBridge() && (
        <p className="mt-2.5 text-[11.5px] leading-relaxed text-[var(--faint)]">
          {ACCENT_PRESETS.some(
            (preset) => preset.hex === settings.accentColor.toLowerCase(),
          )
            ? "O ícone do app na tela inicial muda junto com a cor."
            : `O ícone do app na tela inicial muda junto com a cor. Como o Android não deixa gerar um ícone novo na hora, cor personalizada usa a cor pronta mais próxima no ícone: ${nearestAccentPreset(settings.accentColor).name}.`}
        </p>
      )}

      <div className="mt-3 flex items-center gap-2" aria-hidden>
        <span className="kc-bubble-user bg-[rgb(var(--accent-rgb)/0.16)] px-3 py-1.5 text-[12px] text-[var(--text)]">
          Assim fica o balão
        </span>
        <span className="rounded-full bg-[var(--accent)] px-3 py-1.5 text-[12px] font-bold text-[var(--on-accent)]">
          Botão
        </span>
        <span className="text-[12px] font-bold text-[var(--accent-soft)]">Destaque</span>
      </div>

      <p className="mt-3 text-[11.5px] leading-relaxed text-[var(--faint)]">
        {rustStatus === "rust"
          ? "Núcleo Rust ativo: busca em extensões, relevância, CRC32 e base64 compilados em WebAssembly."
          : rustStatus === "carregando"
            ? "Núcleo Rust carregando…"
            : "Núcleo Rust indisponível neste navegador: as mesmas rotinas rodam em JavaScript."}
      </p>
    </div>
  );
}

export function ConfiguracoesPanel({ ctx }: { ctx: PanelContext }) {
  const [exporting, setExporting] = useState(false);
  const [exported, setExported] = useState<{ fileCount: number; zipBytes: number } | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);
  const [sourceFiles, setSourceFiles] = useState<
    { path: string; bytes: number }[] | null
  >(null);
  const [showFiles, setShowFiles] = useState(false);

  const toggleFiles = async () => {
    setShowFiles((v) => !v);
    if (!sourceFiles) {
      try {
        setSourceFiles(await ctx.listSourceFiles());
      } catch {
        setSourceFiles([]);
      }
    }
  };

  const doExport = async () => {
    if (exporting) return;
    setExporting(true);
    setExportError(null);
    try {
      setExported(await ctx.exportSourceCode());
    } catch (err) {
      setExported(null);
      setExportError(
        err instanceof Error
          ? `Não consegui gerar o .zip: ${err.message}`
          : "Não consegui gerar o .zip. Tenta de novo.",
      );
    } finally {
      setExporting(false);
    }
  };

  const rows: { label: string; hint: string; panel: PanelId }[] = [
   ...(ctx.mode === "code"
      ? [
          {
            label: "Conta Kaname Code",
            hint: ctx.settings.accountLogin
              ? `@${ctx.settings.accountLogin} via GitHub`
              : "entrar com o GitHub",
            panel: "conta" as PanelId,
          },
        ]
      : []),
    {
      label: "Artefatos",
      hint: "sites e apps que abrem dentro do app",
      panel: "artefatos",
    },
    {
      label: "Ambiente interno",
      hint: "arquivos, executar, testar e construir",
      panel: "ambiente",
    },
    {
      label: "Provedores e chaves",
      hint: `${providerDisplayName(ctx.settings.activeProviderId, ctx.settings.customProviders)} atual · trocar não apaga chave`,
      panel: "provedores",
    },
    {
      label: "Prompt e parâmetros",
      hint: "modo do agente, KANAME.md, criatividade",
      panel: "sistema",
    },
    {
      label: "Modelos e fallback",
      hint: "biblioteca de todos os provedores + fallback instantâneo",
      panel: "modelos",
    },
    { label: "Ajuda e comandos", hint: "todos os comandos do terminal", panel: "ajuda" },
  ];

  return (
    <div>
      <AppPreferencesSection ctx={ctx} />
      <div className="mb-3 rounded-[24px] border border-[var(--accent-deep)] bg-[rgb(var(--accent-rgb)/0.06)] p-4">
        <p className="flex items-center gap-2 text-[14.5px] font-bold text-[var(--text)]">
          <FileCode2 size={18} className="text-[var(--accent)]" />
          Código-fonte (open source)
        </p>
        <p className="mt-1.5 text-[12.5px] leading-relaxed text-[var(--dim)]">
          O Kaname Code é open source. O .zip leva{" "}
          <span className="text-[var(--text)]">literalmente o app inteiro</span>: cada
          função, design, UI, cliente, servidor, migrações, documentação e imagens, do
          jeitinho que está rodando — nada limitado, nada escondido, com um{" "}
          <span className="text-[var(--text)]">MANIFESTO.txt</span> (tamanho e SHA-256 de
          cada arquivo) para conferir. Só não vai o que não é código: suas chaves, tokens,
          conversas, artefatos e o banco de dados.
        </p>
        <button
          type="button"
          onClick={() => void toggleFiles()}
          aria-expanded={showFiles}
          aria-label="Ver a lista de todos os arquivos que vão no ZIP do código-fonte"
          className="mt-2 text-[12.5px] font-bold text-[var(--accent-soft)] underline decoration-dotted"
        >
          {showFiles
            ? "esconder a lista de arquivos"
            : `Ver tudo que vai no .zip${sourceFiles ? ` (${sourceFiles.length} arquivos)` : ""}`}
        </button>
        {showFiles && (
          <div className="mt-2 max-h-56 overflow-y-auto rounded-2xl bg-[var(--code-bg)] p-3 font-mono text-[11px] leading-relaxed text-[var(--dim)]">
            {sourceFiles === null ? (
              <p className="flex items-center gap-2 font-sans text-[12px]">
                <Loader2 size={13} className="animate-spin text-[var(--accent)]" /> listando
                os arquivos…
              </p>
            ) : (
              sourceFiles.map((f) => (
                <p key={f.path} className="flex justify-between gap-3">
                  <span className="min-w-0 truncate">{f.path}</span>
                  <span className="shrink-0 text-[var(--faint)]">
                    {f.bytes > 0
                      ? `${Math.max(1, Math.round(f.bytes / 1024)).toLocaleString("pt-BR")} KB`
                      : "binário/gerado"}
                  </span>
                </p>
              ))
            )}
          </div>
        )}
        <button
          type="button"
          onClick={() => void doExport()}
          disabled={exporting}
          aria-label="Exportar o código-fonte do Kaname Code em ZIP"
          className="mt-3 flex w-full items-center justify-center gap-2 rounded-full bg-[var(--accent)] px-3 py-3 text-[13.5px] font-bold text-[var(--on-accent)] disabled:opacity-50"
        >
          {exporting ? (
            <>
              <Loader2 size={16} className="animate-spin" /> Gerando o .zip…
            </>
          ) : (
            <>
              <Download size={16} />{" "}
              {exported
                ? "Exportar o app inteiro de novo (.zip)"
                : "Exportar o app inteiro (.zip)"}
            </>
          )}
        </button>
        {exported && !exporting && (
          <p className="mt-2 flex items-center gap-1.5 text-[12px] text-[var(--green)]">
            <Check size={13} strokeWidth={3} /> baixado: {exported.fileCount} arquivos (app
            inteiro + manifesto) ·{" "}
            {Math.max(1, Math.round(exported.zipBytes / 1024)).toLocaleString("pt-BR")} KB
          </p>
        )}
        {exportError && <p className="mt-2 text-[12.5px] text-[var(--red)]">{exportError}</p>}
      </div>

      <div className="space-y-1.5">
        {rows.map((row) => (
          <button
            key={row.panel}
            type="button"
            onClick={() => ctx.openPanel(row.panel)}
            aria-label={row.label}
            className="flex w-full items-center gap-3 rounded-[20px] bg-[var(--surface)] px-4 py-3.5 text-left text-[13.5px] font-bold text-[var(--text)] active:bg-[var(--surface-2)]"
          >
            <span className="min-w-0 flex-1">
              {row.label}
              <span className="block truncate text-[11.5px] font-normal text-[var(--faint)]">
                {row.hint}
              </span>
            </span>
            <ChevronRight size={16} className="shrink-0 text-[var(--faint)]" />
          </button>
        ))}
      </div>
    </div>
  );
}

// ---------- Buscar nas conversas ----------

export function BuscaPanel({ ctx }: { ctx: PanelContext }) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<
    { session: PanelContext["sessions"][number]; snippet: string }[] | null
  >(null);
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const seqRef = useRef(0);

  useEffect(() => {
    const q = query.trim();
    if (q.length < 2) {
      setResults(null);
      setSearching(false);
      return;
    }
    const seq = ++seqRef.current;
    setSearching(true);
    const timer = setTimeout(() => {
      ctx
        .searchSessions(q)
        .then((found) => {
          if (seqRef.current !== seq) return;
          setResults(found);
          setError(null);
        })
        .catch(() => {
          if (seqRef.current === seq) setError("Não consegui buscar agora. Tenta de novo.");
        })
        .finally(() => {
          if (seqRef.current === seq) setSearching(false);
        });
    }, 300);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query]);

  const list = results ?? ctx.sessions.map((session) => ({ session, snippet: "" }));
  return (
    <div>
      <div className="mb-3 flex items-center gap-2 rounded-full bg-[var(--surface)] px-4">
        <Search size={16} className="shrink-0 text-[var(--faint)]" />
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Buscar nas conversas…"
          aria-label="Buscar nas conversas"
          autoFocus
          className="h-11 min-w-0 flex-1 bg-transparent text-[13.5px] text-[var(--text)] outline-none placeholder:text-[var(--faint)]"
        />
        {searching && <Loader2 size={15} className="shrink-0 animate-spin text-[var(--accent)]" />}
      </div>
      {error && <p className="mb-2 text-[12.5px] text-[var(--red)]">{error}</p>}
      {results && results.length === 0 && !searching && (
        <p className="py-6 text-center text-[13px] text-[var(--dim)]">
          Nada encontrado para “{query.trim()}”.
        </p>
      )}
      <div className="space-y-1">
        {list.map(({ session, snippet }) => (
          <button
            key={session.id}
            type="button"
            onClick={() => {
              ctx.openSession(session.id);
              ctx.closePanel();
            }}
            aria-label={`Abrir conversa ${session.title}`}
            className={`block w-full rounded-[18px] px-4 py-3 text-left active:bg-[var(--surface-2)] ${
              session.id === ctx.activeSessionId ? "bg-[var(--surface-2)]" : "bg-[var(--surface)]"
            }`}
          >
            <span className="block truncate text-[13.5px] font-bold text-[var(--text)]">
              {session.title}
            </span>
            <span className="block truncate text-[11.5px] text-[var(--faint)]">
              {snippet ||
                `${session.messageCount} mensagens${session.repo ? ` · ${session.repo}` : ""}`}
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}

export function SessoesPanel({ ctx }: { ctx: PanelContext }) {
  const [confirmDelete, setConfirmDelete] = useState<number | null>(null);
  const [renaming, setRenaming] = useState<number | null>(null);
  const [renameDraft, setRenameDraft] = useState("");
  return (
    <div>
      <button
        type="button"
        onClick={() => {
          ctx.newSession();
          ctx.closePanel();
        }}
        className="mb-3 flex w-full items-center justify-center gap-2 rounded-xl bg-[var(--accent)] px-3 py-2.5 text-[13px] font-bold text-[var(--on-accent)]"
      >
        <Plus size={15} /> Nova conversa
      </button>
      <div className="space-y-1.5">
        {ctx.sessions.map((s) => {
          const active = s.id === ctx.activeSessionId;
          return (
            <div
              key={s.id}
              className={`flex items-center gap-2 rounded-xl border p-2.5 ${
                active ? "border-[var(--accent)] bg-[rgb(var(--accent-rgb)/0.08)]" : "border-[var(--border)] bg-[var(--surface)]"
              }`}
            >
              <button
                type="button"
                onClick={() => {
                  ctx.openSession(s.id);
                  ctx.closePanel();
                }}
                aria-label={`Abrir sessão ${s.title}`}
                className="min-w-0 flex-1 text-left"
              >
                <span className="block truncate text-[13px] text-[var(--text)]">
                  {active && <span className="text-[var(--accent)]">● </span>}
                  {s.title}
                </span>
                <span className="block text-[11px] text-[var(--faint)]">
                  {s.messageCount} mensagens
                  {s.repo ? ` · ⎇ ${s.repo}${s.branch ? `@${s.branch}` : ""}` : ""} ·{" "}
                  {new Date(s.updatedAt).toLocaleDateString("pt-BR", { day: "2-digit", month: "short" })}{" "}
                  {new Date(s.updatedAt).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}
                </span>
              </button>
              {renaming === s.id ? (
                <span className="flex shrink-0 items-center gap-1">
                  <input
                    value={renameDraft}
                    onChange={(e) => setRenameDraft(e.target.value)}
                    aria-label="Novo nome da conversa"
                    autoFocus
                    className="h-9 w-32 rounded-lg border border-[var(--border)] bg-[var(--bg)] px-2 text-[12.5px] text-[var(--text)] outline-none focus:border-[var(--accent)]"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      if (renameDraft.trim()) ctx.renameSession(s.id, renameDraft.trim());
                      setRenaming(null);
                    }}
                    aria-label="Salvar novo nome"
                    className="flex h-9 w-9 items-center justify-center rounded-lg bg-[var(--accent)] text-[var(--on-accent)]"
                  >
                    <Check size={15} strokeWidth={3} />
                  </button>
                </span>
              ) : confirmDelete === s.id ? (
                <span className="flex shrink-0 gap-1">
                  <button
                    type="button"
                    onClick={() => {
                      ctx.deleteSession(s.id);
                      setConfirmDelete(null);
                    }}
                    className="rounded bg-[var(--red)] px-2 py-1.5 text-[11px] font-bold text-[#2a0e0e]"
                  >
                    Apagar
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDelete(null)}
                    className="rounded border border-[var(--border)] px-2 py-1.5 text-[11px] text-[var(--dim)]"
                  >
                    Voltar
                  </button>
                </span>
              ) : (
                <span className="flex shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      setRenaming(s.id);
                      setRenameDraft(s.title);
                    }}
                    aria-label={`Renomear sessão ${s.title}`}
                    className="flex h-9 w-9 items-center justify-center rounded text-[var(--faint)] active:bg-[var(--surface-2)]"
                  >
                    <Pencil size={14} />
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDelete(s.id)}
                    aria-label={`Apagar sessão ${s.title}`}
                    className="flex h-9 w-9 items-center justify-center rounded text-[var(--faint)] active:bg-[var(--surface-2)]"
                  >
                    <Trash2 size={15} />
                  </button>
                </span>
              )}
            </div>
          );
        })}
        {ctx.sessions.length === 0 && (
          <p className="py-4 text-center text-[13px] text-[var(--dim)]">Nenhuma conversa ainda.</p>
        )}
      </div>
    </div>
  );
}

// ---------- Chaves ----------

export function ChavesPanel({ ctx }: { ctx: PanelContext }) {
  const [ghDraft, setGhDraft] = useState("");
  const hasAnyKey = Object.values(ctx.providerKeys).some(Boolean);

  return (
    <div className="space-y-5">
      <p className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3 text-[12px] leading-relaxed text-[var(--dim)]">
        <KeyRound size={13} className="mr-1 inline text-[var(--accent)]" />
        {ctx.mode === "code" ? (
          <>
            Sua conta Kaname Code é a do GitHub (em /conta). As chaves dos provedores ficam{" "}
            <span className="text-[var(--text)]">só neste aparelho</span> e vão direto do
            navegador para cada provedor. Pelo servidor do app passam a internet dos agentes
            (busca/leitura/API), a troca do código de login do GitHub e a conversa quando você
            usa a Kaname como modelo extra.
          </>
        ) : (
          <>
            Você está na aba <span className="text-[var(--text)]">Kaname</span> (a padrão,
            sem GitHub e sem extensões). As chaves dos provedores ficam{" "}
            <span className="text-[var(--text)]">só neste aparelho</span> e vão direto do
            navegador para cada provedor. GitHub e extensões ficam na aba Kaname Code
            (menu, aba Kaname Code).
          </>
        )}
      </p>

      {!hasAnyKey && (
        <div className="rounded-xl border border-[var(--accent-deep)] bg-[rgb(var(--accent-rgb)/0.07)] p-3 text-[12.5px] leading-relaxed text-[var(--dim)]">
          <p>
            <span className="font-bold text-[var(--text)]">Sem chave também dá.</span> Nos{" "}
            <span className="text-[var(--accent-soft)]">extras</span> dos modelos, usa a
            própria Kaname como modelo principal — ou deixa ela de reserva, se preferir:
            ela responde direto no app, sem gastar créditos, inclusive usando internet,
            artefatos e o ambiente interno{ctx.mode === "code" ? ", GitHub e plugins" : ""}.
            Ela só entra na cadeia se você escolher.
          </p>
          <button
            type="button"
            onClick={() => ctx.openPanel("modelos")}
            className="mt-2 rounded-full bg-[var(--accent)] px-4 py-2 text-[12.5px] font-bold text-[var(--on-accent)]"
          >
            Ver a Kaname nos modelos (extras)
          </button>
        </div>
      )}

      <ProvidersSection ctx={ctx} />

      {ctx.mode === "code" && (
      <div>
        <p className="mb-1 text-[13px] font-bold text-[var(--text)]">GitHub <span className="font-normal text-[var(--faint)]">(opcional)</span></p>
        {ctx.ghToken ? (
          <div className="rounded-xl border border-[rgba(126,226,168,0.35)] bg-[rgba(126,226,168,0.06)] p-3 text-[12.5px] text-[var(--dim)]">
            <p className="text-[var(--green)]">
              ● token conectado{ctx.ghUser ? ` · @${ctx.ghUser.login}` : ""} · {ctx.ghToken.slice(0, 7)}…
            </p>
            {ctx.ghUserError && <p className="mt-1 text-[var(--red)]">{ctx.ghUserError}</p>}
            <button type="button" onClick={ctx.ghLogout} className="mt-2 flex items-center gap-1.5 text-[12px] text-[var(--red)]">
              <LogOut size={13} /> sair do GitHub neste aparelho
            </button>
          </div>
        ) : (
          <>
            <button
              type="button"
              onClick={() => ctx.openPanel("github")}
              className="mb-3 flex w-full items-center justify-center gap-2 rounded-xl bg-[var(--accent)] px-3 py-3 text-[13.5px] font-bold text-[var(--on-accent)]"
            >
              <LogIn size={16} /> entrar com GitHub (código no navegador)
            </button>
            <p className="mb-2 text-[12px] leading-relaxed text-[var(--dim)]">
              Ou, se preferir colar um token: para repos privados e commitar pelo botão “aplicar”, crie um em{" "}
              <a
                href="https://github.com/settings/tokens/new?scopes=repo&description=Kaname%20Code"
                target="_blank"
                rel="noreferrer"
                className="text-[var(--cyan)] underline decoration-dotted"
              >
                github.com/settings/tokens
              </a>{" "}
              com o escopo <span className="text-[var(--text)]">repo</span> marcado.
            </p>
            <div className="flex gap-2">
              <input
                value={ghDraft}
                onChange={(e) => setGhDraft(e.target.value)}
                placeholder="ghp_… ou github_pat_…"
                aria-label="Token do GitHub"
                autoCapitalize="off"
                autoCorrect="off"
                type="password"
                className="h-11 min-w-0 flex-1 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 text-[13px] text-[var(--text)] outline-none placeholder:text-[var(--faint)] focus:border-[var(--accent)]"
              />
              <button
                type="button"
                disabled={!ghDraft.trim()}
                onClick={() => {
                  ctx.setGhToken(ghDraft.trim());
                  setGhDraft("");
                }}
                className="shrink-0 rounded-xl bg-[var(--accent)] px-4 text-[13px] font-bold text-[var(--on-accent)] disabled:opacity-40"
              >
                conectar
              </button>
            </div>
          </>
        )}
      </div>
      )}
    </div>
  );
}

// ---------- Ajuda ----------

export const SLASH_COMMANDS: { cmd: string; desc: string }[] = [
  { cmd: "/ajuda", desc: "mostra esta ajuda" },
  { cmd: "/kaname", desc: "aba Kaname — padrão, sem GitHub e sem extensões" },
  { cmd: "/codigo", desc: "aba Kaname Code — completa, com GitHub e extensões" },
  { cmd: "/artefatos", desc: "artefatos: sites/apps que abrem dentro do app" },
  { cmd: "/ambiente", desc: "ambiente interno: arquivos, executar, testar, build" },
  { cmd: "/internet", desc: "como a internet real dos agentes funciona" },
  { cmd: "/build", desc: "constrói o build do ambiente interno e abre como artefato" },
  { cmd: "/testes", desc: "roda os testes do ambiente interno" },
  { cmd: "/modelos", desc: "biblioteca de todos os provedores + extras (Kaname principal ou reserva e Magically Mini 1 local)" },
  { cmd: "/magically", desc: "Kaname Magically Mini 1: baixar, treinar, leituras e coragem" },
  { cmd: "/apk", desc: "preparar o build do APK (GitHub Actions compila de verdade)" },
  { cmd: "/ipa", desc: "preparar o build do IPA com o @xclaude (Actions macOS compila; IPA assinado pede certificado nos segredos)" },
  { cmd: "/provedores", desc: "OpenRouter, Groq, Hugging Face, OpenAI, Anthropic, Google AI Studio e personalizado — cada um com sua chave" },
  { cmd: "/modelo", desc: "/modelo <id> troca o principal · /modelo kaname põe a Kaname de principal · /modelo kaname reserva põe de reserva" },
  { cmd: "/configuracoes", desc: "configurações — App Preferences (tema claro/escuro, Liquid Glass, cor) e exportar o app INTEIRO em .zip" },
  { cmd: "/fallback", desc: "fallback instantâneo entre modelos e provedores" },
  { cmd: "/github", desc: "entrar no GitHub por código, repo e arquivos" },
  { cmd: "/conta", desc: "sua conta Kaname Code (a do GitHub)" },
  { cmd: "/buscar", desc: "buscar nas conversas" },
  { cmd: "/login", desc: "entrar com o GitHub digitando o código no navegador" },
  { cmd: "/repo", desc: "escolher o repo deste chat (/repo dono/repo conecta direto)" },
  { cmd: "/arquivos", desc: "lista os arquivos do repo (/arquivos pasta = só aquela pasta)" },
  { cmd: "/branches", desc: "lista as branches do repo" },
  { cmd: "/commits", desc: "commits recentes (/commits caminho = só daquele arquivo)" },
  { cmd: "/plugins", desc: "plugins @ — pacote inteiro com ferramentas, usar com @nome ou /comando" },
  { cmd: "/skills", desc: "skills & — SKILL.md + scripts/referências, usar com &nome ou /nome" },
  { cmd: "/connectors", desc: "connectors # — configurar servidor MCP, usar com #nome" },
  { cmd: "/reinstalar", desc: "/reinstalar @nome — atualiza um plugin/skill/connector da origem" },
  { cmd: "/sistema", desc: "modo do agente, prompt, KANAME.md, parâmetros" },
  { cmd: "/chaves", desc: "provedores e chaves (e token do GitHub, na aba Kaname Code)" },
  { cmd: "/sessoes", desc: "suas conversas salvas" },
  { cmd: "/novo", desc: "começa uma sessão nova" },
  { cmd: "/limpar", desc: "apaga as mensagens desta sessão" },
  { cmd: "/compactar", desc: "resume a conversa para liberar contexto" },
  { cmd: "/custo", desc: "tokens e custo desta sessão" },
  { cmd: "/contexto", desc: "context.md — diário da tarefa (continua de onde parou)" },
  { cmd: "/anexar", desc: "anexar arquivo, imagem ou vídeo do aparelho" },
];

export function AjudaPanel({ mode }: { mode: AppMode }) {
  const isCode = mode === "code";
  return (
    <div className="space-y-4 text-[13px] leading-relaxed text-[var(--dim)]">
      <div>
        <p className="mb-1 font-bold text-[var(--text)]">As duas abas do app</p>
        <p>
          O app tem duas abas. A <span className="text-[var(--accent-soft)]">Kaname</span> é a
          padrão: abre primeiro, tem modelos, fallback, anexos, internet, artefatos e ambiente
          interno — mas <span className="text-[var(--text)]">sem GitHub e sem extensões</span>,
          mais limitada. A <span className="text-[var(--accent-soft)]">Kaname Code</span> é a
          completa: GitHub, plugins @, skills &amp; e connectors #. Para trocar, abre o menu e
          escolhe a aba (ou digita{" "}
          <span className="text-[var(--accent-soft)]">/kaname</span> e{" "}
          <span className="text-[var(--accent-soft)]">/codigo</span>). Cada aba tem suas
          próprias conversas.
        </p>
      </div>
      <div>
        <p className="mb-1 font-bold text-[var(--text)]">Internet real dos agentes</p>
        <p>
          Em qualquer mensagem, nas duas abas, o modelo tem internet de verdade:{" "}
          <span className="text-[var(--text)]">buscar na web, ler páginas, chamar APIs</span> e
          baixar arquivos para o ambiente interno. É só pedir — “pesquisa as novidades de hoje”,
          “lê esse link”, “consulta essa API”. Sem limite de consultas ou de sites; as fontes
          vêm com os links para você conferir.
        </p>
      </div>
      <div>
        <p className="mb-1 font-bold text-[var(--text)]">Artefatos</p>
        <p>
          Pede <span className="text-[var(--text)]">“cria um site em artefato”</span> e o
          resultado abre <span className="text-[var(--text)]">dentro do app</span>, sem
          executar nada por fora: prévia ao vivo, código editável e console com erros/logs.
          Vale para site HTML, app React, SVG, documento e código. O cartão na conversa reabre,
          e tudo fica guardado em <span className="text-[var(--accent-soft)]">/artefatos</span>.
          Blocos de código na resposta também têm o botão{" "}
          <span className="text-[var(--text)]">artefato</span>.
        </p>
      </div>
      <div>
        <p className="mb-1 font-bold text-[var(--text)]">Ambiente interno</p>
        <p>
          Cada conversa tem um ambiente próprio de arquivos (
          <span className="text-[var(--accent-soft)]">/ambiente</span>): o modelo cria, edita,
          apaga, <span className="text-[var(--text)]">executa JavaScript em teste</span>, roda
          os testes (<span className="text-[var(--accent-soft)]">/testes</span>) e{" "}
          <span className="text-[var(--text)]">constrói o build</span> (
          <span className="text-[var(--accent-soft)]">/build</span>) — site vira um HTML único
          que abre como artefato. Você também pode editar os arquivos na tela e baixar o
          ambiente em .zip. Python, shell e CLI de computador não rodam no navegador: nesses
          casos o app entrega o arquivo/comando exato em vez de fingir.
        </p>
      </div>
      <div>
        <p className="mb-2 font-bold text-[var(--text)]">comandos (digite no prompt)</p>
        <div className="space-y-1">
          {SLASH_COMMANDS.map((c) => (
            <p key={c.cmd}>
              <span className="text-[var(--accent-soft)]">{c.cmd}</span>
              <span className="text-[var(--faint)]"> — {c.desc}</span>
            </p>
          ))}
        </div>
      </div>
      <div>
        <p className="mb-1 font-bold text-[var(--text)]">Modelo extra: a própria Kaname</p>
        <p>
          Em <span className="text-[var(--accent-soft)]">/modelos</span>, na seção{" "}
          <span className="text-[var(--accent-soft)]">extras</span>, dá para usar a Kaname
          como modelo principal — ou digita{" "}
          <span className="text-[var(--accent-soft)]">/modelo kaname</span>. Se preferir ela
          de reserva do fallback, toca em{" "}
          <span className="text-[var(--accent-soft)]">Adicionar como reserva</span> (ou{" "}
          <span className="text-[var(--accent-soft)]">/modelo kaname reserva</span>): ela só
          entra na cadeia se você escolher, e só vira reserva se você escolher a reserva.
          Como principal ela responde direto; como reserva, entra quando o principal falha,
          esgota ou não pode responder — sempre direto no app,{" "}
          <span className="text-[var(--text)]">sem chave de provedor e sem gastar seus
          créditos</span>, enxerga imagens anexadas e usa as mesmas ferramentas dos outros
          modelos: internet, artefatos e ambiente interno
          {isCode ? ", GitHub (ler, escrever e commitar), plugins @, skills & e connectors #" : ""}.
          A resposta dela chega de uma vez, sem streaming.
        </p>
        <p className="mt-1.5">
          Se a Kaname for a principal e não conseguir responder, o próximo da cadeia assume;
          se ela for a reserva e um modelo de provedor falhar no meio da tarefa, ela continua
          de onde ele parou.
          {isCode && (
            <>
              {" "}Só os plugins{" "}
              <span className="text-[var(--accent-soft)]">@gerar-imagem</span> e a narração do{" "}
              <span className="text-[var(--accent-soft)]">@codigo-para-midia</span> continuam
              precisando da chave do OpenRouter, porque usam modelos pagos de lá.
            </>
          )}
        </p>
      </div>
      {!isCode && (
        <div>
          <p className="mb-1 font-bold text-[var(--text)]">GitHub e extensões</p>
          <p>
            Na aba Kaname não tem GitHub nem extensões — é a aba mais limitada, de propósito.
            Para repos, commits, plugins @, skills &amp; e connectors #, troca para a aba{" "}
            <span className="text-[var(--accent-soft)]">Kaname Code</span> no menu.
          </p>
        </div>
      )}
      {isCode && (
      <div>
        <p className="mb-1 font-bold text-[var(--text)]">Plugins @ · skills &amp; · connectors #</p>
        <p>
          <span className="text-[var(--accent-soft)]">@nome</span> chama um plugin instalado de um
          repositório: digita{" "}
          <span className="text-[var(--accent-soft)]">instala dono/repo como plugin</span> e depois{" "}
          <span className="text-[var(--accent-soft)]">@nome faz isso pra mim</span>. Não é só
          instrução: o pacote inteiro é instalado (skills internas, comandos, agentes, scripts,
          referências, templates, MCP embutido) e o modelo ganha ferramentas de verdade — carregar
          a skill interna da etapa, executar script JavaScript do pacote numa caixa isolada com os
          arquivos do seu projeto, rodar código de análise, fazer o preflight do repo (segredos,
          config mobile, metadados de loja) e chamar API. Comandos do pacote funcionam direto:{" "}
          <span className="text-[var(--accent-soft)]">/nome-do-comando</span> e{" "}
          <span className="text-[var(--accent-soft)]">/skill-interna</span>. Script Python/shell e
          CLI de computador (asc, gplay, Xcode…) não rodam no navegador: ficam marcados como
          “precisa de computador” no card e o modelo entrega o comando exato em vez de fingir.
        </p>
        <p className="mt-1.5">
          <span className="text-[var(--accent-soft)]">&amp;nome</span> ativa uma skill (SKILL.md
          com a pasta inteira dela — scripts/, references/, templates/):{" "}
          <span className="text-[var(--accent-soft)]">instala dono/repo como skill</span> instala
          cada SKILL.md do repo com os arquivos vizinhos, e{" "}
          <span className="text-[var(--accent-soft)]">&amp;nome</span> ou{" "}
          <span className="text-[var(--accent-soft)]">/nome</span> usa na mensagem, com as mesmas
          ferramentas de execução.
        </p>
        <p className="mt-1.5">
          <span className="text-[var(--accent-soft)]">#nome</span> usa um connector: primeiro
          configura o servidor MCP em <span className="text-[var(--accent-soft)]">/connectors</span>{" "}
          (URL + transporte + token se tiver), testa a conexão e depois chama com{" "}
          <span className="text-[var(--accent-soft)]">#nome busca isso pra mim</span> — o modelo
          chama as ferramentas do servidor de verdade.
        </p>
        <p className="mt-1.5">
          Plugin <span className="text-[var(--text)]">muito pesado</span> (marketplace com
          centenas de arquivos, vários MB) instala inteiro: na hora de usar, o Kaname Code
          carrega o que cabe no contexto do modelo e ele busca/lê o resto sob demanda, sem
          estourar. Para atualizar um plugin já instalado, usa o botão{" "}
          <span className="text-[var(--text)]">reinstalar</span> no card dele ou digita{" "}
          <span className="text-[var(--accent-soft)]">reinstala @nome</span> — a menção e os
          ajustes ficam, o conteúdo volta a ser o do repositório.
        </p>
        <p className="mt-1.5">
          Digitar <span className="text-[var(--accent-soft)]">@</span>,{" "}
          <span className="text-[var(--accent-soft)]">&amp;</span> ou{" "}
          <span className="text-[var(--accent-soft)]">#</span> no prompt abre a lista do que está
          instalado. Fixar uma extensão no painel faz ela entrar em toda mensagem sem precisar
          mencionar.
        </p>
      </div>
      )}
      <div>
        <p className="mb-1 font-bold text-[var(--text)]">
          anexos e context.md{isCode ? " e plugins pré-instalados" : ""}
        </p>
        <p>
          O botão <span className="text-[var(--accent-soft)]">+</span> anexa{" "}
          <span className="text-[var(--accent-soft)]">arquivos, imagens e vídeos</span> do
          aparelho{isCode ? (
            <>
             . Imagem e vídeo são analisados por um modelo de visão — e se o seu modelo não
              tiver olhos, o plugin <span className="text-[var(--accent-soft)]">@olhos</span>{" "}
              descreve o anexo para ele
            </>
          ) : (
            " e abre o ambiente interno e os artefatos"
          )}.
        </p>
        <p className="mt-1.5">
          Tudo o que está sendo feito fica guardado no{" "}
          <span className="text-[var(--accent-soft)]">context.md</span> da sessão (/contexto). Se
          um modelo esgotar no meio da tarefa, o próximo da cadeia lê o context.md e continua de
          onde parou — o serviço não para.
        </p>
        {isCode && (
        <p className="mt-1.5">
          Já vêm instalados: <span className="text-[var(--accent-soft)]">@recorta-e-cola</span>{" "}
          (copiar/recortar item de imagem idêntico e colar em outro lugar),{" "}
          <span className="text-[var(--accent-soft)]">@olhos</span> (visão para modelo cego),{" "}
          <span className="text-[var(--accent-soft)]">@gerar-imagem</span>,{" "}
          <span className="text-[var(--accent-soft)]">@codigo-para-midia</span> (código virando
          vídeo e áudio) e <span className="text-[var(--accent-soft)]">@xclaude</span> (o
          repositório bmdragos/xclaude como ferramenta: app iOS/macOS e IPA pelo GitHub Actions
          macOS, comando <span className="text-[var(--accent-soft)]">/ipa</span>). Chama pelo
          nome ou só pede — as ferramentas estão sempre com o modelo.
        </p>
        )}
      </div>
      {isCode && (
      <div>
        <p className="mb-1 font-bold text-[var(--text)]">GitHub: login por código e repo do chat</p>
        <p>
          Em <span className="text-[var(--accent-soft)]">/login</span> (ou no painel do GitHub)
          você entra sem colar token: o Kaname gera um código, você abre{" "}
          <span className="text-[var(--accent-soft)]">github.com/login/device</span> no
          navegador, digita o código e autoriza. Aí seus repos — inclusive privados — aparecem
          no app e o botão aplicar commita de verdade.
        </p>
        <p className="mt-1.5">
          No botão <span className="text-[var(--accent-soft)]">+</span> do prompt tem{" "}
          <span className="text-[var(--accent-soft)]">escolher repo</span>: é o repo que{" "}
          <span className="text-[var(--text)]">aquele chat</span> vai trabalhar. Cada chat
          guarda o seu (com a branch), então trocar de conversa troca o repo junto.
        </p>
        <p className="mt-1.5">
          Com o repo escolhido, o modelo tem as ferramentas do GitHub na mão: pede{" "}
          <span className="text-[var(--text)]">&ldquo;lista os arquivos do repositório&rdquo;</span>,{" "}
          <span className="text-[var(--text)]">&ldquo;lê o src/App.tsx&rdquo;</span>,{" "}
          <span className="text-[var(--text)]">&ldquo;quais branches tem?&rdquo;</span>,{" "}
          <span className="text-[var(--text)]">&ldquo;cria a branch feat/combate&rdquo;</span> ou{" "}
          <span className="text-[var(--text)]">&ldquo;corrige isso e commita&rdquo;</span> — ele
          lê, escreve, edita, apaga, move e commita de verdade (vários arquivos num commit
          só), mostra os commits/diffs e até abre pull request e issue. Ler repo público
          funciona sem login; escrever e commitar precisa do login pelo código. Sem modelo
          no meio: <span className="text-[var(--accent-soft)]">/arquivos</span>,{" "}
          <span className="text-[var(--accent-soft)]">/branches</span> e{" "}
          <span className="text-[var(--accent-soft)]">/commits</span> leem o repo direto.
        </p>
      </div>
      )}
      <div>
        <p className="mb-1 font-bold text-[var(--text)]">Como funciona</p>
        <p>
          O Kaname Code é um agente de programação no estilo do Claude Code, mas rosa. Ele roda
          nos modelos do provedor que você conectar — OpenRouter, Groq, Hugging Face, OpenAI,
          Anthropic, Google AI Studio ou um personalizado com Base URL — com a própria Kaname
          como modelo extra que responde sem chave — principal ou reserva, conforme você escolher nos extras. Cada provedor guarda a própria chave:
          trocar não apaga nenhuma. Bate-papo simples responde no modo rápido, e o fallback
          troca de modelo/provedor na hora quando um falha.
        </p>
        <p className="mt-2">
          O app é <span className="text-[var(--text)]">open source</span>: em{" "}
          <span className="text-[var(--accent-soft)]">Configurações</span> (menu ou{" "}
          <span className="text-[var(--accent-soft)]">/configuracoes</span>) dá para exportar{" "}
          <span className="text-[var(--text)]">o app inteiro</span> em um arquivo.zip — cada
          função, design e UI, com manifesto de tamanhos e SHA-256. Nada limitado, nada
          escondido; só suas chaves, conversas e o banco ficam de fora, porque não são código.
        </p>
        {isCode ? (
          <p className="mt-2">
            Conectando um repo do GitHub, o modelo lê e escreve nele direto pela conversa e
            commita de verdade; você também anexa arquivos ao contexto e aplica o código gerado
            com um toque no botão <span className="text-[var(--accent-soft)]">aplicar</span> de
            cada bloco (precisa estar logado no GitHub para escrever).
          </p>
        ) : (
          <p className="mt-2">
            Aqui na Kaname você conversa, pesquisa na internet, cria artefatos e constrói no
            ambiente interno. Quando quiser GitHub e extensões, é só trocar para a aba Kaname
            Code no menu.
          </p>
        )}
        <p className="mt-2">
          Enter envia · Shift+Enter quebra linha · Esc (ou o botão parar) interrompe a resposta.
        </p>
      </div>
    </div>
  );
}
