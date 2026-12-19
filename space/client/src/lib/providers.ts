// Provedores de modelos do Kaname Code.
//
// Cada provedor tem a SUA chave, guardada só neste aparelho
// (localStorage). Trocar o provedor atual nunca apaga a chave do
// anterior: voltar para ele encontra a chave do jeitinho que estava.
// A cadeia de fallback pode misturar modelos de provedores diferentes
// (ex.: Kaname principal, Groq reserva — ou o contrário, se o usuário escolher) e a
// troca é instantânea e nativa do app quando um modelo falha.
//
// Formatos de API:
// - OpenRouter, Groq, Hugging Face, OpenAI, Google AI Studio
//   (endpoint de compatibilidade) e provedor personalizado falam o
//   formato OpenAI (/models + /chat/completions, streaming SSE).
// - Anthropic fala a Messages API (/v1/models + /v1/messages), com o
//   header oficial de acesso direto do navegador.
// Todas as chamadas saem direto do navegador para o provedor; nenhuma
// chave passa pelo servidor deste app.

import {
  fetchModels as fetchOpenRouterModels,
  isMuseModelId,
  isNonChatModel,
  KANAME_MODEL_ID,
  modelScore,
  type ORModel,
  type ProviderRuntime,
} from "./openrouter";

export type ProviderKind = "openrouter" | "openai-compatible" | "anthropic";

export interface ProviderDef {
  id: string;
  label: string;
  /** Nome curto para chips/badges. */
  shortLabel: string;
  baseUrl: string;
  kind: ProviderKind;
  /** Slug da marca em providerIcons.ts. */
  iconSlug: string;
  keyPlaceholder: string;
  /** Página oficial para criar a chave (link externo). */
  keyUrl: string;
  description: string;
  /** Sem chave não lista modelos nem conversa. */
  requiresKey: boolean;
  /** Catálogo público: lista modelos mesmo sem chave. */
  publicCatalog: boolean;
}

export const PROVIDERS: ProviderDef[] = [
  {
    id: "openrouter",
    label: "OpenRouter",
    shortLabel: "OpenRouter",
    baseUrl: "https://openrouter.ai/api/v1",
    kind: "openrouter",
    iconSlug: "openrouter",
    keyPlaceholder: "sk-or-v1-…",
    keyUrl: "https://openrouter.ai/keys",
    description: "Centenas de modelos de vários laboratórios, com modelos grátis.",
    requiresKey: true,
    publicCatalog: true,
  },
  {
    id: "groq",
    label: "Groq",
    shortLabel: "Groq",
    baseUrl: "https://api.groq.com/openai/v1",
    kind: "openai-compatible",
    iconSlug: "groq",
    keyPlaceholder: "gsk_…",
    keyUrl: "https://console.groq.com/keys",
    description: "Inferência relâmpago em LPU: ótimo para bate-papo e código rápido.",
    requiresKey: true,
    publicCatalog: false,
  },
  {
    id: "huggingface",
    label: "Hugging Face",
    shortLabel: "Hugging Face",
    baseUrl: "https://router.huggingface.co/v1",
    kind: "openai-compatible",
    iconSlug: "huggingface",
    keyPlaceholder: "hf_…",
    keyUrl: "https://huggingface.co/settings/tokens",
    description: "Modelos abertos do Hub via Inference Providers, com preço e velocidade por modelo.",
    requiresKey: true,
    publicCatalog: true,
  },
  {
    id: "openai",
    label: "OpenAI",
    shortLabel: "OpenAI",
    baseUrl: "https://api.openai.com/v1",
    kind: "openai-compatible",
    iconSlug: "openai",
    keyPlaceholder: "sk-… ou sk-proj-…",
    keyUrl: "https://platform.openai.com/api-keys",
    description: "GPT e modelos de raciocínio direto da OpenAI.",
    requiresKey: true,
    publicCatalog: false,
  },
  {
    id: "anthropic",
    label: "Anthropic",
    shortLabel: "Anthropic",
    baseUrl: "https://api.anthropic.com/v1",
    kind: "anthropic",
    iconSlug: "claude",
    keyPlaceholder: "sk-ant-…",
    keyUrl: "https://console.anthropic.com/settings/keys",
    description: "Claude direto da Anthropic, com ferramentas e visão.",
    requiresKey: true,
    publicCatalog: false,
  },
  {
    id: "google",
    label: "Google AI Studio",
    shortLabel: "Google",
    baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai",
    kind: "openai-compatible",
    iconSlug: "gemini",
    keyPlaceholder: "Chave do Google AI Studio…",
    keyUrl: "https://aistudio.google.com/apikey",
    description: "Gemini com a chave do Google AI Studio, contexto gigante.",
    requiresKey: true,
    publicCatalog: false,
  },
];

