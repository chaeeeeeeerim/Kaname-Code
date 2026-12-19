// Motor de modelos do Kaname Code — roda 100% no navegador.
// OpenRouter, Groq, Hugging Face, OpenAI, Anthropic, Google AI Studio
// e provedores personalizados são chamados direto do aparelho com a
// chave de cada provedor; nenhuma chave passa pelo servidor do app.
// A cadeia de fallback mistura provedores e a troca é instantânea e
// nativa: se um modelo falha, o próximo assume na hora.

const BASE = "https://openrouter.ai/api/v1";

export interface ORModel {
  /** Referência única na cadeia: "provedor::id-do-modelo" (ou a Kaname extra). */
  id: string;
  /** Id enviado à API do provedor. */
  remoteId?: string;
  /** Provedor de API que serve o modelo (openrouter, groq, custom-…). */
  providerId?: string;
  providerLabel?: string;
  /** Família/laboratório do modelo (anthropic, meta, deepseek-ai…). */
  ownedBy?: string;
  /** Thumbnail informada pelo provedor no catálogo, quando existe. */
  thumbnailUrl?: string | null;
  name: string;
  description: string;
  contextLength: number;
  maxCompletionTokens: number | null;
  promptPrice: number; // USD por token
  completionPrice: number; // USD por token
  inputModalities: string[];
  outputModalities: string[];
  supportedParameters: string[];
  reasoningEfforts: string[] | null;
  free: boolean;
  /** false quando o provedor não informa preço (não é "grátis"). */
  priceKnown?: boolean;
  /** Pontos de velocidade (Groq/LPU, latência do Hugging Face…). */
  speedScore?: number;
  /**
   * true quando o modelo veio do catálogo atual do provedor;
   * false quando é só uma referência salva que não apareceu no
   * catálogo carregado (saiu do catálogo ou o catálogo não veio).
   * O pré-voo só declara "fora do catálogo" com o catálogo carregado.
   */
  inCatalog?: boolean;
}

/** Como falar com um provedor: endereço, formato e a chave dele. */
export interface ProviderRuntime {
  id: string;
  label: string;
  baseUrl: string;
  kind: "openrouter" | "openai-compatible" | "anthropic";
  apiKey: string;
  requiresKey: boolean;
}

/** Referência de cadeia a partir do provedor + id remoto do modelo. */
export function modelRef(providerId: string, remoteId: string): string {
  return `${providerId}::${remoteId}`;
}

/**
 * Quebra uma referência da cadeia. Referências antigas (sem provedor,
 * de quando só existia OpenRouter) viram OpenRouter automaticamente.
 */
export function parseModelRef(ref: string): { providerId: string; remoteId: string } {
  if (ref === KANAME_MODEL_ID) return { providerId: "kaname", remoteId: ref };
  if (ref === MAGICALLY_MODEL_ID) return { providerId: "magically", remoteId: ref };
  const sep = ref.indexOf("::");
  if (sep > 0) {
    return { providerId: ref.slice(0, sep), remoteId: ref.slice(sep + 2) };
  }
  return { providerId: "openrouter", remoteId: ref };
}

/** Referência canônica (legado ganha o provedor openrouter::). */
export function canonicalModelRef(ref: string): string {
  if (ref === KANAME_MODEL_ID || ref === MAGICALLY_MODEL_ID) return ref;
  const { providerId, remoteId } = parseModelRef(ref);
  return modelRef(providerId, remoteId);
}

/**
 * Modelo EXTRA: a própria Kaname respondendo dentro do app, sem
 * passar pelo OpenRouter (sem chave e sem gastar créditos dele).
 * Não entra no catálogo nem na cadeia automática — só aparece na
 * seção "extras" da galeria e só entra na cadeia se o usuário
 * escolher: como modelo principal ou como reserva do fallback,
 * o que ele tocar. Nunca entra sozinha, e nunca vira reserva sem
 * ele escolher a reserva.
 */
export const KANAME_MODEL_ID = "kaname/kaname";

export const KANAME_MODEL: ORModel = {
  id: KANAME_MODEL_ID,
  remoteId: KANAME_MODEL_ID,
  providerId: "kaname",
  providerLabel: "Kaname",
  ownedBy: "kaname",
  name: "Kaname",
  description:
    "Eu mesma, a Kaname, como modelo extra: respondo direto aqui no app, sem chave de provedor e sem gastar créditos. Uso as mesmas ferramentas dos outros modelos (GitHub, plugins, skills e connectors) e enxergo imagens anexadas.",
  contextLength: 128_000,
  maxCompletionTokens: null,
  promptPrice: 0,
  completionPrice: 0,
  inputModalities: ["text", "image"],
  outputModalities: ["text"],
  supportedParameters: ["tools"],
  reasoningEfforts: null,
  free: true,
  inCatalog: true,
};

export function isKanameModelId(id: string): boolean {
  return id === KANAME_MODEL_ID;
}

/**
 * Modelo PRÓPRIO do usuário: Kaname Magically Mini 1. Roda LOCAL no
 * aparelho (GGUF quantizado de ~491 MB, llama.cpp via WebAssembly),
 * sem chave e sem internet depois do download. Igual à Kaname
 * extra, ele pode ser o principal — é o modelo da casa. Ninguém
 * responde no lugar dele: se não estiver baixado, o fallback avisa
 * e passa para o próximo, sem fingir que foi ele.
 */
export const MAGICALLY_MODEL_ID = "magically/kaname-magically-mini-1";

export const MAGICALLY_MODEL: ORModel = {
  id: MAGICALLY_MODEL_ID,
  remoteId: MAGICALLY_MODEL_ID,
  providerId: "magically",
  providerLabel: "Local (no aparelho)",
  ownedBy: "kaname",
  name: "Kaname Magically Mini 1",
  description:
    "Modelo próprio do Kaname Code, leve (~491 MB) e rodando 100% local no seu aparelho: sem chave, sem créditos e sem internet depois de baixar. Adaptado com o ambiente de treino dele (código, diálogo e coragem). Baixa e treina no painel Magically.",
  contextLength: 4_096,
  maxCompletionTokens: 1_024,
  promptPrice: 0,
  completionPrice: 0,
  inputModalities: ["text"],
  outputModalities: ["text"],
  supportedParameters: [],
  reasoningEfforts: null,
  free: true,
  inCatalog: true,
};

export function isMagicallyModelId(id: string): boolean {
  return id === MAGICALLY_MODEL_ID;
}

/**
 * Normaliza a cadeia salva/escolhida: tira ids repetidos (mantendo a
 * primeira ocorrência) e referências antigas ganham o provedor.
 * A posição da Kaname é a que o usuário escolheu — principal em
 * primeiro ou reserva depois — e nunca é mexida aqui: ela não entra
 * sozinha na cadeia nem vira reserva sem ele escolher.
 */
export function normalizeChain(chain: string[]): string[] {
  return [
    ...new Set(
      chain
        .map((id) => id.trim())
        .filter((id) => id.length > 0)
        .map(canonicalModelRef),
    ),
  ];
}

/**
 * Põe `primaryId` na frente da cadeia. Regra da Kaname: ela só fica
 * de reserva se o usuário escolher a reserva — então, se ela era a
 * principal e outro modelo assume, ela SAI da cadeia em vez de cair
 * para reserva sozinha. Se ela já era reserva (escolha dele), fica.
 */
export function chainWithNewPrimary(chain: string[], primaryId: string): string[] {
  const kanameWasPrimary = chain[0] === KANAME_MODEL_ID;
  const rest = chain.filter(
    (id) =>
      id !== primaryId &&
      !(kanameWasPrimary && primaryId !== KANAME_MODEL_ID && id === KANAME_MODEL_ID),
  );
  return normalizeChain([primaryId, ...rest]);
}

const PROVIDER_LABELS: Record<string, string> = {
  anthropic: "Anthropic",
  openai: "OpenAI",
  google: "Google",
  meta: "Meta",
  "meta-llama": "Meta",
  deepseek: "DeepSeek",
  qwen: "Qwen",
  mistralai: "Mistral AI",
  "x-ai": "xAI",
  "z-ai": "Z.AI",
  moonshotai: "Moonshot AI",
  minimax: "MiniMax",
  nvidia: "NVIDIA",
  cohere: "Cohere",
  perplexity: "Perplexity",
  microsoft: "Microsoft",
  amazon: "Amazon",
  tencent: "Tencent",
  baidu: "Baidu",
  bytedance: "ByteDance",
  stepfun: "StepFun",
  xiaomi: "Xiaomi",
  ibm: "IBM",
  liquid: "Liquid AI",
  reka: "Reka",
  upstage: "Upstage",
  sakana: "Sakana AI",
  morph: "Morph",
  openrouter: "OpenRouter",
  "deepseek-ai": "DeepSeek",
  "huggingface": "Hugging Face",
  "groq": "Groq",
  "custom": "Personalizado",
  "kaname": "Kaname",
};

const MODEL_ACRONYMS: Record<string, string> = {
  ai: "AI",
  api: "API",
  gpt: "GPT",
  glm: "GLM",
  vl: "VL",
  xl: "XL",
  oss: "OSS",
  moe: "MoE",
  it: "IT",
  r1: "R1",
  deepseek: "DeepSeek",
  openai: "OpenAI",
  chatgpt: "ChatGPT",
  o1: "o1",
  o3: "o3",
  o4: "o4",
};

function titleWord(word: string): string {
  const lower = word.toLowerCase();
  if (MODEL_ACRONYMS[lower]) return MODEL_ACRONYMS[lower];
  if (/^\d+[a-z]$/i.test(word)) return word.toUpperCase();
  return word ? word[0]?.toUpperCase() + word.slice(1) : word;
}

function providerLabelFromId(id: string): string {
  const slug = (id.split("/")[0] ?? "").replace(/^~/, "").toLowerCase();
  return (
    PROVIDER_LABELS[slug] ??
    slug
      .split("-")
      .filter(Boolean)
      .map(titleWord)
      .join(" ")
  );
}

function prettyNameFromId(id: string): string {
  const clean = id.replace(/^~/, "").replace(/:(free|beta|nitro|floor)$/i, "");
  const parts = clean.split("/").filter(Boolean);
  const provider = providerLabelFromId(clean);
  const rest = parts.length > 1 ? parts.slice(1).join(" ") : (parts[0] ?? clean);
  const tokens = rest.split(/[-_\s]+/).filter(Boolean);
  const words: string[] = [];
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i] ?? "";
    const next = tokens[i + 1] ?? "";
    // Versões em id usam hífen: claude-opus-4-5 vira Claude Opus 4.5.
    if (/^\d+$/.test(token) && /^\d+$/.test(next)) {
      words.push(`${token}.${next}`);
      i++;
    } else if (/^\d+\.\d+$/.test(token) || /^\d+$/.test(token)) {
      words.push(token);
    } else {
      words.push(titleWord(token));
    }
  }
  const model = words.join(" ").trim();
  if (!provider || model.toLowerCase().startsWith(provider.toLowerCase())) return model;
  return `${provider} ${model}`.trim();
}

/**
 * Nome bonito do modelo para a interface: "Anthropic Claude Opus 5.5",
 * nunca o id cru "anthropic/claude-opus-5-5". Usa o nome do catálogo
 * quando existe (tirando os dois-pontos do provedor e o "(free)") e
 * monta a partir do id quando só o id está guardado (rodapé, notas).
 */
export function prettyModelName(model: ORModel | string, rawName?: string): string {
  const id = typeof model === "string" ? model : model.id;
  if (isKanameModelId(id)) return "Kaname";
  if (isMagicallyModelId(id)) return "Kaname Magically Mini 1";
  const remoteId =
    typeof model === "string"
      ? parseModelRef(model).remoteId
      : (model.remoteId ?? parseModelRef(model.id).remoteId);
  const name = (typeof model === "string" ? rawName : model.name)?.trim();
  if (name && name !== id && name !== remoteId) {
    let pretty = name
      .replace(/\s*\((free|grátis|gratis)\)\s*$/i, "")
      .replace(/:(free|beta|nitro|floor)$/i, "")
      .replace(/\s+/g, " ")
      .trim();
    const colon = pretty.indexOf(": ");
    if (colon > 0) {
      // "Anthropic: Claude Opus 5.5" vira "Anthropic Claude Opus 5.5".
      pretty = `${pretty.slice(0, colon)} ${pretty.slice(colon + 2)}`.trim();
    } else {
      const provider =
        typeof model !== "string" && model.ownedBy
          ? providerLabelFromId(`${model.ownedBy}/modelo`)
          : providerLabelFromId(remoteId);
      if (
        provider &&
        !pretty.toLowerCase().startsWith(provider.toLowerCase()) &&
        !pretty.toLowerCase().startsWith(provider.split(" ")[0]?.toLowerCase() ?? "")
      ) {
        pretty = `${provider} ${pretty}`;
      }
    }
    return pretty;
  }
  if (typeof model !== "string" && model.ownedBy && !remoteId.includes("/")) {
    return prettyNameFromId(`${model.ownedBy}/${remoteId}`);
  }
  return prettyNameFromId(remoteId);
}

/** Nome bonito a partir só do id (notas, rodapé, cadeia). */
export function displayModelId(id: string, rawName?: string): string {
  return prettyModelName(id, rawName);
}

interface RawModel {
  id: string;
  name?: string;
  description?: string;
  context_length?: number;
  architecture?: { input_modalities?: string[]; output_modalities?: string[] };
  pricing?: { prompt?: string; completion?: string };
  top_provider?: { max_completion_tokens?: number | null; context_length?: number | null };
  supported_parameters?: string[];
  reasoning?: { supported_efforts?: string[] } | null;
}

function toModel(raw: RawModel): ORModel {
  const promptPrice = Number(raw.pricing?.prompt ?? "0") || 0;
  const completionPrice = Number(raw.pricing?.completion ?? "0") || 0;
  return {
    id: `openrouter::${raw.id}`,
    remoteId: raw.id,
    providerId: "openrouter",
    providerLabel: "OpenRouter",
    ownedBy: raw.id.replace(/^~/, "").split("/")[0] ?? "",
    name: raw.name ?? raw.id,
    description: raw.description ?? "",
    contextLength: raw.top_provider?.context_length ?? raw.context_length ?? 0,
    maxCompletionTokens: raw.top_provider?.max_completion_tokens ?? null,
    promptPrice,
    completionPrice,
    inputModalities: raw.architecture?.input_modalities ?? ["text"],
    outputModalities: raw.architecture?.output_modalities ?? ["text"],
    supportedParameters: raw.supported_parameters ?? [],
    reasoningEfforts: raw.reasoning?.supported_efforts ?? null,
    free: raw.id.endsWith(":free") || (promptPrice === 0 && completionPrice === 0),
    priceKnown: true,
    speedScore: 10,
    inCatalog: true,
  };
}

