// Kaname + Kaname Code  — duas abas no mesmo app: Kaname (padrão,
// sem GitHub e sem extensões) e Kaname Code (completo, pelo menu dos
// tracinhos). Terminal de programação estilo Claude Code, em rosa,
// rodando nos modelos de vários provedores (OpenRouter, Groq, Hugging
// Face, OpenAI, Anthropic, Google AI Studio e personalizados) com
// fallback instantâneo nativo entre eles, internet
// real para os agentes, ambiente interno para executar/testar/
// construir, artefatos que abrem dentro do app e a própria Kaname
// como modelo extra: principal ou reserva, só se o usuário escolher.

import { lazy, memo, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
AppWindow,
ArrowUp,
Download,
FileText,
Film,
FolderGit2,
Hammer,
Image as ImageIcon,
KeyRound,
LayoutGrid,
Loader2,
Menu,
MessageCircle,
Search,
Settings as SettingsIcon,
SquarePen,
Music,
Paperclip,
Pin,
Plus,
Puzzle,
SlidersHorizontal,
Sparkles,
Square,
Trash2,
X,
} from "lucide-react";
import { api } from "./api";
import { actionFields } from "@hatch/space-sdk/fields" with { type: "macro" };
import type { Actions } from "../../server/src/actions";
import {
chainWithNewPrimary,
defaultChain,
describeImages,
displayModelId,
estimateTokens,
generateAudio,
generateImage,
isKanameModelId,
isMagicallyModelId,
isMuseModelId,
KANAME_MODEL,
KANAME_MODEL_ID,
MAGICALLY_MODEL,
MAGICALLY_MODEL_ID,
normalizeChain,
organizeChain,
prettyModelName,
fetchKeyInfo,
parseModelRef,
pickImageModel,
pickVisionModel,
streamChat,
type ChatMessage,
type ContentPart,
type KeyInfo,
type ORModel,
type ToolCall,
type ToolDef,
} from "./lib/openrouter";
import {
  allProviderDefs,
  customProviderDef,
  fetchProviderModels,
  loadProviderKeys,
  normalizeBaseUrl,
  providerDef,
  providerDisplayName,
  providerRuntime,
  recommendedModel,
  saveProviderKey,
  type CustomProviderConfig,
  type ProviderDef,
} from "./lib/providers";
import {
codeToVideo,
cropImageIdentical,
downloadUrl,
formatBytes,
mediaId,
pasteImageIdentical,
processAttachment,
type GeneratedMedia,
type PendingAttachment,
} from "./lib/media";
import { BUILTIN_PLUGINS, BUILTIN_TOOLS, BUILTIN_TOOL_NAMES } from "./lib/builtins";
import {
AGENT_TOOL_NAMES,
AGENT_TOOLS,
createAgentToolRunner,
} from "./lib/agentTools";
import type { Artifact, ArtifactKind } from "./lib/artifacts";
import { ExtTile } from "./components/ExtTile";

// Painéis pesados carregam sob demanda (só quando abertos): abrir o
// app não paga o parse de extensões/ambiente/Magically/artefatos.
const ArtifactViewer = lazy(() =>
  import("./components/ArtifactViewer").then((m) => ({ default: m.ArtifactViewer })),
);
const ArtifactsPanel = lazy(() =>
  import("./components/ArtifactViewer").then((m) => ({ default: m.ArtifactsPanel })),
);
const WorkspacePanel = lazy(() =>
  import("./components/WorkspacePanel").then((m) => ({ default: m.WorkspacePanel })),
);
const MagicallyPanel = lazy(() =>
  import("./components/MagicallyPanel").then((m) => ({ default: m.MagicallyPanel })),
);
const ExtensionsPanel = lazy(() =>
  import("./components/ExtensionsPanel").then((m) => ({ default: m.ExtensionsPanel })),
);

function PanelLoading() {
  return (
    <p className="flex items-center justify-center gap-2 py-10 text-[13px] text-[var(--dim)]">
      <Loader2 size={15} className="animate-spin text-[var(--accent)]" /> Carregando…
    </p>
  );
}
import { runMagicallyTurn, type MagicallyExample } from "./lib/magically";
import { buildContextMd } from "./lib/contextMd";
import { buildKanameRequest } from "./lib/kaname";
import { downloadSourceCodeZip, sourceBinaryFiles } from "./lib/sourceExport";
import { SERVER_SOURCE_FILES } from "./lib/serverSource";
import { Marshmallow } from "./components/Marshmallow";
import { KanameSymbol } from "./components/KanameSymbol";
import { applyAppPreferences } from "./lib/appPreferences";
import { initRustCore } from "./lib/rustCore";
import { logExtExecution, recordExtUse } from "./lib/extLog";
import { McpClient } from "./lib/mcp";
import {
activeExtensionsContext,
analyzeExtension,
capabilitiesSummary,
ensureExtensionIndex,
extensionChars,
extensionContextTokens,
extensionFiles,
extensionsCatalog,
formatExtSize,
installFromSource,
isHeavyExtension,
KIND_LABEL,
mentionTokenAt,
parseExtension,
parseMentions,
parseSkillDoc,
PLUGIN_FILE_TOOL_NAMES,
PLUGIN_FILE_TOOLS,
readExtensionFile,
reinstallFromSource,
reinstallSource,
searchExtensionFiles,
SIGIL,
slugify,
SUGGESTIONS,
toolFunctionName,
type ConnectorContent,
type Extension,
type ExtensionDraft,
type ExtKind,
} from "./lib/extensions";
import {
buildExtRuntimeTools,
createExtRuntimeRunner,
EXT_RUNTIME_TOOL_NAMES,
isEmbeddedMcpApproved,
} from "./lib/extRuntime";
import type { ExtPanelContext } from "./components/ExtensionsPanel";
import {
commitFile,
commitFiles,
DEFAULT_GH_CLIENT_ID,
fetchBranches,
fetchBranchesDetailed,
fetchCommits,
fetchFile,
fetchRepo,
fetchTree,
fetchUser,
parseRepoInput,
type GHRepo,
type GHTreeItem,
type GHUser,
} from "./lib/github";
import {
createGithubToolRunner,
GITHUB_TOOL_NAMES,
GITHUB_TOOLS,
} from "./lib/githubTools";
import { buildSystemPrompt, PRESETS } from "./lib/prompt";
import { Markdown, type CodeBlockInfo } from "./lib/markdown";
import {
AjudaPanel,
BuscaPanel,
ChavesPanel,
ConfiguracoesPanel,
ContaPanel,
FallbackPanel,
GithubPanel,
ModelsPanel,
ProvedoresPanel,
RepoPickerPanel,
SLASH_COMMANDS,
Sheet,
SessoesPanel,
SistemaPanel,
type DeviceLoginPoll,
type DeviceLoginStart,
type PanelContext,
} from "./components/Panels";
import { ModelIcon, ProviderIcon } from "./components/ModelIcon";
import {
DEFAULT_SETTINGS,
type AppMode,
type AttachedFile,
type Msg,
type MsgMeta,
type PanelId,
type Settings,
} from "./lib/types";

const FIELDS = actionFields<typeof Actions>();

// Lista vazia estável: na aba Kaname as mensagens recebem sempre a
// mesma referência, então o memo do MessageView não é furado por um
// [] novo a cada render (era um dos motivos de travar no streaming).
const NO_EXTENSIONS: Extension[] = [];

const LS = {
  orKey: "kaname-code:or-key",
  ghToken: "kaname-code:gh-token",
  // Client ID próprio do OAuth App (vazio = padrão) e refresh do login
  ghClientId: "kaname-code:gh-client-id",
  ghRefresh: "kaname-code:gh-refresh",
  settings: "kaname-code:settings",
  attached: "kaname-code:attached",
  // tokens dos connectors MCP (#): só no aparelho, igual às chaves
  connectorTokens: "kaname-code:connector-tokens",
};

function lsGet(key: string): string {
  try {
    return localStorage.getItem(key) ?? "";
  } catch {
    return "";
  }
}
function lsSet(key: string, value: string) {
  try {
    if (value) localStorage.setItem(key, value);
    else localStorage.removeItem(key);
  } catch {
    /* armazenamento indisponível */
  }
}

const SPINNER_FRAMES = ["✻", "✽", "✳", "✶", "✢", "✽"];

/**
 * Linha de status da resposta (spinner, atividade, tempo, parar).
 * Componente isolado com relógio próprio: o tique redesenha só esta
 * linha, nunca a conversa inteira.
 */
function BusyStatus({
  activity,
  streamingChars,
  streamModel,
  onStop,
}: {
  activity: { label: string; github?: boolean };
  streamingChars: number;
  streamModel: string | null;
  onStop: () => void;
}) {
  const [elapsed, setElapsed] = useState(0);
  const [frameIdx, setFrameIdx] = useState(0);
  useEffect(() => {
    const started = Date.now();
    const tick = setInterval(() => {
      setElapsed(Math.floor((Date.now() - started) / 1000));
      setFrameIdx((i) => (i + 1) % SPINNER_FRAMES.length);
    }, 180);
    return () => clearInterval(tick);
  }, []);
  return (
    <p className="mt-2 flex flex-wrap items-center gap-x-2 text-[12.5px] text-[var(--accent-soft)]">
      <span className="inline-block w-4 text-center text-[var(--accent)]">
        {SPINNER_FRAMES[frameIdx]}
      </span>
      <span className="flex items-center gap-1.5">
        {activity.label}…
        {activity.github && <ProviderIcon slug="github" size={16} />}
      </span>
      <span className="text-[var(--faint)]">
        ({elapsed}s
        {streamingChars > 0
          ? ` · ~${Math.ceil(streamingChars / 3.6).toLocaleString("pt-BR")} tokens`
          : ""}
        {streamModel ? ` · ${displayModelId(streamModel)}` : ""})
      </span>
      <button
        type="button"
        onClick={onStop}
        aria-label="Parar a resposta"
        className="kc-glass-lite flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] text-[var(--dim)]"
      >
        <Square size={10} /> Parar
      </button>
    </p>
  );
}

/** O que o agente está fazendo de verdade agora (status honesto). */
interface AgentActivity {
  label: string;
  github?: boolean;
}

const PENSANDO: AgentActivity = { label: "Pensando" };

function activityForTool(name: string): AgentActivity {
  if (name.startsWith("github_")) return { label: "Codando", github: true };
  if (["buscar_na_internet", "ler_pagina", "http_requisicao", "baixar_para_ambiente"].includes(name)) {
    return { label: "Pesquisando" };
  }
  if (name.includes("artefato")) return { label: "Criando artefato" };
  if (name === "construir_build" || name === "construir_apk") return { label: "Construindo" };
  if (name === "construir_ipa") return { label: "Construindo IPA" };
  if (name === "treinar_magically" || name === "estado_magically") return { label: "Treinando o Magically" };
  if (name === "ler_para_magically") return { label: "Magically lendo" };
  if (["executar_codigo", "executar_arquivo", "rodar_testes", "executar_script_extensao"].includes(name)) {
    return { label: "Executando" };
  }
  if (name.includes("ambiente") || name.includes("plugin") || name.includes("extensao") || name === "analisar_projeto") {
    return { label: "Codando" };
  }
  if (["olhar_anexo", "recortar_imagem", "colar_imagem", "copiar_imagem"].includes(name)) {
    return { label: "Olhando a imagem" };
  }
  if (name === "gerar_imagem") return { label: "Gerando imagem" };
  if (name === "codigo_para_video" || name === "texto_para_audio") return { label: "Gerando mídia" };
  return { label: "Usando ferramenta" };
}

/** Atividade inicial pela intenção do pedido (conversa é Pensando). */
function initialActivity(text: string, mode: AppMode, repo: string | null): AgentActivity {
  const t = text.toLowerCase();
  if (
    mode === "code" &&
    /(github|reposit[óo]rio|\brepo\b|commit|branch|pull request|\bpr\b|issue)/.test(t)
  ) {
    return { label: "Codando", github: true };
  }
  if (/(busca|pesquisa|procura).*(internet|web|online|not[íi]cia)|not[íi]cias|pre[çc]o atual|documenta[çc][ãa]o atual/.test(t)) {
    return { label: "Pesquisando" };
  }
  if (/artefato|site|p[áa]gina|joguinho|app web/.test(t) && /(cria|faz|monta|gera|constr[óo]i)/.test(t)) {
    return { label: "Criando artefato" };
  }
  if (/\bbuild\b|compila/.test(t)) return { label: "Construindo" };
  if (/rodar|executa|testa|testes/.test(t)) return { label: "Executando" };
  if (
    /(c[óo]digo|script|fun[çc][ãa]o|bug|erro|programa|roblox|luau|javascript|typescript|python|html|css|refatora|depura|corrige|implementa)/.test(t)
  ) {
    return mode === "code" && repo
      ? { label: "Codando", github: true }
      : { label: "Codando" };
  }
  return PENSANDO;
}

/**
 * Bate-papo simples (oi, tudo bem, piada, pergunta curta): responde no
 * modo rápido — prompt curto, sem ferramentas, saída curta e
 * raciocínio mínimo. Qualquer sinal de tarefa de verdade sai do modo
 * rápido e usa o agente completo.
 */