export interface CustomProviderConfig {
  id: string;
  name: string;
  baseUrl: string;
}

export function providerDef(id: string): ProviderDef | null {
  return PROVIDERS.find((p) => p.id === id) ?? null;
}

export function isCustomProviderId(id: string): boolean {
  return id.startsWith("custom-");
}

/** Nome de exibição de qualquer provedor (fixo ou personalizado). */
export function providerDisplayName(
  id: string,
  customProviders: CustomProviderConfig[] = [],
): string {
  if (id === "kaname") return "Kaname";
  return (
    providerDef(id)?.label ??
    customProviders.find((p) => p.id === id)?.name ??
    "Personalizado"
  );
}

/**
 * Normaliza a Base URL de um provedor personalizado: aceita com ou sem
 * barra final e também se a pessoa colar o endpoint inteiro
 * (.../chat/completions ou .../models). Recusa URL com usuário/senha
 * embutidos e esquemas que não sejam http/https.
 */
export function normalizeBaseUrl(raw: string): string {
  const trimmed = raw.trim().replace(/\/+$/, "");
  if (!trimmed) throw new Error("Informe a Base URL do provedor.");
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    throw new Error("Base URL inválida. Exemplo: https://api.exemplo.com/v1");
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") {
    throw new Error("A Base URL precisa começar com https:// (ou http:// para servidor local).");
  }
  if (url.username || url.password) {
    throw new Error("Não coloque usuário/senha na Base URL; use o campo de API key.");
  }
  url.search = "";
  url.hash = "";
  let path = url.pathname.replace(/\/+$/, "");
  path = path.replace(/\/(chat\/completions|models)$/i, "");
  url.pathname = path || "/";
  return url.toString().replace(/\/+$/, "");
}

export function customProviderDef(config: CustomProviderConfig): ProviderDef {
  return {
    id: config.id,
    label: config.name || "Personalizado",
    shortLabel: config.name || "Personalizado",
    baseUrl: config.baseUrl,
    kind: "openai-compatible",
    iconSlug: "custom",
    keyPlaceholder: "API key do provedor (se ele pedir)…",
    keyUrl: "",
    description: "Provedor personalizado compatível com a API da OpenAI.",
    requiresKey: false,
    publicCatalog: true,
  };
}

export function allProviderDefs(
  customProviders: CustomProviderConfig[],
): ProviderDef[] {
  return [...PROVIDERS, ...customProviders.map(customProviderDef)];
}

// ---------- cofre de chaves (só neste aparelho) ----------

const VAULT_KEY = "kaname-code:provider-keys-v1";
const LEGACY_OR_KEY = "kaname-code:or-key";

function readVault(): Record<string, string> {
  try {
    const raw = localStorage.getItem(VAULT_KEY);
    const parsed = raw ? (JSON.parse(raw) as unknown) : null;
    const vault: Record<string, string> =
      parsed && typeof parsed === "object" && !Array.isArray(parsed)
        ? Object.fromEntries(
            Object.entries(parsed as Record<string, unknown>).filter(
              (entry): entry is [string, string] =>
                typeof entry[1] === "string" && entry[1].length > 0,
            ),
          )
        : {};
    // migração: a chave antiga do OpenRouter entra no cofre sem sumir
    const legacy = localStorage.getItem(LEGACY_OR_KEY) ?? "";
    if (legacy && !vault.openrouter) vault.openrouter = legacy;
    return vault;
  } catch {
    return {};
  }
}

function writeVault(vault: Record<string, string>): void {
  try {
    localStorage.setItem(VAULT_KEY, JSON.stringify(vault));
    // mantém a chave legada em sincronia para os plugins de mídia
    if (vault.openrouter) localStorage.setItem(LEGACY_OR_KEY, vault.openrouter);
    else localStorage.removeItem(LEGACY_OR_KEY);
  } catch {
    /* armazenamento indisponível */
  }
}

/** Todas as chaves guardadas, uma por provedor. */
export function loadProviderKeys(): Record<string, string> {
  return readVault();
}

/**
 * Guarda (ou remove, com "") a chave de UM provedor. As chaves dos
 * outros provedores não são tocadas — trocar de provedor nunca apaga
 * a chave antiga.
 */