const CATALOG_CACHE_KEY = "kaname-code:models-cache-v3";
const CATALOG_TTL_MS = 6 * 60 * 60 * 1000;

export async function fetchModels(force = false): Promise<ORModel[]> {
  if (!force) {
    try {
      const raw = localStorage.getItem(CATALOG_CACHE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as { at: number; models: ORModel[] };
        if (Date.now() - parsed.at < CATALOG_TTL_MS && parsed.models.length > 0) {
          // cache de versão antiga pode não ter campos novos: completa
          return parsed.models.map((m) => ({
            ...m,
            id: m.id.startsWith("openrouter::") ? m.id : `openrouter::${m.id}`,
            remoteId: m.remoteId ?? m.id.replace(/^openrouter::/, ""),
            providerId: "openrouter",
            providerLabel: "OpenRouter",
            priceKnown: m.priceKnown ?? true,
            inputModalities: m.inputModalities ?? ["text"],
            outputModalities: m.outputModalities ?? ["text"],
            supportedParameters: m.supportedParameters ?? [],
            reasoningEfforts: m.reasoningEfforts ?? null,
          }));
        }
      }
    } catch {
      /* cache inválido: busca de novo */
    }
  }
  let res: Response;
  try {
    res = await fetch(`${BASE}/models`);
  } catch {
    throw new Error("Não consegui falar com o OpenRouter (rede ou CORS). Confere a conexão e tenta de novo.");
  }
  if (!res.ok) throw new Error(`OpenRouter respondeu ${res.status} ao listar modelos.`);
  const json = (await res.json()) as { data: RawModel[] };
  const models = json.data
    .filter((m) => {
      const out = m.architecture?.output_modalities ?? ["text"];
      return out.includes("text") || out.includes("image") || out.includes("audio");
    })
    .map(toModel)
    .sort((a, b) => a.name.localeCompare(b.name));
  try {
    localStorage.setItem(CATALOG_CACHE_KEY, JSON.stringify({ at: Date.now(), models }));
  } catch {
    /* sem espaço no localStorage: segue sem cache */
  }
  return models;
}

export interface KeyInfo {
  label: string;
  usage: number;
  limit: number | null;
  limitRemaining: number | null;
  isFreeTier: boolean;
}

export async function fetchKeyInfo(apiKey: string): Promise<KeyInfo> {
  const res = await fetch(`${BASE}/auth/key`, {
    headers: { Authorization: `Bearer ${apiKey}` },
  });
  if (res.status === 401) throw new Error("Chave inválida. Confere se copiou inteira (começa com sk-or-).");
  if (!res.ok) throw new Error(`OpenRouter respondeu ${res.status} ao validar a chave.`);
  const json = (await res.json()) as {
    data: {
      label?: string;
      usage?: number;
      limit?: number | null;
      limit_remaining?: number | null;
      is_free_tier?: boolean;
    };
  };
  return {
    label: json.data.label ?? "minha chave",
    usage: json.data.usage ?? 0,
    limit: json.data.limit ?? null,
    limitRemaining: json.data.limit_remaining ?? null,
    isFreeTier: json.data.is_free_tier ?? false,
  };
}

// ---------- pontuação / cadeia padrão ----------

const CODING_HINTS = [
  "code", "coder", "coding", "claude", "gpt", "gemini", "deepseek",
  "qwen", "glm", "kimi", "grok", "llama", "mistral", "devstral",
];

/**
 * Modelo que NÃO conversa (música, áudio, imagem, embedding,
 * moderação…): nunca entra na cadeia de fallback, porque ele só
 * falha com erro 400 e atrasa a troca para quem responde de verdade.
 * Foi o que aconteceu com os modelos Lyria na cadeia do usuário.
 */
export function isNonChatModel(m: ORModel | string): boolean {
  if (typeof m !== "string") {
    if (isKanameModelId(m.id) || isMagicallyModelId(m.id)) return false;
    if (!m.outputModalities.includes("text")) return true;
  }
  const hay = (
    typeof m === "string" ? parseModelRef(m).remoteId : `${m.remoteId ?? m.id} ${m.name}`
  ).toLowerCase();
  return /(lyria|music|song|audio|tts|whisper|speech|voice-clone|embed|rerank|guard|moderation|dall-e|imagen|flux|stable-diffusion|sdxl|midjourney|veo|sora|video-gen|image-gen|-image\b|ocr)/.test(
    hay,
  );
}

/**
 * Nota de capacidade (qualidade esperada programando/conversando),
 * usada para ordenar a cadeia: primeiro os melhores, depois os
 * intermediários, por último os levinhos. Família e versão pesam
 * mais; tamanho, contexto, ferramentas e preço são sinais fracos.
 */
const capabilityCache = new Map<string, number>();

export function capabilityScore(m: ORModel): number {
  const cacheKey = `${m.id}|${m.name}|${m.contextLength}|${m.free ? 1 : 0}|${m.promptPrice}|${m.speedScore ?? ""}`;
  const cached = capabilityCache.get(cacheKey);
  if (cached !== undefined) return cached;
  const score = capabilityScoreUncached(m);
  if (capabilityCache.size > 3000) capabilityCache.clear();
  capabilityCache.set(cacheKey, score);
  return score;
}

function capabilityScoreUncached(m: ORModel): number {
  const hay = `${m.remoteId ?? m.id} ${m.name}`.toLowerCase();
  let score = 50;
  // famílias de elite e suas linhas fortes
  if (/claude-(opus|sonnet)|claude (opus|sonnet)/.test(hay)) score += 55;
  else if (/claude-haiku|claude haiku/.test(hay)) score += 28;
  else if (hay.includes("claude")) score += 42;
  if (/\bgpt-5|gpt 5|chatgpt-5/.test(hay)) score += 52;
  else if (/\bo[1345]\b|o[1345]-/.test(hay)) score += 48;
  else if (/gpt-4\.1|gpt-4o(?!-mini)|gpt 4o/.test(hay)) score += 44;
  else if (/gpt-4o-mini|gpt-4\.1-mini|gpt-5-mini|gpt-5-nano/.test(hay)) score += 24;
  else if (hay.includes("gpt")) score += 30;
  if (/gemini.*(2\.5|3).*pro|gemini.*pro/.test(hay)) score += 50;
  else if (/gemini.*flash-lite|gemini.*lite/.test(hay)) score += 16;
  else if (/gemini.*flash/.test(hay)) score += 34;
  else if (hay.includes("gemini")) score += 32;
  if (/grok-(4|3)(?![\d.]*mini)|grok (4|3)\b/.test(hay)) score += 46;
  else if (hay.includes("grok")) score += 28;
  if (/deepseek-(r1|v3|chat)|deepseek (r1|v3)/.test(hay)) score += 42;
  else if (hay.includes("deepseek")) score += 30;
  if (/qwen3-coder|qwen.*coder.*(480|235|30b)|qwen3-max|qwen-max/.test(hay)) score += 44;
  else if (/qwen.*coder/.test(hay)) score += 34;
  else if (/qwen3|qwen-?2\.5-(72|32)b|qwen.*(72b|32b)/.test(hay)) score += 34;
  else if (hay.includes("qwen")) score += 22;
  if (/kimi-k2|kimi k2|moonshot.*kimi/.test(hay)) score += 42;
  else if (hay.includes("kimi")) score += 30;
  if (/glm-(5|4\.6|4\.5)(?![\d.]*air)|glm (5|4\.6|4\.5)\b/.test(hay)) score += 40;
  else if (hay.includes("glm")) score += 26;
  if (/llama-?3\.1-405b|llama.*405b/.test(hay)) score += 38;
  else if (/llama-?3\.3-70b|llama.*70b|llama-4-(maverick|scout)/.test(hay)) score += 32;
  else if (hay.includes("llama")) score += 20;
  if (/mistral-large|mistral large|devstral|mistral-medium|codestral/.test(hay)) score += 32;
  else if (hay.includes("mistral") || hay.includes("mixtral")) score += 22;
  if (/minimax-m2|minimax m2/.test(hay)) score += 34;
  if (/nemotron.*(ultra|super)|nemotron-3/.test(hay)) score += 30;
  else if (hay.includes("nemotron")) score += 20;
  if (/command-a|command-r\+/.test(hay)) score += 26;
  if (/hermes|nous/.test(hay)) score += 18;
  if (/gemma-?3-(27|12)b|gemma (27|12)b/.test(hay)) score += 24;
  else if (hay.includes("gemma")) score += 14;
  if (/phi-4|phi 4/.test(hay)) score += 18;
  // tamanho declarado no nome
  const size = /(\d+(?:\.\d+)?)\s*b\b/.exec(hay);
  if (size) {
    const b = Number(size[1]);
    if (b >= 200) score += 14;
    else if (b >= 70) score += 10;
    else if (b >= 30) score += 6;
    else if (b >= 14) score += 2;
    else if (b <= 4) score -= 30;
    else if (b <= 8) score -= 26;
  }
  if (/\b(mini|nano|tiny|small|lite|micro)\b/.test(hay)) score -= 14;
  if (/\bflash\b/.test(hay) && !hay.includes("gemini")) score -= 6;
  if (hay.includes("coder") || hay.includes("code")) score += 8;
  if (m.contextLength >= 400_000) score += 10;
  else if (m.contextLength >= 200_000) score += 8;
  else if (m.contextLength >= 100_000) score += 5;
  else if (m.contextLength > 0 && m.contextLength < 32_000) score -= 10;
  if (m.supportedParameters.includes("tools")) score += 6;
  if (m.inputModalities.includes("image")) score += 3;
  if (m.reasoningEfforts && m.reasoningEfforts.length > 0) score += 4;
  // preço é sinal fraco de qualidade (teto baixo de propósito)
  if (m.priceKnown && !m.free) {
    const perM = m.promptPrice * 1_000_000;
    if (perM >= 3) score += 8;
    else if (perM >= 1) score += 5;
    else if (perM >= 0.3) score += 2;
  }
  if (isNonChatModel(m)) score -= 200;
  return score;
}

export type ModelTier = "elite" | "intermediario" | "leve";

export const TIER_LABEL: Record<ModelTier, string> = {
  elite: "Elite",
  intermediario: "Intermediário",
  leve: "Leve",
};

/** Nível do modelo na troca: elite primeiro, leve por último. */
export function modelTier(m: ORModel): ModelTier {
  if (isMagicallyModelId(m.id)) return "leve";
  const score = capabilityScore(m);
  if (score >= 88) return "elite";
  if (score >= 66) return "intermediario";
  return "leve";
}

/** Nível a partir só da referência salva (sem catálogo carregado). */
export function tierOfRef(ref: string): ModelTier {
  if (isMagicallyModelId(ref) || isKanameModelId(ref)) return "leve";
  const { remoteId } = parseModelRef(ref);
  return modelTier({
    id: ref,
    remoteId,
    name: remoteId,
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
  });
}

export function modelScore(m: ORModel): number {
  const hay = `${m.remoteId ?? m.id} ${m.name}`.toLowerCase();
  let score = capabilityScore(m);
  for (const hint of CODING_HINTS) if (hay.includes(hint)) score += 4;
  score += m.speedScore ?? 0;
  return score;
}

/**
 * Organiza a cadeia para a troca ser lisa: tira repetidos, modelos
 * que não conversam (música/áudio/embedding) e — quando pedido —
 * modelos Muse que entraram sozinhos; ordena por capacidade
 * (elite → intermediário → leve), mantendo o principal escolhido
 * em primeiro quando `keepPrimary`. A Kaname fica no papel que o
 * usuário escolheu para ela: se é a principal, continua principal;
 * se é reserva, continua reserva (por último). Organizar nunca põe
 * a Kaname de reserva — nem tira ela de principal — sem ele escolher.
 * O Magically ordena pelo nível dele (leve).
 */
export function organizeChain(
  chain: string[],
  modelsById?: Map<string, ORModel>,
  options: { keepPrimary?: boolean; dropMuse?: boolean } = {},
): { chain: string[]; removed: string[] } {
  const removed: string[] = [];
  const seen = new Set<string>();
  const kept: string[] = [];
  for (const raw of chain) {
    const ref = canonicalModelRef(raw.trim());
    if (!ref || seen.has(ref)) {
      if (ref) removed.push(ref);
      continue;
    }
    seen.add(ref);
    const model = modelsById?.get(ref);
    if (isNonChatModel(model ?? ref)) {
      removed.push(ref);
      continue;
    }
    if (options.dropMuse && isMuseModelId(ref)) {
      removed.push(ref);
      continue;
    }
    kept.push(ref);
  }
  const kaname = kept.filter(isKanameModelId);
  const rest = kept.filter((ref) => !isKanameModelId(ref));
  const scoreOf = (ref: string) => {
    const model = modelsById?.get(ref);
    return model ? capabilityScore(model) : capabilityScore({
      id: ref,
      remoteId: parseModelRef(ref).remoteId,
      name: parseModelRef(ref).remoteId,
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
      free: ref.endsWith(":free"),
    });
  };
  const kanameIsPrimary = kept[0] !== undefined && isKanameModelId(kept[0]);
  const primary =
    options.keepPrimary && rest.length > 0 ? [rest[0] as string] : [];
  const reserves = (options.keepPrimary ? rest.slice(1) : rest)
    .map((ref, index) => ({ ref, index, score: scoreOf(ref) }))
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .map((item) => item.ref);
  // Kaname principal escolhida continua principal; reserva escolhida
  // continua reserva, por último. Sem Kaname na cadeia, nada entra.
  const organized = kanameIsPrimary
    ? [...kaname, ...primary, ...reserves]
    : [...primary, ...reserves, ...kaname];
  return { chain: normalizeChain(organized), removed };
}

/**
 * Modelos da família Muse (ex.: meta/muse-ember-1.1:free). Eles existem
 * no catálogo do OpenRouter e continuam na galeria para escolha manual,
 * mas NUNCA entram sozinhos na cadeia automática — pedido do usuário:
 * "Muse, por favor, não se intrometa".
 */