function isSimpleChat(text: string): boolean {
  const t = text.trim();
  if (!t || t.length > 240) return false;
  if (/https?:\/\/|```|\[@&#][A-Za-z]|\b\w+\/\w+\b/.test(t)) return false;
  if (/\b(error|exception|traceback|stack|undefined|null pointer)\b/i.test(t)) return false;
  const taskWords =
    /(cria|criar|faz|fazer|monta|montar|gera|gerar|constr[óo]i|corrige|corrigir|conserta|implementa|refatora|depura|edita|editar|apaga|apagar|instala|instalar|commit|branch|reposit[óo]rio|\brepo\b|github|arquivo|artefato|ambiente|build|teste|testes|executa|executar|rodar|busca|buscar|pesquisa|pesquisar|procura|procurar|internet|not[íi]cia|pre[çc]o|documenta[çc][ãa]o|c[óo]digo|script|site|p[áa]gina|app|jogo|imagem|v[íi]deo|[áa]udio|plugin|skill|connector|anexo|analisa|analisar|explica esse|me ajuda com)/i;
  return !taskWords.test(t);
}

/**
 * Roteamento ciente da tarefa (pré-voo da cadeia): pedido de
 * código/artefato exige modelo com ferramentas e capacidade mínima;
 * artefato explícito só termina com artefato criado; busca na
 * internet só entra quando o pedido realmente precisa dela.
 */
interface TaskRouting {
  requireTools: boolean;
  complex: boolean;
  artifactRequired: boolean;
  allowWeb: boolean;
  citedRepos: string[];
}

function detectTaskRouting(text: string, selectedRepo: string | null): TaskRouting {
  const t = text.toLowerCase();
  const artifactNoun =
    /(artefato|dashboard|site|p[áa]gina( web)?|app web|aplicativo web|jogo|calculadora|visualiza[çc][ãa]o|landing page)/.test(t);
  const createVerb =
    /(cria|criar|faz|fazer|monta|montar|gera|gerar|constr[óo]i|construir|desenvolve|implementa|quero|preciso)/.test(t);
  const artifactRequired =
    (artifactNoun && createVerb) || /como (um )?artefato|artefato real/.test(t);
  const codeTask =
    /(c[óo]digo|script|fun[çc][ãa]o|bug|erro|programa|refatora|depura|corrige|conserta|implementa|arquivo|ambiente|build|apk|ipa|teste|executa|roblox|luau|javascript|typescript|python|html|css|react|github|reposit[óo]rio|\brepo\b|commit|branch)/.test(t);
  const complex =
    artifactRequired ||
    codeTask ||
    text.length > 900 ||
    /(completo|completa|inteiro|detalhad|profissional|dashboard|gerenciamento|projeto)/.test(t);
  const allowWeb =
    !artifactRequired ||
    /(pesquisa|busca|procura|internet|web|online|not[íi]cia|atual|pre[çc]o|documenta[çc][ãa]o|refer[êe]ncia|https?:\/\/)/.test(t);
  const citedRepos = new Set<string>();
  if (selectedRepo) citedRepos.add(selectedRepo.toLowerCase());
  for (const match of text.matchAll(/github\.com\/([A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+)/gi)) {
    if (match[1]) citedRepos.add(match[1].replace(/\.git$/, "").toLowerCase());
  }
  // dono/repo citado em palavras (instala/usa/abre dono/repo)
  for (const match of text.matchAll(
    /\b(?:repo|reposit[óo]rio|instala|usa|abre|clona)\s+(?:o\s+|a\s+)?([A-Za-z0-9][A-Za-z0-9_.-]*\/[A-Za-z0-9][A-Za-z0-9_.-]*)\b/gi,
  )) {
    if (match[1]) citedRepos.add(match[1].toLowerCase());
  }
  return {
    requireTools: artifactRequired || codeTask || complex,
    complex,
    artifactRequired,
    allowWeb,
    citedRepos: [...citedRepos],
  };
}

let tempId = -1;

export function App() {
  const queryClient = useQueryClient();

  // ---------- configurações ----------
  const [settings, setSettings] = useState<Settings>(() => {
    try {
      const raw = lsGet(LS.settings);
      if (raw) {
        const parsed = {...DEFAULT_SETTINGS,...(JSON.parse(raw) as Partial<Settings>) };
        // Limpeza única: modelos Muse (ex.: muse-ember) entraram sozinhos
        // na cadeia automática antiga e ficavam "respondendo" via fallback.
        // Tira da cadeia salva; escolha manual depois disso é respeitada.
        if (!parsed.museChainCleaned) {
          parsed.chain = parsed.chain.filter((id) => !isMuseModelId(id));
          parsed.museChainCleaned = true;
        }
        // a posição da Kaname na cadeia é a que o usuário escolheu
        // (principal ou reserva); normalizar só tira repetidos
        parsed.chain = normalizeChain(parsed.chain);
        // Limpeza única (2026-12-16): a cadeia tinha 41 modelos, com
        // Muse Ember de volta, modelos de música (Lyria) que só
        // falham e reservas fora de ordem. Tira quem não conversa e
        // ordena as reservas por nível (elite → intermediário → leve),
        // mantendo o principal escolhido.
        if (!parsed.chainTierCleaned) {
          parsed.chain = organizeChain(parsed.chain, undefined, {
            keepPrimary: true,
            dropMuse: true,
          }).chain;
          parsed.chainTierCleaned = true;
        }
        if (!Array.isArray(parsed.customProviders)) parsed.customProviders = [];
        if (!parsed.activeProviderId) {
          // Kaname/Magically principal não é provedor de API
          const firstProvider = parsed.chain[0]
            ? parseModelRef(parsed.chain[0]).providerId
            : "openrouter";
          parsed.activeProviderId =
            firstProvider === "kaname" || firstProvider === "magically"
              ? "openrouter"
              : firstProvider;
        }
        return parsed;
      }
    } catch {
      /* ignora */
    }
    return {...DEFAULT_SETTINGS, museChainCleaned: true, chainTierCleaned: true };
  });
  const settingsRef = useRef(settings);
  settingsRef.current = settings;

  // App Preferences: tema claro/escuro, Liquid Glass e cor de
  // destaque valem para o app inteiro (variáveis CSS no <html>).
  useLayoutEffect(() => {
    applyAppPreferences(settings);
  }, [settings.appTheme, settings.liquidGlass, settings.accentColor]);

  // Núcleo Rust (WebAssembly) carrega depois que a tela abre, sem
  // competir com a primeira pintura; até lá, o JS equivalente atende.
  useEffect(() => {
    const idle = window.requestIdleCallback?.bind(window);
    if (idle) {
      const handle = idle(() => void initRustCore(), { timeout: 2500 });
      return () => window.cancelIdleCallback?.(handle);
    }
    const timer = setTimeout(() => void initRustCore(), 700);
    return () => clearTimeout(timer);
  }, []);
  // aparelho novo (sem settings locais): o servidor manda inteiro;
  // aparelho já usado: o local manda e o servidor só preenche buracos
  const hadLocalSettingsRef = useRef<boolean | null>(null);
  if (hadLocalSettingsRef.current === null) {
    hadLocalSettingsRef.current = Boolean(lsGet(LS.settings));
  }
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const updateSettings = useCallback((patch: Partial<Settings>) => {
    setSettings((prev) => {
      const next = {...prev,...patch };
      // a cadeia guarda a posição escolhida de cada modelo — a
      // Kaname pode ser principal ou reserva, conforme o toque
      if (patch.chain) {
        next.chain = normalizeChain(patch.chain);
        // o provedor atual acompanha o modelo principal (sem apagar
        // chave nenhuma: cada provedor guarda a sua)
        if (!patch.activeProviderId && next.chain[0] && !isKanameModelId(next.chain[0])) {
          next.activeProviderId = parseModelRef(next.chain[0]).providerId;
        }
      }
      lsSet(LS.settings, JSON.stringify(next));
      if (saveTimer.current) clearTimeout(saveTimer.current);
      saveTimer.current = setTimeout(() => {
        // a aba atual (mode) fica só neste aparelho: aparelho novo
        // sempre abre na aba Kaname, que é a padrão do app
        const { mode: _mode,...serverSettings } = next;
        api
          .saveSettings({ value: JSON.stringify(serverSettings) })
          .catch(() => undefined);
      }, 600);
      return next;
    });
  }, []);

  // configurações do servidor (sobrevivem à troca de aparelho)
  const serverSettings = useQuery({
    queryKey: ["settings"],
    queryFn: () => api.getSettings({}),
    staleTime: Infinity,
  });
  const hydratedRef = useRef(false);
  useEffect(() => {
    if (hydratedRef.current || !serverSettings.data) return;
    hydratedRef.current = true;
    if (serverSettings.data.value) {
      try {
        const parsed = JSON.parse(serverSettings.data.value) as Partial<Settings>;
        const prev = settingsRef.current;
        const merged = hadLocalSettingsRef.current
          ? {...DEFAULT_SETTINGS,...parsed,...prev }
          : {...DEFAULT_SETTINGS,...parsed };
        // aba atual é do aparelho: sem escolha salva aqui, é a Kaname
        merged.mode = prev.mode === "code" ? "code" : "kaname";
        // conta Kaname Code (perfil do GitHub) vem do servidor se o
        // aparelho ainda não conhece
        if (!merged.accountLogin && parsed.accountLogin) {
          merged.accountLogin = parsed.accountLogin;
          merged.accountName = parsed.accountName ?? null;
          merged.accountAvatar = parsed.accountAvatar ?? null;
        }
        let cleanedChain = false;
        if (prev.chain.length === 0 && parsed.chain && parsed.chain.length > 0) {
          // cadeia vinda do servidor pode ser da época em que o Muse
          // Ember entrava sozinho: limpa antes de usar
          merged.chain = parsed.museChainCleaned
            ? parsed.chain
            : parsed.chain.filter((id) => !isMuseModelId(id));
          merged.museChainCleaned = true;
          cleanedChain = true;
        }
        if (!prev.repo && parsed.repo) {
          merged.repo = parsed.repo;
          merged.branch = parsed.branch ?? null;
        }
        if (!Array.isArray(merged.customProviders)) merged.customProviders = [];
        if (!merged.activeProviderId) {
          // Kaname/Magically principal não é provedor de API
          const firstProvider = merged.chain[0]
            ? parseModelRef(merged.chain[0]).providerId
            : "openrouter";
          merged.activeProviderId =
            firstProvider === "kaname" || firstProvider === "magically"
              ? "openrouter"
              : firstProvider;
        }
        // cadeia vinda do servidor: limpeza por nível (sem
        // Muse/música, reservas ordenadas), sem mexer no papel
        // que o usuário escolheu para a Kaname
        if (!merged.chainTierCleaned) {
          merged.chain = organizeChain(merged.chain, undefined, {
            keepPrimary: true,
            dropMuse: true,
          }).chain;
          merged.chainTierCleaned = true;
          cleanedChain = true;
        }
        const normalizedChain = normalizeChain(merged.chain);
        if (JSON.stringify(normalizedChain) !== JSON.stringify(merged.chain)) {
          merged.chain = normalizedChain;
          cleanedChain = true;
        }
        setSettings(merged);
        // persiste a cadeia limpa para o Muse não voltar na próxima abertura
        if (cleanedChain)
          updateSettings({ chain: merged.chain, museChainCleaned: true, chainTierCleaned: true });
      } catch {
        /* ignora */
      }
    }
  }, [serverSettings.data]);

  // ---------- chaves (só no aparelho, uma por provedor) ----------
  const [providerKeys, setProviderKeys] = useState<Record<string, string>>(() =>
    loadProviderKeys(),
  );
  const providerKeysRef = useRef(providerKeys);
  providerKeysRef.current = providerKeys;
  const orKey = providerKeys.openrouter ?? "";
  const [ghToken, setGhTokenState] = useState(() => lsGet(LS.ghToken));
  const [ghClientId, setGhClientIdState] = useState(() => lsGet(LS.ghClientId));
  const [keyInfo, setKeyInfo] = useState<KeyInfo | null>(null);
  const [keyChecking, setKeyChecking] = useState(false);
  const [keyError, setKeyError] = useState<string | null>(null);
  const [ghUser, setGhUser] = useState<GHUser | null>(null);
  const [ghUserError, setGhUserError] = useState<string | null>(null);

  const setProviderKey = useCallback((providerId: string, key: string) => {
    const vault = saveProviderKey(providerId, key);
    setProviderKeys(vault);
    if (providerId === "openrouter" && !key.trim()) {
      setKeyInfo(null);
      setKeyError(null);
    }
    return vault;
  }, []);
  const setOrKey = useCallback(
    (key: string) => {
      setProviderKey("openrouter", key);
    },
    [setProviderKey],
  );
  const setGhClientId = useCallback((clientId: string) => {
    setGhClientIdState(clientId);
    lsSet(LS.ghClientId, clientId);
  }, []);
  const setGhToken = useCallback((token: string) => {
    setGhTokenState(token);
    lsSet(LS.ghToken, token);
    // token colado na mão / logout: refresh antigo não pode sobrescrever
    lsSet(LS.ghRefresh, "");
    if (!token) {
      setGhUser(null);
      setGhUserError(null);
    }
  }, []);

  const checkKey = useCallback(async (key: string) => {
    if (!key) return;
    setKeyChecking(true);
    setKeyError(null);
    try {
      setKeyInfo(await fetchKeyInfo(key));
    } catch (err) {
      setKeyInfo(null);
      setKeyError(err instanceof Error ? err.message : "Não consegui validar a chave.");
    } finally {
      setKeyChecking(false);
    }
  }, []);

  useEffect(() => {
    if (orKey) void checkKey(orKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!ghToken) return;
    let cancelled = false;
    fetchUser(ghToken)
      .then((u) => {
        if (!cancelled) {
          setGhUser(u);
          setGhUserError(null);
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setGhUser(null);
          setGhUserError(err instanceof Error ? err.message : "Token do GitHub não validou.");
        }
      });
    return () => {
      cancelled = true;
    };
  }, [ghToken]);

  // GitHub conectado = conta Kaname Code: perfil público vira a conta
  // do app (saudação, menu, avatar). Token continua só no aparelho.
  useEffect(() => {
    if (!ghUser) return;
    const cur = settingsRef.current;
    if (
      cur.accountLogin !== ghUser.login ||
      cur.accountName !== ghUser.name ||
      cur.accountAvatar !== ghUser.avatarUrl
    ) {
      updateSettings({
        accountLogin: ghUser.login,
        accountName: ghUser.name,
        accountAvatar: ghUser.avatarUrl,
      });
    }
  }, [ghUser, updateSettings]);

  // ---------- catálogos de modelos (um por provedor) ----------
  interface CatalogState {
    models: ORModel[];
    loading: boolean;
    error: string | null;
    updatedAt: number | null;
  }
  const [catalogs, setCatalogs] = useState<Record<string, CatalogState>>({});
  const catalogsRef = useRef(catalogs);
  catalogsRef.current = catalogs;
  const catalogAttemptRef = useRef<Set<string>>(new Set());
  // nota do terminal é definida mais abaixo; ações de provedor usam a ref
  const noteRef = useRef<
    (text: string, kind?: "info" | "warn" | "error" | "tool" | "success") => void
  >(() => undefined);

  const providerDefs = useMemo(
    () => allProviderDefs(settings.customProviders),
    [settings.customProviders],
  );

  const loadProviderCatalog = useCallback(
    async (
      def: ProviderDef,
      force = false,
      keyOverride?: string,
    ): Promise<ORModel[]> => {
      const existing = catalogsRef.current[def.id];
      if (!force && existing && (existing.models.length > 0 || existing.loading)) {
        return existing.models;
      }
      setCatalogs((prev) => ({
        ...prev,
        [def.id]: {
          models: prev[def.id]?.models ?? [],
          loading: true,
          error: null,
          updatedAt: prev[def.id]?.updatedAt ?? null,
        },
      }));
      try {
        const key = keyOverride ?? providerKeysRef.current[def.id] ?? "";
        const list = await fetchProviderModels(def, key, force);
        setCatalogs((prev) => ({
          ...prev,
          [def.id]: { models: list, loading: false, error: null, updatedAt: Date.now() },
        }));
        if (settingsRef.current.chain.length === 0 && def.id === "openrouter") {
          const chain = defaultChain(list);
          if (chain.length > 0) updateSettings({ chain });
        }
        return list;
      } catch (err) {
        const message =
          err instanceof Error
            ? err.message
            : `Não consegui buscar o catálogo do ${def.label}.`;
        setCatalogs((prev) => ({
          ...prev,
          [def.id]: {
            models: prev[def.id]?.models ?? [],
            loading: false,
            error: message,
            updatedAt: prev[def.id]?.updatedAt ?? null,
          },
        }));
        throw err instanceof Error ? err : new Error(message);
      }
    },
    [updateSettings],
  );

  // Carrega o provedor atual, os da cadeia, os de catálogo público e
  // os que já têm chave — a biblioteca fica diversa sem baixar o mundo.
  const loadModels = useCallback(
    async (force = false) => {
      const s = settingsRef.current;
      const wanted = new Set<string>([
        s.activeProviderId,
        "openrouter",
        "huggingface",
        ...s.chain.map((id) => parseModelRef(id).providerId),
        ...Object.keys(providerKeysRef.current),
        ...s.customProviders.map((p) => p.id),
      ]);
      const defs = allProviderDefs(s.customProviders).filter((def) =>
        wanted.has(def.id),
      );
      await Promise.allSettled(
        defs.map((def) => loadProviderCatalog(def, force)),
      );
    },
    [loadProviderCatalog],
  );

  useEffect(() => {
    void loadModels();
  }, [loadModels]);

  // Magically lendo sozinho: ao abrir, se a última leitura tem mais
  // de 2h, ele lê os próximos artigos da fila de estudos. O horário
  // agendado do servidor cobre o app fechado.
  const magicallyReadCheckedRef = useRef(false);
  useEffect(() => {
    if (magicallyReadCheckedRef.current) return;
    magicallyReadCheckedRef.current = true;
    void (async () => {
      try {
        await api.magicallySeed({}).catch(() => undefined);
        if (!settingsRef.current.magicallyAutoRead) return;
        const state = await api.magicallyState({});
        const last = state.readings[0]
          ? new Date(state.readings[0].createdAt).getTime()
          : 0;
        if (Date.now() - last < 2 * 60 * 60 * 1000) return;
        await api.magicallyAutoRead({ topic: "", maxArticles: 3 });
      } catch {
        /* leitura automática nunca atrapalha a abertura do app */
      }
    })();
  }, []);

  // chave nova / provedor novo / troca de provedor: carrega o catálogo
  // que faltar (uma tentativa por combinação, sem loop em erro)
  useEffect(() => {
    const s = settings;
    const wanted = new Set<string>([
      s.activeProviderId,
      ...s.chain.map((id) => parseModelRef(id).providerId),
      ...Object.keys(providerKeys),
      ...s.customProviders.map((p) => p.id),
    ]);
    for (const def of providerDefs) {
      if (!wanted.has(def.id)) continue;
      const signature = `${def.id}|${def.baseUrl}|${providerKeys[def.id] ? "key" : "nokey"}`;
      if (catalogAttemptRef.current.has(signature)) continue;
      if (catalogsRef.current[def.id]?.models.length) continue;
      catalogAttemptRef.current.add(signature);
      void loadProviderCatalog(def).catch(() => undefined);
    }
  }, [settings, providerKeys, providerDefs, loadProviderCatalog]);

  const models = useMemo(() => {
    const seen = new Set<string>();
    const all: ORModel[] = [];
    for (const def of providerDefs) {
      for (const model of catalogs[def.id]?.models ?? []) {
        if (seen.has(model.id)) continue;
        seen.add(model.id);
        all.push(model);
      }
    }
    return all;
  }, [catalogs, providerDefs]);
  const modelsLoading = providerDefs.some(
    (def) =>
      catalogs[def.id]?.loading &&
      (def.id === settings.activeProviderId || def.id === "openrouter"),
  );
  const modelsError =
    catalogs[settings.activeProviderId]?.error ??
    catalogs.openrouter?.error ??
    null;
  const hasAnyKey =
    Object.values(providerKeys).some(Boolean) || settings.customProviders.length > 0;

  // cadeia vazia com catálogo carregado: escolhe a cadeia padrão do
  // provedor atual (a Kaname nunca entra sozinha nela)
  useEffect(() => {
    if (settings.chain.length > 0 || models.length === 0) return;
    const activeModels = catalogs[settings.activeProviderId]?.models ?? [];
    const chain =
      settings.activeProviderId === "openrouter"
        ? defaultChain(activeModels.length > 0 ? activeModels : models)
        : (() => {
            const recommended = recommendedModel(activeModels);
            return recommended ? [recommended.id] : [];
          })();
    if (chain.length > 0) updateSettings({ chain });
  }, [models, catalogs, settings.chain.length, settings.activeProviderId, updateSettings]);

  const modelById = useMemo(
    () =>
      new Map<string, ORModel>([
        [KANAME_MODEL_ID, KANAME_MODEL],
        [MAGICALLY_MODEL_ID, MAGICALLY_MODEL],
        ...models.map((m) => [m.id, m] as [string, ORModel]),
      ]),
    [models],
  );
  const chainModels = useMemo(
    () =>
      settings.chain.map((id) => {
        const known = modelById.get(id);
        if (known) return { ...known, inCatalog: true };
        // modelo salvo que saiu do catálogo (ou catálogo não carregou):
        // continua na cadeia e o fallback decide, em vez de sumir
        const { providerId, remoteId } = parseModelRef(id);
        return {
          id,
          remoteId,
          providerId,
          providerLabel: providerDisplayName(providerId, settings.customProviders),
          ownedBy: remoteId.includes("/") ? remoteId.split("/")[0] : undefined,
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
      }),
    [settings.chain, settings.customProviders, modelById],
  );
  const primaryModel = chainModels[0] ?? null;

  // ---------- ações de provedor (aba Provedores) ----------
  const useProvider = useCallback(
    async (providerId: string): Promise<void> => {
      const s = settingsRef.current;
      const def =
        providerDef(providerId) ??
        (() => {
          const custom = s.customProviders.find((p) => p.id === providerId);
          return custom ? customProviderDef(custom) : null;
        })();
      if (!def) return;
      updateSettings({ activeProviderId: providerId, onboarded: true });
      let list = catalogsRef.current[providerId]?.models ?? [];
      if (list.length === 0) {
        try {
          list = await loadProviderCatalog(def, true);
        } catch {
          noteRef.current(
            `${def.label} agora é o provedor atual. Conecte a chave dele para carregar os modelos — as chaves dos outros provedores continuam guardadas.`,
            "warn",
          );
          return;
        }
      }
      const chain = settingsRef.current.chain;
      const existing = chain.find(
        (id) => parseModelRef(id).providerId === providerId,
      );
      const chosen = existing ?? recommendedModel(list)?.id;
      if (chosen) {
        updateSettings({
          activeProviderId: providerId,
          chain: chainWithNewPrimary(chain, chosen),
          onboarded: true,
        });
        noteRef.current(
          `Provedor atual: ${def.label}. Principal: ${displayModelId(chosen)}. As chaves e reservas dos outros provedores continuam guardadas.`,
          "success",
        );
      } else {
        note(`Provedor atual: ${def.label}. Escolha um modelo na biblioteca.`, "info");
      }
    },
    [loadProviderCatalog, updateSettings],
  );

  const testProvider = useCallback(
    async (
      providerId: string,
      keyOverride?: string,
    ): Promise<{ modelCount: number; thumbnailCount: number }> => {
      const s = settingsRef.current;
      const def =
        providerDef(providerId) ??
        (() => {
          const custom = s.customProviders.find((p) => p.id === providerId);
          return custom ? customProviderDef(custom) : null;
        })();
      if (!def) throw new Error("Provedor não encontrado.");
      const list = await loadProviderCatalog(def, true, keyOverride);
      if (providerId === "openrouter") {
        const key = keyOverride ?? providerKeysRef.current.openrouter ?? "";
        if (key) void checkKey(key);
      }
      return {
        modelCount: list.length,
        thumbnailCount: list.filter((m) => m.thumbnailUrl).length,
      };
    },
    [checkKey, loadProviderCatalog],
  );

  const addCustomProvider = useCallback(
    async (input: {
      name: string;
      baseUrl: string;
      apiKey: string;
    }): Promise<{ id: string; modelCount: number; thumbnailCount: number }> => {
      const name = input.name.trim() || "Personalizado";
      const baseUrl = normalizeBaseUrl(input.baseUrl);
      const slug =
        name
          .toLowerCase()
          .normalize("NFD")
          .replace(/[\u0300-\u036f]/g, "")
          .replace(/[^a-z0-9]+/g, "-")
          .replace(/^-+|-+$/g, "") || "provedor";
      const id = `custom-${slug}-${Math.random().toString(36).slice(2, 8)}`;
      const config: CustomProviderConfig = { id, name, baseUrl };
      if (input.apiKey.trim()) setProviderKey(id, input.apiKey);
      updateSettings({
        customProviders: [...settingsRef.current.customProviders, config],
        activeProviderId: id,
        onboarded: true,
      });
      const list = await loadProviderCatalog(
        customProviderDef(config),
        true,
        input.apiKey.trim() || undefined,
      );
      const recommended = recommendedModel(list);
      if (recommended) {
        const chain = settingsRef.current.chain;
        updateSettings({
          activeProviderId: id,
          chain: chainWithNewPrimary(chain, recommended.id),
        });
      }
      return {
        id,
        modelCount: list.length,
        thumbnailCount: list.filter((m) => m.thumbnailUrl).length,
      };
    },
    [loadProviderCatalog, setProviderKey, updateSettings],
  );

  const updateCustomProvider = useCallback(
    async (
      id: string,
      input: { name: string; baseUrl: string; apiKey?: string },
    ): Promise<{ modelCount: number; thumbnailCount: number }> => {
      const name = input.name.trim() || "Personalizado";
      const baseUrl = normalizeBaseUrl(input.baseUrl);
      const config: CustomProviderConfig = { id, name, baseUrl };
      if (input.apiKey !== undefined && input.apiKey.trim()) {
        setProviderKey(id, input.apiKey);
      }
      updateSettings({
        customProviders: settingsRef.current.customProviders.map((p) =>
          p.id === id ? config : p,
        ),
      });
      const list = await loadProviderCatalog(customProviderDef(config), true);
      return {
        modelCount: list.length,
        thumbnailCount: list.filter((m) => m.thumbnailUrl).length,
      };
    },
    [loadProviderCatalog, setProviderKey, updateSettings],
  );

  const deleteCustomProvider = useCallback(
    (id: string) => {
      const s = settingsRef.current;
      setProviderKey(id, "");
      const chain = s.chain.filter((ref) => parseModelRef(ref).providerId !== id);
      updateSettings({
        customProviders: s.customProviders.filter((p) => p.id !== id),
        chain,
        activeProviderId:
          s.activeProviderId === id
            ? chain[0]
              ? parseModelRef(chain[0]).providerId
              : "openrouter"
            : s.activeProviderId,
      });
      setCatalogs((prev) => {
        const next = { ...prev };
        delete next[id];
        return next;
      });
    },
    [setProviderKey, updateSettings],
  );

  // ---------- sessões e mensagens ----------
  const mode: AppMode = settings.mode === "code" ? "code" : "kaname";
  const modeRef = useRef<AppMode>(mode);
  modeRef.current = mode;
  const sessionsQuery = useQuery({
    queryKey: ["sessions"],
    queryFn: () => api.listSessions({}),
  });
  const allSessions = sessionsQuery.data?.sessions ?? [];
  const allSessionsRef = useRef(allSessions);
  allSessionsRef.current = allSessions;
  // cada aba tem suas conversas: Kaname e Kaname Code não se misturam
  const sessions = allSessions.filter((s) => s.mode === mode);
  const sessionsRef = useRef(sessions);
  sessionsRef.current = sessions;
  // sincroniza o repo ao trocar de chat (definido na seção GitHub)
  const syncRepoRef = useRef<
    (session: { repo: string | null; branch: string | null }) => void
  >(() => undefined);
  const [activeSessionId, setActiveSessionId] = useState<number | null>(settings.activeSessionId);
  const [messages, setMessages] = useState<Msg[]>([]);
  const [messagesLoading, setMessagesLoading] = useState(false);
  const activeSessionRef = useRef<number | null>(activeSessionId);
  activeSessionRef.current = activeSessionId;

  const loadMessages = useCallback(async (sessionId: number) => {
    setMessagesLoading(true);
    try {
      const { messages: rows } = await api.getMessages({ sessionId });
      if (activeSessionRef.current !== sessionId) return;
      setMessages(
        rows.map((r) => ({
          id: r.id,
          role: r.role,
          content: r.content,
          meta: r.meta ? (JSON.parse(r.meta) as MsgMeta) : null,
          createdAt: r.createdAt,
        })),
      );
    } catch {
      /* sessão pode ter sido apagada */
    } finally {
      if (activeSessionRef.current === sessionId) setMessagesLoading(false);
    }
  }, []);

  const createSessionMut = useMutation({
    mutationFn: (args: {
      title: string;
      mode: AppMode;
      repo: string | null;
      branch: string | null;
    }) => api.createSession(args),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["sessions"] }),
  });

  const ensuringRef = useRef<Promise<number> | null>(null);
  const ensureSession = useCallback(async (): Promise<number> => {
    if (activeSessionRef.current) return activeSessionRef.current;
    if (!ensuringRef.current) {
      ensuringRef.current = (async () => {
        const { session } = await createSessionMut.mutateAsync({
          title: "Nova sessão",
          mode: modeRef.current,
          repo: modeRef.current === "code" ? settingsRef.current.repo : null,
          branch: modeRef.current === "code" ? settingsRef.current.branch : null,
        });
        setActiveSessionId(session.id);
        activeSessionRef.current = session.id;
        updateSettings({ activeSessionId: session.id });
        return session.id;
      })().finally(() => {
        ensuringRef.current = null;
      });
    }
    return ensuringRef.current;
  }, [createSessionMut, updateSettings]);

  // abre a última sessão ao entrar
  const bootedRef = useRef(false);
  useEffect(() => {
    if (bootedRef.current || !sessionsQuery.data) return;
    bootedRef.current = true;
    const list = sessionsQuery.data.sessions.filter(
      (s) => s.mode === modeRef.current,
    );
    const wanted = settingsRef.current.activeSessionId;
    const target = list.find((s) => s.id === wanted) ?? list[0];
    if (target) {
      setActiveSessionId(target.id);
      activeSessionRef.current = target.id;
      syncRepoRef.current(target);
      void loadMessages(target.id);
    }
  }, [sessionsQuery.data, loadMessages]);

  const appendLocal = useCallback(
    async (role: Msg["role"], content: string, meta: MsgMeta | null = null) => {
      const sessionId = await ensureSession();
      const temp: Msg = {
        id: tempId--,
        role,
        content,
        meta,
        createdAt: new Date().toISOString(),
      };
      setMessages((prev) => [...prev, temp]);
      try {
        const { message } = await api.appendMessage({
          sessionId,
          role,
          content,
          meta: meta ? JSON.stringify(meta) : null,
        });
        setMessages((prev) =>
          prev.map((m) => (m.id === temp.id ? {...m, id: message.id } : m)),
        );
        queryClient.invalidateQueries({ queryKey: ["sessions"] });
      } catch {
        /* fica só local; a conversa continua */
      }
      return temp;
    },
    [ensureSession, queryClient],
  );

  const note = useCallback(
    (
      text: string,
      kind: MsgMeta["kind"] = "info",
      link?: string,
      extra?: { expandable?: boolean },
    ) => {
      void appendLocal("note", text, {
        kind,
        ...(link ? { link } : {}),
        ...(extra?.expandable ? { expandable: true } : {}),
      });
    },
    [appendLocal],
  );

  // ---------- artefatos (abrem dentro do app) ----------
  noteRef.current = note;
  const artifactsQuery = useQuery({
    queryKey: ["artifacts"],
    queryFn: () => api.listArtifacts({ sessionId: null }),
  });
  const artifacts = artifactsQuery.data?.artifacts ?? [];
  const workspaceQuery = useQuery({
    queryKey: ["workspace", activeSessionId],
    queryFn: () =>
      activeSessionId
        ? api.listWorkspaceFiles({ sessionId: activeSessionId })
        : Promise.resolve({ files: [] }),
    enabled: Boolean(activeSessionId),
  });
  const workspaceCount = workspaceQuery.data?.files.length ?? 0;
  const [openArtifact, setOpenArtifact] = useState<Artifact | null>(null);
  const artifactConsoleRef = useRef("");

  const announceArtifact = useCallback(
    (artifact: Artifact, updated: boolean) => {
      void appendLocal(
        "note",
        `⏺ Artefato(${artifact.title})\n⎿ ${updated ? "atualizado" : "criado"} e aberto aqui dentro do app — prévia, código e console nas abas do artefato`,
        {
          kind: "success",
          artifactId: artifact.id,
          artifactTitle: artifact.title,
          artifactKind: artifact.kind,
        },
      );
      setOpenArtifact(artifact);
      queryClient.invalidateQueries({ queryKey: ["artifacts"] });
    },
    [appendLocal, queryClient],
  );

  const openArtifactById = useCallback(
    async (id: number) => {
      const known = artifacts.find((a) => a.id === id);
      if (known) {
        setOpenArtifact(known);
        return;
      }
      try {
        const { artifacts: rows } = await api.listArtifacts({ sessionId: null });
        const found = rows.find((a) => a.id === id);
        if (found) setOpenArtifact(found);
        else note("esse artefato não existe mais (foi apagado).", "warn");
      } catch {
        note("não consegui abrir o artefato agora.", "error");
      }
    },
    [artifacts, note],
  );

  /** Bloco de código da conversa vira artefato com um toque. */
  const openCodeAsArtifact = useCallback(
    async (block: CodeBlockInfo, kind: ArtifactKind) => {
      try {
        const sessionId = await ensureSession();
        const title = block.path
          ? block.path.split("/").pop() ?? "Artefato"
          : kind === "react"
            ? "App React"
            : kind === "svg"
              ? "Desenho SVG"
              : kind === "markdown"
                ? "Documento"
                : "Site";
        const { artifact } = await api.saveArtifact({
          id: null,
          sessionId,
          title,
          kind,
          language: block.lang || kind,
          code: block.code,
        });
        announceArtifact(artifact, false);
      } catch (err) {
        note(
          `não consegui criar o artefato: ${err instanceof Error ? err.message : "erro desconhecido"}`,
          "error",
        );
      }
    },
    [announceArtifact, ensureSession, note],
  );

  // ---------- login do GitHub por código (device flow) ----------
  const ghClientIdRef = useRef(ghClientId);
  ghClientIdRef.current = ghClientId;
  const effectiveGhClientId = () => ghClientIdRef.current.trim() || DEFAULT_GH_CLIENT_ID;

  const storeGhRefresh = useCallback(
    (
      refreshToken: string | null,
      expiresIn: number | null,
      clientId: string = effectiveGhClientId(),
    ) => {
      if (refreshToken && expiresIn) {
        lsSet(
          LS.ghRefresh,
          JSON.stringify({
            refreshToken,
            expiresAt: Date.now() + expiresIn * 1000,
            clientId,
          }),
        );
      }
    },
    [],
  );

  const startGithubLogin = useCallback(async (): Promise<DeviceLoginStart> => {
    const r = await api.githubDeviceStart({ clientId: effectiveGhClientId() });
    if (!r.ok || !r.deviceCode || !r.userCode || !r.verificationUri) {
      throw new Error(r.message ?? "Não consegui gerar o código de login do GitHub.");
    }
    return {
      deviceCode: r.deviceCode,
      userCode: r.userCode,
      verificationUri: r.verificationUri,
      verificationUriComplete: r.verificationUriComplete,
      expiresIn: r.expiresIn,
      interval: r.interval,
    };
  }, []);

  const pollGithubLogin = useCallback(
    async (deviceCode: string): Promise<DeviceLoginPoll> => {
      const r = await api.githubDevicePoll({
        clientId: effectiveGhClientId(),
        deviceCode,
      });
      if (r.status === "ok" && r.accessToken) {
        setGhToken(r.accessToken);
        storeGhRefresh(r.refreshToken, r.expiresIn);
        note(
          "Conta Kaname Code\nEntrou com o GitHub. Sua conta do GitHub agora é sua conta Kaname Code.",
          "success",
        );
      }
      return { status: r.status, message: r.message };
    },
    [note, setGhToken, storeGhRefresh],
  );

  const ghLogout = useCallback(() => {
    setGhToken("");
    updateSettings({ accountLogin: null, accountName: null, accountAvatar: null });
    note("Você saiu da conta Kaname Code (GitHub) neste aparelho.", "info");
  }, [note, setGhToken, updateSettings]);

  // token OAuth com validade: renova sozinho antes de vencer —
  // agenda o timer para 5 min antes, mesmo com o app aberto por horas
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    let cancelled = false;
    const schedule = () => {
      try {
        const raw = lsGet(LS.ghRefresh);
        if (!raw) return;
        const saved = JSON.parse(raw) as {
          refreshToken: string;
          expiresAt: number;
          clientId: string;
        };
        const wait = Math.max(0, saved.expiresAt - Date.now() - 5 * 60_000);
        timer = setTimeout(() => {
          if (cancelled) return;
          void api
            .githubRefreshToken({
              clientId: saved.clientId || DEFAULT_GH_CLIENT_ID,
              refreshToken: saved.refreshToken,
            })
            .then((r) => {
              if (r.ok && r.accessToken) {
                setGhToken(r.accessToken);
                storeGhRefresh(r.refreshToken, r.expiresIn, saved.clientId);
                schedule();
              }
            })
            .catch(() => undefined);
        }, Math.min(wait, 2_147_483_647));
      } catch {
        /* refresh ilegível: login de novo pelo código resolve */
      }
    };
    schedule();
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ghToken]);

  const newSession = useCallback(async () => {
    const { session } = await createSessionMut.mutateAsync({
      title: "Nova sessão",
      mode: modeRef.current,
      repo: modeRef.current === "code" ? settingsRef.current.repo : null,
      branch: modeRef.current === "code" ? settingsRef.current.branch : null,
    });
    setActiveSessionId(session.id);
    activeSessionRef.current = session.id;
    updateSettings({ activeSessionId: session.id });
    setMessages([]);
    setContextMd("");
    setPending([]);
    setGenerated([]);
    lastContextCountRef.current = -1;
  }, [createSessionMut, updateSettings]);

  const openSession = useCallback(
    (id: number) => {
      if (activeSessionRef.current === id) return;
      setActiveSessionId(id);
      activeSessionRef.current = id;
      updateSettings({ activeSessionId: id });
      // limpa já: sem piscar a conversa antiga nem vazar o context.md
      setMessages([]);
      setContextMd("");
      setPending([]);
      setGenerated([]);
      lastContextCountRef.current = -1;
      // cada chat trabalha no seu repo: trocar de chat troca o repo
      const target = allSessionsRef.current.find((x) => x.id === id);
      if (target) syncRepoRef.current(target);
      void loadMessages(id);
    },
    [loadMessages, updateSettings],
  );

  const deleteSession = useCallback(
    async (id: number) => {
      await api.deleteSession({ id }).catch(() => undefined);
      queryClient.invalidateQueries({ queryKey: ["sessions"] });
      if (activeSessionRef.current === id) {
        setActiveSessionId(null);
        activeSessionRef.current = null;
        setMessages([]);
        setContextMd("");
        updateSettings({ activeSessionId: null });
      }
    },
    [queryClient, updateSettings],
  );

  /**
   * Troca de aba do app (menu): Kaname é a padrão
   * (sem GitHub, sem extensões); Kaname Code é a completa. Cada aba
   * abre na sua conversa mais recente — as conversas não se misturam.
   */
  const switchMode = useCallback(
    (next: AppMode) => {
      setDrawerOpen(false);
      setPanel(null);
      setAttachMenu(false);
      if (next === modeRef.current) return;
      modeRef.current = next;
      updateSettings({ mode: next });
      setPending([]);
      setGenerated([]);
      if (next === "kaname") setAttached([]);
      const target = allSessionsRef.current.find((x) => x.mode === next);
      if (target) {
        setActiveSessionId(target.id);
        activeSessionRef.current = target.id;
        updateSettings({ activeSessionId: target.id });
        setMessages([]);
        setContextMd("");
        lastContextCountRef.current = -1;
        syncRepoRef.current(target);
        void loadMessages(target.id);
      } else {
        setActiveSessionId(null);
        activeSessionRef.current = null;
        updateSettings({ activeSessionId: null });
        setMessages([]);
        setContextMd("");
        lastContextCountRef.current = -1;
        if (next === "kaname") {
          settingsRef.current = {...settingsRef.current, repo: null, branch: null };
          updateSettings({ repo: null, branch: null });
          setRepoInfo(null);
          setTree([]);
          setBranches([]);
        }
      }
    },
    [loadMessages, updateSettings],
  );

  // ---------- GitHub ----------
  const [repoInfo, setRepoInfo] = useState<GHRepo | null>(null);
  const [branches, setBranches] = useState<string[]>([]);
  const [tree, setTree] = useState<GHTreeItem[]>([]);
  const [treeLoading, setTreeLoading] = useState(false);
  const [treeError, setTreeError] = useState<string | null>(null);
  const [attached, setAttached] = useState<AttachedFile[]>(() => {
    try {
      const raw = lsGet(LS.attached);
      return raw ? (JSON.parse(raw) as AttachedFile[]) : [];
    } catch {
      return [];
    }
  });

  useEffect(() => {
    lsSet(LS.attached, attached.length > 0 ? JSON.stringify(attached) : "");
  }, [attached]);

  const loadTreeFor = useCallback(
    async (repo: string, branch: string) => {
      setTreeLoading(true);
      setTreeError(null);
      try {
        const { items, truncated } = await fetchTree(repo, branch, ghToken || null);
        if (settingsRef.current.repo !== repo) return;
        setTree(items);
        if (truncated) setTreeError("Repo muito grande: a árvore veio truncada pelo GitHub.");
      } catch (err) {
        setTreeError(err instanceof Error ? err.message : "Não consegui ler os arquivos do repo.");
      } finally {
        setTreeLoading(false);
      }
    },
    [ghToken],
  );

  const loadTree = useCallback(async () => {
    const repo = settingsRef.current.repo;
    if (!repo) return;
    try {
      const info =
        repoInfo && repoInfo.fullName === repo ? repoInfo : await fetchRepo(repo, ghToken || null);
      setRepoInfo(info);
      const branch = settingsRef.current.branch ?? info.defaultBranch;
      if (!settingsRef.current.branch) updateSettings({ branch });
      fetchBranches(repo, ghToken || null)
        .then(setBranches)
        .catch(() => setBranches([info.defaultBranch]));
      await loadTreeFor(repo, branch);
    } catch (err) {
      setTreeError(err instanceof Error ? err.message : "Não consegui ler os arquivos do repo.");
    }
  }, [ghToken, loadTreeFor, repoInfo, updateSettings]);

  /** Coloca um repo (com branch) como o repo do chat atual, na tela. */
  const applyRepoState = useCallback(
    async (info: GHRepo, branch: string) => {
      setRepoInfo(info);
      settingsRef.current = {...settingsRef.current, repo: info.fullName, branch };
      updateSettings({ repo: info.fullName, branch });
      setAttached((prev) => prev.filter((a) => a.repo === info.fullName));
      fetchBranches(info.fullName, ghToken || null)
        .then(setBranches)
        .catch(() => setBranches([info.defaultBranch]));
      await loadTreeFor(info.fullName, branch);
    },
    [ghToken, loadTreeFor, updateSettings],
  );

  /** Escolher repo: vale para ESTE chat e fica salvo nele. */
  const connectRepo = useCallback(
    async (fullName: string) => {
      const info = await fetchRepo(fullName, ghToken || null);
      const branch =
        settingsRef.current.repo === info.fullName && settingsRef.current.branch
          ? settingsRef.current.branch
          : info.defaultBranch;
      await applyRepoState(info, branch);
      if (activeSessionRef.current) {
        await api
          .updateSession({
            id: activeSessionRef.current,
            repo: info.fullName,
            branch,
          })
          .catch(() => undefined);
        queryClient.invalidateQueries({ queryKey: ["sessions"] });
      } else {
        const { session } = await createSessionMut.mutateAsync({
          title: "Nova sessão",
          mode: "code",
          repo: info.fullName,
          branch,
        });
        setActiveSessionId(session.id);
        activeSessionRef.current = session.id;
        updateSettings({ activeSessionId: session.id });
      }
      note(
        `⏺ GitHub(${info.fullName})\n⎿ repo deste chat · branch ${branch}${info.private ? " · privado" : ""}`,
        "tool",
      );
    },
    [applyRepoState, createSessionMut, ghToken, note, queryClient, updateSettings],
  );

  const disconnectRepo = useCallback(() => {
    settingsRef.current = {...settingsRef.current, repo: null, branch: null };
    updateSettings({ repo: null, branch: null });
    setRepoInfo(null);
    setTree([]);
    setBranches([]);
    setAttached([]);
    if (activeSessionRef.current) {
      api
        .updateSession({ id: activeSessionRef.current, repo: null, branch: null })
        .then(() => queryClient.invalidateQueries({ queryKey: ["sessions"] }))
        .catch(() => undefined);
    }
    note("Este chat ficou sem repo. Escolhe outro em + → escolher repo.", "info");
  }, [note, queryClient, updateSettings]);

  const setBranch = useCallback(
    (branch: string) => {
      updateSettings({ branch });
      if (activeSessionRef.current) {
        api
          .updateSession({ id: activeSessionRef.current, branch })
          .then(() => queryClient.invalidateQueries({ queryKey: ["sessions"] }))
          .catch(() => undefined);
      }
      const repo = settingsRef.current.repo;
      if (repo) void loadTreeFor(repo, branch);
    },
    [loadTreeFor, queryClient, updateSettings],
  );

  // trocar de chat troca o repo junto (cada chat guarda o seu)
  syncRepoRef.current = (session) => {
    const current = settingsRef.current;
    if (!session.repo) {
      if (current.repo) {
        settingsRef.current = {...settingsRef.current, repo: null, branch: null };
        updateSettings({ repo: null, branch: null });
        setRepoInfo(null);
        setTree([]);
        setBranches([]);
        setAttached([]);
      }
      return;
    }
    const branch =
      session.branch ??
      (current.repo === session.repo ? current.branch : null);
    const sameRepo = current.repo === session.repo;
    updateSettings({ repo: session.repo, branch });
    if (!sameRepo) {
      setRepoInfo(null);
      setTree([]);
      setBranches([]);
      setAttached((prev) => prev.filter((a) => a.repo === session.repo));
    }
    const repo = session.repo;
    fetchRepo(repo, ghToken || null)
      .then(async (info) => {
        if (settingsRef.current.repo !== repo) return;
        await applyRepoState(info, branch ?? info.defaultBranch);
      })
      .catch(() => undefined);
  };

  const attachFile = useCallback(
    async (path: string) => {
      const repo = settingsRef.current.repo;
      if (!repo) throw new Error("Conecte um repo primeiro.");
      const branch = settingsRef.current.branch ?? repoInfo?.defaultBranch ?? "main";
      const file = await fetchFile(repo, path, branch, ghToken || null);
      setAttached((prev) => {
        const without = prev.filter((a) => a.path !== path);
        return [...without, { path, content: file.content, repo }];
      });
      const lines = file.content.split("\n").length;
      note(`⏺ Read(${path})\n⎿ ${lines} linhas anexadas ao contexto`, "tool");
    },
    [ghToken, note, repoInfo],
  );

  const detachFile = useCallback((path: string) => {
    setAttached((prev) => prev.filter((a) => a.path !== path));
  }, []);

  // ---------- extensões: plugins @, skills &, connectors # ----------
  const extensionsQuery = useQuery({
    queryKey: ["extensions"],
    queryFn: () => api.listExtensions({ limit: 500, offset: 0 }),
  });
  const extensions = useMemo<Extension[]>(
    () => (extensionsQuery.data?.extensions ?? []).map(parseExtension),
    [extensionsQuery.data],
  );
  const extensionsRef = useRef<Extension[]>([]);
  extensionsRef.current = extensions;
  const [extTab, setExtTab] = useState<ExtKind>("plugin");
  const [connectorTokens, setConnectorTokens] = useState<Record<string, string>>(() => {
    try {
      const raw = lsGet(LS.connectorTokens);
      return raw ? (JSON.parse(raw) as Record<string, string>) : {};
    } catch {
      return {};
    }
  });

  const getConnectorToken = useCallback(
    (slug: string) => connectorTokens[slug] ?? "",
    [connectorTokens],
  );
  const setConnectorToken = useCallback((slug: string, token: string) => {
    setConnectorTokens((prev) => {
      const next = {...prev };
      if (token) next[slug] = token;
      else delete next[slug];
      lsSet(LS.connectorTokens, Object.keys(next).length > 0 ? JSON.stringify(next) : "");
      return next;
    });
  }, []);

  const saveExtension = useCallback(
    async (draft: ExtensionDraft): Promise<Extension> => {
      const { extension } = await api.saveExtension({
        id: draft.id,
        kind: draft.kind,
        slug: draft.slug,
        name: draft.name,
        description: draft.description,
        source: draft.source,
        content: JSON.stringify(draft.content),
        enabled: draft.enabled,
        pinned: draft.pinned,
      });
      // Atualiza o cache na mão em vez de rebuscar tudo: com plugin
      // pesado (vários MB), invalidar rebaixaria a lista inteira.
      queryClient.setQueryData(
        ["extensions"],
        (prev: { extensions: (typeof extension)[] } | undefined) => {
          const rows = prev?.extensions ?? [];
          const at = rows.findIndex(
            (r) => r.id === extension.id || (r.kind === extension.kind && r.slug === extension.slug),
          );
          const next =
            at >= 0
              ? rows.map((r, i) => (i === at ? extension : r))
              : [...rows, extension];
          return { extensions: next };
        },
      );
      return parseExtension(extension);
    },
    [queryClient],
  );
  const patchExtension = useCallback(
    async (id: number, patch: { enabled?: boolean; pinned?: boolean }) => {
      await api.patchExtension({ id,...patch });
      queryClient.setQueryData(
        ["extensions"],
        (
          prev:
            | { extensions: { id: number; enabled: boolean; pinned: boolean }[] }
            | undefined,
        ) =>
          prev
            ? {
                extensions: prev.extensions.map((r) =>
                  r.id === id ? {...r,...patch } : r,
                ),
              }
            : prev,
      );
    },
    [queryClient],
  );
  const deleteExtension = useCallback(
    async (id: number) => {
      await api.deleteExtension({ id });
      queryClient.setQueryData(
        ["extensions"],
        (prev: { extensions: { id: number }[] } | undefined) =>
          prev
            ? { extensions: prev.extensions.filter((r) => r.id !== id) }
            : prev,
      );
    },
    [queryClient],
  );

  /**
   * Conteúdo de uma extensão sob demanda: a listagem traz só
   * metadados leves; o pacote inteiro só baixa quando ela é
   * invocada, fixada, editada ou testada.
   */
  const loadExtensionContent = useCallback(
    async (ext: Extension): Promise<Extension> => {
      if (ext.contentLoaded !== false) return ext;
      const { extension } = await api.getExtension({ id: ext.id });
      if (!extension) return ext;
      queryClient.setQueryData(
        ["extensions"],
        (prev: { extensions: (typeof extension)[] } | undefined) =>
          prev
            ? {
                ...prev,
                extensions: prev.extensions.map((r) =>
                  r.id === extension.id ? extension : r,
                ),
              }
            : prev,
      );
      const loaded = parseExtension(extension);
      extensionsRef.current = extensionsRef.current.map((e) =>
        e.id === loaded.id ? loaded : e,
      );
      return loaded;
    },
    [queryClient],
  );

  // ---------- plugins pré-instalados (@recorta-e-cola, @olhos,
  // @gerar-imagem, @codigo-para-midia, @xclaude): semeia uma única
  // vez cada um — apagar não faz voltar sozinho ----------
  const builtinsSeededRef = useRef(false);
  useEffect(() => {
    // extensões são só da aba Kaname Code: na Kaname nem semeia
    if (mode !== "code") return;
    if (builtinsSeededRef.current || !extensionsQuery.data) return;
    const settings = settingsRef.current;
    if (settings.builtinsInstalled && settings.xclaudeInstalled) {
      builtinsSeededRef.current = true;
      return;
    }
    builtinsSeededRef.current = true;
    const existing = new Set(extensionsRef.current.map((e) => `${e.kind}:${e.slug}`));
    void (async () => {
      for (const draft of BUILTIN_PLUGINS) {
        // quem já tinha os pré-instalados antigos só recebe o
        // @xclaude, que chegou depois (marca própria nas settings)
        if (settings.builtinsInstalled && draft.slug !== "xclaude") continue;
        if (!existing.has(`${draft.kind}:${draft.slug}`)) {
          await saveExtension(draft).catch(() => undefined);
        }
      }
      updateSettings({ builtinsInstalled: true, xclaudeInstalled: true });
    })();
  }, [mode, extensionsQuery.data, saveExtension, updateSettings]);

  // ---------- anexos do aparelho + mídia gerada ----------
  const [pending, setPending] = useState<PendingAttachment[]>([]);
  const pendingRef = useRef<PendingAttachment[]>([]);
  pendingRef.current = pending;
  const [generated, setGenerated] = useState<GeneratedMedia[]>([]);
  const generatedRef = useRef<GeneratedMedia[]>([]);
  generatedRef.current = generated;
  const [attachMenu, setAttachMenu] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const addGenerated = useCallback((media: GeneratedMedia) => {
    setGenerated((prev) => [...prev.slice(-11), media]);
  }, []);

  const onPickFiles = useCallback(
    async (files: FileList | null) => {
      if (!files || files.length === 0) return;
      for (const file of Array.from(files).slice(0, 8)) {
        try {
          const att = await processAttachment(file);
          setPending((prev) => [...prev.slice(-7), att]);
          const detail =
            att.kind === "image"
              ? `imagem ${att.width ?? "?"}×${att.height ?? "?"}`
              : att.kind === "video"
                ? `vídeo de ${Math.round(att.durationSec ?? 0)}s · ${att.frames?.length ?? 0} quadros para análise`
                : att.kind === "zip"
                ? `${att.zipFiles?.length ?? 0} arquivo(s) extraídos para o ambiente${att.zipSkipped?.length ? ` · ${att.zipSkipped.length} pulado(s)` : ""}`
                : att.kind === "text"
                  ? `${(att.text ?? "").split("\n").length} linhas de texto`
                  : formatBytes(att.size);
          note(`⏺ Anexo(${att.name})\n⎿ ${detail} · vai junto na próxima mensagem`, "tool");
        } catch (err) {
          note(`✗ ${err instanceof Error ? err.message : "não consegui anexar"}`, "error");
        }
      }
    },
    [note],
  );

  // ---------- context.md da sessão ----------
  const [contextMd, setContextMd] = useState("");
  const contextMdRef = useRef("");
  contextMdRef.current = contextMd;
  const contextSaveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const persistContext = useCallback((sessionId: number, content: string) => {
    setContextMd(content);
    if (contextSaveTimer.current) clearTimeout(contextSaveTimer.current);
    contextSaveTimer.current = setTimeout(() => {
      api.saveContext({ sessionId, content }).catch(() => undefined);
    }, 500);
  }, []);

  const refreshContext = useCallback(
    (msgs: Msg[], extra?: { partial?: string; lastEvent?: string }) => {
      const sessionId = activeSessionRef.current;
      if (!sessionId) return;
      const content = buildContextMd(msgs, {
        sessionTitle:
          sessions.find((x) => x.id === sessionId)?.title ?? "sessão do Kaname Code",
        repo: settingsRef.current.repo,
        branch: settingsRef.current.branch,
        chain: settingsRef.current.chain,
        attachedPaths: attached.map((a) => a.path),
        partial: extra?.partial,
        lastEvent: extra?.lastEvent,
      });
      persistContext(sessionId, content);
    },
    [attached, persistContext, sessions],
  );
  const refreshContextRef = useRef(refreshContext);
  refreshContextRef.current = refreshContext;
  const messagesRef = useRef<Msg[]>([]);
  messagesRef.current = messages;

  // context.md se atualiza sozinho a cada mensagem nova da sessão
  const lastContextCountRef = useRef(-1);
  useEffect(() => {
    if (messages.length === lastContextCountRef.current) return;
    lastContextCountRef.current = messages.length;
    if (messages.length > 0) refreshContextRef.current(messages);
  }, [messages]);

  // carrega o context.md salvo ao trocar de sessão
  useEffect(() => {
    if (!activeSessionId) {
      setContextMd("");
      return;
    }
    let cancelled = false;
    api
      .getContext({ sessionId: activeSessionId })
      .then(({ content }) => {
        if (!cancelled) setContextMd(content);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [activeSessionId]);

  // ---------- conversa ----------
  const [panel, setPanel] = useState<PanelId | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [input, setInput] = useState("");
  const [streaming, setStreaming] = useState<string | null>(null);
  const [streamModel, setStreamModel] = useState<string | null>(null);
  // quem está respondendo agora (pode ser a Kaname, principal ou reserva)
  const streamModelRef = useRef<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [activity, setActivity] = useState<AgentActivity>(PENSANDO);
  const activityRef = useRef<AgentActivity>(PENSANDO);
  const baseActivityRef = useRef<AgentActivity>(PENSANDO);
  const setAgentActivity = useCallback((next: AgentActivity) => {
    activityRef.current = next;
    setActivity(next);
  }, []);
  const abortRef = useRef<AbortController | null>(null);
  // streaming agrupado: token não redesenha a tela um a um (ver onToken)
  const streamPendingRef = useRef<string | null>(null);
  const streamTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // janela de mensagens: conversa longa não monta tudo de uma vez
  const [visibleMessages, setVisibleMessages] = useState(80);
  useEffect(() => {
    setVisibleMessages(80);
  }, [activeSessionId]);
  const lastCheckpointRef = useRef(0);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const stickRef = useRef(true);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  const scrollToBottom = useCallback(() => {
    const el = scrollRef.current;
    if (el && stickRef.current) el.scrollTop = el.scrollHeight;
  }, []);

  useEffect(() => {
    scrollToBottom();
  }, [messages, streaming, busy, scrollToBottom]);

  const sessionCost = useMemo(() => {
    let cost = 0;
    let tokens = 0;
    for (const m of messages) {
      if (m.meta?.costUsd) cost += m.meta.costUsd;
      tokens += (m.meta?.promptTokens ?? 0) + (m.meta?.completionTokens ?? 0);
    }
    return { cost, tokens };
  }, [messages]);

  const buildHistory = useCallback(
    (
      extraUser?: string | ContentPart[],
      activeExtensions: Extension[] = [],
    ): ChatMessage[] => {
      const s = settingsRef.current;
      const primary = chainModels[0];
      // Orçamento para plugins/skills ativos: fração da janela do
      // modelo principal. Plugin pesado entra recortado por relevância
      // e o resto é lido sob demanda (buscar_no_plugin), então nem
      // modelo de contexto pequeno estoura.
      const contextLength = primary?.contextLength ?? 128_000;
      const extBudgetChars = Math.round(
        Math.min(240_000, Math.max(40_000, contextLength * 3.6 * 0.28)),
      );
      const queryText =
        typeof extraUser === "string"
          ? extraUser
          : (extraUser ?? [])
              .map((part) => (part.type === "text" ? part.text : ""))
              .join(" ");
      const system = buildSystemPrompt({
        mode: modeRef.current,
        presetId: s.presetId,
        customPrompt: s.customPrompt,
        extraInstructions: s.extraInstructions,
        kanameMd: s.kanameMd,
        repo: modeRef.current === "code" ? s.repo : null,
        branch: modeRef.current === "code" ? s.branch : null,
        githubLoggedIn: modeRef.current === "code" && Boolean(ghToken),
        attachedFiles:
          modeRef.current === "code"
            ? attached.map((a) => ({ path: a.path, content: a.content }))
            : [],
        modelId: primary?.remoteId ?? primary?.id ?? s.chain[0] ?? "desconhecido",
        modelName: primary ? prettyModelName(primary) : "Modelo",
        providerName: primary
          ? providerDisplayName(
              primary.providerId ?? parseModelRef(primary.id).providerId,
              s.customProviders,
            )
          : providerDisplayName(s.activeProviderId, s.customProviders),
        contextLength: primary?.contextLength ?? null,
        extensionsCatalog:
          modeRef.current === "code"
            ? extensionsCatalog(extensionsRef.current)
            : "", 
        activeExtensions: activeExtensionsContext(activeExtensions, {
          budgetChars: extBudgetChars,
          query: queryText,
        }),
        contextMd: contextMdRef.current,
      });
      const history: ChatMessage[] = [{ role: "system", content: system }];
      for (const m of messages) {
        if (m.role === "user" || m.role === "assistant") {
          history.push({ role: m.role, content: m.content });
        }
      }
      if (extraUser) history.push({ role: "user", content: extraUser });
      return history;
    },
    [attached, chainModels, ghToken, messages],
  );

  /** Bate-papo simples: prompt curto e histórico recente, sem ferramentas. */
  const buildFastHistory = useCallback((text: string): ChatMessage[] => {
    const modeLabel = modeRef.current === "code" ? "Kaname Code" : "Kaname";
    const recent = messages
      .filter((m) => m.role === "user" || m.role === "assistant")
      .slice(-8)
      .map((m) => ({
        role: m.role as "user" | "assistant",
        content: m.content.slice(0, 1_200),
      }));
    return [
      {
        role: "system",
        content: `Você é a ${modeLabel}, uma assistente simpática e direta. Responda em português brasileiro, salvo se a pessoa escrever em outro idioma. Isto é bate-papo simples: responda rápido, curto e natural, sem plano, sem lista longa e sem emoji. Frases começam com letra maiúscula.`,
      },
      ...recent,
      { role: "user", content: text },
    ];
  }, [messages]);

  const runChat = useCallback(
    async (
      history: ChatMessage[],
      tooling?: { tools: ToolDef[]; onToolCall: (call: ToolCall) => Promise<string> },
      runOptions?: {
        fast?: boolean;
        activity?: AgentActivity;
        task?: TaskRouting;
        retryText?: string;
      },
    ): Promise<{ text: string; servedModel: string } | null> => {
      const fast = runOptions?.fast === true;
      const baseActivity = runOptions?.activity ?? PENSANDO;
      baseActivityRef.current = baseActivity;
      if (chainModels.length === 0) {
        setPanel("modelos");
        note("Escolha um modelo principal para começar — em /modelos (extras) dá para usar a Kaname como principal, sem chave.", "warn");
        return null;
      }
      const s = settingsRef.current;
      const anyUsable = chainModels.some((m) => {
        if (isKanameModelId(m.id) || isMagicallyModelId(m.id)) return true;
        const runtime = providerRuntime(
          m.providerId ?? parseModelRef(m.id).providerId,
          s.customProviders,
          providerKeysRef.current,
        );
        return Boolean(runtime && (!runtime.requiresKey || runtime.apiKey));
      });
      if (!anyUsable) {
        setPanel("provedores");
        note("Conecte a chave de um provedor para conversar — ou usa a Kaname como principal nos extras de /modelos, que ela responde sem chave.", "warn");
        return null;
      }
      const controller = new AbortController();
      abortRef.current = controller;
      setBusy(true);
      setAgentActivity(baseActivity);
      setStreaming("");
      setStreamModel(chainModels[0]?.id ?? null);
      streamModelRef.current = chainModels[0]?.id ?? null;
      try {
        const result = await streamChat(
          chainModels,
          history,
          {
            temperature: settingsRef.current.temperature,
            maxTokens: settingsRef.current.maxTokens,
            reasoningEffort: settingsRef.current.reasoningEffort,
          },
          {
            onToken: (full) => {
              // Agrupa os tokens: redesenhar (e reparsear o markdown)
              // a cada token travava o aparelho. A tela atualiza a
              // cada ~40 ms com o texto mais recente — o olho não
              // percebe a diferença, a CPU percebe muito.
              streamPendingRef.current = full;
              if (!streamTimerRef.current) {
                streamTimerRef.current = setTimeout(() => {
                  streamTimerRef.current = null;
                  if (streamPendingRef.current !== null) {
                    setStreaming(streamPendingRef.current);
                  }
                }, 40);
              }
              if (activityRef.current.label === "Trocando de modelo") {
                setAgentActivity(fast ? { label: "Respondendo" } : baseActivityRef.current);
              } else if (fast && full) {
                setAgentActivity({ label: "Respondendo" });
              }
              // checkpoint no context.md: se cair/esgotar agora, o
              // próximo modelo continua daqui
              const now = Date.now();
              if (now - lastCheckpointRef.current > 6000 && full.length > 80) {
                lastCheckpointRef.current = now;
                refreshContextRef.current(messagesRef.current, { partial: full });
              }
            },
            onNote: (text, kind, meta) => {
              note(text, kind, undefined, meta);
              if (/esgot|→ próximo|continua de onde/.test(text)) {
                refreshContextRef.current(messagesRef.current, { lastEvent: text });
              }
            },
            onServedModel: (id) => {
              setStreamModel(id);
              streamModelRef.current = id;
            },
            onFallback: () => {
              setAgentActivity({ label: "Trocando de modelo" });
            },
            // turno da Kaname (modelo extra): roda na action do app,
            // sem chave do OpenRouter; parar a resposta descarta o
            // resultado quando ele voltar
            runKaname: async ({ messages: turnMessages, tools: turnTools, signal }) => {
              const request = buildKanameRequest(turnMessages, turnTools, {
                hasOpenRouterKey: Boolean(providerKeysRef.current.openrouter),
              });
              const response = await Promise.race([
                api.kanameChat(request),
                new Promise<never>((_resolve, reject) => {
                  if (signal.aborted) reject(new Error("__aborted__"));
                  else
                    signal.addEventListener(
                      "abort",
                      () => reject(new Error("__aborted__")),
                      { once: true },
                    );
                }),
              ]);
              if (!response.ok) {
                throw new Error(
                  response.message ?? "a Kaname não conseguiu responder agora",
                );
              }
              return {
                text: response.text,
                toolCalls: response.toolCalls.map((c, i) => ({
                  id: `kaname_${Date.now()}_${i}`,
                  name: c.name,
                  arguments: c.argumentsJson || "{}",
                })),
              };
            },
            // turno do Kaname Magically Mini 1: roda LOCAL no
            // aparelho, ele mesmo respondendo; sem download, erro
            // claro e o fallback passa adiante (ninguém finge ser ele)
            runMagically: async ({ messages: turnMessages, signal, onToken }) => {
              await api.magicallySeed({}).catch(() => undefined);
              const state = await api.magicallyState({}).catch(() => null);
              const examples: MagicallyExample[] = state?.examples ?? [];
              return runMagicallyTurn({
                messages: turnMessages,
                examples,
                variantId: settingsRef.current.magicallyVariant,
                signal,
                onToken,
              });
            },
           ...(tooling
              ? {
                  onToolCall: async (call: ToolCall) => {
                    setAgentActivity(activityForTool(call.name));
                    try {
                      return await tooling.onToolCall(call);
                    } finally {
                      if (!controller.signal.aborted) {
                        setAgentActivity(baseActivityRef.current);
                      }
                    }
                  },
                }
              : {}),
          },
          controller.signal,
          fast ? [] : (tooling?.tools ?? []),
          {
            fast,
            task: runOptions?.task
              ? {
                  requireTools: runOptions.task.requireTools,
                  complex: runOptions.task.complex,
                  artifactRequired: runOptions.task.artifactRequired,
                }
              : undefined,
            catalogLoadedProviders: Object.entries(catalogsRef.current)
              .filter(([, c]) => c.updatedAt !== null && c.models.length > 0)
              .map(([providerId]) => providerId),
            catalogUpdatedAt: Object.fromEntries(
              Object.entries(catalogsRef.current).map(([providerId, c]) => [
                providerId,
                c.updatedAt,
              ]),
            ),
            resolveProvider: (model) =>
              providerRuntime(
                model.providerId ?? parseModelRef(model.id).providerId,
                settingsRef.current.customProviders,
                providerKeysRef.current,
              ),
          },
        );
        // Sem aviso de "quem respondeu foi X": a troca de modelo já é
        // anunciada na hora em que acontece (só quando um modelo esgota
        // ou não consegue responder), e o rodapé da resposta mostra
        // o(s) modelo(s) que responderam.
        await appendLocal("assistant", result.text || "(resposta vazia)", {
          model: result.servedModels.join(" → ") || result.servedModel,
          promptTokens: result.promptTokens,
          completionTokens: result.completionTokens,
          costUsd: result.costUsd,
          ...(result.incomplete
            ? {
                incomplete: true,
                retryText: runOptions?.retryText ?? "",
              }
            : {}),
        });
        return { text: result.text, servedModel: result.servedModel };
      } catch (err) {
        const msg = err instanceof Error ? err.message : "erro desconhecido";
        if (msg === "__aborted__") {
          note("resposta interrompida.", "info");
        } else {
          // nunca pendurado sem resposta final: mensagem clara +
          // botão continuar retomando o mesmo pedido
          await appendLocal(
            "assistant",
            `Não consegui terminar esta tarefa agora: ${msg}\n\nToca em **Continuar a tarefa** aqui embaixo que eu retomo o mesmo pedido sem você reescrever nada.`,
            {
              incomplete: true,
              retryText: runOptions?.retryText ?? "",
            },
          );
          if (msg.includes("401") || msg.includes("chave")) setPanel("provedores");
          if (msg.includes("402")) setPanel("modelos");
        }
        return null;
      } finally {
        if (streamTimerRef.current) {
          clearTimeout(streamTimerRef.current);
          streamTimerRef.current = null;
        }
        streamPendingRef.current = null;
        setBusy(false);
        setStreaming(null);
        setStreamModel(null);
        streamModelRef.current = null;
        abortRef.current = null;
      }
    },
    [appendLocal, chainModels, note, setAgentActivity],
  );

  const openExtensions = useCallback((tab: ExtKind) => {
    setExtTab(tab);
    setPanel("extensoes");
  }, []);

  /** Instala plugin/skill/connector de um repo e anuncia no terminal. */
  const installExtension = useCallback(
    async (kind: ExtKind, sourceInput: string): Promise<boolean> => {
      note(
        `⏺ Install(${sourceInput} como ${KIND_LABEL[kind]})\n⎿ lendo o repositório…`,
        "tool",
      );
      try {
        let lastProgress = "";
        const result = await installFromSource(kind, sourceInput, ghToken || null, (text) => {
          // só os marcos, para não encher o terminal de notas
          if (/pesado|gigante/.test(text) && text !== lastProgress) {
            lastProgress = text;
            note(`⎿ ${text}`, "tool");
          }
        });
        const saved: Extension[] = [];
        for (const draft of result.drafts) saved.push(await saveExtension(draft));
        const mentions = saved.map((e) => `${SIGIL[e.kind]}${e.slug}`).join(" ");
        const capsLines = saved
          .filter((e) => e.kind !== "connector")
          .map((e) => capabilitiesSummary(analyzeExtension(e)))
          .filter(Boolean)
          .slice(0, 3)
          .map((summary) => `\n⎿ pacote: ${summary} — ferramentas de execução destravadas ao usar`);
        note(
          `⏺ Install(${sourceInput} como ${KIND_LABEL[kind]})\n⎿ instalado: ${mentions}${capsLines.join("")}\n⎿ usa assim: ${mentions.split(" ")[0]} faz isso pra mim`,
          "success",
        );
        for (const warning of result.warnings) note(warning, "warn");
        if (kind === "connector") {
          note("testa a conexão de cada connector em /connectors para carregar as ferramentas.", "info");
        }
        return true;
      } catch (err) {
        note(
          `✗ não consegui instalar como ${KIND_LABEL[kind]}: ${err instanceof Error ? err.message : "erro desconhecido"}`,
          "error",
        );
        return false;
      }
    },
    [ghToken, note, saveExtension],
  );

  /**
   * Reinstala uma extensão já existente da origem dela: repo/URL
   * guardados, ou o rascunho original se for pré-instalada/sugestão.
   * Preserva id, slug, ligado/desligado e fixado; o conteúdo volta a
   * ser o da origem (edições manuais são sobrescritas).
   */
  const reinstallExtension = useCallback(
    async (extInput: Extension): Promise<string> => {
      const ext = await loadExtensionContent(extInput);
      const mention = `${SIGIL[ext.kind]}${ext.slug}`;
      note(`⏺ Reinstall(${mention})\n⎿ buscando a versão atual da origem…`, "tool");
      let draft: ExtensionDraft;
      let warnings: string[] = [];
      if (reinstallSource(ext)) {
        const result = await reinstallFromSource(ext, ghToken || null, (text) => {
          if (/pesado|gigante/.test(text)) note(`⎿ ${text}`, "tool");
        });
        draft = result.draft;
        warnings = result.warnings;
      } else {
        const original =
          BUILTIN_PLUGINS.find((d) => d.kind === ext.kind && d.slug === ext.slug) ??
          SUGGESTIONS.find((sg) => sg.draft?.kind === ext.kind && sg.draft.slug === ext.slug)
            ?.draft;
        if (!original) {
          throw new Error(
            `${mention} foi criado na mão e não tem repositório de origem — para reinstalar, instala de novo pelo dono/repo no painel.`,
          );
        }
        draft = {
         ...original,
          id: ext.id,
          slug: ext.slug,
          enabled: ext.enabled,
          pinned: ext.pinned,
        };
      }
      const saved = await saveExtension(draft);
      const chars = extensionChars(saved);
      const capsSummary =
        saved.kind !== "connector"
          ? capabilitiesSummary(analyzeExtension(saved))
          : "";
      const message = `${mention} reinstalado${saved.kind === "plugin" ? ` (${formatExtSize(chars)})` : ""}${capsSummary ? ` · pacote: ${capsSummary}` : ""} — conteúdo atualizado da origem, menção e ajustes mantidos.`;
      note(`⏺ Reinstall(${mention})\n⎿ ${message}`, "success");
      for (const warning of warnings) note(warning, "warn");
      return message;
    },
    [ghToken, loadExtensionContent, note, saveExtension],
  );

  /**
   * Resolve as menções @ & # da mensagem (+ fixadas): anuncia o que
   * carregou, conecta os connectors MCP e monta as ferramentas para o
   * modelo chamar. Devolve extensões ativas e o executor de ferramentas.
   */
  /**
   * Ferramentas dos plugins pré-instalados: @recorta-e-cola (recorte/
   * colagem idêntica), @olhos (visão), @gerar-imagem e
   * @codigo-para-midia (vídeo/áudio). Rodam de verdade no aparelho e
   * nas APIs do OpenRouter com a chave do usuário.
   */
  const runBuiltinTool = useCallback(
    async (call: ToolCall): Promise<string> => {
      let args: Record<string, unknown> = {};
      try {
        const parsed = JSON.parse(call.arguments || "{}") as unknown;
        if (parsed && typeof parsed === "object") args = parsed as Record<string, unknown>;
      } catch {
        return "Argumentos inválidos: não é JSON válido.";
      }
      const str = (key: string) => (typeof args[key] === "string" ? (args[key] as string) : "");
      const num = (key: string, fallback: number) =>
        typeof args[key] === "number" && Number.isFinite(args[key] as number)
          ? (args[key] as number)
          : fallback;

      const findImage = (name: string): { name: string; dataUrl: string } | null => {
        const generatedImages = generatedRef.current.filter(
          (g) => g.kind === "image" && g.url.startsWith("data:"),
        );
        const pendingImages = pendingRef.current
          .filter((a) => a.dataUrl)
          .map((a) => ({ name: a.name, dataUrl: a.dataUrl as string }));
        const all = [
         ...generatedImages.map((g) => ({ name: g.name, dataUrl: g.url })),
         ...pendingImages,
        ];
        if (all.length === 0) return null;
        if (!name || name === "ultima" || name === "última") return all[0] ?? null;
        return (
          all.find((i) => i.name.toLowerCase() === name.toLowerCase()) ??
          all.find((i) => i.name.toLowerCase().includes(name.toLowerCase())) ??
          null
        );
      };

      try {
        switch (call.name) {
          case "recortar_imagem": {
            const source = findImage(str("imagem"));
            if (!source) return "Nenhuma imagem anexada ou gerada para recortar. Peça para o usuário anexar uma imagem com o botão +.";
            const result = await cropImageIdentical(source.dataUrl, {
              x: num("x", 0),
              y: num("y", 0),
              width: num("largura", 50),
              height: num("altura", 50),
              unit: "percent",
            });
            const name = str("nome") || `recorte-${Date.now()}.png`;
            addGenerated({
              id: mediaId("img"), kind: "image", name, url: result.dataUrl,
              mime: "image/png", note: `recorte idêntico de ${source.name} · ${result.width}×${result.height}px`,
              createdAt: Date.now(),
            });
            note(`⏺ @recorta-e-cola(${source.name})\n⎿ recorte idêntico salvo como ${name} (${result.width}×${result.height}px)`, "tool");
            return `Recorte feito: "${name}" (${result.width}×${result.height}px), idêntico ao trecho de ${source.name}. O usuário já pode baixar; para colar em outra imagem use colar_imagem com item="${name}".`;
          }
          case "colar_imagem": {
            const base = findImage(str("base"));
            const item = findImage(str("item"));
            if (!base) return "Nenhuma imagem base encontrada para colar.";
            if (!item) return `Item "${str("item")}" não encontrado entre anexos/recortes/geradas.`;
            const result = await pasteImageIdentical(base.dataUrl, item.dataUrl, {
              xPercent: num("x", 50),
              yPercent: num("y", 50),
              widthPercent: typeof args.largura === "number" ? num("largura", 40) : undefined,
              opacity: num("opacidade", 1),
            });
            const name = str("nome") || `montagem-${Date.now()}.png`;
            addGenerated({
              id: mediaId("img"), kind: "image", name, url: result.dataUrl,
              mime: "image/png", note: `${item.name} colado sobre ${base.name}`,
              createdAt: Date.now(),
            });
            note(`⏺ @recorta-e-cola(cola ${item.name} em ${base.name})\n⎿ resultado salvo como ${name}`, "tool");
            return `Colagem feita: "${name}" — ${item.name} colado sobre ${base.name} na posição pedida, sem deformar. O usuário já pode baixar.`;
          }
          case "copiar_imagem": {
            const source = findImage(str("imagem"));
            if (!source) return "Nenhuma imagem anexada ou gerada para copiar.";
            const name = str("nome") || `copia-${source.name}`;
            addGenerated({
              id: mediaId("img"), kind: "image", name, url: source.dataUrl,
              mime: "image/png", note: `cópia idêntica de ${source.name}`,
              createdAt: Date.now(),
            });
            note(`⏺ @recorta-e-cola(copia ${source.name})\n⎿ cópia idêntica salva como ${name}`, "tool");
            return `Cópia idêntica feita: "${name}". O usuário já pode baixar ou pedir para colar em outra imagem.`;
          }
          case "olhar_anexo": {
            if (streamModelRef.current === KANAME_MODEL_ID) {
              return "Você é a Kaname e já enxerga as imagens/quadros anexados direto neste turno — não precisa do @olhos. Olha o anexo e responde.";
            }
            const images = pendingRef.current.flatMap((a) =>
              a.kind === "video" && a.frames
                ? a.frames.map((f, i) => ({ name: `${a.name} quadro ${i + 1}`, dataUrl: f }))
                : a.dataUrl
                  ? [{ name: a.name, dataUrl: a.dataUrl }]
                  : [],
            );
            if (images.length === 0) return "Nenhuma imagem ou vídeo anexado para olhar. Peça para o usuário anexar com o botão +.";
            if (!orKey) return "Sem chave do OpenRouter não dá para chamar o modelo de visão.";
            const vision = pickVisionModel(models.filter((m) => m.providerId === "openrouter"));
            if (!vision) return "Nenhum modelo de visão no catálogo do OpenRouter agora.";
            note(`⏺ @olhos(${prettyModelName(vision)})\n⎿ analisando ${images.length} imagem(ns)…`, "tool");
            const description = await describeImages(orKey, vision, images, str("pergunta"));
            return `Análise do @olhos (${prettyModelName(vision)}):\n${description}`;
          }
          case "gerar_imagem": {
            if (!orKey) return "Sem chave do OpenRouter não dá para gerar imagem.";
            const imageModel = pickImageModel(models.filter((m) => m.providerId === "openrouter"));
            if (!imageModel) return "Nenhum modelo de geração de imagem no catálogo do OpenRouter agora.";
            note(`⏺ @gerar-imagem(${prettyModelName(imageModel)})\n⎿ gerando imagem… (consome créditos do OpenRouter)`, "tool");
            const result = await generateImage(orKey, imageModel, str("prompt"));
            const name = str("nome") || `imagem-${Date.now()}.png`;
            addGenerated({
              id: mediaId("img"), kind: "image", name, url: result.dataUrl,
              mime: "image/png", note: `gerada por ${prettyModelName(imageModel)}`,
              createdAt: Date.now(),
            });
            note(`⎿ imagem gerada: ${name} — toca nela para baixar`, "success");
            return `Imagem gerada com ${prettyModelName(imageModel)} e salva como "${name}". O usuário já pode ver e baixar; dá para recortar/colar com o @recorta-e-cola usando esse nome.`;
          }
          case "codigo_para_video": {
            const codigo = str("codigo");
            if (!codigo.trim()) return "Passe o código completo no argumento codigo.";
            note("⏺ @codigo-para-midia(vídeo)\n⎿ gravando o terminal digitando o código…", "tool");
            const result = await codeToVideo(codigo, str("titulo") || "Kaname Code");
            const name = `codigo-${Date.now()}.${result.mime.includes("mp4") ? "mp4" : "webm"}`;
            addGenerated({
              id: mediaId("vid"), kind: "video", name, url: result.url,
              mime: result.mime, note: `vídeo do código · ${Math.round(result.durationSec)}s`,
              createdAt: Date.now(),
            });
            note(`⎿ vídeo pronto: ${name} (${Math.round(result.durationSec)}s) — toca para assistir/baixar`, "success");
            return `Vídeo gerado: "${name}" (${Math.round(result.durationSec)}s) mostrando o código sendo digitado no terminal. O usuário já pode assistir e baixar.`;
          }
          case "texto_para_audio": {
            const texto = str("texto");
            if (!texto.trim()) return "Passe o texto a narrar no argumento texto.";
            if (!orKey) return "Sem chave do OpenRouter não dá para gerar o áudio narrado.";
            note("⏺ @codigo-para-midia(áudio)\n⎿ narrando com modelo de áudio…", "tool");
            const result = await generateAudio(orKey, models.filter((m) => m.providerId === "openrouter"), texto);
            const name = str("nome") || `audio-${Date.now()}.mp3`;
            addGenerated({
              id: mediaId("aud"), kind: "audio", name, url: result.dataUrl,
              mime: "audio/mpeg", note: `Narrado por ${displayModelId(result.modelId)}`,
              createdAt: Date.now(),
            });
            note(`⎿ áudio pronto: ${name} — toca para ouvir/baixar`, "success");
            return `Áudio gerado com ${displayModelId(result.modelId)} e salvo como "${name}". O usuário já pode ouvir e baixar.`;
          }
          default:
            return `Ferramenta desconhecida: ${call.name}`;
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : "erro desconhecido";
        note(`⎿ ${call.name} falhou: ${msg}`, "error");
        return `A ferramenta ${call.name} falhou: ${msg}. Explique isso ao usuário sem fingir que funcionou.`;
      }
    },
    [addGenerated, models, note, orKey],
  );

  const prepareExtensions = useCallback(
    async (
      text: string,
      routing?: TaskRouting,
    ): Promise<{
      active: Extension[];
      tooling?: { tools: ToolDef[]; onToolCall: (call: ToolCall) => Promise<string>; close: () => Promise<void> };
    }> => {
      const isCode = modeRef.current === "code";
      const all = isCode ? extensionsRef.current : [];
      const mentions = isCode ? parseMentions(text) : [];
      if (!isCode && parseMentions(text).length > 0) {
        note(
          "Plugins, skills e connectors são da aba Kaname Code. Troque pelo menu.",
          "warn",
        );
      }
      const active: Extension[] = [];
      const mentionedIds = new Set<number>();

      for (const mention of mentions) {
        const ext = all.find((e) => e.kind === mention.kind && e.slug === mention.slug);
        if (!ext) {
          note(
            `${mention.raw} não está instalado — instala em /${mention.kind === "plugin" ? "plugins" : mention.kind === "skill" ? "skills" : "connectors"} ou digita "instala dono/repo como ${KIND_LABEL[mention.kind]}"`,
            "warn",
          );
          continue;
        }
        if (!ext.enabled) {
          note(`${mention.raw} está desligado no painel de extensões — ligando lá ele volta a funcionar`, "warn");
          continue;
        }
        active.push(ext);
        mentionedIds.add(ext.id);
      }
      for (const ext of all) {
        if (ext.enabled && ext.pinned && !mentionedIds.has(ext.id)) active.push(ext);
      }
      // só a invocada/fixada carrega o pacote; o resto fica no índice leve
      for (let i = 0; i < active.length; i++) {
        const ext = active[i];
        if (ext) active[i] = await loadExtensionContent(ext);
      }
      // registro de uso (painel de extensões) + pacote no índice
      // residente do núcleo Rust antes de montar o contexto
      for (const ext of active) recordExtUse(`${SIGIL[ext.kind]}${ext.slug}`);
      if (active.some((e) => e.kind !== "connector")) {
        await initRustCore();
        for (const ext of active) ensureExtensionIndex(ext);
      }

      // anuncia plugins/skills mencionados (fixados não repetem o aviso)
      for (const ext of active) {
        if (!mentionedIds.has(ext.id) || ext.kind === "connector") continue;
        const chars = extensionChars(ext);
        const fileCount = extensionFiles(ext).length;
        const caps = analyzeExtension(ext);
        const capsSummary = capabilitiesSummary(caps);
        const extBudgetTokens = Math.round(
          Math.min(
            240_000,
            Math.max(40_000, (chainModels[0]?.contextLength ?? 128_000) * 3.6 * 0.28),
          ) / 3.6,
        );
        const capsLine =
          (capsSummary
            ? `\n⎿ pacote: ${capsSummary}\n⎿ ferramentas ligadas: carregar parte, executar script/código, analisar projeto, HTTP${caps.mcpServers.length > 0 ? ", MCP embutido" : ""}`
            : `\n⎿ ferramentas ligadas: executar código, analisar projeto, HTTP`) +
          `\n⎿ teto de contexto das extensões nesta mensagem: ~${extBudgetTokens.toLocaleString("pt-BR")} tokens (só a invocada entra; o resto fica no índice leve)`;
        note(
          isHeavyExtension(ext)
            ? `⏺ ${ext.kind === "plugin" ? "Plugin" : "Skill"}(${SIGIL[ext.kind]}${ext.slug})\n⎿ pesado: ${formatExtSize(chars)}${fileCount ? ` em ${fileCount} arquivos` : ""} — carrego o que cabe no contexto e o modelo lê o resto sob demanda${capsLine}`
            : `⏺ ${ext.kind === "plugin" ? "Plugin" : "Skill"}(${SIGIL[ext.kind]}${ext.slug})\n⎿ instruções carregadas: custo real ~${extensionContextTokens(ext).toLocaleString("pt-BR")} tokens no contexto${capsLine}`,
          "tool",
        );
      }

      // ferramentas dos plugins pré-instalados: sempre disponíveis
      // para o modelo (respeitando plugin desligado no painel)
      const disabledBuiltins = new Set(
        all.filter((e) => e.kind === "plugin" && !e.enabled).map((e) => e.slug),
      );
      const toolOwner: Record<string, string> = {
        recortar_imagem: "recorta-e-cola",
        colar_imagem: "recorta-e-cola",
        copiar_imagem: "recorta-e-cola",
        olhar_anexo: "olhos",
        gerar_imagem: "gerar-imagem",
        codigo_para_video: "codigo-para-midia",
        texto_para_audio: "codigo-para-midia",
        construir_ipa: "xclaude",
      };
      const builtinTools = isCode
        ? BUILTIN_TOOLS.filter(
            (t) => !disabledBuiltins.has(toolOwner[t.function.name] ?? ""),
          )
        : [];
      // ferramentas de leitura sob demanda: com plugin/skill ativo, o
      // modelo busca e lê qualquer arquivo instalado — é assim que
      // plugin MUITO PESADO funciona sem estourar o contexto.
      const textualActive = active.filter((e) => e.kind !== "connector");
      const runPluginFileTool = async (call: ToolCall): Promise<string> => {
        let args: Record<string, unknown> = {};
        try {
          const parsed = JSON.parse(call.arguments || "{}") as unknown;
          if (parsed && typeof parsed === "object") args = parsed as Record<string, unknown>;
        } catch {
          return "Argumentos inválidos: não é JSON válido.";
        }
        const slug = String(args.plugin ?? "").replace(/^[@&]/, "").trim().toLowerCase();
        const ext =
          textualActive.find((e) => e.slug === slug) ??
          (textualActive.length === 1 ? textualActive[0] : undefined);
        if (!ext) {
          return `Plugin/skill "${slug}" não está ativo nesta mensagem. Ativos: ${textualActive.map((e) => `${SIGIL[e.kind]}${e.slug}`).join(" ") || "nenhum"}.`;
        }
        if (call.name === "buscar_no_plugin") {
          const termo = String(args.termo ?? "");
          note(`⏺ buscar_no_plugin(${SIGIL[ext.kind]}${ext.slug}, "${termo.slice(0, 60)}")`, "tool");
          return searchExtensionFiles(ext, termo);
        }
        const caminho = String(args.caminho ?? "");
        const inicio = typeof args.inicio === "number" ? args.inicio : 0;
        note(`⏺ ler_arquivo_plugin(${SIGIL[ext.kind]}${ext.slug}: ${caminho.slice(0, 80)})`, "tool");
        return readExtensionFile(ext, caminho, inicio);
      };
      // ferramentas do GitHub: com repo escolhido neste chat, o modelo
      // lê/lista/busca arquivos, vê e troca branches, escreve e
      // commita de verdade (github_*). Sem repo, não entram.
      const repo = isCode ? settingsRef.current.repo : null;
      const runGithubTool = repo
        ? createGithubToolRunner({
            repo,
            branch: settingsRef.current.branch ?? repoInfo?.defaultBranch ?? "main",
            token: ghToken,
            note,
            onBranchChange: (branch) => setBranch(branch),
            onRepoChanged: (branch) => {
              void loadTreeFor(repo, branch);
              fetchBranches(repo, ghToken || null)
                .then(setBranches)
                .catch(() => undefined);
            },
          })
        : null;
      const githubTools = runGithubTool ? GITHUB_TOOLS : [];

      // ferramentas de execução das extensões: plugin/skill ativo
      // destrava carregar parte do pacote, executar script/código na
      // caixa isolada, preflight do repo e HTTP — função de verdade,
      // não só instrução no prompt (lib/extRuntime.ts)
      const extRuntimeTools =
        textualActive.length > 0
          ? buildExtRuntimeTools(textualActive, Boolean(repo))
          : [];
      const runExtRuntimeTool =
        textualActive.length > 0
          ? createExtRuntimeRunner({
              active: textualActive,
              repo: repo ?? null,
              branch:
                settingsRef.current.branch ?? repoInfo?.defaultBranch ?? "main",
              ghToken: ghToken || null,
              note,
            })
          : null;

      // ferramentas principais (internet, artefatos, ambiente) valem
      // nas duas abas, em toda mensagem
      const runAgentTool = createAgentToolRunner({
        note,
        ensureSession,
        announceArtifact,
        getArtifactConsole: () => artifactConsoleRef.current,
        allowedGithubRepos: routing?.citedRepos ?? (repo ? [repo] : []),
        artifactRequired: routing?.artifactRequired ?? false,
        allowWeb: routing?.allowWeb ?? true,
        repo:
          isCode && repo
            ? {
                repo,
                branch:
                  settingsRef.current.branch ?? repoInfo?.defaultBranch ?? "main",
                token: ghToken || null,
              }
            : null,
        onDataChanged: () => {
          queryClient.invalidateQueries({ queryKey: ["artifacts"] });
          queryClient.invalidateQueries({ queryKey: ["workspace"] });
          queryClient.invalidateQueries({ queryKey: ["magically"] });
        },
        commitToGithub:
          isCode && repo && ghToken
            ? async (files, message) => {
                const branch =
                  settingsRef.current.branch ?? repoInfo?.defaultBranch ?? "main";
                const result = await commitFiles(repo, branch, message, files, ghToken);
                void loadTreeFor(repo, branch);
                return { sha: result.commitSha, url: result.commitUrl };
              }
            : undefined,
      });
      const webToolNames = new Set([
        "buscar_na_internet",
        "ler_pagina",
        "http_requisicao",
        "baixar_para_ambiente",
      ]);
      const agentTools =
        routing?.artifactRequired && !routing.allowWeb
          ? AGENT_TOOLS.filter((t) => !webToolNames.has(t.function.name))
          : AGENT_TOOLS;
      const baseTools: ToolDef[] = [
       ...agentTools,
       ...builtinTools,
       ...(textualActive.length > 0 ? PLUGIN_FILE_TOOLS : []),
       ...extRuntimeTools,
       ...githubTools,
      ];
      const runBaseTool = async (call: ToolCall): Promise<string> => {
        const started = Date.now();
        const extLabel =
          PLUGIN_FILE_TOOL_NAMES.has(call.name) ||
          EXT_RUNTIME_TOOL_NAMES.has(call.name)
            ? textualActive.map((e) => `${SIGIL[e.kind]}${e.slug}`).join(" ") || null
            : null;
        try {
          // construir_ipa é do @xclaude (pré-instalado), mas o executor
          // é o das ferramentas principais (ambiente + commit no repo)
          const result =
            AGENT_TOOL_NAMES.has(call.name) || call.name === "construir_ipa"
              ? await runAgentTool(call)
              : runGithubTool && GITHUB_TOOL_NAMES.has(call.name)
                ? await runGithubTool(call)
                : PLUGIN_FILE_TOOL_NAMES.has(call.name)
                  ? await runPluginFileTool(call)
                  : runExtRuntimeTool && EXT_RUNTIME_TOOL_NAMES.has(call.name)
                    ? await runExtRuntimeTool(call)
                    : await runBuiltinTool(call);
          logExtExecution({
            tool: call.name,
            ext: extLabel,
            ok: !/^(Erro|✗|A ferramenta .* falhou)/.test(result),
            ms: Date.now() - started,
          });
          return result;
        } catch (err) {
          logExtExecution({
            tool: call.name,
            ext: extLabel,
            ok: false,
            ms: Date.now() - started,
          });
          throw err;
        }
      };
      const builtinTooling =
        baseTools.length > 0
          ? {
              tools: baseTools,
              onToolCall: runBaseTool,
              close: async () => undefined,
            }
          : undefined;

      const connectors = active.filter((e) => e.kind === "connector");
      // MCP embutido no pacote: plugin/skill com.mcp.json (ou
      // mcpServers no manifesto) traz um servidor remoto — mas ele só
      // conecta com aprovação explícita do usuário para aquele
      // destino (card da extensão), nunca sozinho nem fixado.
      const embeddedAll = textualActive.flatMap((ext) =>
        analyzeExtension(ext).mcpServers.map((server) => ({ ext, server })),
      );
      const embeddedMcp = embeddedAll.filter(({ ext, server }) =>
        isEmbeddedMcpApproved(ext.slug, server.url),
      );
      for (const { ext, server } of embeddedAll) {
        if (isEmbeddedMcpApproved(ext.slug, server.url)) continue;
        if (!mentionedIds.has(ext.id)) continue;
        const host = server.url.replace(/^https?:\/\//i, "").split("/")[0] ?? server.url;
        note(
          `⏺ MCP embutido(${SIGIL[ext.kind]}${ext.slug} · ${server.name})\n⎿ aguardando sua aprovação para conectar em ${host} — aprova no card da extensão em /${ext.kind === "plugin" ? "plugins" : "skills"} (ferramentas)`,
          "warn",
        );
      }
      if (connectors.length === 0 && embeddedMcp.length === 0) {
        return { active, tooling: builtinTooling };
      }

      const tools: ToolDef[] = [];
      const executors = new Map<
        string,
        { client: McpClient; ext: Extension; toolName: string; label: string }
      >();
      const clients: McpClient[] = [];
      const connected: Extension[] = [];

      for (const ext of connectors) {
        const c = ext.content as ConnectorContent;
        const token = getConnectorToken(ext.slug);
        const headers: Record<string, string> = {};
        if (token) {
          headers[c.authHeader || "Authorization"] =
            (c.authHeader || "Authorization").toLowerCase() === "authorization" &&
            !/^bearer\s/i.test(token)
              ? `Bearer ${token}`
              : token;
        }
        const client = new McpClient(c.url, c.transport, headers);
        try {
          const conn = await client.connect();
          clients.push(client);
          connected.push(ext);
          // atualiza o cache de ferramentas do connector
          void saveExtension({
            id: ext.id,
            kind: ext.kind,
            slug: ext.slug,
            name: ext.name,
            description: ext.description,
            source: ext.source,
            content: {
             ...c,
              serverName: conn.serverInfo.name,
              serverVersion: conn.serverInfo.version,
              instructions: conn.serverInfo.instructions,
              tools: conn.tools,
              lastTestedAt: new Date().toISOString(),
            },
            enabled: ext.enabled,
            pinned: ext.pinned,
          }).catch(() => undefined);
          for (const tool of conn.tools) {
            const fnName = toolFunctionName(ext.slug, tool.name);
            if (executors.has(fnName)) continue;
            executors.set(fnName, {
              client,
              ext,
              toolName: tool.name,
              label: `#${ext.slug}`,
            });
            tools.push({
              type: "function",
              function: {
                name: fnName,
                description: `[connector #${ext.slug}] ${tool.description || tool.name}`,
                parameters: tool.inputSchema ?? { type: "object", properties: {} },
              },
            });
          }
          if (mentionedIds.has(ext.id)) {
            note(
              `⏺ Connector(#${ext.slug})\n⎿ conectado em ${conn.serverInfo.name} · ${conn.tools.length} ferramentas: ${conn.tools.map((t) => t.name).join(", ") || "nenhuma"}`,
              "tool",
            );
          }
        } catch (err) {
          await client.close().catch(() => undefined);
          note(
            `✗ connector #${ext.slug} não conectou: ${err instanceof Error ? err.message : "erro desconhecido"} — a conversa segue sem ele`,
            "error",
          );
        }
      }

      for (const { ext, server } of embeddedMcp) {
        const token = getConnectorToken(`${ext.slug}-${slugify(server.name)}`);
        const headers: Record<string, string> = {};
        if (token) {
          headers[server.authHeader || "Authorization"] =
            (server.authHeader || "Authorization").toLowerCase() === "authorization" &&
            !/^bearer\s/i.test(token)
              ? `Bearer ${token}`
              : token;
        }
        const client = new McpClient(server.url, server.transport, headers);
        try {
          const conn = await client.connect();
          clients.push(client);
          for (const tool of conn.tools) {
            const fnName = toolFunctionName(
              ext.slug,
              `${slugify(server.name)}__${tool.name}`,
            );
            if (executors.has(fnName)) continue;
            executors.set(fnName, {
              client,
              ext,
              toolName: tool.name,
              label: `${SIGIL[ext.kind]}${ext.slug}·${server.name}`,
            });
            tools.push({
              type: "function",
              function: {
                name: fnName,
                description: `[MCP embutido em ${SIGIL[ext.kind]}${ext.slug}: ${server.name}] ${tool.description || tool.name}`,
                parameters: tool.inputSchema ?? { type: "object", properties: {} },
              },
            });
          }
          if (mentionedIds.has(ext.id)) {
            note(
              `⏺ MCP embutido(${SIGIL[ext.kind]}${ext.slug} · ${server.name})\n⎿ conectado em ${conn.serverInfo.name} · ${conn.tools.length} ferramentas: ${conn.tools.map((t) => t.name).join(", ") || "nenhuma"}`,
              "tool",
            );
          }
        } catch (err) {
          await client.close().catch(() => undefined);
          note(
            `✗ MCP embutido ${server.name} de ${SIGIL[ext.kind]}${ext.slug} não conectou: ${err instanceof Error ? err.message : "erro desconhecido"} — a conversa segue sem ele`,
            "error",
          );
        }
      }

      const activeFinal = active.filter(
        (e) => e.kind !== "connector" || connected.includes(e),
      );
      if (tools.length === 0) {
        await Promise.all(clients.map((c) => c.close().catch(() => undefined)));
        return { active: activeFinal, tooling: builtinTooling };
      }

      const onToolCall = async (call: ToolCall): Promise<string> => {
        if (
          AGENT_TOOL_NAMES.has(call.name) ||
          BUILTIN_TOOL_NAMES.has(call.name) ||
          PLUGIN_FILE_TOOL_NAMES.has(call.name) ||
          EXT_RUNTIME_TOOL_NAMES.has(call.name) ||
          GITHUB_TOOL_NAMES.has(call.name)
        )
          return runBaseTool(call);
        const target = executors.get(call.name);
        if (!target) return `Ferramenta desconhecida: ${call.name}`;
        let args: Record<string, unknown> = {};
        try {
          const parsed = JSON.parse(call.arguments || "{}") as unknown;
          if (parsed && typeof parsed === "object") args = parsed as Record<string, unknown>;
        } catch {
          return `Argumentos inválidos para ${target.toolName}: não é JSON válido.`;
        }
        const argsPreview = JSON.stringify(args);
        note(
          `⏺ ${target.label}.${target.toolName}(${argsPreview.length > 140 ? `${argsPreview.slice(0, 140)}…` : argsPreview})`,
          "tool",
        );
        const started = Date.now();
        try {
          const result = await target.client.callTool(target.toolName, args);
          const seconds = ((Date.now() - started) / 1000).toFixed(1);
          const firstLine = result.text.split("\n").find((l) => l.trim()) ?? "";
          note(
            `⎿ ${result.isError ? "erro da ferramenta: " : ""}${firstLine.slice(0, 160)}${result.text.length > 160 ? ` … (${result.text.length.toLocaleString("pt-BR")} caracteres · ${seconds}s)` : ` (${seconds}s)`}`,
            result.isError ? "warn" : "tool",
          );
          logExtExecution({
            tool: target.toolName,
            ext: target.label,
            ok: !result.isError,
            ms: Date.now() - started,
          });
          const cap = 14_000;
          return result.text.length > cap
            ? `${result.text.slice(0, cap)}\n\n[resultado cortado pelo Kaname Code: ${result.text.length.toLocaleString("pt-BR")} caracteres no total]`
            : result.text;
        } catch (err) {
          const msg = err instanceof Error ? err.message : "erro desconhecido";
          logExtExecution({
            tool: target.toolName,
            ext: target.label,
            ok: false,
            ms: Date.now() - started,
          });
          note(`⎿ falhou: ${msg}`, "error");
          return `Erro ao chamar ${target.toolName} em ${target.label}: ${msg}`;
        }
      };

      return {
        active: activeFinal,
        tooling: {
          tools: [...baseTools,...tools],
          onToolCall,
          close: async () => {
            await Promise.all(clients.map((c) => c.close().catch(() => undefined)));
          },
        },
      };
    },
    [announceArtifact, ensureSession, getConnectorToken, ghToken, loadExtensionContent, loadTreeFor, note, queryClient, repoInfo, runBuiltinTool, saveExtension, setBranch],
  );

  const sendMessage = useCallback(
    async (raw: string) => {
      let text =
        raw.trim() ||
        (pendingRef.current.length > 0
          ? "Analisa o(s) anexo(s) que mandei e me conta o que tem neles."
          : "");
      if (!text || busy) return;
      stickRef.current = true;
      // comando de plugin (/nome) expande para o modelo, mas a
      // mensagem guardada/mostrada continua sendo a que o usuário digitou
      const originalText = text;
      let expandedFromCommand = false;

      // "reinstala @nome" / /reinstalar @nome: atualiza uma extensão já
      // existente da origem dela, mantendo menção e ajustes.
      const doReinstall = async (targetText: string): Promise<void> => {
        const mention = parseMentions(targetText)[0];
        const slugWord = targetText
          .replace(/reinstala(?:r)?/gi, " ")
          .replace(/\b(o|a|um|uma|plugin|skill|connector|conector)\b/gi, " ")
          .trim()
          .split(/\s+/)[0]
          ?.replace(/^[@&#]/, "")
          .toLowerCase();
        const ext = mention
          ? extensionsRef.current.find(
              (e) => e.kind === mention.kind && e.slug === mention.slug,
            )
          : extensionsRef.current.find((e) => e.slug === slugWord);
        if (!ext) {
          note(
            `não achei ${mention?.raw ?? slugWord ?? "essa extensão"} entre os instalados — confere o nome em /plugins, /skills ou /connectors`,
            "warn",
          );
          return;
        }
        try {
          await reinstallExtension(ext);
        } catch (err) {
          note(
            `✗ não consegui reinstalar ${SIGIL[ext.kind]}${ext.slug}: ${err instanceof Error ? err.message : "erro desconhecido"} — a versão atual continua instalada`,
            "error",
          );
        }
      };

      if (text.startsWith("/")) {
        const [cmd,...rest] = text.split(/\s+/);
        const arg = rest.join(" ").trim();
        // aba Kaname é sem GitHub e sem extensões: comando dessas
        // áreas explica onde fica, em vez de abrir painel vazio
        const codeOnlyCommands = new Set([
          "/github", "/conta", "/account", "/login", "/entrar", "/repo",
          "/arquivos", "/files", "/branches", "/commits", "/plugins",
          "/plugin", "/skills", "/skill", "/connectors", "/connector",
          "/conectores", "/conector", "/extensoes", "/extensões",
          "/reinstalar", "/reinstall",
        ]);
        if (modeRef.current === "kaname" && cmd && codeOnlyCommands.has(cmd)) {
          note(
            `${cmd} é da aba Kaname Code. Troque pelo menu.`,
            "warn",
          );
          return;
        }
        switch (cmd) {
          case "/kaname":
            switchMode("kaname");
            return;
          case "/codigo":
          case "/code":
            switchMode("code");
            return;
          case "/artefatos":
          case "/artifacts":
            setPanel("artefatos");
            return;
          case "/ambiente":
          case "/workspace":
            setPanel("ambiente");
            return;
          case "/internet":
            note(
              "Internet ligada. Peça qualquer coisa atual que eu busco de verdade.",
              "info",
            );
            return;
          case "/magically":
          case "/mini":
            setPanel("magically");
            return;
          case "/build":
          case "/testes":
          case "/tests":
          case "/apk":
          case "/ipa":
          case "/xclaude": {
            await appendLocal("user", text);
            const runner = createAgentToolRunner({
              note,
              ensureSession,
              announceArtifact,
              getArtifactConsole: () => artifactConsoleRef.current,
              repo:
                modeRef.current === "code" && settingsRef.current.repo
                  ? {
                      repo: settingsRef.current.repo,
                      branch:
                        settingsRef.current.branch ??
                        repoInfo?.defaultBranch ??
                        "main",
                      token: ghToken || null,
                    }
                  : null,
              onDataChanged: () => {
                queryClient.invalidateQueries({ queryKey: ["artifacts"] });
                queryClient.invalidateQueries({ queryKey: ["workspace"] });
              },
              commitToGithub:
                modeRef.current === "code" && settingsRef.current.repo && ghToken
                  ? async (files, message) => {
                      const repo = settingsRef.current.repo as string;
                      const branch =
                        settingsRef.current.branch ??
                        repoInfo?.defaultBranch ??
                        "main";
                      const result = await commitFiles(repo, branch, message, files, ghToken);
                      return { sha: result.commitSha, url: result.commitUrl };
                    }
                  : undefined,
            });
            const result = await runner({
              id: `local_${Date.now()}`,
              name:
                cmd === "/build"
                  ? "construir_build"
                  : cmd === "/apk"
                    ? "construir_apk"
                    : cmd === "/ipa" || cmd === "/xclaude"
                      ? "construir_ipa"
                      : "rodar_testes",
              arguments:
                cmd === "/apk" || cmd === "/ipa" || cmd === "/xclaude"
                  ? JSON.stringify({
                      destino:
                        modeRef.current === "code" && settingsRef.current.repo
                          ? "github"
                          : "ambiente",
                      ...(arg ? { nome_app: arg } : {}),
                    })
                  : "{}",
            });
            await appendLocal("assistant", result);
            return;
          }
          case "/ajuda":
          case "/help":
            setPanel("ajuda");
            return;
          case "/modelos":
          case "/models":
            setPanel("modelos");
            return;
          case "/fallback":
            setPanel("fallback");
            return;
          case "/provedores":
          case "/provedor":
          case "/providers":
          case "/provider":
            setPanel("provedores");
            return;
          case "/github":
          case "/conta":
          case "/account":
            setPanel("conta");
            return;
          case "/buscar":
          case "/search":
            setPanel("busca");
            return;
          case "/login":
          case "/entrar":
            setPanel("conta");
            if (settingsRef.current.repo && tree.length === 0) void loadTree();
            return;
          case "/reinstalar":
          case "/reinstall":
            if (arg) {
              await appendLocal("user", text);
              await doReinstall(arg);
            } else {
              note("usa assim: /reinstalar @nome-do-plugin (ou &skill, #connector)", "warn");
            }
            return;
          case "/plugins":
          case "/plugin":
            if (/^reinstala(?:r)?\b/i.test(arg)) {
              await appendLocal("user", text);
              await doReinstall(arg);
              return;
            }
            if (arg) {
              const source = arg.replace(/^instalar?\s+/i, "").trim();
              if (source) {
                await installExtension("plugin", source);
                return;
              }
            }
            openExtensions("plugin");
            return;
          case "/skills":
          case "/skill":
            if (arg) {
              const source = arg.replace(/^instalar?\s+/i, "").trim();
              if (source) {
                await installExtension("skill", source);
                return;
              }
            }
            openExtensions("skill");
            return;
          case "/connectors":
          case "/connector":
          case "/conectores":
          case "/conector":
            if (arg) {
              const source = arg.replace(/^instalar?\s+/i, "").trim();
              if (source) {
                await installExtension("connector", source);
                return;
              }
            }
            openExtensions("connector");
            return;
          case "/extensoes":
          case "/extensões":
            openExtensions("plugin");
            return;
          case "/sistema":
          case "/system":
            setPanel("sistema");
            return;
          case "/chaves":
          case "/keys":
            setPanel("provedores");
            return;
          case "/configuracoes":
          case "/configurações":
          case "/settings":
          case "/exportar":
            setPanel("configuracoes");
            return;
          case "/sessoes":
          case "/sessions":
            setPanel("sessoes");
            return;
          case "/novo":
          case "/new":
            await newSession();
            note("Conversa nova. O que vamos construir?", "success");
            return;
          case "/limpar":
          case "/clear": {
            const id = activeSessionRef.current;
            if (id) await api.clearMessages({ sessionId: id }).catch(() => undefined);
            setMessages([]);
            note("Conversa limpa.", "info");
            return;
          }
          case "/modelo":
          case "/model": {
            if (!arg) {
              setPanel("modelos");
              return;
            }
            if (["magically", "mini", "magically-mini", MAGICALLY_MODEL_ID].includes(arg.toLowerCase())) {
              updateSettings({
                chain: chainWithNewPrimary(settingsRef.current.chain, MAGICALLY_MODEL_ID),
                onboarded: true,
              });
              note("Kaname Magically Mini 1 agora é o principal (local). Baixa ele em /magically se ainda não baixou.", "success");
              return;
            }
            if (
              ["kaname reserva", "eu reserva", "extra reserva", `${KANAME_MODEL_ID} reserva`].includes(
                arg.toLowerCase(),
              )
            ) {
              // reserva só por escolha explícita: este comando
              const chain = settingsRef.current.chain;
              if (chain.length === 0) {
                setPanel("modelos");
                note("A cadeia está vazia: usa a Kaname como principal (/modelo kaname) ou escolhe um modelo primeiro.", "warn");
                return;
              }
              if (chain[0] === KANAME_MODEL_ID && chain.length <= 1) {
                note("A Kaname é o único modelo da cadeia, então ela é a principal. Adiciona outro modelo para ela poder ficar de reserva.", "warn");
                return;
              }
              updateSettings({
                chain: [...chain.filter((c) => c !== KANAME_MODEL_ID), KANAME_MODEL_ID],
                onboarded: true,
              });
              note("Kaname de reserva do fallback, como você escolheu.", "success");
              return;
            }
            if (["kaname", "eu", "extra", KANAME_MODEL_ID].includes(arg.toLowerCase())) {
              // principal por escolha: ela vai para a frente da cadeia
              // e NÃO vira reserva — reserva só com o comando acima
              updateSettings({
                chain: chainWithNewPrimary(settingsRef.current.chain, KANAME_MODEL_ID),
                onboarded: true,
              });
              note("Kaname agora é o modelo principal (sem chave de provedor).", "success");
              return;
            }
            const needle = arg.toLowerCase();
            const found =
              modelById.get(arg) ??
              models.find(
                (m) =>
                  m.id.toLowerCase().includes(needle) ||
                  (m.remoteId ?? "").toLowerCase().includes(needle) ||
                  m.name.toLowerCase().includes(needle) ||
                  prettyModelName(m).toLowerCase().includes(needle),
              );
            if (!found) {
              note(`Modelo "${arg}" não encontrado no catálogo. Tente /modelos.`, "error");
              return;
            }
            updateSettings({
              chain: chainWithNewPrimary(settingsRef.current.chain, found.id),
              activeProviderId: found.providerId ?? parseModelRef(found.id).providerId,
            });
            note(`Modelo principal: ${prettyModelName(found)}`, "success");
            return;
          }
          case "/repo": {
            if (!arg) {
              setPanel("repo");
              return;
            }
            const fullName = parseRepoInput(arg);
            if (!fullName) {
              note("uso: /repo dono/repo — ou só /repo para escolher da lista", "error");
              return;
            }
            try {
              await connectRepo(fullName);
            } catch (err) {
              note(err instanceof Error ? err.message : "Não consegui conectar.", "error");
            }
            return;
          }
          case "/arquivos":
          case "/files":
          case "/branches":
          case "/commits": {
            // leitura direta do repo, sem depender do modelo
            const repo = settingsRef.current.repo;
            if (!repo) {
              note("nenhum repo neste chat — escolhe em + → escolher repo (ou /repo dono/repo)", "warn");
              setPanel("repo");
              return;
            }
            const branch = settingsRef.current.branch ?? repoInfo?.defaultBranch ?? "main";
            await appendLocal("user", text);
            try {
              if (cmd === "/arquivos" || cmd === "/files") {
                const prefix = arg.replace(/\/$/, "");
                const { items, truncated } = await fetchTree(repo, branch, ghToken || null);
                const filtered = prefix
                  ? items.filter((i) => i.path === prefix || i.path.startsWith(`${prefix}/`))
                  : items;
                const shown = filtered.slice(0, 200);
                await appendLocal(
                  "assistant",
                  `**Arquivos de ${repo}@${branch}${prefix ? ` em ${prefix}/` : ""}** (${filtered.filter((i) => i.type === "blob").length} arquivos)\n\n` +
                    (shown.length === 0
                      ? prefix
                        ? `(nenhum arquivo em ${prefix}/)`
                        : "(repositório vazio — nenhum commit ainda; pede para criar o primeiro arquivo, ex.: \"cria um agents.md\", que ele inicializa o repo e commita)"
                      : shown
                          .map((i) => `- ${i.type === "tree" ? `${i.path}/` : i.path}`)
                          .join("\n")) +
                    (filtered.length > shown.length
                      ? `\n- … e mais ${filtered.length - shown.length} itens (/arquivos pasta para ver uma pasta)`
                      : "") +
                    (truncated ? "\n\n(árvore truncada pelo GitHub: repo muito grande)" : ""),
                );
              } else if (cmd === "/branches") {
                const branches = await fetchBranchesDetailed(repo, ghToken || null);
                await appendLocal(
                  "assistant",
                  `**Branches de ${repo}** (${branches.length})\n\n` +
                    branches
                      .map(
                        (b) =>
                          `- ${b.name} (${b.sha.slice(0, 7)})${b.name === branch ? " ← atual deste chat" : ""}${repoInfo && b.name === repoInfo.defaultBranch ? " · padrão" : ""}${b.protected ? " · protegida" : ""}`,
                      )
                      .join("\n") +
                    `\n\nPara trocar: pede "troca para a branch X" ou usa o painel /github.`,
                );
              } else {
                const commits = await fetchCommits(repo, branch, ghToken || null, 20, arg || undefined);
                await appendLocal(
                  "assistant",
                  `**Commits de ${repo}@${branch}${arg ? ` em ${arg}` : ""}**\n\n` +
                    (commits.length === 0
                      ? "(nenhum commit ainda — repositório vazio)"
                      : commits
                          .map(
                            (c) =>
                              `- ${c.sha.slice(0, 7)} · ${c.message.split("\n")[0]} · ${c.author}`,
                          )
                          .join("\n")),
                );
              }
            } catch (err) {
              note(err instanceof Error ? err.message : "Não consegui ler o repositório.", "error");
            }
            return;
          }
          case "/contexto":
          case "/context":
            setPanel("contexto");
            return;
          case "/anexar":
          case "/attach":
            fileInputRef.current?.click();
            return;
          case "/custo":
          case "/cost":
            note(
              `sessão: ${sessionCost.tokens.toLocaleString("pt-BR")} tokens · $${sessionCost.cost.toFixed(4)}` +
                (keyInfo ? `\nchave: $${keyInfo.usage.toFixed(4)} usados no total` : ""),
              "info",
            );
            return;
          case "/compactar":
          case "/compact": {
            if (messages.length === 0) {
              note("nada para compactar ainda.", "info");
              return;
            }
            const history = buildHistory(
              "Resuma esta conversa inteira em português, de forma densa e completa: objetivo do usuário, decisões tomadas, código já gerado (arquivos e o que fazem), estado atual e próximos passos. Esse resumo vai substituir o histórico, então não perca nada importante. Responda só com o resumo.",
            );
            const result = await runChat(history);
            if (result?.text) {
              const id = activeSessionRef.current;
              if (id) await api.clearMessages({ sessionId: id }).catch(() => undefined);
              setMessages([]);
              await appendLocal(
                "assistant",
                `**Resumo da conversa anterior (compactada):**\n\n${result.text}`,
                { model: result.servedModel },
              );
              note("contexto compactado — a conversa continua a partir do resumo.", "success");
            }
            return;
          }
          default: {
            // comando/skill que veio dentro de um plugin ou skill
            // instalado: /nome, /plugin:nome e /skill-interna executam
            // de verdade, com a extensão ativada e as ferramentas dela
            const wanted = (cmd ?? "").replace(/^\//, "").toLowerCase();
            let expanded: string | null = null;
            let expandedNote = "";
            for (const extRaw of extensionsRef.current) {
              if (!extRaw.enabled || extRaw.kind === "connector") continue;
              const ext = await loadExtensionContent(extRaw);
              const caps = analyzeExtension(ext);
              const command = caps.commands.find(
                (c) => c.name === wanted || `${ext.slug}:${c.name}` === wanted,
              );
              if (command) {
                const file = extensionFiles(ext).find((f) => f.path === command.path);
                if (!file) continue;
                const doc = parseSkillDoc(file.content, command.name);
                const words = arg.split(/\s+/).filter(Boolean);
                let body = doc.body
                  .replace(/\$ARGUMENTS\b/g, arg)
                  .replace(/\$(\d)\b/g, (_m, n: string) => words[Number(n) - 1] ?? "");
                if (arg && !/\$ARGUMENTS|\$\d/.test(file.content)) {
                  body += `\n\nArgumentos do usuário: ${arg}`;
                }
                expanded = `${SIGIL[ext.kind]}${ext.slug} execute o comando /${command.name} do pacote:\n\n${body}\n\nPedido original do usuário: ${originalText}`;
                expandedNote = `⏺ Comando(/${command.name} de ${SIGIL[ext.kind]}${ext.slug})\n⎿ executando com as ferramentas da extensão`;
                break;
              }
              const subSkill = caps.subSkills.find((s) => s.slug === wanted);
              if (subSkill) {
                expanded = `${SIGIL[ext.kind]}${ext.slug} use a skill interna ${subSkill.slug} para esta tarefa${arg ? `: ${arg}` : ""}. Carregue ela com carregar_parte_extensao antes de começar e siga o fluxo dela, usando as ferramentas da extensão (scripts, analisar_projeto, executar_codigo) em vez de simular.`;
                expandedNote = `⏺ Skill interna(${subSkill.slug} de ${SIGIL[ext.kind]}${ext.slug})\n⎿ executando com as ferramentas da extensão`;
                break;
              }
              if (ext.kind === "skill" && ext.slug === wanted) {
                expanded = `&${ext.slug} ${arg || "execute esta skill para a tarefa atual"}`;
                expandedNote = `⏺ Skill(&${ext.slug})\n⎿ executando com as ferramentas da extensão`;
                break;
              }
            }
            if (!expanded) {
              note(
                `comando desconhecido: ${cmd}. Digita /ajuda para ver a lista (comandos de plugin instalado também funcionam: /nome).`,
                "error",
              );
              return;
            }
            text = expanded;
            expandedFromCommand = true;
            note(expandedNote, "tool");
            break;
          }
        }
      }

      const sentAttachments = pendingRef.current;
      const attachmentLabel =
        sentAttachments.length > 0
          ? `\n${sentAttachments.map((a) => `Anexo: ${a.name}`).join("\n")}`
          : "";
      await appendLocal("user", originalText + attachmentLabel);
      // título da sessão a partir da primeira mensagem
      const sessionId = activeSessionRef.current;
      const isFirst = messages.filter((m) => m.role === "user").length === 0;
      if (sessionId && isFirst) {
        const title = originalText.replace(/\s+/g, " ").slice(0, 60);
        api.updateSession({ id: sessionId, title }).catch(() => undefined);
        queryClient.invalidateQueries({ queryKey: ["sessions"] });
      }

      // "reinstala o plugin @nome" — reinstalação direto pelo prompt
      // (comando de plugin expandido não dispara instalação/reinstalação)
      if (
        modeRef.current === "code" &&
        !expandedFromCommand &&
        /\breinstala(?:r)?\b/i.test(text) &&
        parseMentions(text).length > 0
      ) {
        await doReinstall(text);
        return;
      }

      // "instala esse repositório como plugin" / "instala dono/repo como
      // skill" — instalação direto pelo prompt, sem ir ao painel
      const installMatch =
        expandedFromCommand || modeRef.current !== "code"
          ? null
        : (/\binstala(?:r)?\b[\s\S]*?\bcomo\s+(plugin|skill|connector|conector)\b/i.exec(text) ??
          /\binstala(?:r)?\s+(?:o\s+|a\s+|um\s+|uma\s+)?(plugin|skill|connector|conector)\b/i.exec(text));
      if (installMatch) {
        const kindWord = (installMatch[1] ?? "").toLowerCase();
        const kind: ExtKind =
          kindWord === "plugin" ? "plugin" : kindWord === "skill" ? "skill" : "connector";
        const urlMatch = /https?:\/\/[^\s)]+/.exec(text);
        const repoMatch = /\b([A-Za-z0-9][A-Za-z0-9_.-]*\/[A-Za-z0-9][A-Za-z0-9_.-]*)\b/.exec(
          text.replace(/https?:\/\/[^\s)]+/g, " "),
        );
        const mentionsThisRepo = /\b(esse|este|aquele)\s+(reposit[óo]rio|repo)\b/i.test(text);
        const source =
          urlMatch?.[0] ??
          repoMatch?.[1] ??
          (mentionsThisRepo ? settingsRef.current.repo : null);
        if (!source) {
          note(
            mentionsThisRepo
              ? `nenhum repo conectado para instalar como ${KIND_LABEL[kind]} — conecta em /github ou me passa o dono/repo`
              : `me passa o repositório: "instala dono/repo como ${KIND_LABEL[kind]}" — ou abre o painel de ${kind === "plugin" ? "plugins" : kind === "skill" ? "skills" : "connectors"}`,
            "warn",
          );
          openExtensions(kind);
          return;
        }
        // connector com URL de servidor MCP: configura direto
        if (kind === "connector" && /^https?:\/\//i.test(source) && !parseRepoInput(source)) {
          const host = source.replace(/^https?:\/\//i, "").split("/")[0] ?? "connector";
          const slug = host.replace(/^(mcp|api|www)\./i, "").split(".")[0] ?? "connector";
          const saved = await saveExtension({
            id: null,
            kind: "connector",
            slug: slug.replace(/[^a-z0-9-]/gi, "-").toLowerCase(),
            name: slug,
            description: "",
            source: "configurado pelo prompt",
            content: {
              url: source,
              transport: /\/sse\/?$/.test(source) ? "sse" : "http",
              authHeader: "Authorization",
              tools: [],
            },
            enabled: true,
            pinned: false,
          });
          note(
            `⏺ Connector(#${saved.slug})\n⎿ servidor MCP configurado: ${source}\n⎿ testa a conexão em /connectors e depois usa #${saved.slug} no prompt`,
            "success",
          );
          return;
        }
        await installExtension(kind, source);
        return;
      }

      // Bate-papo simples responde no modo rápido: sem preparar
      // extensões/ferramentas e sem o prompt gigante do agente.
      if (
        !expandedFromCommand &&
        sentAttachments.length === 0 &&
        parseMentions(text).length === 0 &&
        isSimpleChat(text)
      ) {
        await runChat(buildFastHistory(text), undefined, {
          fast: true,
          activity: PENSANDO,
        });
        return;
      }

      const baseActivity = initialActivity(
        text,
        modeRef.current,
        modeRef.current === "code" ? settingsRef.current.repo : null,
      );
      baseActivityRef.current = baseActivity;
      setAgentActivity(baseActivity);
      const routing = detectTaskRouting(
        text,
        modeRef.current === "code" ? settingsRef.current.repo : null,
      );
      const { active, tooling } = await prepareExtensions(text, routing);
      try {
        // anexos do aparelho: texto entra no prompt; imagem/vídeo vai
        // para modelo de visão (direto, ou via @olhos descrevendo)
        let promptText = text;
        const imageParts: ContentPart[] = [];
        if (sentAttachments.length > 0) {
          setPending([]);
          const images: { name: string; dataUrl: string }[] = [];
          // ZIP e arquivo de texto entram DE VERDADE no ambiente
          // interno (anexos/…): o agente lista, busca e lê com as
          // ferramentas. Era o bug principal — anexo ficava fora e
          // o modelo inventava caminho/link.
          const sanitizeSegment = (segment: string) =>
            segment
              .normalize("NFD")
              .replace(/[\u0300-\u036f]/g, "")
              .replace(/[^A-Za-z0-9._-]+/g, "-")
              .replace(/^-+|-+$/g, "") || "arquivo";
          const sanitizePath = (path: string) =>
            path.split("/").map(sanitizeSegment).join("/");
          const sessionForFiles = await ensureSession();
          for (const att of sentAttachments) {
            if (att.kind === "zip" && att.zipFiles) {
              const folder = sanitizeSegment(att.name.replace(/\.zip$/i, ""));
              const savedPaths: string[] = [];
              for (const zipFile of att.zipFiles.slice(0, 400)) {
                const path = `anexos/${folder}/${sanitizePath(zipFile.path)}`;
                try {
                  await api.saveWorkspaceFile({
                    sessionId: sessionForFiles,
                    path,
                    content: zipFile.content.slice(0, 1_000_000),
                  });
                  savedPaths.push(path);
                } catch {
                  /* arquivo individual falhou: segue com os outros */
                }
              }
              queryClient.invalidateQueries({ queryKey: ["workspace"] });
              note(
                `⏺ Anexo(${att.name})\n⎿ extraído para o ambiente: ${savedPaths.length} arquivo(s) em anexos/${folder}/${att.zipSkipped?.length ? ` · ${att.zipSkipped.length} pulado(s) (binário/grande)` : ""}`,
                "success",
              );
              promptText += `\n\n[ZIP anexado: ${att.name} — ${savedPaths.length} arquivo(s) JÁ extraídos no ambiente interno, em anexos/${folder}/. NÃO invente caminho nem link: usa listar_arquivos_ambiente, buscar_no_ambiente e ler_arquivo_ambiente para trabalhar com eles. Arquivos:\n${savedPaths.slice(0, 120).map((path) => `- ${path}`).join("\n")}${savedPaths.length > 120 ? `\n- … e mais ${savedPaths.length - 120} (lista completa em listar_arquivos_ambiente)` : ""}${att.zipSkipped?.length ? `\nPulados na extração (binário/grande demais): ${att.zipSkipped.slice(0, 20).join(", ")}` : ""}]`;
            } else if (att.kind === "text" && att.text) {
              const path = `anexos/${sanitizePath(att.name)}`;
              await api
                .saveWorkspaceFile({
                  sessionId: sessionForFiles,
                  path,
                  content: att.text.slice(0, 1_000_000),
                })
                .catch(() => undefined);
              queryClient.invalidateQueries({ queryKey: ["workspace"] });
              promptText += `\n\n### Arquivo anexado: ${att.name} (também salvo no ambiente como ${path})\n\n\`\`\`\n${att.text}\n\`\`\``;
            } else if (att.kind === "image" && att.dataUrl) {
              images.push({ name: att.name, dataUrl: att.dataUrl });
            } else if (att.kind === "video" && att.frames) {
              att.frames.forEach((frame, i) =>
                images.push({ name: `${att.name} (quadro ${i + 1}/${att.frames?.length})`, dataUrl: frame }),
              );
              promptText += `\n\n[vídeo anexado: ${att.name}, ${Math.round(att.durationSec ?? 0)}s — ${att.frames.length} quadros dele vão junto para análise visual]`;
            } else {
              promptText += `\n\n[arquivo anexado: ${att.name} (${formatBytes(att.size)}, ${att.mime}) — formato binário que não consigo ler como texto; se for código/documento, anexa como.txt/.md]`;
            }
          }
          if (images.length > 0) {
            for (const img of images.slice(0, 8)) {
              imageParts.push({ type: "image_url", image_url: { url: img.dataUrl } });
            }
            const chainHasBlind = chainModels.some(
              (m) => !m.inputModalities.includes("image"),
            );
            const primaryBlind =
              chainModels.length > 0 &&
              !chainModels[0]?.inputModalities.includes("image");
            if ((primaryBlind || chainHasBlind) && orKey) {
              const vision = pickVisionModel(models.filter((m) => m.providerId === "openrouter"));
              if (vision) {
                note(
                  `⏺ @olhos(${prettyModelName(vision)})\n⎿ ${primaryBlind ? "seu modelo não tem visão" : "um modelo da cadeia não tem visão"} — analisando ${images.length} imagem(ns)/quadro(s)…`,
                  "tool",
                );
                try {
                  const description = await describeImages(orKey, vision, images, text);
                  promptText += `\n\n## Análise do @olhos (modelo de visão ${prettyModelName(vision)} olhou o anexo por você)\n\n${description}`;
                  note("⎿ @olhos descreveu o anexo — o modelo já pode trabalhar com ele", "success");
                } catch (err) {
                  note(
                    `⎿ @olhos falhou: ${err instanceof Error ? err.message : "erro"} — seguindo ${primaryBlind ? "sem a descrição (troca para um modelo com visão em /modelos)" : "com as imagens diretas"}`,
                    "warn",
                  );
                }
              } else if (primaryBlind) {
                note("nenhum modelo de visão no catálogo agora — troca para um modelo com visão em /modelos para analisar o anexo", "warn");
              }
            } else if (images.length > 0) {
              note(`⏺ Visão(${displayModelId(chainModels[0]?.id ?? "modelo")})\n⎿ ${images.length} imagem(ns)/quadro(s) vão direto para o modelo analisar`, "tool");
            }
          }
        }
        const userContent: string | ContentPart[] =
          imageParts.length > 0
            ? [{ type: "text", text: promptText },...imageParts]
            : promptText;
        await runChat(buildHistory(userContent, active), tooling, {
          activity: baseActivity,
          task: routing,
          retryText: originalText,
        });
      } finally {
        await tooling?.close().catch(() => undefined);
      }
    },
    [
      appendLocal,
      buildHistory,
      busy,
      chainModels,
      orKey,
      connectRepo,
      ghToken,
      keyInfo,
      loadTree,
      messages,
      repoInfo,
      modelById,
      models,
      newSession,
      note,
      queryClient,
      runChat,
      sessionCost,
      tree.length,
      updateSettings,
      installExtension,
      reinstallExtension,
      openExtensions,
      prepareExtensions,
      buildFastHistory,
      setAgentActivity,
      saveExtension,
      switchMode,
      announceArtifact,
      ensureSession,
    ],
  );

  const stopStreaming = useCallback(() => {
    abortRef.current?.abort();
  }, []);

  /** Botão continuar: retoma a mesma tarefa sem reescrever o prompt. */
  const retryTask = useCallback(
    (retryText: string) => {
      const original = retryText.trim();
      void sendMessage(
        original
          ? `Continua a tarefa anterior até entregar de verdade. Pedido original: ${original}`
          : "Continua a tarefa anterior até entregar de verdade, a partir do context.md e da conversa.",
      );
    },
    [sendMessage],
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (openArtifact) setOpenArtifact(null);
        else if (busy) stopStreaming();
        else if (panel) setPanel(null);
        else if (drawerOpen) setDrawerOpen(false);
        else setAttachMenu(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [busy, panel, drawerOpen, stopStreaming, openArtifact]);

  // ---------- aplicar código no GitHub ----------
  const [applyBlock, setApplyBlock] = useState<CodeBlockInfo | null>(null);
  const onApplyCode = useCallback(
    (block: CodeBlockInfo) => {
      if (!settingsRef.current.repo) {
        setPanel("github");
        note("Conecte um repo do GitHub para aplicar código direto nele.", "warn");
        return;
      }
      setApplyBlock(block);
    },
    [note],
  );

  // ---------- contexto dos painéis ----------
  const panelCtx: PanelContext = {
    mode,
    settings,
    updateSettings,
    models,
    modelsLoading,
    modelsError,
    refreshModels: () => void loadModels(true),
    catalogs,
    providerKeys,
    setProviderKey,
    loadProviderCatalog: async (providerId: string, force = false) => {
      const def = providerDefs.find((d) => d.id === providerId);
      if (!def) throw new Error("Provedor não encontrado.");
      return loadProviderCatalog(def, force);
    },
    useProvider,
    testProvider,
    addCustomProvider,
    updateCustomProvider,
    deleteCustomProvider,
    orKey,
    setOrKey,
    keyInfo,
    keyChecking,
    keyError,
    checkKey: (key) => void checkKey(key),
    ghToken,
    setGhToken,
    ghUser,
    ghUserError,
    ghClientId,
    setGhClientId,
    ghLogout,
    startGithubLogin,
    pollGithubLogin,
    repoInfo,
    branches,
    connectRepo,
    disconnectRepo,
    setBranch,
    activeSessionTitle:
      sessions.find((x) => x.id === activeSessionId)?.title ?? "nova sessão",
    tree,
    treeLoading,
    treeError,
    loadTree: () => void loadTree(),
    attached,
    attachFile,
    detachFile,
    sessions,
    activeSessionId,
    openSession,
    renameSession: (id: number, title: string) => {
      api
        .updateSession({ id, title })
        .then(() => queryClient.invalidateQueries({ queryKey: ["sessions"] }))
        .catch(() => undefined);
    },
    searchSessions: async (query: string) => {
      const { results } = await api.searchSessions({ query });
      return results.filter((r) => r.session.mode === modeRef.current);
    },
    newSession: () => void newSession(),
    deleteSession: (id) => void deleteSession(id),
    closePanel: () => setPanel(null),
    openPanel: (p) => setPanel(p),
    note: (text, kind) => note(text, kind ?? "info"),
    listSourceFiles: async () => {
      const [{ files }, binaries] = await Promise.all([
        api.listSourceCode({}),
        sourceBinaryFiles(),
      ]);
      const byPath = new Map<string, number>();
      for (const file of files) byPath.set(file.path, file.bytes);
      for (const file of SERVER_SOURCE_FILES) {
        byPath.set(file.path, new TextEncoder().encode(file.content).length);
      }
      for (const file of binaries) byPath.set(file.path, file.bytes);
      return [
        ...[...byPath.entries()].map(([path, bytes]) => ({ path, bytes })),
        { path: "README.md (gerado na exportação)", bytes: 0 },
        { path: "MANIFESTO.txt (gerado na exportação)", bytes: 0 },
      ].sort((a, b) => a.path.localeCompare(b.path));
    },
    exportSourceCode: async () => {
      const { files } = await api.exportSourceCode({});
      // os arquivos do servidor vão embutidos no cliente (ver
      // lib/serverSource.ts); o zip junta as duas partes
      const result = await downloadSourceCodeZip([...files,...SERVER_SOURCE_FILES]);
      note(
        `Código-fonte completo exportado em .zip (${result.fileCount} arquivos).`,
        "success",
      );
      return result;
    },
  };


  const activeTitle =
    sessions.find((s) => s.id === activeSessionId)?.title ?? "nova sessão";
  const presetName =
    PRESETS.find((p) => p.id === settings.presetId)?.nome ?? "Kaname Code";
  // comandos que vieram dentro dos pacotes instalados (/nome do
  // plugin, /skill-interna) entram no autocomplete junto dos do app
  const extensionSlashCommands = useMemo(() => {
    const out: { cmd: string; desc: string }[] = [];
    const seen = new Set(SLASH_COMMANDS.map((c) => c.cmd));
    for (const ext of extensions) {
      if (!ext.enabled || ext.kind === "connector") continue;
      const caps = analyzeExtension(ext);
      for (const command of caps.commands) {
        const cmd = `/${command.name}`;
        if (seen.has(cmd)) continue;
        seen.add(cmd);
        out.push({
          cmd,
          desc: `comando de ${SIGIL[ext.kind]}${ext.slug}${command.description ? ` — ${command.description}` : ""}`,
        });
      }
      for (const skill of caps.subSkills) {
        const cmd = `/${skill.slug}`;
        if (seen.has(cmd)) continue;
        seen.add(cmd);
        out.push({
          cmd,
          desc: `skill interna de ${SIGIL[ext.kind]}${ext.slug}${skill.description ? ` — ${skill.description.slice(0, 90)}` : ""}`,
        });
      }
      if (ext.kind === "skill") {
        const cmd = `/${ext.slug}`;
        if (!seen.has(cmd)) {
          seen.add(cmd);
          out.push({ cmd, desc: `executar a skill &${ext.slug}` });
        }
      }
    }
    return out;
  }, [extensions]);
  const codeOnlySlash = new Set([
    "/github", "/conta", "/login", "/repo", "/arquivos", "/branches",
    "/commits", "/plugins", "/skills", "/connectors", "/reinstalar",
  ]);
  const slashSuggestions =
    input.startsWith("/") && !input.includes(" ")
      ? [
         ...SLASH_COMMANDS.filter(
            (c) => mode === "code" || !codeOnlySlash.has(c.cmd),
          ),
         ...(mode === "code" ? extensionSlashCommands : []),
        ].filter((c) => c.cmd.startsWith(input.toLowerCase()))
      : [];
  const attachedTokens = attached.reduce((s, a) => s + estimateTokens(a.content), 0);

  // autocomplete de menções @plugin &skill #connector
  const [caretPos, setCaretPos] = useState(0);
  const [mentionIdx, setMentionIdx] = useState(0);
  const [mentionDismissed, setMentionDismissed] = useState(false);
  const mentionToken =
    mentionDismissed || mode !== "code"
      ? null
      : mentionTokenAt(input.slice(0, caretPos));
  const mentionSuggestions = mentionToken
    ? extensions
        .filter(
          (e) =>
            e.kind === mentionToken.kind &&
            e.enabled &&
            (mentionToken.query === "" ||
              e.slug.includes(mentionToken.query) ||
              e.name.toLowerCase().includes(mentionToken.query)),
        )
        .sort((a, b) => Number(b.pinned) - Number(a.pinned) || a.name.localeCompare(b.name))
        .slice(0, 7)
    : [];
  const mentionKindInstalled = mentionToken
    ? extensions.some((e) => e.kind === mentionToken.kind)
    : false;

  const insertMentionAtCaret = (ext: Extension) => {
    if (!mentionToken) return;
    const mention = `${SIGIL[ext.kind]}${ext.slug} `;
    const next = input.slice(0, mentionToken.start) + mention + input.slice(caretPos);
    setInput(next);
    const caret = mentionToken.start + mention.length;
    setCaretPos(caret);
    setMentionIdx(0);
    requestAnimationFrame(() => {
      const el = textareaRef.current;
      if (el) {
        el.focus();
        el.setSelectionRange(caret, caret);
        el.style.height = "auto";
        el.style.height = `${Math.min(el.scrollHeight, 144)}px`;
      }
    });
  };

  const insertMentionFromPanel = (text: string) => {
    setPanel(null);
    setInput((prev) => {
      const base = prev.trim() ? `${prev.replace(/\s+$/, "")} ` : "";
      return base + text;
    });
    setMentionDismissed(true);
    requestAnimationFrame(() => textareaRef.current?.focus());
  };

  // chips: menções na mensagem atual + extensões fixadas
  const inputMentions = mode === "code" ? parseMentions(input) : [];
  const pinnedExtensions =
    mode === "code" ? extensions.filter((e) => e.enabled && e.pinned) : [];

  const extPanelCtx: ExtPanelContext = {
    extensions,
    saveExtension,
    patchExtension,
    loadExtensionContent,
    reinstallExtension,
    deleteExtension,
    ghToken,
    getConnectorToken,
    setConnectorToken,
    insertMention: insertMentionFromPanel,
    note: (text, kind) => note(text, kind ?? "info"),
    closePanel: () => setPanel(null),
  };

  return (
    <div className="kc-ambient flex h-dvh flex-col text-[var(--text)]">
      {/* topo limpo igual ao Claude: menu (tracinhos) · aba · busca · conta */}
      <header className="flex items-center gap-2 px-3 pb-1 pt-safe sm:px-4">
        <button
          type="button"
          onClick={() => setDrawerOpen(true)}
          aria-label={
            mode === "kaname"
              ? "Abrir menu dos tracinhos: trocar para a aba Kaname Code, conversas recentes, artefatos e ambiente"
              : "Abrir menu dos tracinhos: trocar para a aba Kaname, conversas recentes, modelos, extensões e conta"
          }
          className="kc-glass mt-2 flex h-11 w-11 items-center justify-center rounded-full text-[var(--text)]"
        >
          <Menu size={19} />
        </button>
        <span className="min-w-0 flex-1 px-1 pt-2 text-center sm:text-left">
          <span className="block truncate text-[13px] font-bold text-[var(--dim)]">
            {mode === "kaname" ? "Kaname" : "Kaname Code"}
          </span>
          {messages.length > 0 && (
            <span className="block truncate text-[11px] text-[var(--faint)]">
              {activeTitle}
            </span>
          )}
        </span>
        <span className="kc-glass mt-2 flex items-center overflow-hidden rounded-full">
          <button
            type="button"
            onClick={() => setPanel("busca")}
            aria-label="Buscar nas conversas"
            className="flex h-11 w-11 items-center justify-center text-[var(--text)] active:bg-[var(--surface-2)]"
          >
            <Search size={18} />
          </button>
          <span className="h-6 w-px bg-[var(--border)]" aria-hidden="true" />
          <button
            type="button"
            onClick={() => setPanel(mode === "code" ? "conta" : "configuracoes")}
            aria-label={
              mode === "kaname"
                ? "Configurações da Kaname"
                : settings.accountLogin
                  ? `Conta Kaname Code: @${settings.accountLogin} (via GitHub)`
                  : "Conta Kaname Code: entrar com o GitHub"
            }
            className="flex h-11 w-11 items-center justify-center active:bg-[var(--surface-2)]"
          >
            {mode === "code" && settings.accountAvatar ? (
              <img
                src={settings.accountAvatar}
                alt=""
                className="h-7 w-7 rounded-full object-cover"
              />
            ) : (
              <Marshmallow size={26} />
            )}
          </button>
        </span>
      </header>

      {drawerOpen && (
        <Drawer
          mode={mode}
          onSwitchMode={switchMode}
          sessions={sessions}
          activeSessionId={activeSessionId}
          accountLogin={settings.accountLogin}
          accountName={settings.accountName}
          accountAvatar={settings.accountAvatar}
          repo={settings.repo}
          extCount={extensions.length}
          artifactCount={artifacts.length}
          workspaceCount={workspaceCount}
          onClose={() => setDrawerOpen(false)}
          onOpenSession={(id) => {
            setDrawerOpen(false);
            openSession(id);
          }}
          onNewSession={() => {
            setDrawerOpen(false);
            void newSession();
          }}
          onDeleteSession={(id) => void deleteSession(id)}
          onOpenPanel={(panelId) => {
            setDrawerOpen(false);
            if (panelId === "extensoes") openExtensions(extTab);
            else setPanel(panelId);
            if (panelId === "github" && settings.repo && tree.length === 0) void loadTree();
          }}
        />
      )}

      {/* área da conversa */}
      <div
        ref={scrollRef}
        onScroll={() => {
          const el = scrollRef.current;
          if (!el) return;
          stickRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 120;
        }}
        className="kc-scroll min-h-0 flex-1 overflow-y-auto px-3 py-3 sm:px-5"
      >
        <div className="mx-auto max-w-3xl">
          {messages.length === 0 && !messagesLoading && (
          <WelcomeBox
            mode={mode}
            settings={settings}
            primaryModel={primaryModel}
            modelsLoading={modelsLoading}
            hasAnyKey={hasAnyKey}
            keyInfo={keyInfo}
            presetName={presetName}
            onOpenPanel={setPanel}
            onConnectKey={(key) => {
              setOrKey(key);
              void checkKey(key);
              updateSettings({ onboarded: true });
            }}
            keyChecking={keyChecking}
            keyError={keyError}
            showSetup={!hasAnyKey && !settings.onboarded}
            onSkipSetup={() => updateSettings({ onboarded: true })}
            onSuggestion={(text) => {
              setInput(text);
              requestAnimationFrame(() => textareaRef.current?.focus());
            }}
            onUseKanamePrimary={() => {
              // escolha explícita na tela inicial: Kaname principal,
              // sem chave; os modelos da cadeia atual ficam de reserva
              // atrás dela (ela mesma nunca vira reserva sem escolha)
              const base =
                settings.chain.length > 0 ? settings.chain : defaultChain(models);
              updateSettings({
                chain: chainWithNewPrimary(base, KANAME_MODEL_ID),
                onboarded: true,
              });
              note(
                "Kaname agora é o modelo principal. Pode pedir código!",
                "success",
              );
            }}
          />
          )}

          {messagesLoading && messages.length === 0 && (
            <p className="flex items-center gap-2 py-4 text-[13px] text-[var(--dim)]">
              <Loader2 size={14} className="animate-spin text-[var(--accent)]" /> Carregando conversa…
            </p>
          )}

          {messages.length > visibleMessages && (
            <button
              type="button"
              aria-label={`Mostrar mensagens anteriores (${messages.length - visibleMessages} escondidas)`}
              onClick={() => {
                const el = scrollRef.current;
                const before = el?.scrollHeight ?? 0;
                setVisibleMessages((v) => v + 80);
                // mantém o ponto de leitura depois de montar as antigas
                requestAnimationFrame(() => {
                  if (el) el.scrollTop += el.scrollHeight - before;
                });
              }}
              className="kc-glass-lite mx-auto mb-1 mt-2 block rounded-full px-4 py-2 text-[12px] font-bold text-[var(--dim)]"
            >
              Mostrar mensagens anteriores ({messages.length - visibleMessages})
            </button>
          )}

          {messages.slice(-visibleMessages).map((m, i, shown) => (
            <MessageView
              key={m.id}
              msg={m}
              // só as últimas mensagens animam a entrada; animar a
              // conversa inteira ao abrir pesaria num aparelho fraco
              animate={i >= shown.length - 6}
              onApplyCode={onApplyCode}
              canApply={mode === "code" && Boolean(settings.repo)}
              extensions={mode === "code" ? extensions : NO_EXTENSIONS}
              onOpenArtifact={openCodeAsArtifact}
              onOpenArtifactId={openArtifactById}
              onRetryTask={retryTask}
              canRetry={!busy}
            />
          ))}

          {busy && streaming !== null && (
            <div className="kc-msg-in mt-3">
              {streaming ? (
                <div className="flex gap-2">
                  <span className="mt-1 shrink-0">
                    <KanameSymbol size={17} />
                  </span>
                  <div className="kc-bubble-assistant min-w-0 flex-1 px-3.5 py-2.5">
                    <Markdown
                      text={streaming}
                      onApplyCode={onApplyCode}
                      canApply={mode === "code" && Boolean(settings.repo)}
                      onOpenArtifact={openCodeAsArtifact}
                    />
                    <span className="kc-cursor text-[var(--accent)]">▊</span>
                  </div>
                </div>
              ) : null}
              <BusyStatus
                activity={activity}
                streamingChars={streaming?.length ?? 0}
                streamModel={streamModel}
                onStop={stopStreaming}
              />
            </div>
          )}
          <div className="h-4" />
        </div>
      </div>

      {/* arquivos anexados */}
      {mode === "code" && attached.length > 0 && (
        <div className="px-3 py-1.5 sm:px-5">
          <div className="mx-auto flex max-w-3xl flex-wrap items-center gap-1.5">
            <span className="flex items-center gap-1 text-[11px] text-[var(--faint)]">
              <Paperclip size={11} /> Contexto (~{attachedTokens.toLocaleString("pt-BR")} tokens):
            </span>
            {attached.map((a) => (
              <span
                key={a.path}
                className="flex items-center gap-1 rounded-full border border-[var(--accent-deep)] bg-[rgb(var(--accent-rgb)/0.08)] py-0.5 pl-2.5 pr-1 text-[11.5px] text-[var(--accent-soft)]"
              >
                <span className="max-w-[180px] truncate">{a.path}</span>
                <button
                  type="button"
                  onClick={() => detachFile(a.path)}
                  aria-label={`Desanexar ${a.path}`}
                  className="flex h-6 w-6 items-center justify-center rounded-full text-[var(--dim)]"
                >
                  <X size={12} />
                </button>
              </span>
            ))}
          </div>
        </div>
      )}

      {/* chips de extensões ativas (menções + fixadas) */}
      {(inputMentions.length > 0 || pinnedExtensions.length > 0) && (
        <div className="px-3 pt-1.5 sm:px-5">
          <div className="mx-auto flex max-w-3xl flex-wrap items-center gap-1.5">
            {inputMentions.map((m) => {
              const ext = extensions.find((e) => e.kind === m.kind && e.slug === m.slug);
              return (
                <button
                  key={`${m.kind}:${m.slug}`}
                  type="button"
                  onClick={() => openExtensions(m.kind)}
                  aria-label={
                    ext
                      ? `${KIND_LABEL[m.kind]} ${m.raw} ativo nesta mensagem`
                      : `${m.raw} não instalado — abrir painel de ${KIND_LABEL[m.kind]}s`
                  }
                  className={`flex min-h-0 items-center gap-1.5 rounded-full border py-0.5 pl-1 pr-2.5 text-[11.5px] ${
                    ext && ext.enabled
                      ? "border-[var(--accent-deep)] bg-[rgb(var(--accent-rgb)/0.08)] text-[var(--accent-soft)]"
                      : "border-[rgba(255,212,121,0.5)] text-[var(--amber)]"
                  }`}
                >
                  {ext ? (
                    <ExtTile ext={ext} size={18} />
                  ) : (
                    <span className="flex h-[18px] w-[18px] items-center justify-center rounded-md border border-current text-[11px] font-bold">
                      {SIGIL[m.kind]}
                    </span>
                  )}
                  {m.raw}
                  {!ext && <span className="text-[10px]">Não instalado</span>}
                  {ext && !ext.enabled && <span className="text-[10px]">Desligado</span>}
                </button>
              );
            })}
            {pinnedExtensions
              .filter(
                (e) =>
                  !inputMentions.some((m) => m.kind === e.kind && m.slug === e.slug),
              )
              .map((e) => (
                <button
                  key={`pinned:${e.id}`}
                  type="button"
                  onClick={() => openExtensions(e.kind)}
                  aria-label={`${KIND_LABEL[e.kind]} ${SIGIL[e.kind]}${e.slug} fixado, sempre ativo`}
                  className="flex min-h-0 items-center gap-1.5 rounded-full border border-[var(--border)] py-0.5 pl-1 pr-2.5 text-[11.5px] text-[var(--dim)]"
                >
                  <ExtTile ext={e} size={18} />
                  {SIGIL[e.kind]}
                  {e.slug}
                  <Pin size={10} className="text-[var(--accent)]" />
                </button>
              ))}
          </div>
        </div>
      )}

      {/* autocomplete de menções @ & # */}
      {mentionToken && (mentionSuggestions.length > 0 || !mentionKindInstalled) && (
        <div className="px-3 pt-1.5 sm:px-5">
          <div className="kc-glass kc-pop mx-auto max-w-3xl mb-2 overflow-hidden rounded-[24px]">
            <p className="px-3 pb-1 pt-2 text-[10.5px] uppercase tracking-wide text-[var(--faint)]">
              {mentionToken.kind === "plugin"
                ? "Plugins"
                : mentionToken.kind === "skill"
                  ? "Skills"
                  : "Connectors MCP"}
            </p>
            {mentionSuggestions.map((ext, i) => (
              <button
                key={ext.id}
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => insertMentionAtCaret(ext)}
                aria-label={`Mencionar ${SIGIL[ext.kind]}${ext.slug}: ${ext.description || ext.name}`}
                className={`flex w-full items-center gap-2.5 px-3 py-2 text-left ${
                  i === Math.min(mentionIdx, mentionSuggestions.length - 1)
                    ? "bg-[rgb(var(--accent-rgb)/0.12)]"
                    : ""
                }`}
              >
                <ExtTile ext={ext} size={30} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[12.5px] font-bold text-[var(--text)]">
                    {SIGIL[ext.kind]}
                    {ext.slug}
                    <span className="ml-2 font-normal text-[var(--dim)]">{ext.name}</span>
                    {ext.pinned && <Pin size={10} className="ml-1 inline text-[var(--accent)]" />}
                  </span>
                  <span className="block truncate text-[11px] text-[var(--faint)]">
                    {ext.description ||
                      (ext.kind === "connector"
                        ? `${(ext.content as ConnectorContent).tools.length} ferramentas MCP`
                        : ext.source)}
                  </span>
                </span>
              </button>
            ))}
            {!mentionKindInstalled && (
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => openExtensions(mentionToken.kind)}
                aria-label={`Instalar um ${KIND_LABEL[mentionToken.kind]}`}
                className="flex w-full items-center gap-2 px-3 py-2.5 text-left text-[12.5px] text-[var(--accent-soft)] active:bg-[var(--surface-2)]"
              >
                Nenhum {KIND_LABEL[mentionToken.kind]} instalado. Toque para instalar
                {mentionToken.kind === "connector"
                  ? " (configurar servidor MCP)"
                  : ` de um repositório`}
              </button>
            )}
          </div>
        </div>
      )}

      {/* sugestões de comando */}
      {slashSuggestions.length > 0 && (
        <div className="px-3 sm:px-5">
          <div className="kc-glass kc-pop mx-auto max-w-3xl mb-2 overflow-hidden rounded-[24px]">
            {slashSuggestions.slice(0, 7).map((c) => (
              <button
                key={c.cmd}
                type="button"
                onClick={() => {
                  setInput(`${c.cmd} `);
                  textareaRef.current?.focus();
                }}
                aria-label={`Comando ${c.cmd}: ${c.desc}`}
                className="flex w-full items-center gap-3 px-3 py-2 text-left text-[12.5px] active:bg-[var(--surface-2)]"
              >
                <span className="w-32 shrink-0 truncate text-[var(--accent-soft)]">{c.cmd}</span>
                <span className="truncate text-[var(--dim)]">{c.desc.charAt(0).toUpperCase() + c.desc.slice(1)}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* mídia gerada pelos plugins (@gerar-imagem, @recorta-e-cola, @codigo-para-midia) */}
      {generated.length > 0 && (
        <div className="px-3 pt-1.5 sm:px-5">
          <div className="mx-auto max-w-3xl">
            <p className="mb-1.5 flex items-center gap-1.5 text-[11px] text-[var(--faint)]">
              <ImageIcon size={11} /> Mídia gerada
            </p>
            <div className="flex gap-2 overflow-x-auto pb-1">
              {generated.map((g) => (
                <div
                  key={g.id}
                  className="kc-glass-lite kc-pop w-[132px] shrink-0 overflow-hidden rounded-[20px]"
                >
                  {g.kind === "image" && (
                    <img src={g.url} alt={g.name} className="h-[84px] w-full object-cover" />
                  )}
                  {g.kind === "video" && (
                    <video src={g.url} controls playsInline className="h-[84px] w-full bg-black object-cover" aria-label={`Vídeo ${g.name}`} />
                  )}
                  {g.kind === "audio" && (
                    <div className="flex h-[84px] flex-col items-center justify-center gap-1 px-2">
                      <Music size={20} className="text-[var(--accent)]" />
                      <audio src={g.url} controls className="w-full" aria-label={`Áudio ${g.name}`} />
                    </div>
                  )}
                  <div className="px-2 py-1.5">
                    <p className="truncate text-[10.5px] text-[var(--dim)]">{g.name}</p>
                    {g.note && <p className="truncate text-[9.5px] text-[var(--faint)]">{g.note}</p>}
                    <div className="mt-1 flex gap-1">
                      <button
                        type="button"
                        onClick={() => downloadUrl(g.url, g.name)}
                        aria-label={`Baixar ${g.name}`}
                        className="flex min-h-0 flex-1 items-center justify-center gap-1 rounded-full bg-[var(--surface-2)] px-2 py-1 text-[10.5px] text-[var(--dim)]"
                      >
                        <Download size={11} /> Baixar
                      </button>
                      {g.kind === "image" && g.url.startsWith("data:") && (
                        <button
                          type="button"
                          onClick={() =>
                            setPending((prev) => [
                             ...prev.slice(-7),
                              {
                                id: mediaId("anexo"), name: g.name, mime: g.mime,
                                size: Math.round(g.url.length * 0.75), kind: "image" as const,
                                dataUrl: g.url,
                              },
                            ])
                          }
                          aria-label={`Anexar ${g.name} na próxima mensagem`}
                          className="flex min-h-0 flex-1 items-center justify-center gap-1 rounded-full bg-[rgb(var(--accent-rgb)/0.14)] px-2 py-1 text-[10.5px] text-[var(--accent-soft)]"
                        >
                          <Paperclip size={11} /> Anexar
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setGenerated((prev) => prev.filter((x) => x.id !== g.id))}
                        aria-label={`Remover ${g.name}`}
                        className="flex min-h-0 w-7 items-center justify-center rounded-full bg-[var(--surface-2)] text-[var(--dim)]"
                      >
                        <X size={11} />
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* anexos pendentes do aparelho */}
      {pending.length > 0 && (
        <div className="px-3 pt-1.5 sm:px-5">
          <div className="mx-auto flex max-w-3xl flex-wrap items-center gap-1.5">
            <span className="flex items-center gap-1 text-[11px] text-[var(--faint)]">
              <Paperclip size={11} /> Anexos:
            </span>
            {pending.map((a) => (
              <span
                key={a.id}
                className="flex items-center gap-1.5 rounded-full border border-[var(--accent-deep)] bg-[rgb(var(--accent-rgb)/0.08)] py-0.5 pl-1 pr-1 text-[11.5px] text-[var(--accent-soft)]"
              >
                {a.dataUrl ? (
                  <img src={a.dataUrl} alt="" className="h-6 w-6 rounded-full object-cover" />
                ) : a.kind === "video" ? (
                  <Film size={14} className="ml-1" />
                ) : (
                  <FileText size={14} className="ml-1" />
                )}
                <span className="max-w-[150px] truncate">{a.name}</span>
                <span className="text-[10px] text-[var(--faint)]">
                  {a.kind === "video" ? `${Math.round(a.durationSec ?? 0)}s` : formatBytes(a.size)}
                </span>
                <button
                  type="button"
                  onClick={() => setPending((prev) => prev.filter((x) => x.id !== a.id))}
                  aria-label={`Remover anexo ${a.name}`}
                  className="flex h-6 w-6 items-center justify-center rounded-full text-[var(--dim)]"
                >
                  <X size={12} />
                </button>
              </span>
            ))}
          </div>
        </div>
      )}

      {/* prompt */}
      <div className="px-3 pb-1 sm:px-5">
        <div className="mx-auto max-w-3xl">
          <div
            className={`kc-glass kc-composer rounded-[30px] px-4 pb-2.5 pt-3 ${busy ? "kc-busy" : ""}`}
          >
            <div className="flex items-start gap-2">
            <textarea
              {...FIELDS.appendMessage.content}
              ref={textareaRef}
              value={input}
              onChange={(e) => {
                setInput(e.target.value);
                setCaretPos(e.target.selectionStart ?? e.target.value.length);
                setMentionIdx(0);
                setMentionDismissed(false);
                const el = e.target;
                el.style.height = "auto";
                el.style.height = `${Math.min(el.scrollHeight, 144)}px`;
              }}
              onSelect={(e) => setCaretPos(e.currentTarget.selectionStart ?? 0)}
              onKeyDown={(e) => {
                if (mentionToken && mentionSuggestions.length > 0) {
                  if (e.key === "ArrowDown") {
                    e.preventDefault();
                    setMentionIdx((i) => (i + 1) % mentionSuggestions.length);
                    return;
                  }
                  if (e.key === "ArrowUp") {
                    e.preventDefault();
                    setMentionIdx(
                      (i) => (i - 1 + mentionSuggestions.length) % mentionSuggestions.length,
                    );
                    return;
                  }
                  if ((e.key === "Enter" && !e.shiftKey) || e.key === "Tab") {
                    e.preventDefault();
                    const chosen =
                      mentionSuggestions[Math.min(mentionIdx, mentionSuggestions.length - 1)];
                    if (chosen) insertMentionAtCaret(chosen);
                    return;
                  }
                  if (e.key === "Escape") {
                    setMentionDismissed(true);
                    return;
                  }
                }
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  const value = input;
                  setInput("");
                  setCaretPos(0);
                  if (textareaRef.current) textareaRef.current.style.height = "auto";
                  void sendMessage(value);
                }
              }}
              rows={1}
              placeholder={mode === "kaname" ? "Pergunte à Kaname" : "Pergunte ao Kaname Code"}
              aria-label={mode === "kaname" ? "Mensagem para a Kaname" : "Mensagem para o Kaname Code"}
              className="max-h-36 min-h-[36px] min-w-0 flex-1 resize-none bg-transparent px-1 py-1 text-[15px] leading-relaxed text-[var(--text)] outline-none placeholder:text-[var(--faint)]"
            />
            </div>
            <div className="mt-1 flex items-center gap-2">
              <span className="relative shrink-0">
                <button
                  type="button"
                  onClick={() => setAttachMenu((v) => !v)}
                  aria-label={mode === "code" ? "Escolher repo, abrir ambiente ou anexar arquivo, imagem ou vídeo" : "Abrir ambiente, artefatos ou anexar arquivo, imagem ou vídeo"}
                  aria-expanded={attachMenu}
                  className="kc-glass-lite kc-plus flex h-9 w-9 items-center justify-center rounded-full text-[var(--dim)] active:text-[var(--text)]"
                >
                  <Plus size={17} />
                </button>
                {attachMenu && (
                  <>
                  <button
                    type="button"
                    aria-label="Fechar menu de anexos"
                    onClick={() => setAttachMenu(false)}
                    className="kc-no-press fixed inset-0 z-20 cursor-default"
                  />
                  <span className="kc-glass-strong kc-pop absolute bottom-11 left-0 z-30 block w-64 overflow-hidden rounded-[24px]">
                    <button
                      type="button"
                      onClick={() => {
                        setAttachMenu(false);
                        setPanel("ambiente");
                      }}
                      aria-label="Abrir o ambiente interno desta conversa"
                      className="flex w-full items-center gap-2.5 px-3.5 py-3 text-left text-[12.5px] text-[var(--text)] active:bg-[var(--surface-2)]"
                    >
                      <Hammer size={15} className="shrink-0 text-[var(--accent)]" />
                      <span className="min-w-0">Ambiente interno</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setAttachMenu(false);
                        setPanel("artefatos");
                      }}
                      aria-label="Abrir artefatos salvos"
                      className="flex w-full items-center gap-2.5 border-t border-[var(--border)] px-3.5 py-3 text-left text-[12.5px] text-[var(--text)] active:bg-[var(--surface-2)]"
                    >
                      <AppWindow size={15} className="shrink-0 text-[var(--accent)]" />
                      <span className="min-w-0">Artefatos</span>
                    </button>
                    {mode === "code" && (
                    <button
                      type="button"
                      onClick={() => {
                        setAttachMenu(false);
                        setPanel("repo");
                      }}
                      aria-label="Escolher repo deste chat"
                      className="flex w-full items-center gap-2.5 px-3.5 py-3 text-left text-[12.5px] text-[var(--text)] active:bg-[var(--surface-2)]"
                    >
                      <FolderGit2 size={15} className="shrink-0 text-[var(--accent)]" />
                      <span className="min-w-0 truncate">
                        {settings.repo ? settings.repo : "Escolher repo"}
                      </span>
                    </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setAttachMenu(false);
                        fileInputRef.current?.click();
                      }}
                      aria-label="Anexar arquivo, imagem ou vídeo do aparelho"
                      className="flex w-full items-center gap-2.5 border-t border-[var(--border)] px-3.5 py-3 text-left text-[12.5px] text-[var(--text)] active:bg-[var(--surface-2)]"
                    >
                      <Paperclip size={15} className="text-[var(--accent)]" />
                      <span>Arquivo, imagem ou vídeo</span>
                    </button>
                    {mode === "code" && (
                    <button
                      type="button"
                      onClick={() => {
                        setAttachMenu(false);
                        setPanel("github");
                        if (settings.repo && tree.length === 0) void loadTree();
                      }}
                      aria-label="Anexar arquivos do GitHub"
                      className="flex w-full items-center gap-2.5 border-t border-[var(--border)] px-3.5 py-3 text-left text-[12.5px] text-[var(--text)] active:bg-[var(--surface-2)]"
                    >
                      <FolderGit2 size={15} className="text-[var(--accent)]" />
                      <span>Arquivos do GitHub</span>
                    </button>
                    )}
                  </span>
                  </>
                )}
              </span>
              <input
                ref={fileInputRef}
                type="file"
                multiple
                accept="image/*,video/*,.txt,.md,.json,.js,.jsx,.ts,.tsx,.py,.lua,.luau,.html,.css,.csv,.xml,.yml,.yaml,.toml,.sh,.sql,.svg,text/*"
                aria-label="Escolher arquivos, imagens ou vídeos para anexar"
                className="hidden"
                onChange={(e) => {
                  void onPickFiles(e.target.files);
                  e.target.value = "";
                }}
              />
              <button
                type="button"
                onClick={() => setPanel("modelos")}
                aria-label="Trocar modelo"
                className="kc-glass-lite flex h-9 min-w-0 items-center gap-1.5 rounded-full px-3 text-[12px] text-[var(--dim)] active:text-[var(--text)]"
              >
                {primaryModel ? (
                  <ModelIcon model={primaryModel} size={18} />
                ) : (
                  <span className={hasAnyKey ? "text-[var(--green)]" : "text-[var(--amber)]"}>●</span>
                )}
                <span className="max-w-[190px] truncate sm:max-w-[280px]">
                  {primaryModel
                    ? prettyModelName(primaryModel)
                    : modelsLoading
                      ? "Buscando modelos…"
                      : "Escolher modelo"}
                </span>
                {primaryModel && primaryModel.providerId && primaryModel.providerId !== "openrouter" && !isKanameModelId(primaryModel.id) && (
                  <span className="hidden shrink-0 text-[var(--faint)] min-[430px]:inline">
                    {providerDisplayName(primaryModel.providerId, settings.customProviders)}
                  </span>
                )}
                {primaryModel &&
                  (isKanameModelId(primaryModel.id) ? (
                    <span className="text-[var(--accent-soft)]">Sem chave</span>
                  ) : settings.reasoningEffort ? (
                    <span className="text-[var(--faint)]">
                      {settings.reasoningEffort === "low"
                        ? "Baixo"
                        : settings.reasoningEffort === "high"
                          ? "Alto"
                          : "Médio"}
                    </span>
                  ) : primaryModel.free ? (
                    <span className="text-[var(--green)]">Grátis</span>
                  ) : null)}
              </button>
              <span className="flex-1" />
              <button
                type="button"
                disabled={(!input.trim() && pending.length === 0) || busy}
                onClick={() => {
                  const value = input;
                  setInput("");
                  if (textareaRef.current) textareaRef.current.style.height = "auto";
                  void sendMessage(value);
                }}
                aria-label="Enviar mensagem"
                className="kc-glass-accent flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-[var(--on-accent)] disabled:opacity-40"
              >
                {busy ? <Loader2 size={16} className="animate-spin" /> : <ArrowUp size={18} strokeWidth={2.6} />}
              </button>
            </div>
          </div>
        </div>
      </div>

      <nav
        aria-label="Navegação principal"
        className="px-3 pb-safe sm:px-5"
      >
        <div className="kc-glass mx-auto mb-1.5 mt-1 flex w-full max-w-xl items-center justify-around gap-1 rounded-full p-1.5">
          <TabButton
            label="Conversas"
            active={!panel && !drawerOpen}
            onClick={() => setDrawerOpen(true)}
          >
            <MessageCircle size={21} />
          </TabButton>
          <TabButton
            label="Modelos"
            active={panel === "modelos"}
            onClick={() => setPanel("modelos")}
          >
            <LayoutGrid size={21} />
          </TabButton>
          {mode === "code" && (
            <>
              <TabButton
                label="Código"
                active={panel === "github" || panel === "repo"}
                onClick={() => {
                  setPanel("github");
                  if (settings.repo && tree.length === 0) void loadTree();
                }}
              >
                <FolderGit2 size={21} />
              </TabButton>
              <TabButton
                label="Extensões"
                active={panel === "extensoes"}
                onClick={() => openExtensions(extTab)}
              >
                <Puzzle size={21} />
              </TabButton>
            </>
          )}
          <TabButton
            label="Artefatos"
            active={panel === "artefatos"}
            onClick={() => setPanel("artefatos")}
          >
            <AppWindow size={21} />
          </TabButton>
          <TabButton
            label="Ambiente"
            active={panel === "ambiente"}
            onClick={() => setPanel("ambiente")}
          >
            <Hammer size={21} />
          </TabButton>
        </div>
      </nav>

      {/* painéis */}
      {panel === "modelos" && (
        <Sheet title="Modelos" onClose={() => setPanel(null)}>
          <ModelsPanel ctx={panelCtx} />
        </Sheet>
      )}
      {panel === "fallback" && (
        <Sheet title="Fallback" onClose={() => setPanel(null)}>
          <FallbackPanel ctx={panelCtx} />
        </Sheet>
      )}
      {mode === "code" && panel === "github" && (
        <Sheet title="GitHub" onClose={() => setPanel(null)}>
          <GithubPanel ctx={panelCtx} />
        </Sheet>
      )}
      {mode === "code" && panel === "repo" && (
        <Sheet title="Escolher repo" onClose={() => setPanel(null)}>
          <RepoPickerPanel ctx={panelCtx} />
        </Sheet>
      )}
      {mode === "code" && panel === "extensoes" && (
        <Sheet title="Plugins, skills e connectors" onClose={() => setPanel(null)}>
          <Suspense fallback={<PanelLoading />}>
            <ExtensionsPanel key={extTab} ctx={extPanelCtx} initialTab={extTab} />
          </Suspense>
        </Sheet>
      )}
      {panel === "sistema" && (
        <Sheet title="Prompt de sistema" onClose={() => setPanel(null)}>
          <SistemaPanel ctx={panelCtx} />
        </Sheet>
      )}
      {panel === "sessoes" && (
        <Sheet title="Conversas" onClose={() => setPanel(null)}>
          <SessoesPanel ctx={panelCtx} />
        </Sheet>
      )}
      {panel === "provedores" && (
        <Sheet title="Provedores e chaves" onClose={() => setPanel(null)}>
          <ProvedoresPanel ctx={panelCtx} />
        </Sheet>
      )}
      {panel === "chaves" && (
        <Sheet title="Provedores e chaves" onClose={() => setPanel(null)}>
          <ChavesPanel ctx={panelCtx} />
        </Sheet>
      )}
      {panel === "contexto" && (
        <Sheet title="Context.md" onClose={() => setPanel(null)}>
          <ContextPanel
            content={contextMd}
            onSave={(content) => {
              const id = activeSessionRef.current;
              if (id) persistContext(id, content);
              else setContextMd(content);
              note("context.md salvo — o próximo modelo lê daqui e continua de onde parou.", "success");
            }}
            onRegenerate={() => {
              refreshContext(messagesRef.current);
              note("context.md atualizado a partir da conversa.", "success");
            }}
          />
        </Sheet>
      )}
      {mode === "code" && panel === "conta" && (
        <Sheet title="Conta Kaname Code" onClose={() => setPanel(null)}>
          <ContaPanel ctx={panelCtx} />
        </Sheet>
      )}
      {panel === "busca" && (
        <Sheet title="Buscar nas conversas" onClose={() => setPanel(null)}>
          <BuscaPanel ctx={panelCtx} />
        </Sheet>
      )}
      {panel === "configuracoes" && (
        <Sheet title="Configurações" onClose={() => setPanel(null)}>
          <ConfiguracoesPanel ctx={panelCtx} />
        </Sheet>
      )}
      {panel === "ajuda" && (
        <Sheet title="Ajuda" onClose={() => setPanel(null)}>
          <AjudaPanel mode={mode} />
        </Sheet>
      )}
      {panel === "artefatos" && (
        <Sheet title="Artefatos" onClose={() => setPanel(null)}>
          <Suspense fallback={<PanelLoading />}>
          <ArtifactsPanel
            artifacts={artifacts}
            loading={artifactsQuery.isLoading}
            onOpen={(artifact) => {
              setPanel(null);
              setOpenArtifact(artifact);
            }}
            onDelete={async (id) => {
              await api.deleteArtifact({ id }).catch(() => undefined);
              queryClient.invalidateQueries({ queryKey: ["artifacts"] });
            }}
          />
          </Suspense>
        </Sheet>
      )}
      {panel === "magically" && (
        <Sheet title="Kaname Magically Mini 1" onClose={() => setPanel(null)}>
          <Suspense fallback={<PanelLoading />}>
          <MagicallyPanel
            settings={settings}
            updateSettings={updateSettings}
            note={note}
            onSendToAgent={(text) => {
              setPanel(null);
              void sendMessage(text);
            }}
          />
          </Suspense>
        </Sheet>
      )}
      {panel === "ambiente" && (
        <Suspense fallback={null}>
        <WorkspacePanel
          sessionId={activeSessionId}
          ensureSession={ensureSession}
          onClose={() => setPanel(null)}
          onOpenArtifact={(artifact) => {
            setPanel(null);
            setOpenArtifact(artifact);
            queryClient.invalidateQueries({ queryKey: ["artifacts"] });
          }}
          onDataChanged={() => {
            queryClient.invalidateQueries({ queryKey: ["artifacts"] });
            queryClient.invalidateQueries({ queryKey: ["workspace"] });
          }}
        />
        </Suspense>
      )}
      {openArtifact && (
        <Suspense fallback={null}>
        <ArtifactViewer
          artifact={openArtifact}
          onClose={() => setOpenArtifact(null)}
          onConsole={(text) => {
            artifactConsoleRef.current = text;
          }}
          onSave={async (artifact) => {
            const { artifact: saved } = await api.saveArtifact({
              id: artifact.id,
              sessionId: artifact.sessionId,
              title: artifact.title,
              kind: artifact.kind,
              language: artifact.language,
              code: artifact.code,
            });
            setOpenArtifact(saved);
            queryClient.invalidateQueries({ queryKey: ["artifacts"] });
            return saved;
          }}
          onDelete={async (id) => {
            await api.deleteArtifact({ id }).catch(() => undefined);
            queryClient.invalidateQueries({ queryKey: ["artifacts"] });
            note("artefato apagado.", "info");
          }}
        />
        </Suspense>
      )}

      {mode === "code" && applyBlock && settings.repo && (
        <ApplyModal
          block={applyBlock}
          repo={settings.repo}
          branch={settings.branch ?? repoInfo?.defaultBranch ?? "main"}
          branches={branches}
          hasToken={Boolean(ghToken)}
          onClose={() => setApplyBlock(null)}
          onOpenKeys={() => {
            setApplyBlock(null);
            setPanel("github");
          }}
          onDone={(text, link) => {
            setApplyBlock(null);
            note(text, "success", link);
          }}
          ghToken={ghToken}
        />
      )}
    </div>
  );
}

function TabButton({
  label,
  active,
  onClick,
  children,
}: {
  label: string;
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      aria-current={active ? "page" : undefined}
      className={`kc-tab flex h-11 min-w-0 max-w-16 flex-1 items-center justify-center rounded-full ${
        active ? "text-[var(--text)]" : "text-[var(--faint)] active:text-[var(--text)]"
      }`}
    >
      {children}
    </button>
  );
}

/** Menu: as duas abas do app, Recentes, Mais e conta. */
function Drawer(props: {
  mode: AppMode;
  onSwitchMode: (mode: AppMode) => void;
  sessions: { id: number; title: string; repo: string | null }[];
  activeSessionId: number | null;
  accountLogin: string | null;
  accountName: string | null;
  accountAvatar: string | null;
  repo: string | null;
  extCount: number;
  artifactCount: number;
  workspaceCount: number;
  onClose: () => void;
  onOpenSession: (id: number) => void;
  onNewSession: () => void;
  onDeleteSession: (id: number) => void;
  onOpenPanel: (panel: PanelId) => void;
}) {
  const [confirmDelete, setConfirmDelete] = useState<number | null>(null);
  const recent = props.sessions.slice(0, 9);
  const isCode = props.mode === "code";
  const more: { label: string; panel: PanelId; icon: React.ReactNode }[] = [
    { label: "Modelos", panel: "modelos", icon: <LayoutGrid size={19} /> },
    { label: "Provedores e chaves", panel: "provedores", icon: <KeyRound size={19} /> },
    {
      label: "Artefatos",
      panel: "artefatos",
      icon: <AppWindow size={19} />,
    },
    {
      label: "Ambiente interno",
      panel: "ambiente",
      icon: <Hammer size={19} />,
    },
    {
      label: "Magically Mini 1",
      panel: "magically",
      icon: <Sparkles size={19} />,
    },
   ...(isCode
      ? [
          {
            label: "Conectores e extensões",
            panel: "extensoes" as PanelId,
            icon: <Puzzle size={19} />,
          },
          {
            label: "GitHub e repositórios",
            panel: "github" as PanelId,
            icon: <FolderGit2 size={19} />,
          },
        ]
      : []),
    { label: "Prompt e parâmetros", panel: "sistema", icon: <SlidersHorizontal size={19} /> },
    {
      label: "Configurações",
      panel: "configuracoes",
      icon: <SettingsIcon size={19} />,
    },
    { label: "Ajuda e comandos", panel: "ajuda", icon: <MessageCircle size={19} /> },
  ];
  const tabs: { id: AppMode; label: string }[] = [
    { id: "kaname", label: "Kaname" },
    { id: "code", label: "Kaname Code" },
  ];
  return (
    <div
      className="fixed inset-0 z-40"
      role="dialog"
      aria-label={isCode ? "Menu do Kaname Code" : "Menu da Kaname"}
    >
      <button
        type="button"
        aria-label="Fechar menu"
        onClick={props.onClose}
        className="kc-scrim kc-no-press absolute inset-0 bg-black/55"
      />
      <div className="kc-drawer kc-glass-strong absolute inset-y-0 left-0 flex w-[86%] max-w-[340px] flex-col rounded-r-[30px] pb-safe pt-safe">
        <div className="flex items-center gap-2.5 px-5 pb-2 pt-4">
          <Marshmallow size={34} />
          <span className="kc-serif text-[21px] font-bold text-[var(--text)]">
            {isCode ? "Kaname Code" : "Kaname"}
          </span>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-3">
          <div className="space-y-1.5" role="tablist" aria-label="Abas do app: Kaname e Kaname Code">
            {tabs.map((tab) => {
              const active = props.mode === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => props.onSwitchMode(tab.id)}
                  aria-label={`Aba ${tab.label}${active ? " (atual)" : ""}`}
                  className={`kc-glass-lite block w-full rounded-[20px] px-3.5 py-3 text-left ${
                    active ? "kc-tab-atual" : ""
                  }`}
                >
                  <span className="flex items-center gap-2 text-[14.5px] font-bold text-[var(--text)]">
                    {tab.label}
                    {active && <span className="text-[11px] font-bold text-[var(--accent-soft)]">Atual</span>}
                  </span>
                </button>
              );
            })}
          </div>

          <p className="px-2 pb-1.5 pt-5 text-[12.5px] font-bold text-[var(--faint)]">
            Recentes
          </p>
          {recent.length === 0 && (
            <p className="px-2 py-2 text-[13px] text-[var(--faint)]">Nenhuma conversa ainda.</p>
          )}
          {recent.map((session) => {
            const active = session.id === props.activeSessionId;
            const confirming = confirmDelete === session.id;
            return (
              <div
                key={session.id}
                className={`flex items-center gap-1 rounded-2xl pr-1.5 ${
                  active ? "bg-[var(--surface-2)]" : ""
                }`}
              >
                <button
                  type="button"
                  onClick={() => props.onOpenSession(session.id)}
                  aria-label={`Abrir conversa ${session.title}`}
                  aria-current={active ? "page" : undefined}
                  className={`min-w-0 flex-1 truncate rounded-2xl px-3 py-2.5 text-left text-[14.5px] ${
                    active
                      ? "font-bold text-[var(--text)]"
                      : "text-[var(--text)] active:bg-[var(--surface)]"
                  }`}
                >
                  {session.title}
                </button>
                {confirming ? (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        props.onDeleteSession(session.id);
                        setConfirmDelete(null);
                      }}
                      aria-label={`Confirmar apagar a conversa ${session.title}`}
                      className="shrink-0 rounded-full bg-[var(--red)] px-3 py-1.5 text-[12px] font-bold text-[#2a0e0e]"
                    >
                      Apagar
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDelete(null)}
                      aria-label="Cancelar apagar conversa"
                      className="shrink-0 rounded-full border border-[var(--border)] px-3 py-1.5 text-[12px] text-[var(--dim)]"
                    >
                      Voltar
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmDelete(session.id)}
                    aria-label={`Apagar conversa ${session.title}`}
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[var(--faint)] active:bg-[var(--surface)] active:text-[var(--red)]"
                  >
                    <Trash2 size={16} />
                  </button>
                )}
              </div>
            );
          })}
          {props.sessions.length > 0 && (
            <button
              type="button"
              onClick={() => props.onOpenPanel("sessoes")}
              aria-label="Ver todas as conversas"
              className="flex w-full items-center justify-between rounded-2xl px-3 py-2.5 text-left text-[14px] text-[var(--dim)] active:bg-[var(--surface)]"
            >
              Ver todas <span aria-hidden="true">›</span>
            </button>
          )}

          <div className="pt-4" />
          {more.map((item) => (
            <button
              key={item.panel}
              type="button"
              onClick={() => props.onOpenPanel(item.panel)}
              aria-label={item.label}
              className="flex w-full items-center gap-3 rounded-2xl px-3 py-2.5 text-left text-[14.5px] font-bold text-[var(--text)] active:bg-[var(--surface)]"
            >
              <span className="text-[var(--dim)]">{item.icon}</span>
              <span className="min-w-0 flex-1 truncate">{item.label}</span>
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2 px-4 pb-3 pt-2">
          <button
            type="button"
            onClick={() => props.onOpenPanel(isCode ? "conta" : "configuracoes")}
            aria-label={
              !isCode
                ? "Configurações da Kaname"
                : props.accountLogin
                  ? `Conta Kaname Code: ${props.accountName ?? props.accountLogin}, @${props.accountLogin} via GitHub`
                  : "Conta Kaname Code: entrar com o GitHub"
            }
            className="kc-glass-lite flex min-w-0 flex-1 items-center gap-2.5 rounded-full py-1.5 pl-1.5 pr-3 text-left"
          >
            {isCode && props.accountAvatar ? (
              <img src={props.accountAvatar} alt="" className="h-9 w-9 shrink-0 rounded-full object-cover" />
            ) : (
              <span className="flex h-9 w-9 shrink-0 items-center justify-center">
                <Marshmallow size={30} />
              </span>
            )}
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[13px] font-bold text-[var(--text)]">
                {!isCode
                  ? "Kaname"
                  : (props.accountName ?? props.accountLogin ?? "Entrar com o GitHub")}
              </span>
              {isCode && props.accountLogin && (
                <span className="block truncate text-[11px] text-[var(--faint)]">
                  @{props.accountLogin}
                </span>
              )}
            </span>
            <SettingsIcon size={16} className="shrink-0 text-[var(--faint)]" />
          </button>
          <button
            type="button"
            onClick={props.onNewSession}
            aria-label="Nova conversa"
            className="kc-glass-accent flex h-12 w-12 shrink-0 items-center justify-center rounded-full text-[var(--on-accent)]"
          >
            <SquarePen size={20} />
          </button>
        </div>
      </div>
    </div>
  );
}

function WelcomeBox(props: {
  mode: AppMode;
  settings: Settings;
  primaryModel: ORModel | null;
  modelsLoading: boolean;
  hasAnyKey: boolean;
  keyInfo: KeyInfo | null;
  presetName: string;
  onOpenPanel: (p: PanelId) => void;
  onConnectKey: (key: string) => void;
  keyChecking: boolean;
  keyError: string | null;
  showSetup: boolean;
  onSkipSetup: () => void;
  onUseKanamePrimary: () => void;
  onSuggestion: (text: string) => void;
}) {
  const [draft, setDraft] = useState("");
  const s = props.settings;
  const firstName = (s.accountName ?? s.accountLogin ?? "").split(" ")[0];
  const isCode = props.mode === "code";
  // A saudação varia a cada vez que a tela inicial abre.
  const [greetingIdx] = useState(() => Math.floor(Math.random() * 8));
  const greetings = firstName
    ? [
        `De volta à ação, ${firstName}`,
        `Que bom te ver, ${firstName}`,
        `Vamos construir algo, ${firstName}?`,
        `O que vamos criar hoje, ${firstName}?`,
        `Bom te ver de novo, ${firstName}`,
        `Pronta para a próxima ideia, ${firstName}?`,
        `Vamos continuar, ${firstName}?`,
        `Sua próxima ideia começa aqui, ${firstName}`,
      ]
    : [
        "Olá, eu sou a Kaname",
        "Que bom te ver por aqui",
        "Vamos construir algo?",
        "O que vamos criar hoje?",
        "Bom te ver de novo",
        "Pronta para a próxima ideia?",
        "Vamos continuar?",
        "Sua próxima ideia começa aqui",
      ];
  const greeting = greetings[greetingIdx % greetings.length] ?? greetings[0];
  const suggestions = !isCode
    ? [
        "Cria um site em artefato para mim",
        "Busca na internet as novidades de hoje e resume com fontes",
        "Monta um joguinho em artefato que eu possa jogar aqui",
      ]
    : s.repo
      ? [
          "Lista os arquivos do repositório",
          "Quais branches tem? E os commits recentes?",
          "Lê o README e me conta o que esse projeto faz",
        ]
      : [
          "Cria um site em artefato para mim",
          "Me ajuda com um script em Luau para o Roblox",
          "Explica esse erro e corrige o código",
        ];
  return (
    <div className="mx-auto max-w-xl pb-2 pt-10 sm:pt-16">
      <div className="kc-rise flex flex-col items-center text-center">
        <span className="kc-float inline-flex">
          <Marshmallow size={64} />
        </span>
        <h1 className="kc-serif mt-4 text-[27px] font-bold leading-tight text-[var(--text)]">
          {greeting}
        </h1>
      </div>

      <div className="kc-rise kc-rise-1 mt-6 flex flex-wrap items-center justify-center gap-1.5">
        <button
          type="button"
          onClick={() => props.onOpenPanel("modelos")}
          aria-label="Trocar modelo"
          className="kc-glass-lite flex min-h-0 items-center gap-1.5 rounded-full py-1.5 pl-1.5 pr-3 text-[12px] text-[var(--dim)]"
        >
          {props.primaryModel && <ModelIcon model={props.primaryModel} size={20} />}
          <span className="max-w-[230px] truncate">
            {props.primaryModel
              ? prettyModelName(props.primaryModel)
              : props.modelsLoading
                ? "Buscando modelos…"
                : "Escolher modelo"}
          </span>
          {s.chain.length > 1 && <span className="text-[var(--faint)]">+{s.chain.length - 1}</span>}
        </button>
        {isCode ? (
          <button
            type="button"
            onClick={() => props.onOpenPanel("repo")}
            aria-label="Escolher repo deste chat"
            className="kc-glass-lite flex min-h-0 items-center gap-1.5 rounded-full px-3 py-2 text-[12px] text-[var(--dim)]"
          >
            <FolderGit2 size={13} className="text-[var(--accent)]" />
            <span className="max-w-[190px] truncate">
              {s.repo ? `${s.repo}${s.branch ? `@${s.branch}` : ""}` : "Escolher repo"}
            </span>
          </button>
        ) : (
          <>
            <button
              type="button"
              onClick={() => props.onOpenPanel("artefatos")}
              aria-label="Abrir artefatos"
              className="kc-glass-lite flex min-h-0 items-center gap-1.5 rounded-full px-3 py-2 text-[12px] text-[var(--dim)]"
            >
              <AppWindow size={13} className="text-[var(--accent)]" /> Artefatos
            </button>
            <button
              type="button"
              onClick={() => props.onOpenPanel("ambiente")}
              aria-label="Abrir o ambiente interno"
              className="kc-glass-lite flex min-h-0 items-center gap-1.5 rounded-full px-3 py-2 text-[12px] text-[var(--dim)]"
            >
              <Hammer size={13} className="text-[var(--accent)]" /> Ambiente
            </button>
          </>
        )}
        <button
          type="button"
          onClick={() => props.onOpenPanel("sistema")}
          aria-label="Trocar modo do agente"
          className="kc-glass-lite min-h-0 rounded-full px-3 py-2 text-[12px] text-[var(--dim)]"
        >
          {props.presetName}
        </button>
      </div>

      {isCode && !s.accountLogin && (
        <button
          type="button"
          onClick={() => props.onOpenPanel("conta")}
          aria-label="Entrar com o GitHub: vira sua conta Kaname Code"
          className="kc-glass-lite kc-rise kc-rise-2 mt-4 flex w-full items-center gap-3 rounded-[24px] p-3.5 text-left"
        >
          <ProviderIcon slug="github" size={38} />
          <span className="min-w-0 flex-1">
            <span className="block text-[13.5px] font-bold text-[var(--text)]">
              Entrar com o GitHub
            </span>
          </span>
          <span className="shrink-0 text-[var(--faint)]">›</span>
        </button>
      )}

      {props.showSetup && (
        <div className="kc-glass-lite kc-rise kc-rise-2 mt-3 rounded-[24px] p-4">
          <p className="text-[13.5px] font-bold text-[var(--text)]">
            Conecte um provedor
          </p>
          <p className="mt-1 text-[12.5px] leading-relaxed text-[var(--dim)]">
            OpenRouter, Groq, Hugging Face, OpenAI, Anthropic, Google AI
            Studio ou um personalizado. Cada provedor guarda a própria
            chave: trocar não apaga nenhuma.
          </p>
          <button
            type="button"
            onClick={() => props.onOpenPanel("provedores")}
            aria-label="Escolher provedor e conectar a chave"
            className="mt-2.5 w-full rounded-full bg-[var(--accent)] px-4 py-2.5 text-[13px] font-bold text-[var(--on-accent)]"
          >
            Escolher provedor
          </button>
          <p className="mt-3 text-[12.5px] leading-relaxed text-[var(--dim)]">
            Ou cole direto uma chave do OpenRouter, criada grátis em{" "}
            <a
              href="https://openrouter.ai/keys"
              target="_blank"
              rel="noreferrer"
              className="text-[var(--cyan)] underline decoration-dotted"
            >
              openrouter.ai/keys
            </a>
            .
          </p>
          <div className="mt-2.5 flex gap-2">
            <input
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder="sk-or-v1-…"
              aria-label="Chave de API do OpenRouter"
              autoCapitalize="off"
              autoCorrect="off"
              type="password"
              className="h-11 min-w-0 flex-1 rounded-full border border-[var(--border)] bg-[var(--bg)] px-4 text-[13px] text-[var(--text)] outline-none placeholder:text-[var(--faint)] focus:border-[var(--accent)]"
            />
            <button
              type="button"
              disabled={!draft.trim() || props.keyChecking}
              onClick={() => props.onConnectKey(draft.trim())}
              className="shrink-0 rounded-full bg-[var(--accent)] px-4 text-[13px] font-bold text-[var(--on-accent)] disabled:opacity-40"
            >
              {props.keyChecking ? "Verificando…" : "Conectar"}
            </button>
          </div>
          {props.keyError && <p className="mt-2 text-[12.5px] text-[var(--red)]">{props.keyError}</p>}
          <button
            type="button"
            onClick={props.onUseKanamePrimary}
            aria-label="Usar a Kaname como modelo principal, sem chave de provedor"
            className="mt-3 flex w-full items-center justify-center gap-2 rounded-full bg-[rgb(var(--accent-rgb)/0.14)] px-3 py-2.5 text-[13px] font-bold text-[var(--accent-soft)]"
          >
            <Marshmallow size={22} className="shrink-0" />
            Usar a Kaname como principal
          </button>
          <button
            type="button"
            onClick={props.onSkipSetup}
            className="mt-2 text-[12px] text-[var(--faint)] underline decoration-dotted"
          >
            Explorar primeiro
          </button>
        </div>
      )}

      <div className="kc-rise kc-rise-3 mt-5 space-y-1.5">
        {suggestions.map((text) => (
          <button
            key={text}
            type="button"
            onClick={() => props.onSuggestion(text)}
            aria-label={`Sugestão: ${text}`}
            className="kc-glass-lite block w-full rounded-[20px] px-4 py-3 text-left text-[13px] text-[var(--dim)]"
          >
            {text}
          </button>
        ))}
      </div>

    </div>
  );
}

/** Destaca @plugin, &skill e #connector instalados na mensagem do usuário. */
function highlightMentions(text: string, extensions: Extension[]): React.ReactNode {
  if (extensions.length === 0) return text;
  const installed = new Set(
    extensions.filter((e) => e.enabled).map((e) => `${SIGIL[e.kind]}${e.slug}`),
  );
  const parts = text.split(/([@&#][A-Za-z][A-Za-z0-9_-]*)/g);
  return parts.map((part, i) =>
    installed.has(part.toLowerCase()) ? (
      <span
        key={i}
        className="rounded bg-[rgb(var(--accent-rgb)/0.18)] px-1 font-bold text-[var(--accent-soft)]"
      >
        {part}
      </span>
    ) : (
      <span key={i}>{part}</span>
    ),
  );
}

/** Frases do app começam com letra maiúscula (notas do terminal). */
function capitalizeNote(text: string): string {
  return text
    .split("\n")
    .map((line) => {
      const match = line.match(/^(\s*(?:[⏺⎿✗>]\s*)?)([a-zà-ÿ])(\S*)/);
      if (!match) return line;
      const [, prefix = "", first = "", rest = ""] = match;
      // nome de ferramenta/arquivo/comando continua como está
      if (/[_/.]/.test(rest) || rest.startsWith("(")) return line;
      return `${prefix}${first.toUpperCase()}${line.slice(prefix.length + 1)}`;
    })
    .join("\n");
}

/**
 * Nota do terminal na tela: o marcador ⏺ das linhas de ferramenta,
 * skill e artefato vira o símbolo do Kaname desenhado (SVG na cor do
 * acento). Vale também para as notas antigas já salvas — a troca é só
 * na renderização, sem reescrever o histórico. As sublinhas com ⎿
 * continuam como estão.
 */
function renderNoteText(text: string): React.ReactNode {
  const capitalized = capitalizeNote(text);
  if (!capitalized.includes("⏺")) return capitalized;
  return capitalized.split("\n").map((line, li) => (
    <span key={li}>
      {li > 0 && "\n"}
      {line.split("⏺").map((part, pi) => (
        <span key={pi}>
          {pi > 0 && (
            <>
              <KanameSymbol size={13} />
              {part && !part.startsWith(" ") ? " " : null}
            </>
          )}
          {part}
        </span>
      ))}
    </span>
  ));
}

const MessageView = memo(function MessageView({
  msg,
  animate,
  onApplyCode,
  canApply,
  extensions,
  onOpenArtifact,
  onOpenArtifactId,
  onRetryTask,
  canRetry,
}: {
  msg: Msg;
  animate: boolean;
  onApplyCode: (block: CodeBlockInfo) => void;
  canApply: boolean;
  extensions: Extension[];
  onOpenArtifact: (block: CodeBlockInfo, kind: ArtifactKind) => void;
  onOpenArtifactId: (id: number) => void;
  onRetryTask?: (retryText: string) => void;
  canRetry?: boolean;
}) {
  const enter = animate ? "kc-msg-in " : "";
  if (msg.role === "user") {
    return (
      <div className={`${enter}kc-msg mt-4 flex gap-2`}>
        <span className="mt-0.5 shrink-0 font-bold text-[var(--accent)]">&gt;</span>
        <p className="kc-glass-lite kc-bubble-user min-w-0 flex-1 whitespace-pre-wrap break-words px-3.5 py-2.5 text-[13.5px] leading-relaxed">
          {highlightMentions(msg.content, extensions)}
        </p>
      </div>
    );
  }
  if (msg.role === "note") {
    const kind = msg.meta?.kind ?? "info";
    const color =
      kind === "error"
        ? "text-[var(--red)]"
        : kind === "warn"
          ? "text-[var(--amber)]"
          : kind === "success"
            ? "text-[var(--green)]"
            : kind === "tool"
              ? "text-[var(--dim)]"
              : "text-[var(--faint)]";
    return (
      <div className={`${enter}kc-msg mt-2 pl-6`}>
        <div className={`whitespace-pre-wrap break-words text-[12px] leading-relaxed ${color}`}>
          {msg.meta?.expandable && msg.content.includes("\n") ? (
            <details>
              <summary className="cursor-pointer font-bold">
                {renderNoteText(msg.content.split("\n")[0] ?? msg.content)}
              </summary>
              <span className="mt-1 block">
                {renderNoteText(msg.content.split("\n").slice(1).join("\n"))}
              </span>
            </details>
          ) : (
            renderNoteText(msg.content)
          )}
          {msg.meta?.link && (
            <>
              {" "}
              <a
                href={msg.meta.link}
                target="_blank"
                rel="noreferrer"
                className="text-[var(--cyan)] underline decoration-dotted"
              >
                Ver commit
              </a>
            </>
          )}
        </div>
        {msg.meta?.artifactId ? (
          <button
            type="button"
            onClick={() => onOpenArtifactId(msg.meta?.artifactId ?? 0)}
            aria-label={`Abrir artefato ${msg.meta.artifactTitle ?? ""} dentro do app`}
            className="mt-2 flex w-full max-w-md items-center gap-3 rounded-[20px] border border-[var(--accent-deep)] bg-[rgb(var(--accent-rgb)/0.08)] px-4 py-3 text-left active:bg-[rgb(var(--accent-rgb)/0.16)]"
          >
            <AppWindow size={22} className="shrink-0 text-[var(--accent)]" />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[13.5px] font-bold text-[var(--text)]">
                {msg.meta.artifactTitle ?? "Artefato"}
              </span>
              <span className="block text-[11.5px] text-[var(--dim)]">Artefato</span>
            </span>
            <span className="shrink-0 text-[var(--accent-soft)]">›</span>
          </button>
        ) : null}
      </div>
    );
  }
  return (
    <div className={`${enter}kc-msg mt-3 flex gap-2`}>
      <span className="mt-1 shrink-0">
        <KanameSymbol size={17} />
      </span>
      <div className="kc-bubble-assistant min-w-0 flex-1 px-3.5 py-2.5">
        <Markdown
          text={msg.content}
          onApplyCode={onApplyCode}
          canApply={canApply}
          onOpenArtifact={onOpenArtifact}
        />
        {msg.meta?.model && (
          <p className="mt-1 text-[10.5px] text-[var(--faint)]">
            {msg.meta.model.split(" → ").map((id) => displayModelId(id)).join(" → ")}
            {msg.meta.completionTokens != null &&
              ` · ${((msg.meta.promptTokens ?? 0) + msg.meta.completionTokens).toLocaleString("pt-BR")} tokens`}
            {msg.meta.costUsd != null && msg.meta.costUsd > 0 && ` · $${msg.meta.costUsd.toFixed(4)}`}
            {msg.meta.costUsd === 0 && " · Grátis"}
          </p>
        )}
        {msg.meta?.incomplete && onRetryTask && (
          <button
            type="button"
            disabled={!canRetry}
            onClick={() => onRetryTask(msg.meta?.retryText ?? "")}
            aria-label="Continuar a tarefa anterior sem reescrever o pedido"
            className="mt-2.5 flex items-center gap-1.5 rounded-full bg-[var(--accent)] px-4 py-2 text-[12.5px] font-bold text-[var(--on-accent)] disabled:opacity-40"
          >
            Continuar a tarefa
          </button>
        )}
      </div>
    </div>
  );
});

function ApplyModal(props: {
  block: CodeBlockInfo;
  repo: string;
  branch: string;
  branches: string[];
  hasToken: boolean;
  ghToken: string;
  onClose: () => void;
  onOpenKeys: () => void;
  onDone: (text: string, link: string) => void;
}) {
  const [path, setPath] = useState(props.block.path ?? "");
  const [branch, setBranch] = useState(props.branch);
  const [message, setMessage] = useState(
    `Kaname Code: ${props.block.path ? `atualiza ${props.block.path}` : "novo arquivo"}`,
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const lines = props.block.code.split("\n").length;

  const apply = async () => {
    if (!path.trim()) {
      setError("Informe o caminho do arquivo no repo (ex.: src/main.lua).");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const result = await commitFile(
        props.repo,
        path.trim().replace(/^\//, ""),
        props.block.code.endsWith("\n") ? props.block.code : `${props.block.code}\n`,
        message.trim() || "Kaname Code: atualização",
        branch,
        props.ghToken,
      );
      props.onDone(
        `⏺ Commit(${path.trim()} @ ${branch})\n⎿ ${result.created ? "arquivo criado" : "arquivo atualizado"} · ${result.commitSha.slice(0, 7)}`,
        result.commitUrl,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Não consegui commitar.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="kc-scrim fixed inset-0 z-50 flex items-end justify-center bg-black/55 sm:items-center" role="dialog" aria-label="Aplicar código no GitHub">
      <div className="kc-sheet kc-glass-strong w-full max-w-lg rounded-t-[30px] p-4 pb-safe sm:rounded-[30px]">
        <p className="text-[14px] font-bold">
          <KanameSymbol size={15} /> Aplicar no GitHub
        </p>
        <p className="mt-1 text-[12.5px] text-[var(--dim)]">
          {props.repo} · {lines} linhas de {props.block.lang || "código"} viram um commit de verdade.
        </p>
        {!props.hasToken ? (
          <div className="mt-3">
            <p className="rounded-xl border border-[rgba(255,212,121,0.4)] bg-[rgba(255,212,121,0.07)] p-3 text-[12.5px] leading-relaxed text-[var(--amber)]">
              Para commitar você precisa entrar no GitHub — pelo código no navegador, sem colar token. O acesso fica só neste aparelho.
            </p>
            <div className="mt-3 flex gap-2">
              <button
                type="button"
                onClick={props.onOpenKeys}
                className="flex-1 rounded-xl bg-[var(--accent)] px-3 py-2.5 text-[13px] font-bold text-[var(--on-accent)]"
              >
                Entrar no GitHub
              </button>
              <button
                type="button"
                onClick={props.onClose}
                className="rounded-xl border border-[var(--border)] px-4 py-2.5 text-[13px] text-[var(--dim)]"
              >
                Voltar
              </button>
            </div>
          </div>
        ) : (
          <div className="mt-3 space-y-2.5">
            <div>
              <label className="mb-1 block text-[11.5px] text-[var(--faint)]" htmlFor="apply-path">
                Caminho no repo
              </label>
              <input
                id="apply-path"
                value={path}
                onChange={(e) => setPath(e.target.value)}
                placeholder="src/arquivo.ts"
                autoCapitalize="off"
                autoCorrect="off"
                className="h-11 w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 text-[13px] text-[var(--text)] outline-none placeholder:text-[var(--faint)] focus:border-[var(--accent)]"
              />
            </div>
            <div className="flex gap-2">
              <div className="w-36 shrink-0">
                <label className="mb-1 block text-[11.5px] text-[var(--faint)]" htmlFor="apply-branch">
                  Branch
                </label>
                <select
                  id="apply-branch"
                  value={branch}
                  onChange={(e) => setBranch(e.target.value)}
                  className="h-11 w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] px-2 text-[13px] text-[var(--text)]"
                >
                  {(props.branches.length > 0 ? props.branches : [props.branch]).map((b) => (
                    <option key={b} value={b}>
                      {b}
                    </option>
                  ))}
                </select>
              </div>
              <div className="min-w-0 flex-1">
                <label className="mb-1 block text-[11.5px] text-[var(--faint)]" htmlFor="apply-message">
                  Mensagem do commit
                </label>
                <input
                  id="apply-message"
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  className="h-11 w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 text-[13px] text-[var(--text)] outline-none focus:border-[var(--accent)]"
                />
              </div>
            </div>
            {error && <p className="text-[12.5px] text-[var(--red)]">{error}</p>}
            <div className="flex gap-2 pt-1">
              <button
                type="button"
                onClick={() => void apply()}
                disabled={busy}
                className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-[var(--accent)] px-3 py-2.5 text-[13px] font-bold text-[var(--on-accent)] disabled:opacity-50"
              >
                {busy && <Loader2 size={15} className="animate-spin" />}
                {busy ? "Commitando…" : "Commitar"}
              </button>
              <button
                type="button"
                onClick={props.onClose}
                disabled={busy}
                className="rounded-xl border border-[var(--border)] px-4 py-2.5 text-[13px] text-[var(--dim)]"
              >
                Cancelar
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function ContextPanel(props: {
  content: string;
  onSave: (content: string) => void;
  onRegenerate: () => void;
}) {
  const [draft, setDraft] = useState(props.content);
  const [copied, setCopied] = useState(false);
  useEffect(() => setDraft(props.content), [props.content]);
  return (
    <div className="space-y-3 text-[13px] leading-relaxed text-[var(--dim)]">
      <p>Diário da tarefa. Se um modelo esgotar, o próximo continua daqui.</p>
      <textarea
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        rows={16}
        aria-label="Conteúdo do context.md"
        placeholder="# context.md&#10;&#10;Começa uma conversa que o diário se escreve sozinho…"
        className="w-full resize-y rounded-[20px] border border-[var(--border)] bg-[var(--code-bg)] px-3.5 py-3 text-[12px] leading-relaxed text-[var(--text)] outline-none placeholder:text-[var(--faint)] focus:border-[var(--accent)]"
      />
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => props.onSave(draft)}
          className="rounded-full bg-[var(--accent)] px-4 py-2 text-[12.5px] font-bold text-[var(--on-accent)]"
        >
          Salvar
        </button>
        <button
          type="button"
          onClick={props.onRegenerate}
          className="rounded-full border border-[var(--border)] px-4 py-2 text-[12.5px] text-[var(--dim)]"
        >
          Atualizar da conversa
        </button>
        <button
          type="button"
          onClick={() => {
            const blob = new Blob([draft], { type: "text/markdown;charset=utf-8" });
            const url = URL.createObjectURL(blob);
            downloadUrl(url, "context.md");
            setTimeout(() => URL.revokeObjectURL(url), 4000);
          }}
          aria-label="Baixar context.md"
          className="flex items-center gap-1.5 rounded-full border border-[var(--border)] px-4 py-2 text-[12.5px] text-[var(--dim)]"
        >
          <Download size={13} /> Baixar
        </button>
        <button
          type="button"
          onClick={() => {
            void navigator.clipboard?.writeText(draft).then(() => {
              setCopied(true);
              setTimeout(() => setCopied(false), 1600);
            }).catch(() => undefined);
          }}
          className="rounded-full border border-[var(--border)] px-4 py-2 text-[12.5px] text-[var(--dim)]"
        >
          {copied ? "Copiado" : "Copiar"}
        </button>
      </div>
    </div>
  );
}