export function saveProviderKey(providerId: string, key: string): Record<string, string> {
  const vault = readVault();
  const clean = key.trim();
  if (clean) vault[providerId] = clean;
  else delete vault[providerId];
  writeVault(vault);
  return vault;
}

export function maskKey(key: string): string {
  if (!key) return "";
  if (key.length <= 10) return `${key.slice(0, 3)}…`;
  return `${key.slice(0, 7)}…${key.slice(-4)}`;
}

// ---------- runtime de um provedor (para o motor de streaming) ----------

export function providerRuntime(
  providerId: string,
  customProviders: CustomProviderConfig[],
  keys: Record<string, string>,
): ProviderRuntime | null {
  const def =
    providerDef(providerId) ??
    (() => {
      const custom = customProviders.find((p) => p.id === providerId);
      return custom ? customProviderDef(custom) : null;
    })();
  if (!def) return null;
  return {
    id: def.id,
    label: def.label,
    baseUrl: def.baseUrl,
    kind: def.kind,
    apiKey: keys[def.id] ?? "",
    requiresKey: def.requiresKey,
  };
}

// ---------- catálogo de modelos por provedor ----------

const CATALOG_TTL_MS = 6 * 60 * 60 * 1000;

function catalogCacheKey(def: ProviderDef): string {
  let hash = 0;
  for (const ch of def.baseUrl) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  return `kaname-code:provider-models-v1:${def.id}:${hash.toString(36)}`;
}

function readCatalogCache(def: ProviderDef): ORModel[] | null {
  try {
    const raw = localStorage.getItem(catalogCacheKey(def));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { at: number; models: ORModel[] };
    if (Date.now() - parsed.at > CATALOG_TTL_MS || parsed.models.length === 0) {
      return null;
    }
    return parsed.models;
  } catch {
    return null;
  }
}

function writeCatalogCache(def: ProviderDef, models: ORModel[]): void {
  try {
    const slim = models.map((m) => ({
      ...m,
      // thumbnail em data URL gigante não entra no cache
      thumbnailUrl:
        m.thumbnailUrl && m.thumbnailUrl.length > 30_000 ? null : m.thumbnailUrl,
    }));
    localStorage.setItem(
      catalogCacheKey(def),
      JSON.stringify({ at: Date.now(), models: slim }),
    );
  } catch {
    /* sem espaço: segue sem cache */
  }
}

type RawRecord = Record<string, unknown>;

function asRecord(value: unknown): RawRecord {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as RawRecord)
    : {};
}