export function isMuseModelId(id: string): boolean {
  const remote = parseModelRef(id).remoteId;
  return /(^|[/~])muse[-/]/i.test(remote) || /\/muse$/i.test(remote);
}

/**
 * Cadeia inicial em níveis: primeiro os melhores modelos grátis
 * (elite/intermediário, funciona sem créditos), depois pagos
 * baratos e fortes, por último um levinho grátis como rede final.
 * Sem Muse e sem modelo que não conversa.
 */
export function defaultChain(models: ORModel[]): string[] {
  const chat = models.filter(
    (m) => !isMuseModelId(m.id) && !isNonChatModel(m),
  );
  const byCapability = (a: ORModel, b: ORModel) =>
    capabilityScore(b) - capabilityScore(a);
  const freeStrong = chat
    .filter((m) => m.free && modelTier(m) !== "leve")
    .sort(byCapability);
  const cheapPaid = chat
    .filter(
      (m) =>
        !m.free &&
        m.promptPrice * 1_000_000 <= 1.0 &&
        modelTier(m) !== "leve",
    )
    .sort(byCapability);
  const freeLight = chat
    .filter((m) => m.free && modelTier(m) === "leve")
    .sort(byCapability);
  const chain: string[] = [];
  for (const m of [
    ...freeStrong.slice(0, 3),
   ...cheapPaid.slice(0, 2),
   ...freeLight.slice(0, 1),
  ]) {
    if (!chain.includes(m.id)) chain.push(m.id);
  }
  return organizeChain(chain, new Map(models.map((m) => [m.id, m])), {
    keepPrimary: true,
  }).chain.slice(0, 6);
}

// ---------- pré-voo da cadeia: saúde, duplicados e roteamento ----------
//
// Lição do chat do Nexus AI (2026-12-17): uma cadeia salva com 38
// entradas foi tentada quase inteira, uma a uma, inundando a conversa
// com dezenas de notas — modelo fora do catálogo, sem chave, batch,
// alias ~latest duplicando o modelo normal, sem ferramentas numa
// tarefa de código e modelo free minúsculo no meio do caminho. O
// pré-voo roda ANTES da primeira requisição: quem está inelegível é
// pulado NESTA execução (a cadeia salva não é apagada nem reordenada
// por conta própria) e o chat mostra UM resumo compacto expansível.

export type ChainIssueCode =
  | "fora-do-catalogo"
  | "sem-chave"
  | "sem-ferramentas"
  | "batch"
  | "roteador"
  | "duplicado"
  | "nao-conversa"
  | "cooldown"
  | "fraco-para-tarefa";

export interface ChainIssue {
  code: ChainIssueCode;
  label: string;
  /** inelegível nesta execução, ou só último recurso declarado */
  severity: "pula" | "ultimo-recurso";
}

export interface ChainAssessment {
  model: ORModel;
  issues: ChainIssue[];
  /** pode ser tentado nesta execução */
  eligible: boolean;
  /** só entra depois dos modelos capazes, declarado no resumo */
  lastResort: boolean;
  familyKey: string;
}

export interface AssessChainOptions {
  /** provedores cujo catálogo atual já carregou (só aí "fora do catálogo" vale) */
  catalogLoadedProviders?: ReadonlySet<string> | string[];
  /** resolve provedor + chave de cada modelo */
  resolveProvider?: (model: ORModel) => ProviderRuntime | null;
  /** tarefa precisa de ferramentas (código, artefato, ambiente…) */
  requireTools?: boolean;
  /** tarefa complexa: modelo leve/minúsculo só como último recurso */
  complex?: boolean;
  /** respeitar o cooldown persistente (padrão: sim) */
  respectCooldown?: boolean;
  /** quando cada catálogo carregou, para liberar cooldown de 404 antigo */
  catalogUpdatedAt?: Record<string, number | null | undefined>;
}

/**
 * Chave de família do modelo: alias ~latest, variante :batch/:free,
 * preview e data no fim são o MESMO modelo para fins de fallback —
 * tentar os quatro em sequência só queima tempo e crédito.
 */
export function modelFamilyKey(model: ORModel | string): string {
  const remote = (
    typeof model === "string" ? parseModelRef(model).remoteId : (model.remoteId ?? parseModelRef(model.id).remoteId)
  ).toLowerCase();
  return remote
    .replace(/^~/, "")
    .replace(/:(free|batch|nitro|floor|beta|extended)$/i, "")
    .replace(/-(batch|preview|latest|beta)$/i, "")
    .replace(/-\d{4}-\d{2}-\d{2}$/, "")
    .replace(/-\d{8}$/, "")
    .replace(/-latest(?=\/|$)/g, "");
}

/** Linha do modelo sem a versão: claude-fable-5/5.1/latest = mesma linha. */
function modelLineKey(model: ORModel | string): string {
  return modelFamilyKey(model)
    .replace(/-\d+(\.\d+)*$/, "")
    .replace(/-\d+-\d+$/, "");
}

function isAliasVariant(model: ORModel): boolean {
  const remote = (model.remoteId ?? model.id).toLowerCase();
  return /^~|-(latest|preview|batch)\b|:(batch|beta)\b/.test(remote);
}

export function isBatchModel(model: ORModel | string): boolean {
  const remote = (
    typeof model === "string" ? parseModelRef(model).remoteId : (model.remoteId ?? model.id)
  ).toLowerCase();
  const name = typeof model === "string" ? "" : model.name.toLowerCase();
  return /:batch\b|-batch\b|\bbatch\b/.test(`${remote} ${name}`);
}

/** Roteador genérico (OpenRouter Free Models Router, auto etc.). */
export function isRouterModel(model: ORModel | string): boolean {
  const remote = (
    typeof model === "string" ? parseModelRef(model).remoteId : (model.remoteId ?? model.id)
  ).toLowerCase();
  const name = typeof model === "string" ? "" : model.name.toLowerCase();
  return (
    remote === "openrouter/free" ||
    remote === "openrouter/auto" ||
    /(free-models-router|models-router|\/router\b|-router\b|\brouter\b)/.test(
      `${remote} ${name}`,
    )
  );
}

/** Modelo minúsculo/fraco para tarefa complexa de código/artefato. */
export function isWeakForComplexTask(model: ORModel): boolean {
  if (isKanameModelId(model.id)) return false;
  if (isMagicallyModelId(model.id)) return true;
  if (modelTier(model) === "leve") return true;
  const hay = `${model.remoteId ?? model.id} ${model.name}`.toLowerCase();
  const size = /(\d+(?:\.\d+)?)\s*b\b/.exec(hay);
  if (size && Number(size[1]) <= 8) return true;
  return /\b(mini|nano|tiny|micro|scaledown|flint)\b/.test(hay);
}

/** O modelo aceita ferramentas, pelo catálogo ou pelo provedor dele? */
export function modelSupportsTools(
  model: ORModel,
  provider?: ProviderRuntime | null,
): boolean {
  if (isKanameModelId(model.id)) return true;
  if (isMagicallyModelId(model.id)) return false;
  if (model.supportedParameters.includes("tools")) return true;
  const providerId = provider?.id ?? model.providerId ?? parseModelRef(model.id).providerId;
  // provedores diretos cujos modelos de chat aceitam ferramentas mesmo
  // quando o catálogo não lista supported_parameters
  return (
    provider?.kind === "anthropic" ||
    providerId === "anthropic" ||
    providerId === "openai" ||
    providerId === "groq" ||
    providerId === "google" ||
    providerId.startsWith("custom-")
  );
}

/**
 * Avalia a cadeia salva para ESTA execução, sem mexer nela: fora do
 * catálogo, sem chave, sem ferramentas, batch, roteador, duplicado de
 * família, cooldown e fraco-para-a-tarefa. A ordem devolvida é a
 * ordem salva; quem executa separa capazes de último recurso.
 */
export function assessChain(
  chain: ORModel[],
  options: AssessChainOptions = {},
): ChainAssessment[] {
  const catalogLoaded = new Set(options.catalogLoadedProviders ?? []);
  const health =
    options.respectCooldown === false ? {} : loadModelHealth(options.catalogUpdatedAt);
  const seenFamilies = new Set<string>();
  const seenLines = new Set<string>();
  // linhas que têm alias (~latest/preview/batch) na cadeia: as
  // versões normais da mesma linha são duplicadas dele, e vice-versa
  const aliasLines = new Set(
    chain.filter((m) => isAliasVariant(m)).map((m) => modelLineKey(m)),
  );
  return chain.map((model) => {
    const issues: ChainIssue[] = [];
    const providerId = model.providerId ?? parseModelRef(model.id).providerId;
    const provider = options.resolveProvider?.(model) ?? null;
    const special = isKanameModelId(model.id) || isMagicallyModelId(model.id);
    if (!special) {
      if (isNonChatModel(model)) {
        issues.push({ code: "nao-conversa", label: "não é modelo de conversa", severity: "pula" });
      }
      if (model.inCatalog === false && catalogLoaded.has(providerId)) {
        issues.push({ code: "fora-do-catalogo", label: "fora do catálogo atual do provedor", severity: "pula" });
      }
      if (options.resolveProvider && (!provider || (provider.requiresKey && !provider.apiKey))) {
        issues.push({
          code: "sem-chave",
          label: provider
            ? `sem chave do ${provider.label} neste aparelho`
            : "provedor não existe mais neste aparelho",
          severity: "pula",
        });
      }
      if (isBatchModel(model)) {
        issues.push({ code: "batch", label: "modelo batch (não responde na hora)", severity: "pula" });
      }
      if (isRouterModel(model)) {
        issues.push({
          code: "roteador",
          label: "roteador genérico de modelos",
          severity: options.complex ? "pula" : "ultimo-recurso",
        });
      }
      if (options.requireTools && !modelSupportsTools(model, provider)) {
        issues.push({ code: "sem-ferramentas", label: "sem suporte a ferramentas", severity: "pula" });
      }
      const sick = health[model.id];
      if (sick) {
        issues.push({
          code: "cooldown",
          label: `de castigo até ${new Date(sick.until).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })} (${sick.reason})`,
          severity: "pula",
        });
      }
    }
    if (options.complex && isWeakForComplexTask(model)) {
      issues.push({
        code: "fraco-para-tarefa",
        label: "leve/minúsculo para uma tarefa complexa",
        severity: "ultimo-recurso",
      });
    }
    const familyKey = modelFamilyKey(model);
    const hardSkip = issues.some((i) => i.severity === "pula");
    if (!special && !hardSkip) {
      const lineKey = modelLineKey(model);
      const duplicate =
        seenFamilies.has(familyKey) ||
        (aliasLines.has(lineKey) && seenLines.has(lineKey));
      if (duplicate) {
        issues.push({
          code: "duplicado",
          label: "duplicado de família (alias/preview/batch do mesmo modelo)",
          severity: "pula",
        });
      } else {
        seenFamilies.add(familyKey);
        seenLines.add(lineKey);
      }
    }
    const eligible = !issues.some((i) => i.severity === "pula");
    const lastResort = eligible && issues.some((i) => i.severity === "ultimo-recurso");
    return { model, issues, eligible, lastResort, familyKey };
  });
}

/**
 * Ordem de execução a partir do pré-voo: capazes na ordem salva,
 * depois o último recurso declarado (leve/roteador) também na ordem
 * salva. A Kaname fica onde o usuário pôs ela entre os capazes —
 * nunca entra sozinha, nunca vira reserva sem ele escolher; mas ela
 * não fica atrás de modelo minúsculo numa tarefa complexa.
 */
export function executionOrder(assessed: ChainAssessment[]): ORModel[] {
  const capable = assessed.filter((a) => a.eligible && !a.lastResort).map((a) => a.model);
  const lastResort = assessed.filter((a) => a.eligible && a.lastResort).map((a) => a.model);
  return [...capable, ...lastResort];
}

/**
 * Limpeza em um toque (só quando o usuário toca): tira da cadeia
 * salva o que o pré-voo marca como inelegível de verdade — fora do
 * catálogo, batch, roteador, duplicado de família, não-conversa —
 * preservando o principal quando ele é utilizável, a Kaname no papel
 * escolhido e quem só está sem chave/cooldown (isso volta sozinho).
 */
export function cleanChainRefs(
  chain: string[],
  modelsById: Map<string, ORModel>,
  options: AssessChainOptions = {},
): { chain: string[]; removed: { ref: string; reason: string }[] } {
  const models = chain.map((ref) => {
    const known = modelsById.get(ref);
    if (known) return known;
    const { providerId, remoteId } = parseModelRef(ref);
    return {
      id: ref,
      remoteId,
      providerId,
      name: displayModelId(ref),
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
  const assessed = assessChain(models, {
    ...options,
    requireTools: false,
    complex: true,
    respectCooldown: false,
  });
  const removable: ChainIssueCode[] = [
    "fora-do-catalogo",
    "batch",
    "roteador",
    "duplicado",
    "nao-conversa",
  ];
  const kept: string[] = [];
  const removed: { ref: string; reason: string }[] = [];
  assessed.forEach((entry, index) => {
    const ref = chain[index] ?? entry.model.id;
    const issue = entry.issues.find((i) => removable.includes(i.code));
    // principal utilizável e Kaname escolhida nunca saem na limpeza
    const protectedRef =
      isKanameModelId(ref) || (index === 0 && !issue);
    if (issue && !protectedRef && kept.length + (chain.length - index - 1) > 0) {
      removed.push({ ref, reason: issue.label });
    } else {
      kept.push(ref);
    }
  });
  return { chain: normalizeChain(kept.length > 0 ? kept : chain.slice(0, 1)), removed };
}

export function formatPricePerMillion(pricePerToken: number): string {
  if (pricePerToken === 0) return "grátis";
  const perM = pricePerToken * 1_000_000;
  return `$${perM < 0.1 ? perM.toFixed(3) : perM.toFixed(2)}/1M`;
}

export function formatContext(n: number): string {
  if (!n) return "?";
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(n % 1_000_000 === 0 ? 0 : 1)}M`;
  return `${Math.round(n / 1000)}k`;
}

// ---------- adaptação por modelo ----------

export interface ToolCallRef {
  id: string;
  type: "function";
  function: { name: string; arguments: string };
}

export type ContentPart =
  | { type: "text"; text: string }
  | { type: "image_url"; image_url: { url: string } };

export interface ChatMessage {
  role: "system" | "user" | "assistant" | "tool";
  content: string | ContentPart[];
  /** Chamadas de ferramenta pedidas pelo modelo (connectors MCP #). */
  tool_calls?: ToolCallRef[];
  /** Em mensagens role:"tool", qual chamada este resultado responde. */
  tool_call_id?: string;
  name?: string;
}

/** Ferramenta exposta ao modelo (formato OpenAI/OpenRouter). */
export interface ToolDef {
  type: "function";
  function: {
    name: string;
    description?: string;
    parameters?: unknown;
  };
}

export interface ToolCall {
  id: string;
  name: string;
  arguments: string;
}

export interface GenSettings {
  temperature: number;
  maxTokens: number; // 0 = automático (teto do modelo)
  reasoningEffort: string; // "" = padrão do modelo
}

/** Estimativa grosseira de tokens (código ~3.2 chars/token, texto ~4). */
export function estimateTokens(text: string): number {
  return Math.ceil(text.length / 3.6);
}

export interface AdaptedRequest {
  body: Record<string, unknown>;
  notes: string[]; // o que foi adaptado, para mostrar no terminal
}

/**
 * Monta o corpo da requisição adaptado a UM modelo do OpenRouter — o da
 * vez na cadeia. Nada de array `models` (fallback nativo): quem decide
 * trocar de modelo é o Kaname Code, e só quando o modelo esgota.
 * Só envia parâmetros que o modelo suporta, corta o histórico para caber
 * na janela de contexto dele e respeita o teto de saída dele.
 */
export interface AdaptOptions {
  provider?: ProviderRuntime | null;
  /** Bate-papo simples: saída curta e raciocínio mínimo. */
  fast?: boolean;
}

/**
 * Monta o corpo da requisição adaptado a UM modelo do provedor da vez.
 * Só envia parâmetros que o modelo/provedor aceita, corta o histórico
 * para caber na janela de contexto e respeita o teto de saída. No modo
 * rápido (bate-papo simples), força saída curta e raciocínio mínimo
 * para a resposta vir na hora.
 */
export function adaptRequest(
  model: ORModel,
  messages: ChatMessage[],
  gen: GenSettings,
  tools: ToolDef[] = [],
  options: AdaptOptions = {},
): AdaptedRequest {
  const notes: string[] = [];
  const provider = options.provider ?? null;
  const providerId = provider?.id ?? model.providerId ?? "openrouter";
  const kind = provider?.kind ?? (providerId === "anthropic" ? "anthropic" : providerId === "openrouter" ? "openrouter" : "openai-compatible");
  const remoteId = model.remoteId ?? parseModelRef(model.id).remoteId;
  const fast = options.fast === true;
  const learned = new Set(learnedUnsupportedParams(model.id));
  const supports = (param: string) =>
    model.supportedParameters.includes(param) && !learned.has(param);
  const display = displayModelId(model.id, model.name);

  // --- janela de contexto: corta mensagens antigas (mantém system + última) ---
  const context = model.contextLength || 32_000;
  const fastCap = 384;
  const wantedOutput = fast
    ? Math.min(fastCap, gen.maxTokens > 0 ? gen.maxTokens : fastCap)
    : gen.maxTokens;
  const outputReserve = Math.min(
    wantedOutput > 0 ? wantedOutput : 8_192,
    model.maxCompletionTokens ?? 8_192,
  );
  const budget = Math.max(2_000, Math.floor(context * 0.92) - outputReserve);

  const systemRaw = messages.filter((m) => m.role === "system");
  const rest = messages.filter((m) => m.role !== "system");
  // Rede de segurança para plugin MUITO PESADO (ou fallback para um
  // modelo de contexto menor): se o prompt de sistema sozinho não
  // couber, corta o meio dele — o começo (regras/instruções) e o fim
  // (índice do plugin, context.md) ficam.
  const system = systemRaw.map((m) => {
    if (typeof m.content !== "string") return m;
    const maxChars = Math.floor(budget * 3.6 * 0.9);
    if (m.content.length <= maxChars) return m;
    const head = Math.floor(maxChars * 0.55);
    const tail = Math.max(0, maxChars - head - 220);
    notes.push(
      `Prompt de sistema cortado no meio para caber no contexto de ${formatContext(context)} tokens de ${display} (plugin pesado: usa buscar_no_plugin/ler_arquivo_plugin para o resto)`,
    );
    return {
      ...m,
      content: `${m.content.slice(0, head)}\n\n[…trecho cortado pelo Kaname Code para caber no contexto deste modelo — o conteúdo continua instalado no plugin e pode ser lido com buscar_no_plugin/ler_arquivo_plugin…]\n\n${tail > 0 ? m.content.slice(-tail) : ""}`,
    };
  });
  const contentText = (m: ChatMessage) =>
    typeof m.content === "string"
      ? m.content
      : m.content.map((part) => (part.type === "text" ? part.text : " [imagem] ")).join(" ");
  const msgTokens = (m: ChatMessage) =>
    estimateTokens(contentText(m)) +
    (m.tool_calls
      ? m.tool_calls.reduce((s, c) => s + estimateTokens(c.function.arguments), 0)
      : 0);
  let used = system.reduce((s, m) => s + msgTokens(m), 0);
  const kept: ChatMessage[] = [];
  for (let i = rest.length - 1; i >= 0; i--) {
    const msg = rest[i];
    if (!msg) continue;
    const t = msgTokens(msg);
    if (kept.length > 0 && used + t > budget) {
      notes.push(
        `Histórico cortado para caber no contexto de ${formatContext(context)} tokens de ${display} (${rest.length - kept.length} mensagens antigas fora)`,
      );
      break;
    }
    kept.unshift(msg);
    used += t;
  }
  while (kept.length > 0 && kept[0]?.role === "tool") kept.shift();
  const hasVision = model.inputModalities.includes("image");
  const adaptedKept = hasVision
    ? kept
    : kept.map((m) =>
        Array.isArray(m.content)
          ? {
              ...m,
              content: m.content
                .map((part) => (part.type === "text" ? part.text : "[imagem analisada pelo @olhos]"))
                .join("\n"),
            }
          : m,
      );
  if (!hasVision && kept.some((m) => Array.isArray(m.content))) {
    notes.push(`${display} não tem visão — usando a descrição do @olhos no lugar das imagens`);
  }
  // Groq e vários provedores recusam `name` nas mensagens; só o
  // OpenRouter recebe o campo. Conteúdo de ferramenta sempre texto.
  const finalMessages = [...system, ...adaptedKept].map((m) => {
    const clean: ChatMessage = { ...m };
    if (kind !== "openrouter") delete clean.name;
    if (clean.role === "tool" && typeof clean.content !== "string") {
      clean.content = contentText(clean);
    }
    if (clean.tool_calls && typeof clean.content !== "string") {
      clean.content = contentText(clean);
    }
    return clean;
  });

  const body: Record<string, unknown> = {
    model: remoteId,
    messages: finalMessages,
    stream: true,
  };
  if (kind === "openrouter") {
    body.stream_options = { include_usage: true };
    // allow_fallbacks aqui é só entre provedores do MESMO modelo no
    // OpenRouter; trocar de modelo é decisão do Kaname Code.
    body.provider = { allow_fallbacks: true };
  } else if (providerId === "openai" || providerId === "groq" || providerId === "huggingface") {
    body.stream_options = { include_usage: true };
  }

  const openAiReasoning =
    providerId === "openai" && /^(o[1345](-|$)|gpt-5)/i.test(remoteId);
  if (supports("temperature") && !openAiReasoning) {
    // teto de 1.0: acima disso o código sai com erro de sintaxe e a
    // resposta divaga (configuração antiga do usuário era 1.5)
    const temperature = fast
      ? Math.min(gen.temperature, 0.7)
      : Math.min(gen.temperature, 1.0);
    body.temperature =
      kind === "anthropic" ? Math.max(0, Math.min(1, temperature)) : temperature;
  }
  // temperature não suportada é adaptada em silêncio (catálogo +
  // aprendizado): nada de nota visível repetida a cada modelo

  const maxOut = Math.min(
    wantedOutput > 0 ? wantedOutput : Number.POSITIVE_INFINITY,
    model.maxCompletionTokens ?? Number.POSITIVE_INFINITY,
  );
  const maxField =
    providerId === "openai" || providerId === "groq"
      ? "max_completion_tokens"
      : "max_tokens";
  if (kind === "anthropic") {
    // a Messages API exige max_tokens sempre
    body.max_tokens = Math.floor(
      Number.isFinite(maxOut) ? maxOut : Math.min(8_192, model.maxCompletionTokens ?? 8_192),
    );
  } else if (Number.isFinite(maxOut)) {
    body[maxField] = Math.floor(maxOut);
    // teto de saída do modelo: adapta em silêncio
  }

  // Raciocínio: no bate-papo simples, mínimo/none para responder já.
  const effort =
    learned.has("reasoning") || learned.has("reasoning_effort")
      ? ""
      : fast
        ? "minimal"
        : gen.reasoningEffort;
  if (effort) {
    const efforts = model.reasoningEfforts ?? [];
    const pick = (...candidates: string[]) =>
      candidates.find((c) => efforts.length === 0 || efforts.includes(c)) ?? candidates[0] ?? effort;
    if (kind === "openrouter") {
      if (supports("reasoning") || supports("reasoning_effort") || efforts.length > 0) {
        body.reasoning = {
          effort: fast ? pick("minimal", "low", "none") : effort,
          ...(fast ? { exclude: true } : {}),
        };
      }
    } else if (providerId === "huggingface") {
      if (supports("reasoning_effort") || efforts.length > 0) {
        body.reasoning_effort = fast ? pick("none", "minimal", "low") : effort;
      }
    } else if (providerId === "groq") {
      if (/(gpt-oss|qwen3|deepseek-r1|kimi)/i.test(remoteId)) {
        body.reasoning_effort = fast ? "low" : effort === "xhigh" ? "high" : effort;
      }
    } else if (providerId === "openai") {
      if (openAiReasoning || supports("reasoning_effort")) {
        body.reasoning_effort = fast ? "minimal" : effort;
      }
    } else if (providerId === "google") {
      body.reasoning_effort = fast ? "low" : effort === "xhigh" ? "high" : effort;
    } else if (kind === "anthropic") {
      // Sem ativar thinking: além de demorar, os blocos de thinking
      // precisariam ser devolvidos nas rodadas de ferramenta. A
      // resposta direta é o caminho rápido e compatível.
      // sem thinking direto na Anthropic: adaptação silenciosa
    } else if (supports("reasoning_effort")) {
      body.reasoning_effort = fast ? pick("none", "minimal", "low") : effort;
    }
  }

  if (tools.length > 0) {
    const toolsOk =
      supports("tools") ||
      kind === "anthropic" ||
      providerId === "openai" ||
      providerId === "groq" ||
      providerId === "google" ||
      providerId.startsWith("custom-");
    if (toolsOk) {
      body.tools = tools;
      if (kind !== "anthropic") body.tool_choice = "auto";
    }
    // sem ferramentas: o pré-voo já pulou este modelo em tarefa que
    // precisa delas; aqui é só não enviar o que ele não aceita
  }

  return { body, notes };
}

// ---------- streaming multiprovedor com fallback instantâneo ----------

export interface StreamResult {
  text: string;
  /** Último modelo que respondeu (referência provedor::modelo). */
  servedModel: string;
  /** Todos os modelos que escreveram parte da resposta, em ordem. */
  servedModels: string[];
  promptTokens: number | null;
  completionTokens: number | null;
  costUsd: number | null;
  attempts: { model: string; error?: string }[];
  /** true quando a cascata parou no orçamento/sem modelo capaz: o
   *  texto é a mensagem final clara e a UI mostra "continuar". */
  incomplete?: boolean;
  /** artefato criado de verdade nesta execução (ferramenta chamou) */
  artifactCreated?: boolean;
  /** resumo compacto do pré-voo/falhas, para a nota expansível */
  skippedSummary?: string;
}

/** Um turno do modelo extra Kaname: conversa já adaptada + ferramentas. */
export interface KanameTurnRequest {
  messages: ChatMessage[];
  tools: ToolDef[];
  signal: AbortSignal;
}

export interface KanameTurnResult {
  text: string;
  toolCalls: ToolCall[];
}

export interface StreamCallbacks {
  onToken: (fullText: string) => void;
  onNote: (
    note: string,
    kind: "info" | "warn" | "error",
    meta?: { expandable?: boolean },
  ) => void;
  onServedModel?: (modelId: string) => void;
  /** Fallback instantâneo acontecendo (para o status mostrar a troca). */
  onFallback?: (fromModelId: string, toModelId: string, reason: string) => void;
  /** Executa uma ferramenta pedida pelo modelo e devolve o resultado. */
  onToolCall?: (call: ToolCall) => Promise<string>;
  /** Roda um turno da Kaname (modelo extra) fora dos provedores. */
  runKaname?: (request: KanameTurnRequest) => Promise<KanameTurnResult>;
  /** Roda um turno do Kaname Magically Mini 1 LOCAL no aparelho.
   *  Se ele não estiver baixado, deve lançar erro com a explicação —
   *  ninguém responde no lugar dele. */
  runMagically?: (request: {
    messages: ChatMessage[];
    signal: AbortSignal;
    onToken: (fullText: string) => void;
  }) => Promise<{ text: string }>;
}

export interface StreamTaskOptions {
  /** tarefa de código/artefato/ambiente: exige ferramentas */
  requireTools?: boolean;
  /** tarefa complexa: leve/minúsculo/roteador só como último recurso */
  complex?: boolean;
  /** usuário pediu artefato explicitamente: só termina com artefato criado */
  artifactRequired?: boolean;
}

export interface StreamOptions {
  /** Resolve provedor + chave de cada modelo da cadeia. */
  resolveProvider?: (model: ORModel) => ProviderRuntime | null;
  /** Bate-papo simples: prompt curto já montado, saída curta, watchdog curto. */
  fast?: boolean;
  task?: StreamTaskOptions;
  /** provedores com catálogo atual carregado (pré-voo) */
  catalogLoadedProviders?: string[];
  catalogUpdatedAt?: Record<string, number | null | undefined>;
}

function friendlyError(status: number, detail: string, providerLabel = "Provedor"): string {
  const d = detail.toLowerCase();
  if (status === 401 || status === 403) return `chave inválida ou sem permissão no ${providerLabel} (${status})`;
  if (status === 402) return `sem créditos no ${providerLabel} (402)`;
  if (status === 404) return `modelo não encontrado no ${providerLabel} (404) — pode ter saído do catálogo`;
  if (status === 408 || status === 504) return `tempo esgotado no ${providerLabel}`;
  if (status === 429) return `limite de tokens/requisições atingido no ${providerLabel} (429)`;
  if (status >= 500) return `${providerLabel} fora do ar (${status})`;
  if (d.includes("context")) return "contexto grande demais para o modelo";
  if (d.includes("moderation") || d.includes("flagged") || d.includes("content_filter")) {
    return "resposta bloqueada pela moderação do provedor";
  }
  return `erro ${status} no ${providerLabel}: ${detail.slice(0, 160)}`;
}

/** Motivo curto da troca instantânea, para a nota no terminal. */
function failureReason(status: number, detail: string): string {
  const d = detail.toLowerCase();
  if (status === 401 || status === 403) return "chave inválida ou sem permissão (401/403)";
  if (status === 402 || /insufficient (credits|balance|funds)|sem créditos|out of credits|billing/.test(d)) {
    return "sem créditos no provedor (402)";
  }
  if (status === 429 || /rate.?limit|too many requests/.test(d)) {
    return "limite de requisições/tokens atingido (429)";
  }
  if (status === 404) return "fora do catálogo do provedor (404)";
  if (/context.*(length|window|limit)|maximum context|too many tokens|token limit|prompt is too long/.test(d)) {
    return "contexto grande demais para este modelo";
  }
  if (status === 400 || status === 422) {
    if (/tool|function/.test(d)) return "recusou as ferramentas (400)";
    if (/temperature|reasoning|max_tokens|max_completion_tokens|stream_options|tool_choice|parameter|unsupported/.test(d)) {
      return "recusou um parâmetro da requisição (400)";
    }
    return "recusou a requisição (400)";
  }
  if (status === 408 || status === 504) return "tempo esgotado esperando o provedor";
  if (status >= 500) return `provedor indisponível (${status})`;
  if (/moderation|flagged|content_filter/.test(d)) return "bloqueado pela moderação do provedor";
  if (status === 0) return "falha de rede/CORS ao falar com o provedor";
  return `falhou (${status})`;
}

const CONTINUE_PROMPT =
  "O modelo anterior parou no meio da tarefa. Leia o context.md no prompt de sistema (diário da tarefa: objetivo, progresso e onde parou) e continue exatamente de onde a resposta anterior parou, sem repetir nada do que já foi escrito, sem preâmbulo e sem recomeçar. Continue do ponto exato, mesmo que seja no meio de uma frase ou de um bloco de código. O serviço não para: termine a tarefa.";

interface RoundFailure {
  status: number;
  detail: string;
  reason: string;
}

interface RoundResult {
  text: string;
  toolCalls: ToolCall[];
  finishReason: string | null;
  servedModel: string;
  promptTokens: number | null;
  completionTokens: number | null;
  costUsd: number | null;
}

function errorDetailFromJson(json: unknown): string {
  if (!json || typeof json !== "object") return "";
  const root = json as Record<string, unknown>;
  const error = root.error;
  if (typeof error === "string") return error;
  if (error && typeof error === "object") {
    const record = error as Record<string, unknown>;
    if (typeof record.message === "string") return record.message;
    if (typeof record.detail === "string") return record.detail;
  }
  if (typeof root.message === "string") return root.message;
  if (typeof root.detail === "string") return root.detail;
  return "";
}

/** Converte a conversa para a Messages API da Anthropic. */
function anthropicBody(
  body: Record<string, unknown>,
  tools: ToolDef[],
): Record<string, unknown> {
  const messages = (body.messages as ChatMessage[]) ?? [];
  const system = messages
    .filter((m) => m.role === "system")
    .map((m) =>
      typeof m.content === "string"
        ? m.content
        : m.content.map((part) => (part.type === "text" ? part.text : "")).join("\n"),
    )
    .filter(Boolean)
    .join("\n\n");

  type Block = Record<string, unknown>;
  const converted: { role: "user" | "assistant"; content: Block[] }[] = [];
  const push = (role: "user" | "assistant", blocks: Block[]) => {
    if (blocks.length === 0) return;
    const last = converted[converted.length - 1];
    if (last && last.role === role) last.content.push(...blocks);
    else converted.push({ role, content: [...blocks] });
  };
  const contentBlocks = (content: ChatMessage["content"]): Block[] => {
    if (typeof content === "string") {
      return content ? [{ type: "text", text: content }] : [];
    }
    const blocks: Block[] = [];
    for (const part of content) {
      if (part.type === "text") {
        if (part.text) blocks.push({ type: "text", text: part.text });
      } else {
        const match = /^data:([^;]+);base64,(.*)$/s.exec(part.image_url.url);
        if (match) {
          blocks.push({
            type: "image",
            source: { type: "base64", media_type: match[1], data: match[2] },
          });
        } else if (/^https?:\/\//.test(part.image_url.url)) {
          blocks.push({
            type: "image",
            source: { type: "url", url: part.image_url.url },
          });
        }
      }
    }
    return blocks;
  };

  for (const message of messages) {
    if (message.role === "system") continue;
    if (message.role === "tool") {
      push("user", [
        {
          type: "tool_result",
          tool_use_id: message.tool_call_id ?? "",
          content:
            typeof message.content === "string"
              ? message.content
              : contentBlocks(message.content),
        },
      ]);
      continue;
    }
    if (message.role === "assistant") {
      const blocks = contentBlocks(message.content);
      for (const call of message.tool_calls ?? []) {
        let input: unknown = {};
        try {
          input = JSON.parse(call.function.arguments || "{}") as unknown;
        } catch {
          input = { argumentos: call.function.arguments };
        }
        blocks.push({
          type: "tool_use",
          id: call.id,
          name: call.function.name,
          input: input && typeof input === "object" ? input : { valor: input },
        });
      }
      push("assistant", blocks.length > 0 ? blocks : [{ type: "text", text: "…" }]);
      continue;
    }
    push("user", contentBlocks(message.content));
  }
  if (converted.length === 0 || converted[0]?.role !== "user") {
    converted.unshift({ role: "user", content: [{ type: "text", text: "Olá" }] });
  }

  const out: Record<string, unknown> = {
    model: body.model,
    max_tokens: body.max_tokens ?? 8_192,
    messages: converted,
    stream: true,
  };
  if (system) out.system = system;
  if (typeof body.temperature === "number") out.temperature = body.temperature;
  if (tools.length > 0 && Array.isArray(body.tools)) {
    out.tools = tools.map((tool) => ({
      name: tool.function.name,
      description: tool.function.description ?? "",
      input_schema:
        tool.function.parameters && typeof tool.function.parameters === "object"
          ? tool.function.parameters
          : { type: "object", properties: {} },
    }));
  }
  return out;
}

/**
 * Limpa sintaxe interna de ferramenta que alguns modelos vazam no
 * texto final (<tool_call>, blocos tool_code, JSON de chamada solto).
 * Conservador: só remove marcadores inequívocos, nunca código normal.
 */
export function cleanModelText(text: string): string {
  let out = text;
  out = out.replace(/<tool_call>[\s\S]*?<\/tool_call>/gi, "");
  out = out.replace(/<function_calls>[\s\S]*?<\/function_calls>/gi, "");
  out = out.replace(/<invoke\b[^>]*>[\s\S]*?<\/invoke>/gi, "");
  out = out.replace(/```(?:tool_code|tool_call|function_call)\n[\s\S]*?```/gi, "");
  out = out.replace(
    /^\s*\{\s*"(?:name|tool|function)"\s*:\s*"[a-z0-9_]+"[\s\S]*?\}\s*$/gim,
    "",
  );
  out = out.replace(/\n{3,}/g, "\n\n");
  return out.trim();
}

// Saúde dos modelos neste aparelho, com prazo e motivo classificado:
// fora do catálogo (404), sem crédito (402), limite (429), chave
// (401/403, vale para o provedor inteiro), timeout, provedor fora do
// ar e resposta vazia ficam de castigo e o pré-voo pula direto — sem
// cascata lenta tentando os mesmos modelos mortos em todo chat.
// Cooldown de 404 vence quando o catálogo do provedor atualiza
// depois do castigo (o modelo pode ter voltado).
const HEALTH_KEY = "kaname-code:model-health-v2";
const HEALTH_KEY_V1 = "kaname-code:model-health-v1";
const PARAM_KEY = "kaname-code:model-params-v1";

export type ModelHealthCode =
  | "fora-do-catalogo"
  | "sem-credito"
  | "limite"
  | "chave"
  | "timeout"
  | "indisponivel"
  | "vazio"
  | "rede";

export interface ModelHealth {
  until: number;
  reason: string;
  code: ModelHealthCode;
  providerId: string;
  markedAt: number;
}

export function loadModelHealth(
  catalogUpdatedAt?: Record<string, number | null | undefined>,
): Record<string, ModelHealth> {
  try {
    const raw = localStorage.getItem(HEALTH_KEY) ?? localStorage.getItem(HEALTH_KEY_V1);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, Partial<ModelHealth>>;
    const now = Date.now();
    const alive: Record<string, ModelHealth> = {};
    for (const [id, health] of Object.entries(parsed)) {
      if (!health || typeof health.until !== "number" || health.until <= now) continue;
      const providerId = health.providerId ?? parseModelRef(id).providerId;
      const markedAt = health.markedAt ?? 0;
      const catalogAt = catalogUpdatedAt?.[providerId] ?? null;
      // catálogo novo depois do 404: o modelo merece outra chance
      if (health.code === "fora-do-catalogo" && catalogAt && catalogAt > markedAt) continue;
      alive[id] = {
        until: health.until,
        reason: health.reason ?? "indisponível há pouco",
        code: health.code ?? "indisponivel",
        providerId,
        markedAt,
      };
    }
    return alive;
  } catch {
    return {};
  }
}

function saveModelHealth(health: Record<string, ModelHealth>): void {
  try {
    localStorage.setItem(HEALTH_KEY, JSON.stringify(health));
  } catch {
    /* sem armazenamento: segue sem memória de saúde */
  }
}

function markUnhealthy(
  id: string,
  minutes: number,
  reason: string,
  code: ModelHealthCode,
): void {
  const health = loadModelHealth();
  health[id] = {
    until: Date.now() + minutes * 60_000,
    reason,
    code,
    providerId: parseModelRef(id).providerId,
    markedAt: Date.now(),
  };
  saveModelHealth(health);
}

/** Chave morta castiga o provedor inteiro, não modelo a modelo. */
function markProviderUnhealthy(
  chain: ORModel[],
  providerId: string,
  minutes: number,
  reason: string,
): void {
  const health = loadModelHealth();
  const now = Date.now();
  for (const model of chain) {
    if ((model.providerId ?? parseModelRef(model.id).providerId) !== providerId) continue;
    health[model.id] = {
      until: now + minutes * 60_000,
      reason,
      code: "chave",
      providerId,
      markedAt: now,
    };
  }
  saveModelHealth(health);
}

export function clearModelHealth(): void {
  try {
    localStorage.removeItem(HEALTH_KEY);
    localStorage.removeItem(HEALTH_KEY_V1);
  } catch {
    /* ignora */
  }
}

/** Classifica a falha e devolve o cooldown certo para ela. */
function cooldownForFailure(failure: RoundFailure): {
  minutes: number;
  code: ModelHealthCode;
} | null {
  if (failure.status === 404) return { minutes: 7 * 24 * 60, code: "fora-do-catalogo" };
  if (failure.status === 402) return { minutes: 6 * 60, code: "sem-credito" };
  if (failure.status === 429) return { minutes: 15, code: "limite" };
  if (failure.status === 401 || failure.status === 403) return { minutes: 60, code: "chave" };
  if (failure.status === 408 || failure.status === 504) return { minutes: 15, code: "timeout" };
  if (failure.status >= 500) return { minutes: 5, code: "indisponivel" };
  if (failure.status === 0) return { minutes: 3, code: "rede" };
  return null; // 400 de parâmetro/contexto não castiga o modelo
}

// Parâmetros que cada modelo já recusou (temperature, reasoning…):
// aprendido uma vez, adaptado em silêncio nas próximas — nada de
// nota visível repetida por parâmetro não suportado.
function loadLearnedParams(): Record<string, string[]> {
  try {
    const raw = localStorage.getItem(PARAM_KEY);
    return raw ? (JSON.parse(raw) as Record<string, string[]>) : {};
  } catch {
    return {};
  }
}

export function learnedUnsupportedParams(modelId: string): string[] {
  return loadLearnedParams()[modelId] ?? [];
}

function learnUnsupportedParam(modelId: string, param: string): void {
  try {
    const all = loadLearnedParams();
    const list = new Set(all[modelId] ?? []);
    list.add(param);
    all[modelId] = [...list];
    localStorage.setItem(PARAM_KEY, JSON.stringify(all));
  } catch {
    /* ignora */
  }
}

/**
 * Envia a conversa para UM modelo por vez, na ordem da cadeia — que pode
 * misturar provedores e a Kaname na posição que o usuário escolheu
 * (principal ou reserva). Fallback instantâneo nativo: qualquer falha de um modelo
 * (chave, limite, créditos, contexto, rede, provedor fora do ar,
 * resposta vazia ou primeiro token demorando demais) passa na hora
 * para o próximo da cadeia, com nota no terminal. Se já havia texto,
 * o próximo continua do ponto exato. Só o botão Parar interrompe.
 *
 * Com `tools`, o modelo pode pedir ferramentas no meio da resposta:
 * cada chamada executa via callbacks.onToolCall, o resultado volta
 * para o MESMO modelo e ele continua.
 */
export async function streamChat(
  chain: ORModel[],
  messages: ChatMessage[],
  gen: GenSettings,
  callbacks: StreamCallbacks,
  signal: AbortSignal,
  tools: ToolDef[] = [],
  options: StreamOptions = {},
): Promise<StreamResult> {
  if (chain.length === 0) throw new Error("A cadeia de modelos está vazia. Escolha um modelo em /modelos.");
  const fast = options.fast === true;
  const task = options.task ?? {};
  const requireTools = task.requireTools === true || tools.length > 0;
  const complex = task.complex === true;
  const artifactRequired = task.artifactRequired === true;
  const artifactToolAvailable = tools.some(
    (t) => t.function.name === "criar_artefato" || t.function.name === "construir_build",
  );
  // ---- pré-voo: pula inelegível NESTA execução, sem apagar a cadeia
  // salva nem reordenar as escolhas dele; um resumo compacto só.
  const savedChain = chain;
  const assessed = assessChain(savedChain, {
    catalogLoadedProviders: options.catalogLoadedProviders ?? [],
    catalogUpdatedAt: options.catalogUpdatedAt,
    resolveProvider: options.resolveProvider,
    requireTools: fast ? false : requireTools,
    complex,
  });
  chain = executionOrder(assessed);
  const preflightSkipped = assessed.filter((a) => !a.eligible);
  const preflightLastResort = assessed.filter((a) => a.eligible && a.lastResort);
  const skippedSummaryLines = [
    ...preflightSkipped.map(
      (a) =>
        `- ${displayModelId(a.model.id, a.model.name)}: ${a.issues.map((i) => i.label).join("; ")}`,
    ),
    ...preflightLastResort.map(
      (a) =>
        `- ${displayModelId(a.model.id, a.model.name)}: último recurso (${a.issues.map((i) => i.label).join("; ")})`,
    ),
  ];
  const attempts: StreamResult["attempts"] = preflightSkipped.map((a) => ({
    model: a.model.id,
    error: `pré-voo: ${a.issues.map((i) => i.label).join("; ")}`,
  }));
  let index = 0;
  let fullText = "";
  const servedModels: string[] = [];
  let totalPromptTokens: number | null = null;
  let totalCompletionTokens: number | null = null;
  let totalCostUsd: number | null = null;
  let lastError = "erro desconhecido";
  let lastTriedModel = "";
  // falhas durante a cascata viram UM resumo no fim, não uma nota por modelo
  const failureLog: { model: string; reason: string }[] = [];
  const deadProviders = new Set<string>();
  const toolCache = new Map<string, string>();
  const shownNotes = new Set<string>();
  let artifactCreated = false;
  let extraContinueInstruction = "";
  // orçamento da cascata: tentativas úteis e tempo de falha, nunca
  // minutos tentando dezenas de modelos (chat do Nexus AI)
  const startedAt = Date.now();
  const maxAttempts = fast ? 4 : complex ? 7 : 6;
  const cascadeBudgetMs = fast ? 45_000 : complex ? 100_000 : 75_000;
  let attemptsUsed = 0;
  let consecutiveTimeouts = 0;
  let skipWeakTier = false;

  const result = (incomplete = false): StreamResult => ({
    text: cleanModelText(fullText),
    servedModel: servedModels[servedModels.length - 1] ?? lastTriedModel ?? chain[0]?.id ?? "",
    servedModels,
    promptTokens: totalPromptTokens,
    completionTokens: totalCompletionTokens,
    costUsd: totalCostUsd,
    attempts,
    incomplete,
    artifactCreated,
    skippedSummary: skippedSummaryLines.join("\n"),
  });

  const failureSummaryText = (): string =>
    failureLog
      .map((f) => `- ${displayModelId(f.model)}: ${f.reason}`)
      .join("\n");

  /** Mensagem final clara: o chat nunca fica pendurado sem resposta. */
  const incompleteResult = (headline: string): StreamResult => {
    const details = [
      failureLog.length > 0 ? `Tentativas:\n${failureSummaryText()}` : "",
      skippedSummaryLines.length > 0
        ? `Pulados no pré-voo (sua cadeia salva continua intacta):\n${skippedSummaryLines.join("\n")}`
        : "",
    ]
      .filter(Boolean)
      .join("\n\n");
    const finalText =
      `${headline}\n\n` +
      (lastTriedModel
        ? `Último modelo tentado: ${displayModelId(lastTriedModel)}. `
        : "") +
      `Não apaguei nem reordenei sua cadeia salva. Toca em **Continuar a tarefa** aqui embaixo que eu retomo o mesmo pedido sem você reescrever nada` +
      (artifactRequired && !artifactCreated
        ? " — e só termino quando o artefato existir de verdade."
        : ".") +
      (details ? `\n\n${details}` : "");
    fullText = fullText.trim()
      ? `${fullText.trim()}\n\n---\n\n${finalText}`
      : finalText;
    return result(true);
  };

  if (preflightSkipped.length > 0 || preflightLastResort.length > 0) {
    const first = chain[0];
    callbacks.onNote(
      `Pré-voo da cadeia: ${preflightSkipped.length} modelo(s) pulado(s) nesta execução` +
        (preflightLastResort.length > 0
          ? `, ${preflightLastResort.length} como último recurso`
          : "") +
        (first ? ` → ${displayModelId(first.id, first.name)} começa` : "") +
        `\n⎿ ${skippedSummaryLines.join("\n⎿ ")}`,
      "warn",
      { expandable: true },
    );
  }
  if (chain.length === 0) {
    lastError = "nenhum modelo da cadeia estava utilizável nesta execução";
    return incompleteResult(
      "Não consegui começar: nenhum modelo da sua cadeia estava utilizável agora (fora do catálogo, sem chave, sem ferramentas, batch ou de castigo).",
    );
  }

  while (index < chain.length) {
    const model = chain[index];
    if (!model) break;
    const next = chain[index + 1] ?? null;
    const display = displayModelId(model.id, model.name);
    const provider =
      isKanameModelId(model.id) || isMagicallyModelId(model.id)
        ? null
        : (options.resolveProvider?.(model) ?? null);
    // orçamento da cascata: não começa tentativa nova além do limite
    if (attemptsUsed >= maxAttempts || (attemptsUsed > 0 && Date.now() - startedAt > cascadeBudgetMs)) {
      return incompleteResult(
        `Parei a cascata de fallback no limite (${attemptsUsed} tentativa(s) em ${Math.round((Date.now() - startedAt) / 1000)}s) para não ficar minutos tentando modelo atrás de modelo sem entregar.`,
      );
    }
    // provedor cuja chave morreu nesta execução: pula os outros dele
    const providerDead = provider !== null && deadProviders.has(provider.id);
    if (providerDead) {
      failureLog.push({ model: model.id, reason: "pulado: chave do provedor falhou nesta execução" });
      attempts.push({ model: model.id, error: "provedor sem chave válida" });
      index += 1;
      continue;
    }
    // depois de timeouts seguidos, salta o nível leve/free inteiro
    if (
      skipWeakTier &&
      !isKanameModelId(model.id) &&
      (modelTier(model) === "leve" || model.free) &&
      chain.slice(index + 1).some((m) => isKanameModelId(m.id) || modelTier(m) !== "leve")
    ) {
      failureLog.push({ model: model.id, reason: "pulado: salto de nível depois de timeouts seguidos" });
      attempts.push({ model: model.id, error: "salto de nível após timeouts" });
      index += 1;
      continue;
    }
    attemptsUsed += 1;
    lastTriedModel = model.id;
    let workingMessages: ChatMessage[] =
      fullText.length > 0 || extraContinueInstruction
        ? [
            ...messages,
            ...(fullText.length > 0
              ? [{ role: "assistant" as const, content: fullText }]
              : []),
            {
              role: "user" as const,
              content: extraContinueInstruction
                ? `${CONTINUE_PROMPT}\n\n${extraContinueInstruction}`
                : CONTINUE_PROMPT,
            },
          ]
        : [...messages];
    callbacks.onServedModel?.(model.id);

    let toolRounds = 0;
    let modelText = "";
    let servedModel = model.id;
    let finishReason: string | null = null;
    let failure: RoundFailure | null = null;
    let unavailable: { note: string; error: string } | null = null;
    let abortedWithText = false;
    let artifactNudges = 0;

    const executeToolCalls = async (
      text: string,
      toolCalls: ToolCall[],
    ): Promise<boolean> => {
      const onToolCall = callbacks.onToolCall;
      if (toolCalls.length === 0 || !onToolCall || tools.length === 0 || failure) {
        return false;
      }
      if (toolRounds >= 20) {
        callbacks.onNote(
          "Limite de 20 rodadas de ferramenta atingido — o modelo vai fechar a resposta com o que já tem",
          "warn",
        );
        modelText += text;
        workingMessages = [
          ...workingMessages,
          {
            role: "assistant",
            content: text,
            tool_calls: toolCalls.map((c) => ({
              id: c.id,
              type: "function" as const,
              function: { name: c.name, arguments: c.arguments },
            })),
          },
          ...toolCalls.map((c) => ({
            role: "tool" as const,
            tool_call_id: c.id,
            name: c.name,
            content: artifactRequired && !artifactCreated
            ? "Limite de chamadas de ferramenta atingido e o artefato ainda não existe. Chama criar_artefato AGORA com o código completo, sem pesquisar mais nada."
            : "Limite de chamadas de ferramenta atingido. Responda agora com o que você já sabe, sem chamar mais ferramentas.",
          })),
        ];
        toolRounds += 1;
        return true;
      }
      modelText += text;
      if (text && !modelText.endsWith("\n")) modelText += "\n\n";
      callbacks.onToken(fullText + modelText);
      const toolResults: ChatMessage[] = [];
      for (const call of toolCalls) {
        if (signal.aborted) {
          abortedWithText = true;
          break;
        }
        let resultText: string;
        const signature = `${call.name}:${call.arguments}`;
        const cached = toolCache.get(signature);
        if (cached !== undefined) {
          resultText = `Você já chamou ${call.name} com exatamente os mesmos argumentos neste turno e o resultado foi este (não repita a mesma chamada; muda a estratégia ou conclui a tarefa):\n\n${cached}`;
        } else {
          try {
            resultText = await onToolCall(call);
          } catch (err) {
            if (signal.aborted) {
              abortedWithText = true;
              break;
            }
            resultText = `Erro ao executar a ferramenta: ${err instanceof Error ? err.message : "erro desconhecido"}`;
          }
          // teto por resultado: contexto não estoura com plugin pesado
          if (resultText.length > 12_000) {
            resultText = `${resultText.slice(0, 12_000)}\n\n[resultado cortado pelo Kaname Code: ${resultText.length.toLocaleString("pt-BR")} caracteres no total — pede a parte que falta com uma chamada mais específica]`;
          }
          toolCache.set(signature, resultText);
        }
        if (
          (call.name === "criar_artefato" ||
            call.name === "atualizar_artefato" ||
            call.name === "construir_build") &&
          /Artefato (criado|atualizado)|abriu como artefato|site construído abriu/i.test(resultText)
        ) {
          artifactCreated = true;
        }
        toolResults.push({
          role: "tool",
          tool_call_id: call.id,
          name: call.name,
          content: resultText,
        });
      }
      if (abortedWithText) return false;
      workingMessages = [
        ...workingMessages,
        {
          role: "assistant",
          content: text,
          tool_calls: toolCalls.map((c) => ({
            id: c.id,
            type: "function" as const,
            function: { name: c.name, arguments: c.arguments },
          })),
        },
        ...toolResults,
      ];
      toolRounds += 1;
      return true;
    };

    // Pedido explícito de artefato só termina com artefato criado:
    // se o modelo pesquisou/planejou e parou, o app empurra ele uma
    // vez no mesmo turno; se ainda assim não criar, o próximo modelo
    // capaz continua a tarefa (ver sucesso sem artefato abaixo).
    const maybeArtifactNudge = (text: string): boolean => {
      if (!artifactRequired || artifactCreated || !artifactToolAvailable) return false;
      if (artifactNudges >= 1) return false;
      artifactNudges += 1;
      modelText += text;
      if (text && !modelText.endsWith("\n")) modelText += "\n\n";
      workingMessages = [
        ...workingMessages,
        { role: "assistant", content: text || "…" },
        {
          role: "user",
          content:
            "Você ainda NÃO criou o artefato pedido. Para de pesquisar/planejar e chama AGORA a ferramenta criar_artefato com o código completo e autocontido do que foi pedido (dashboard/site/app). Sem repositório selecionado ou citado, não chama API do GitHub nem inventa repo. A tarefa só termina depois que criar_artefato existir.",
        },
      ];
      return true;
    };

    // Uma chamada HTTP de streaming (formato OpenAI ou Anthropic), com
    // watchdog de primeiro token quando há próximo na cadeia e uma
    // segunda tentativa simplificada se o provedor recusar parâmetro.
    const runHttpRound = async (
      body: Record<string, unknown>,
    ): Promise<RoundResult> => {
      if (!provider) {
        throw {
          status: 0,
          detail: "provedor não configurado",
          reason: "provedor não configurado",
        } satisfies RoundFailure;
      }
      const base = provider.baseUrl.replace(/\/+$/, "");
      const path = provider.kind === "anthropic" ? "/messages" : "/chat/completions";
      const bases = [base];
      if (provider.id.startsWith("custom-") && !/\/v\d+(\.\d+)?$/i.test(base)) {
        bases.push(`${base}/v1`);
      }
      const headers: Record<string, string> = { "Content-Type": "application/json" };
      if (provider.kind === "anthropic") {
        headers["x-api-key"] = provider.apiKey;
        headers["anthropic-version"] = "2023-06-01";
        headers["anthropic-dangerous-direct-browser-access"] = "true";
      } else {
        if (provider.apiKey) headers.Authorization = `Bearer ${provider.apiKey}`;
        if (provider.kind === "openrouter") {
          headers["HTTP-Referer"] = "https://kaname-code.local";
          headers["X-Title"] = "Kaname Code";
        }
      }
      const payload =
        provider.kind === "anthropic" ? anthropicBody(body, tools) : body;

      // 400 de parâmetro: repete no MESMO modelo sem o parâmetro
      // recusado (e lembra disso), antes de cair para o próximo.
      const simplify = (detail: string): Record<string, unknown> | null => {
        const clone: Record<string, unknown> = { ...payload };
        const d = detail.toLowerCase();
        const named = [
          "temperature",
          "reasoning_effort",
          "reasoning",
          "max_completion_tokens",
          "max_tokens",
          "stream_options",
          "tool_choice",
          "provider",
        ].filter((key) => d.includes(key));
        let changed = false;
        if (named.length > 0) {
          for (const key of named) {
            if (key in clone) {
              delete clone[key];
              changed = true;
              learnUnsupportedParam(model.id, key);
            }
          }
          return changed ? clone : null;
        }
        if (/tool|function/.test(d) && "tools" in clone) {
          // tarefa que precisa de ferramentas não ganha nada sem elas:
          // melhor cair para o próximo modelo capaz
          if (requireTools) return null;
          delete clone.tools;
          delete clone.tool_choice;
          return clone;
        }
        for (const key of [
          "stream_options",
          "provider",
          "reasoning",
          "reasoning_effort",
          "temperature",
          "tool_choice",
        ]) {
          if (key in clone) {
            delete clone[key];
            changed = true;
          }
        }
        if ("max_completion_tokens" in clone) {
          clone.max_tokens = clone.max_completion_tokens;
          delete clone.max_completion_tokens;
          changed = true;
        }
        return changed ? clone : null;
      };

      let lastFailure: RoundFailure | null = null;
      for (let attempt = 0; attempt < bases.length + 1; attempt++) {
        const baseUrl = bases[Math.min(attempt, bases.length - 1)] ?? base;
        const attemptPayload: Record<string, unknown> | null =
          attempt === bases.length && lastFailure
            ? simplify(lastFailure.detail)
            : payload;
        if (attempt === bases.length && !attemptPayload) break;
        const controller = new AbortController();
        const onParentAbort = () => controller.abort();
        if (signal.aborted) controller.abort();
        else signal.addEventListener("abort", onParentAbort, { once: true });
        let timedOut = false;
        let watchdog: ReturnType<typeof setTimeout> | null = null;
        // primeiro token adaptativo: free/leve espera menos, elite
        // ganha fôlego; último da cadeia espera mais, mas nunca para
        // sempre — o chat sempre termina com resposta ou explicação
        const tier = modelTier(model);
        const firstTokenMs = fast
          ? 6_000
          : tier === "elite"
            ? 18_000
            : tier === "intermediario"
              ? 12_000
              : 8_000;
        const armWatchdog = (ms: number) => {
          if (watchdog) clearTimeout(watchdog);
          watchdog = setTimeout(
            () => {
              timedOut = true;
              controller.abort();
            },
            next ? ms : Math.round(ms * 1.8),
          );
        };
        const disarmWatchdog = () => {
          if (watchdog) clearTimeout(watchdog);
          watchdog = null;
        };
        try {
          armWatchdog(firstTokenMs);
          const res: Response = await fetch(`${baseUrl}${path}`, {
            method: "POST",
            signal: controller.signal,
            headers,
            body: JSON.stringify(attemptPayload),
          });
          if (!res.ok || !res.body) {
            let detail = "";
            try {
              detail = errorDetailFromJson((await res.json()) as unknown);
            } catch {
              detail = await res.text().catch(() => "");
            }
            lastFailure = {
              status: res.status,
              detail,
              reason: failureReason(res.status, detail),
            };
            // personalizado sem /v1: tenta o outro endereço; parâmetro
            // recusado: tenta simplificado; o resto cai no fallback
            const canTryNextBase = attempt < bases.length - 1 && res.status === 404;
            const canSimplify =
              attempt === bases.length - 1 &&
              (res.status === 400 || res.status === 422) &&
              simplify(detail) !== null;
            if (canTryNextBase || canSimplify) continue;
            throw lastFailure;
          }

          const reader = res.body.getReader();
          const decoder = new TextDecoder();
          let buffer = "";
          let text = "";
          let promptTokens: number | null = null;
          let completionTokens: number | null = null;
          let costUsd: number | null = null;
          let roundFinish: string | null = null;
          let roundServed = model.id;
          let streamFailure: RoundFailure | null = null;
          const toolParts = new Map<
            number,
            { id: string; name: string; arguments: string }
          >();
          const anthropicBlocks = new Map<
            number,
            { id: string; name: string; arguments: string }
          >();
          let meaningful = false;
          const markMeaningful = () => {
            if (!meaningful) {
              meaningful = true;
              // começou a responder: watchdog vira anti-stall (45s
              // sem nenhum pedaço = conexão pendurada)
              armWatchdog(45_000);
            }
          };

          const handleOpenAiChunk = (chunk: Record<string, unknown>) => {
            const chunkError = chunk.error;
            if (chunkError) {
              const detail = errorDetailFromJson(chunk);
              const code =
                chunkError && typeof chunkError === "object"
                  ? Number((chunkError as Record<string, unknown>).code) || 500
                  : 500;
              streamFailure = { status: code, detail, reason: failureReason(code, detail) };
              return;
            }
            if (typeof chunk.model === "string" && chunk.model) {
              roundServed = `${provider.id}::${chunk.model.replace(/^models\//, "")}`;
              callbacks.onServedModel?.(roundServed);
            }
            const choices = Array.isArray(chunk.choices) ? chunk.choices : [];
            const choice = (choices[0] ?? {}) as Record<string, unknown>;
            const delta = (choice.delta ?? choice.message ?? {}) as Record<string, unknown>;
            const content = delta.content;
            let piece = "";
            if (typeof content === "string") piece = content;
            else if (Array.isArray(content)) {
              piece = content
                .map((part) => {
                  const record = (part ?? {}) as Record<string, unknown>;
                  return typeof record.text === "string" ? record.text : "";
                })
                .join("");
            }
            if (piece) {
              markMeaningful();
              text += piece;
              callbacks.onToken(fullText + modelText + text);
            }
            const rawCalls = Array.isArray(delta.tool_calls) ? delta.tool_calls : [];
            rawCalls.forEach((rawCall, position) => {
              const call = (rawCall ?? {}) as Record<string, unknown>;
              const idx = typeof call.index === "number" ? call.index : position;
              const current = toolParts.get(idx) ?? { id: "", name: "", arguments: "" };
              if (typeof call.id === "string" && call.id) current.id = call.id;
              const fn = (call.function ?? {}) as Record<string, unknown>;
              if (typeof fn.name === "string" && fn.name) {
                // alguns provedores repetem o nome inteiro a cada pedaço
                if (!current.name || fn.name.startsWith(current.name)) current.name = fn.name;
                else if (!current.name.startsWith(fn.name)) current.name += fn.name;
              }
              const args = fn.arguments;
              if (typeof args === "string") current.arguments += args;
              else if (args && typeof args === "object") {
                current.arguments = JSON.stringify(args);
              }
              toolParts.set(idx, current);
              if (current.name) markMeaningful();
            });
            if (typeof choice.finish_reason === "string") {
              roundFinish = choice.finish_reason;
            }
            const usage = (chunk.usage ?? {}) as Record<string, unknown>;
            const prompt = usage.prompt_tokens ?? usage.input_tokens;
            const completion = usage.completion_tokens ?? usage.output_tokens;
            if (typeof prompt === "number") promptTokens = prompt;
            if (typeof completion === "number") completionTokens = completion;
            if (typeof usage.cost === "number") costUsd = usage.cost;
          };

          const handleAnthropicChunk = (chunk: Record<string, unknown>) => {
            const type = typeof chunk.type === "string" ? chunk.type : "";
            if (type === "error") {
              const detail = errorDetailFromJson(chunk);
              streamFailure = { status: 500, detail, reason: failureReason(500, detail) };
              return;
            }
            if (type === "message_start") {
              const message = (chunk.message ?? {}) as Record<string, unknown>;
              if (typeof message.model === "string" && message.model) {
                roundServed = `${provider.id}::${message.model}`;
                callbacks.onServedModel?.(roundServed);
              }
              const usage = (message.usage ?? {}) as Record<string, unknown>;
              if (typeof usage.input_tokens === "number") promptTokens = usage.input_tokens;
              if (typeof usage.output_tokens === "number") {
                completionTokens = usage.output_tokens;
              }
            } else if (type === "content_block_start") {
              const idx = typeof chunk.index === "number" ? chunk.index : 0;
              const block = (chunk.content_block ?? {}) as Record<string, unknown>;
              if (block.type === "tool_use") {
                anthropicBlocks.set(idx, {
                  id: typeof block.id === "string" ? block.id : "",
                  name: typeof block.name === "string" ? block.name : "",
                  arguments: "",
                });
                markMeaningful();
              }
            } else if (type === "content_block_delta") {
              const idx = typeof chunk.index === "number" ? chunk.index : 0;
              const delta = (chunk.delta ?? {}) as Record<string, unknown>;
              if (delta.type === "text_delta" && typeof delta.text === "string") {
                markMeaningful();
                text += delta.text;
                callbacks.onToken(fullText + modelText + text);
              } else if (
                delta.type === "input_json_delta" &&
                typeof delta.partial_json === "string"
              ) {
                const current = anthropicBlocks.get(idx);
                if (current) current.arguments += delta.partial_json;
              }
            } else if (type === "message_delta") {
              const delta = (chunk.delta ?? {}) as Record<string, unknown>;
              if (typeof delta.stop_reason === "string") {
                roundFinish =
                  delta.stop_reason === "max_tokens"
                    ? "length"
                    : delta.stop_reason === "tool_use"
                      ? "tool_calls"
                      : "stop";
              }
              const usage = (chunk.usage ?? {}) as Record<string, unknown>;
              if (typeof usage.output_tokens === "number") {
                completionTokens = usage.output_tokens;
              }
            }
          };

          try {
            for (;;) {
              const { done, value } = await reader.read();
              if (done) break;
              if (meaningful) armWatchdog(45_000);
              buffer += decoder.decode(value, { stream: true });
              const lines = buffer.split("\n");
              buffer = lines.pop() ?? "";
              for (const line of lines) {
                const trimmed = line.trim();
                if (!trimmed.startsWith("data:")) continue;
                const data = trimmed.slice(5).trim();
                if (!data || data === "[DONE]") continue;
                try {
                  const chunk = JSON.parse(data) as Record<string, unknown>;
                  if (provider.kind === "anthropic") handleAnthropicChunk(chunk);
                  else handleOpenAiChunk(chunk);
                } catch {
                  /* linha parcial do SSE: ignora */
                }
              }
            }
          } catch (err) {
            if (signal.aborted) throw new Error("__aborted__");
            if (timedOut && !text && toolParts.size === 0 && anthropicBlocks.size === 0) {
              throw {
                status: 408,
                detail: "primeiro token demorou demais",
                reason: "demorou demais para começar a responder (timeout de primeiro token)",
              } satisfies RoundFailure;
            }
            if (text || timedOut) {
              // cortou no meio com texto: devolve o parcial e o
              // fallback continua de onde parou
              streamFailure = {
                status: 0,
                detail: err instanceof Error ? err.message : "stream cortou",
                reason: "a conexão cortou no meio da resposta",
              };
            } else {
              throw {
                status: 0,
                detail: err instanceof Error ? err.message : "falha de rede",
                reason: "falha de rede/CORS ao falar com o provedor",
              } satisfies RoundFailure;
            }
          }
          if (streamFailure && !text && toolParts.size === 0 && anthropicBlocks.size === 0) {
            throw streamFailure;
          }
          if (streamFailure) {
            // texto parcial + erro: sinaliza pelo finishReason especial
            roundFinish = "__stream_error__";
            lastFailure = streamFailure;
          }
          const toolCalls: ToolCall[] = [
            ...[...toolParts.entries()].sort((a, b) => a[0] - b[0]).map(([idx, part]) => ({
              id: part.id || `call_${toolRounds}_${idx}`,
              name: part.name,
              arguments: part.arguments || "{}",
            })),
            ...[...anthropicBlocks.entries()].sort((a, b) => a[0] - b[0]).map(([idx, part]) => ({
              id: part.id || `call_${toolRounds}_a${idx}`,
              name: part.name,
              arguments: part.arguments || "{}",
            })),
          ].filter((c) => c.name);
          return {
            text,
            toolCalls,
            finishReason: roundFinish,
            servedModel: roundServed,
            promptTokens,
            completionTokens,
            costUsd,
          };
        } catch (err) {
          if (signal.aborted) throw new Error("__aborted__");
          if (timedOut) {
            throw {
              status: 408,
              detail: "primeiro token demorou demais",
              reason: "demorou demais para começar a responder (timeout de primeiro token)",
            } satisfies RoundFailure;
          }
          if (
            err &&
            typeof err === "object" &&
            "status" in err &&
            "reason" in err
          ) {
            throw err;
          }
          throw {
            status: 0,
            detail: err instanceof Error ? err.message : "falha de rede",
            reason: "falha de rede/CORS ao falar com o provedor",
          } satisfies RoundFailure;
        } finally {
          disarmWatchdog();
          signal.removeEventListener("abort", onParentAbort);
        }
      }
      throw lastFailure ?? {
        status: 0,
        detail: "falha desconhecida",
        reason: "falhou sem explicação do provedor",
      };
    };

    // rounds: resposta → (ferramenta → resposta)* no mesmo modelo
    for (;;) {
      const { body, notes } = adaptRequest(model, workingMessages, gen, tools, {
        provider,
        fast,
      });
      for (const note of notes) {
        if (shownNotes.has(note)) continue;
        shownNotes.add(note);
        callbacks.onNote(note, "info");
      }

      if (isMagicallyModelId(model.id)) {
        // Modelo local do usuário: responde ele mesmo, no aparelho.
        // Sem download ou com erro, o fallback avisa e passa adiante —
        // nenhum outro modelo se passa por ele.
        if (!callbacks.runMagically) {
          unavailable = {
            note: "Kaname Magically Mini 1 indisponível nesta versão do app",
            error: "O Kaname Magically Mini 1 não está disponível nesta versão do app.",
          };
          break;
        }
        try {
          const turn = await callbacks.runMagically({
            messages: body.messages as ChatMessage[],
            signal,
            onToken: (partial) =>
              callbacks.onToken(fullText + modelText + partial),
          });
          servedModel = model.id;
          finishReason = "stop";
          if (totalCostUsd === null) totalCostUsd = 0;
          modelText += turn.text ?? "";
        } catch (err) {
          if (signal.aborted) {
            if (modelText) {
              abortedWithText = true;
              break;
            }
            throw new Error("__aborted__");
          }
          const detail =
            err instanceof Error ? err.message : "erro desconhecido";
          unavailable = {
            note: `Kaname Magically Mini 1 não respondeu agora (${detail})`,
            error: detail,
          };
        }
        break;
      }

      if (isKanameModelId(model.id)) {
        if (!callbacks.runKaname) {
          unavailable = {
            note: "Kaname indisponível nesta versão do app",
            error: "O modelo extra Kaname não está disponível nesta versão do app.",
          };
          break;
        }
        let text = "";
        let toolCalls: ToolCall[] = [];
        try {
          const turnPromise = callbacks.runKaname({
            messages: body.messages as ChatMessage[],
            tools,
            signal,
          });
          const turn = await Promise.race([
            turnPromise,
            new Promise<never>((_, reject) =>
              setTimeout(
                () => reject(new Error("__kaname_timeout__")),
                fast ? 20_000 : next ? 60_000 : 90_000,
              ),
            ),
          ]);
          text = turn.text ?? "";
          toolCalls = (turn.toolCalls ?? []).filter((c) => c.name);
        } catch (err) {
          if (signal.aborted) {
            if (modelText) {
              abortedWithText = true;
              break;
            }
            throw new Error("__aborted__");
          }
          const detail =
            err instanceof Error && err.message === "__kaname_timeout__"
              ? "demorou demais para começar a responder (timeout)"
              : err instanceof Error
                ? err.message
                : "erro desconhecido";
          unavailable = {
            note: `Kaname não conseguiu responder agora (${detail})`,
            error: detail,
          };
          break;
        }
        servedModel = model.id;
        finishReason = "stop";
        if (totalCostUsd === null) totalCostUsd = 0;
        if (text) callbacks.onToken(fullText + modelText + text);
        if (await executeToolCalls(text, toolCalls)) continue;
        if (abortedWithText) break;
        if (maybeArtifactNudge(text)) continue;
        if (!modelText.endsWith(text)) modelText += text;
        break;
      }

      if (!provider) {
        unavailable = {
          note: `${display} está num provedor que não existe mais neste aparelho`,
          error: `${display} está num provedor removido. Escolha outro modelo em /modelos ou recrie o provedor em /provedores.`,
        };
        break;
      }
      if (provider.requiresKey && !provider.apiKey) {
        unavailable = {
          note: `${display} precisa da chave do ${provider.label} (não conectada neste aparelho)`,
          error: `${display} precisa da chave do ${provider.label} — conecta em /provedores ou usa a Kaname como principal em /modelos (extras), que ela responde sem chave.`,
        };
        break;
      }

      let round: RoundResult;
      try {
        round = await runHttpRound(body);
      } catch (err) {
        if (signal.aborted || (err instanceof Error && err.message === "__aborted__")) {
          if (modelText) {
            abortedWithText = true;
            break;
          }
          throw new Error("__aborted__");
        }
        failure = err as RoundFailure;
        break;
      }
      servedModel = round.servedModel;
      finishReason = round.finishReason;
      if (round.promptTokens !== null) {
        totalPromptTokens = (totalPromptTokens ?? 0) + round.promptTokens;
      }
      if (round.completionTokens !== null) {
        totalCompletionTokens = (totalCompletionTokens ?? 0) + round.completionTokens;
      }
      let roundCost = round.costUsd;
      if (
        roundCost === null &&
        model.priceKnown &&
        round.promptTokens !== null &&
        round.completionTokens !== null
      ) {
        roundCost =
          round.promptTokens * model.promptPrice +
          round.completionTokens * model.completionPrice;
      }
      if (roundCost !== null) totalCostUsd = (totalCostUsd ?? 0) + roundCost;
      if (finishReason === "__stream_error__") {
        failure = {
          status: 0,
          detail: "stream cortou no meio",
          reason: "a conexão cortou no meio da resposta",
        };
        modelText += round.text;
        break;
      }
      if (await executeToolCalls(round.text, round.toolCalls)) continue;
      if (abortedWithText) break;
      if (maybeArtifactNudge(round.text)) continue;
      if (!modelText.endsWith(round.text)) modelText += round.text;
      break;
    }

    if (abortedWithText) {
      fullText += modelText.replace(/\n\n$/, "");
      if (modelText && !servedModels.includes(servedModel)) servedModels.push(servedModel);
      return result();
    }

    // Troca de modelo sem nota por modelo: o resumo compacto sai
    // uma vez, quando alguém assume ou quando a cascata termina.
    const goNext = (reason: string): boolean => {
      if (!next) return false;
      if (attemptsUsed >= maxAttempts) return false;
      if (Date.now() - startedAt > cascadeBudgetMs) return false;
      callbacks.onFallback?.(model.id, next.id, reason);
      index += 1;
      return true;
    };

    const noteCascadeSummary = (assumedBy: string) => {
      if (failureLog.length === 0) return;
      callbacks.onNote(
        `Troquei de modelo ${failureLog.length} vez(es) até ${displayModelId(assumedBy)} assumir\n⎿ ${failureLog
          .map((f) => `${displayModelId(f.model)}: ${f.reason}`)
          .join("\n⎿ ")}`,
        "warn",
        { expandable: true },
      );
    };

    if (unavailable) {
      lastError = unavailable.error;
      attempts.push({ model: model.id, error: unavailable.note });
      failureLog.push({ model: model.id, reason: unavailable.note });
      if (/timeout|demorou demais/i.test(unavailable.note)) {
        consecutiveTimeouts += 1;
        if (consecutiveTimeouts >= 2) skipWeakTier = true;
      }
      if (modelText) {
        fullText += modelText.replace(/\n\n$/, "");
        if (!servedModels.includes(servedModel)) servedModels.push(servedModel);
      }
      if (goNext(unavailable.note)) continue;
      return incompleteResult(
        artifactRequired && !artifactCreated
          ? "Não consegui entregar o artefato pedido nesta execução."
          : "Não consegui terminar a resposta nesta execução.",
      );
    }

    if (failure) {
      const cooldown = cooldownForFailure(failure);
      if (cooldown) {
        if (cooldown.code === "chave" && provider) {
          deadProviders.add(provider.id);
          markProviderUnhealthy(savedChain, provider.id, cooldown.minutes, failure.reason);
        } else {
          markUnhealthy(model.id, cooldown.minutes, failure.reason, cooldown.code);
        }
      }
      if (failure.status === 408 || failure.status === 504) {
        consecutiveTimeouts += 1;
        if (consecutiveTimeouts >= 2) skipWeakTier = true;
      } else {
        consecutiveTimeouts = 0;
      }
      lastError = friendlyError(failure.status, failure.detail, provider?.label ?? "Provedor");
      attempts.push({ model: model.id, error: lastError });
      failureLog.push({ model: model.id, reason: failure.reason });
      if (modelText) {
        fullText += modelText.replace(/\n\n$/, "");
        if (!servedModels.includes(servedModel)) servedModels.push(servedModel);
      }
      if (goNext(failure.reason)) continue;
      return incompleteResult(
        artifactRequired && !artifactCreated
          ? "Não consegui entregar o artefato pedido nesta execução."
          : modelText
            ? "A resposta cortou no meio e não sobrou modelo capaz dentro do orçamento da cascata."
            : "Nenhum modelo capaz conseguiu responder dentro do orçamento da cascata.",
      );
    }

    if (!modelText && finishReason !== "length") {
      attempts.push({ model: model.id, error: "Resposta vazia" });
      lastError = `${display} respondeu vazio`;
      failureLog.push({ model: model.id, reason: "respondeu vazio" });
      markUnhealthy(model.id, 10, "respondeu vazio", "vazio");
      if (goNext("respondeu vazio")) continue;
      return incompleteResult("Os modelos tentados responderam vazio nesta execução.");
    }

    attempts.push({ model: model.id });
    fullText += modelText.replace(/\n\n$/, "");
    if (!servedModels.includes(servedModel)) servedModels.push(servedModel);
    consecutiveTimeouts = 0;

    // Artefato explícito sem artefato criado não é entrega: próximo
    // modelo capaz continua a mesma tarefa com instrução direta.
    if (artifactRequired && !artifactCreated && artifactToolAvailable) {
      failureLog.push({
        model: model.id,
        reason: "terminou sem chamar criar_artefato",
      });
      extraContinueInstruction =
        "O modelo anterior terminou sem criar o artefato. Chama AGORA criar_artefato com o código completo e autocontido do pedido original. Não pesquisa na internet, não chama API do GitHub sem repo selecionado/citado e não entrega só plano/texto: a tarefa só termina com o artefato criado.";
      if (goNext("terminou sem criar o artefato")) continue;
      return incompleteResult(
        "O modelo respondeu, mas não criou o artefato pedido — então não considero a tarefa entregue.",
      );
    }

    if (finishReason === "length") {
      failureLog.push({ model: model.id, reason: "esgotou os tokens de saída" });
      if (goNext("esgotou os tokens de saída")) continue;
      return incompleteResult(
        "A resposta cortou porque os tokens de saída esgotaram e não sobrou modelo capaz dentro do orçamento.",
      );
    }
    noteCascadeSummary(servedModel);
    return result();
  }

  return incompleteResult(
    `Todos os modelos utilizáveis da cadeia falharam nesta execução. Último erro: ${lastError}.`,
  );
}