function asString(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function asNumber(value: unknown): number | null {
  const n = typeof value === "string" ? Number(value) : value;
  return typeof n === "number" && Number.isFinite(n) ? n : null;
}

function asStringArray(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((v): v is string => typeof v === "string")
    : [];
}

/**
 * Thumbnail do modelo, quando o provedor informa uma no catálogo
 * (campo thumbnail/image/icon/logo/avatar, direto ou aninhado).
 * Endereço relativo resolve contra a Base URL do provedor.
 */
function extractThumbnail(raw: RawRecord, baseUrl: string): string | null {
  const candidates: unknown[] = [
    raw.thumbnail,
    raw.thumbnail_url,
    raw.thumbnailUrl,
    raw.image,
    raw.image_url,
    raw.imageUrl,
    raw.icon,
    raw.icon_url,
    raw.iconUrl,
    raw.logo,
    raw.logo_url,
    raw.logoUrl,
    raw.avatar,
    raw.avatar_url,
    raw.avatarUrl,
    asRecord(raw.architecture).thumbnail,
    asRecord(raw.architecture).image,
    asRecord(raw.metadata).thumbnail,
    asRecord(raw.metadata).image,
    asRecord(raw.metadata).icon,
    asRecord(raw.metadata).logo,
  ];
  for (const candidate of candidates) {
    const value =
      typeof candidate === "string"
        ? candidate
        : asString(asRecord(candidate).url);
    if (!value) continue;
    if (/^data:image\//i.test(value)) return value;
    try {
      const resolved = new URL(value, `${baseUrl.replace(/\/+$/, "")}/`);
      if (resolved.protocol === "https:" || resolved.protocol === "http:") {
        return resolved.toString();
      }
    } catch {
      /* endereço inválido: ignora */
    }
  }
  return null;
}

function pricePerToken(value: unknown): number | null {
  const n = asNumber(value);
  if (n === null || n < 0) return null;
  // provedores informam por token (OpenRouter) ou por 1M (HF e afins)
  return n > 0.01 ? n / 1_000_000 : n;
}

const NON_CHAT_RE =
  /(embed|rerank|whisper|transcri|text-to-speech|\btts\b|dall-e|imagen|veo|moderation|guard|prompt-guard|realtime|audio-preview|image-generation|stable-diffusion|flux)/i;

function isChatModelId(providerId: string, remoteId: string): boolean {
  const id = remoteId.toLowerCase();
  if (NON_CHAT_RE.test(id)) return false;
  if (providerId === "openai") {
    return /^(gpt-|o[1345](-|$)|chatgpt-|codex)/.test(id) && !id.includes("audio");
  }
  if (providerId === "google") {
    return /^(gemini|gemma)/.test(id) && !/(embedding|tts|live|audio)/.test(id);
  }
  return true;
}

function defaultContext(providerId: string, remoteId: string): number {
  const id = remoteId.toLowerCase();
  if (providerId === "google") return 1_000_000;
  if (providerId === "anthropic") return 200_000;
  if (providerId === "openai") return id.includes("gpt-5") || id.startsWith("o") ? 400_000 : 128_000;
  if (providerId === "groq") return 131_072;
  return 128_000;
}

function defaultVision(providerId: string, remoteId: string): boolean {
  const id = remoteId.toLowerCase();
  if (providerId === "anthropic" || providerId === "google") return true;
  if (providerId === "openai") return /gpt-(4o|4\.1|5)|o[1345]/.test(id);
  return /(vision|vl|scout|maverick|multimodal)/.test(id);
}

function defaultSupportedParameters(providerId: string): string[] {
  const base = ["temperature", "max_tokens", "tools", "tool_choice"];
  if (providerId === "openai") return [...base, "max_completion_tokens", "reasoning_effort"];
  if (providerId === "groq") return [...base, "max_completion_tokens", "reasoning_effort"];
  if (providerId === "google") return [...base, "reasoning_effort"];
  if (providerId === "anthropic") return ["temperature", "max_tokens", "tools", "thinking"];
  return base;
}

function normalizeGenericModel(
  def: ProviderDef,
  raw: RawRecord,
): ORModel | null {
  let remoteId = asString(raw.id) || asString(raw.name);
  if (!remoteId) return null;
  if (def.id === "google") remoteId = remoteId.replace(/^models\//, "");
  if (!isChatModelId(def.id, remoteId)) return null;

  const architecture = asRecord(raw.architecture);
  const inputModalities =
    asStringArray(architecture.input_modalities).length > 0
      ? asStringArray(architecture.input_modalities)
      : asStringArray(raw.input_modalities).length > 0
        ? asStringArray(raw.input_modalities)
        : ["text", ...(defaultVision(def.id, remoteId) ? ["image"] : [])];
  const outputModalities =
    asStringArray(architecture.output_modalities).length > 0
      ? asStringArray(architecture.output_modalities)
      : asStringArray(raw.output_modalities).length > 0
        ? asStringArray(raw.output_modalities)
        : ["text"];
  if (!outputModalities.includes("text")) return null;

  // Hugging Face: vários provedores servem o mesmo modelo; agrega o
  // melhor contexto, o menor preço e se algum é grátis/tem ferramentas.
  const hfProviders = Array.isArray(raw.providers)
    ? raw.providers.map(asRecord).filter((p) => asString(p.status) !== "error")
    : [];
  const liveProviders = hfProviders.filter((p) => asString(p.status) === "live");
  const serving = liveProviders.length > 0 ? liveProviders : hfProviders;

  let contextLength =
    asNumber(raw.context_length) ??
    asNumber(raw.context_window) ??
    asNumber(raw.max_input_tokens) ??
    asNumber(raw.max_context_length) ??
    asNumber(asRecord(raw.top_provider).context_length);
  let maxCompletionTokens =
    asNumber(raw.max_completion_tokens) ??
    asNumber(raw.max_output_tokens) ??
    asNumber(raw.max_tokens) ??
    asNumber(asRecord(raw.top_provider).max_completion_tokens);
  let promptPrice = pricePerToken(
    asRecord(raw.pricing).prompt ?? asRecord(raw.pricing).input,
  );
  let completionPrice = pricePerToken(
    asRecord(raw.pricing).completion ?? asRecord(raw.pricing).output,
  );
  let free = raw.is_free === true || raw.free === true;
  let supportsTools: boolean | null = null;
  let supportedParameters = asStringArray(raw.supported_parameters);
  let speedScore = def.id === "groq" ? 30 : def.id === "google" ? 14 : 10;

  if (serving.length > 0) {
    const contexts = serving
      .map((p) => asNumber(p.context_length))
      .filter((n): n is number => n !== null);
    if (contexts.length > 0) contextLength = Math.max(...contexts);
    const outputs = serving
      .map((p) => asNumber(p.max_completion_tokens))
      .filter((n): n is number => n !== null);
    if (outputs.length > 0) maxCompletionTokens = Math.max(...outputs);
    const inputs = serving
      .map((p) => pricePerToken(asRecord(p.pricing).input))
      .filter((n): n is number => n !== null);
    const outs = serving
      .map((p) => pricePerToken(asRecord(p.pricing).output))
      .filter((n): n is number => n !== null);
    if (inputs.length > 0) promptPrice = Math.min(...inputs);
    if (outs.length > 0) completionPrice = Math.min(...outs);
    free = free || serving.some((p) => p.is_free === true);
    supportsTools = serving.some((p) => p.supports_tools === true);
    const union = new Set(supportedParameters);
    for (const p of serving) {
      for (const param of asStringArray(p.supported_parameters)) union.add(param);
    }
    supportedParameters = [...union];
    const latencies = serving
      .map((p) => asNumber(p.first_token_latency_ms))
      .filter((n): n is number => n !== null);
    const throughputs = serving
      .map((p) => asNumber(p.throughput))
      .filter((n): n is number => n !== null);
    if (latencies.length > 0) {
      speedScore += Math.max(0, 24 - Math.min(...latencies) / 90);
    }
    if (throughputs.length > 0) {
      speedScore += Math.min(18, Math.max(...throughputs) / 14);
    }
  }

  // Anthropic informa capacidades por modelo
  const capabilities = asRecord(raw.capabilities);
  const capabilitySupported = (name: string): boolean | null => {
    const value = capabilities[name];
    if (typeof value === "boolean") return value;
    const supported = asRecord(value).supported;
    return typeof supported === "boolean" ? supported : null;
  };
  if (def.id === "anthropic") {
    if (capabilitySupported("image_input") === true && !inputModalities.includes("image")) {
      inputModalities.push("image");
    }
    supportsTools = true;
  }

  if (supportedParameters.length === 0) {
    supportedParameters = defaultSupportedParameters(def.id);
  }
  if (supportsTools === true && !supportedParameters.includes("tools")) {
    supportedParameters = [...supportedParameters, "tools"];
  }
  if (supportsTools === false) {
    supportedParameters = supportedParameters.filter((p) => p !== "tools");
  }

  const reasoning = asRecord(raw.reasoning);
  const reasoningEfforts =
    asStringArray(reasoning.supported_efforts).length > 0
      ? asStringArray(reasoning.supported_efforts)
      : null;

  const priceKnown = promptPrice !== null || completionPrice !== null || free;
  if (free) {
    promptPrice = 0;
    completionPrice = 0;
  }

  const ownedBy =
    asString(raw.owned_by) ||
    asString(raw.owner) ||
    (remoteId.includes("/") ? (remoteId.split("/")[0] ?? "") : "");
  const displayName =
    asString(raw.display_name) ||
    (asString(raw.name) && asString(raw.name) !== remoteId ? asString(raw.name) : "") ||
    remoteId;

  return {
    id: `${def.id}::${remoteId}`,
    remoteId,
    providerId: def.id,
    providerLabel: def.label,
    ownedBy: ownedBy || undefined,
    thumbnailUrl: extractThumbnail(raw, def.baseUrl),
    name: displayName,
    description: asString(raw.description),
    contextLength: contextLength ?? defaultContext(def.id, remoteId),
    maxCompletionTokens,
    promptPrice: promptPrice ?? 0,
    completionPrice: completionPrice ?? 0,
    priceKnown,
    inputModalities,
    outputModalities,
    supportedParameters,
    reasoningEfforts,
    free,
    speedScore,
    inCatalog: true,
  };
}

function providerHeaders(def: ProviderDef, apiKey: string): Record<string, string> {
  if (def.kind === "anthropic") {
    return {
      "x-api-key": apiKey,
      "anthropic-version": "2023-06-01",
      "anthropic-dangerous-direct-browser-access": "true",
    };
  }
  const headers: Record<string, string> = {};
  if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
  if (def.id === "openrouter") {
    headers["HTTP-Referer"] = "https://kaname-code.local";
    headers["X-Title"] = "Kaname Code";
  }
  return headers;
}

async function fetchCatalogFrom(
  def: ProviderDef,
  apiKey: string,
  baseUrl: string,
): Promise<ORModel[]> {
  let res: Response;
  try {
    res = await fetch(`${baseUrl.replace(/\/+$/, "")}/models`, {
      headers: providerHeaders(def, apiKey),
    });
  } catch {
    throw new Error(
      `Não consegui falar com o ${def.label} (rede ou CORS). Confere a conexão${isCustomProviderId(def.id) ? " e se a Base URL libera acesso do navegador" : ""} e tenta de novo.`,
    );
  }
  if (!res.ok) {
    let detail = "";
    try {
      const json = (await res.json()) as RawRecord;
      detail =
        asString(asRecord(json.error).message) ||
        asString(json.message) ||
        asString(json.detail);
    } catch {
      detail = await res.text().catch(() => "");
    }
    const hint =
      res.status === 401 || res.status === 403
        ? " Confere se a chave está certa e completa."
        : res.status === 404
          ? " O endereço não respondeu em /models — confere a Base URL."
          : "";
    throw new Error(
      `${def.label} respondeu ${res.status} ao listar modelos${detail ? `: ${detail.slice(0, 160)}` : ""}.${hint}`,
    );
  }
  const json = (await res.json()) as unknown;
  const root = asRecord(json);
  const rows = Array.isArray(json)
    ? json
    : Array.isArray(root.data)
      ? root.data
      : Array.isArray(root.models)
        ? root.models
        : [];
  const models = rows
    .map((row) => normalizeGenericModel(def, asRecord(row)))
    .filter((m): m is ORModel => m !== null);
  // ids repetidos (ex.: mesmo modelo em duas rotas) entram uma vez só
  const seen = new Set<string>();
  return models
    .filter((m) => {
      if (seen.has(m.id)) return false;
      seen.add(m.id);
      return true;
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * Catálogo de um provedor. Personalizado sem /v1 na Base URL tenta
 * também Base URL + /v1, que é como a maioria dos servidores
 * compatíveis se organiza.
 */
export async function fetchProviderModels(
  def: ProviderDef,
  apiKey: string,
  force = false,
): Promise<ORModel[]> {
  if (def.id === "openrouter") {
    const models = await fetchOpenRouterModels(force);
    return models.map((m) => ({
      ...m,
      id: m.id.startsWith("openrouter::") ? m.id : `openrouter::${m.id}`,
      remoteId: m.remoteId ?? m.id.replace(/^openrouter::/, ""),
      providerId: "openrouter",
      providerLabel: "OpenRouter",
      ownedBy:
        m.ownedBy ??
        (m.id.replace(/^openrouter::/, "").replace(/^~/, "").split("/")[0] ?? ""),
      priceKnown: m.priceKnown ?? true,
      speedScore: m.speedScore ?? 10,
    }));
  }
  if (!force) {
    const cached = readCatalogCache(def);
    if (cached) return cached;
  }
  let models: ORModel[];
  try {
    models = await fetchCatalogFrom(def, apiKey, def.baseUrl);
  } catch (err) {
    const canTryV1 =
      isCustomProviderId(def.id) && !/\/v\d+(\.\d+)?$/i.test(def.baseUrl);
    if (!canTryV1) throw err;
    models = await fetchCatalogFrom(def, apiKey, `${def.baseUrl}/v1`);
  }
  if (models.length === 0) {
    throw new Error(
      `${def.label} respondeu, mas nenhum modelo de conversa apareceu no catálogo.`,
    );
  }
  writeCatalogCache(def, models);
  return models;
}

/** Melhor modelo para começar num provedor (rápido, capaz, com ferramentas). */
export function recommendedModel(models: ORModel[]): ORModel | null {
  const chat = models.filter(
    (m) =>
      m.outputModalities.includes("text") &&
      !isMuseModelId(m.id) &&
      !isNonChatModel(m),
  );
  if (chat.length === 0) return null;
  return (
    [...chat].sort((a, b) => {
      const score = (m: ORModel) =>
        modelScore(m) +
        (m.speedScore ?? 0) +
        (m.free ? 14 : 0) +
        (m.supportedParameters.includes("tools") ? 8 : 0);
      return score(b) - score(a);
    })[0] ?? null
  );
}

export { KANAME_MODEL_ID };