// ---------- @olhos / @gerar-imagem / @codigo-para-midia ----------

/** Melhor modelo de visão para o @olhos: grátis primeiro, sem Muse. */
export function pickVisionModel(models: ORModel[]): ORModel | null {
  const vision = models.filter(
    (m) =>
      m.inputModalities.includes("image") &&
      m.outputModalities.includes("text") &&
      !m.outputModalities.includes("image") &&
      !isMuseModelId(m.id),
  );
  if (vision.length === 0) return null;
  return [...vision].sort((a, b) => {
    if (a.free !== b.free) return a.free ? -1 : 1;
    return modelScore(b) - modelScore(a);
  })[0] ?? null;
}

/** Modelo que gera imagem mais barato do catálogo (sem roteadores auto). */
export function pickImageModel(models: ORModel[]): ORModel | null {
  const gens = models.filter(
    (m) =>
      m.outputModalities.includes("image") &&
      !(m.remoteId ?? m.id).startsWith("openrouter/") &&
      !isMuseModelId(m.id),
  );
  if (gens.length === 0) return null;
  return [...gens].sort((a, b) => a.promptPrice - b.promptPrice)[0] ?? null;
}

async function orPost(apiKey: string, body: Record<string, unknown>): Promise<unknown> {
  const res = await fetch(`${BASE}/chat/completions`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
      "HTTP-Referer": "https://kaname-code.local",
      "X-Title": "Kaname Code",
    },
    body: JSON.stringify(body),
  });
  const json = (await res.json().catch(() => null)) as
    | { error?: { message?: string }; choices?: unknown[] }
    | null;
  if (!res.ok) {
    const detail = json?.error?.message ?? `OpenRouter respondeu ${res.status}`;
    throw new Error(friendlyError(res.status, detail));
  }
  return json;
}

/**
 * @olhos: um modelo de visão analisa as imagens/quadros de vídeo e
 * devolve uma descrição detalhada em texto, para qualquer modelo (até
 * sem visão) trabalhar com o anexo como se tivesse enxergado.
 */
export async function describeImages(
  apiKey: string,
  visionModel: ORModel,
  images: { name: string; dataUrl: string }[],
  question: string,
): Promise<string> {
  const parts: ContentPart[] = [
    {
      type: "text",
      text: `Você é os olhos do Kaname Code. Analise ${images.length > 1 ? "estas imagens (quadros de um vídeo ou anexos)" : "esta imagem"} em português, com detalhe útil para programação/design: o que aparece, textos visíveis (transcreva), cores, layout, posição dos elementos, erros ou problemas visíveis. Pedido do usuário: "${question || "descreva o anexo"}". Seja completo e objetivo; outro modelo vai trabalhar só com a sua descrição.`,
    },
   ...images.slice(0, 8).map((img) => ({
      type: "image_url" as const,
      image_url: { url: img.dataUrl },
    })),
  ];
  const json = (await orPost(apiKey, {
    model: visionModel.remoteId ?? visionModel.id,
    messages: [{ role: "user", content: parts }],
    stream: false,
  })) as { choices?: { message?: { content?: string } }[] };
  const text = json.choices?.[0]?.message?.content?.trim();
  if (!text) throw new Error("o modelo de visão respondeu vazio");
  return text;
}

/** @gerar-imagem: gera uma imagem de verdade com modelo do OpenRouter. */
export async function generateImage(
  apiKey: string,
  imageModel: ORModel,
  prompt: string,
): Promise<{ dataUrl: string; text: string }> {
  const json = (await orPost(apiKey, {
    model: imageModel.remoteId ?? imageModel.id,
    messages: [{ role: "user", content: prompt }],
    modalities: ["image", "text"],
    stream: false,
  })) as {
    choices?: {
      message?: {
        content?: string;
        images?: { image_url?: { url?: string }; url?: string }[];
      };
    }[];
  };
  const message = json.choices?.[0]?.message;
  const url = message?.images?.[0]?.image_url?.url ?? message?.images?.[0]?.url;
  if (!url) throw new Error("o modelo de imagem não devolveu imagem (pode faltar crédito — gerar imagem é pago no OpenRouter)");
  return { dataUrl: url, text: message?.content ?? "" };
}

/** @codigo-para-midia (áudio): narra texto/código com modelo de áudio. */
export async function generateAudio(
  apiKey: string,
  models: ORModel[],
  text: string,
): Promise<{ dataUrl: string; modelId: string }> {
  const audioModel =
    models.find((m) => (m.remoteId ?? m.id) === "openai/gpt-audio-mini") ??
    models.find((m) => m.outputModalities.includes("audio") && !isMuseModelId(m.id));
  if (!audioModel) throw new Error("nenhum modelo de áudio no catálogo do OpenRouter");
  const json = (await orPost(apiKey, {
    model: audioModel.remoteId ?? audioModel.id,
    messages: [
      {
        role: "system",
        content: "Você é um narrador em português brasileiro. Leia o texto do usuário em voz alta, de forma clara e natural, sem adicionar nada.",
      },
      { role: "user", content: text.slice(0, 4000) },
    ],
    modalities: ["text", "audio"],
    audio: { voice: "alloy", format: "mp3" },
    stream: false,
  })) as {
    choices?: { message?: { audio?: { data?: string }; content?: string } }[];
  };
  const data = json.choices?.[0]?.message?.audio?.data;
  if (!data) throw new Error("o modelo de áudio não devolveu áudio (pode faltar crédito no OpenRouter)");
  return { dataUrl: `data:audio/mpeg;base64,${data}`, modelId: audioModel.id };
}
