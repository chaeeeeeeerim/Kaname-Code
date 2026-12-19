// Kaname Magically Mini 1 — o modelo PRÓPRIO do Kaname Code.
//
// O que ele é, sem maquiagem: um modelo de linguagem pequeno e aberto
// (base Qwen2.5-Coder-0.5B-Instruct, Apache-2.0) quantizado em GGUF
// Q4_K_M (~491 MB; variante leve Q4_0, ~429 MB; variante Mini na base
// SmolLM2-360M-Instruct, ~271 MB, para aparelho sem espaço/quota),
// rodando 100% LOCAL no aparelho via llama.cpp compilado para
// WebAssembly (wllama).
// Depois do download ele responde sem internet, sem chave e sem
// créditos — e quem responde é ele mesmo: nenhum outro modelo
// (Kaname assistente, Muse ou provedor) se passa por ele aqui.
//
// A adaptação ao Kaname Code vem do ambiente de treino separado
// (painel Magically): exemplos de código, diálogo e coragem +
// leituras da web. Na inferência, os exemplos aprovados mais
// parecidos com a pergunta entram como memória de exemplos
// (few-shot); o mesmo acervo exporta como dataset JSONL para
// fine-tune de verdade das próximas versões. Exemplo guardado não
// muda peso sozinho — e a interface fala isso sem fingir.

import type { ChatMessage } from "./openrouter";

export const MAGICALLY_NAME = "Kaname Magically Mini 1";

export type MagicallyVariantId = "padrao" | "leve" | "mini";

export interface MagicallyVariant {
  id: MagicallyVariantId;
  label: string;
  /** Repositório no Hugging Face de onde o arquivo baixa. */
  repo: string;
  file: string;
  bytes: number;
  note: string;
}

export const MAGICALLY_VARIANTS: MagicallyVariant[] = [
  {
    id: "padrao",
    label: "Padrão Q4_K_M",
    repo: "Qwen/Qwen2.5-Coder-0.5B-Instruct-GGUF",
    file: "qwen2.5-coder-0.5b-instruct-q4_k_m.gguf",
    bytes: 491_400_064,
    note: "Melhor qualidade dentro do limite de ~500 MB.",
  },
  {
    id: "leve",
    label: "Leve Q4_0",
    repo: "Qwen/Qwen2.5-Coder-0.5B-Instruct-GGUF",
    file: "qwen2.5-coder-0.5b-instruct-q4_0.gguf",
    bytes: 428_730_240,
    note: "Menor e mais rápido em aparelho fraco, um pouco menos preciso.",
  },
  {
    id: "mini",
    label: "Mini Q4_K_M",
    repo: "bartowski/SmolLM2-360M-Instruct-GGUF",
    file: "SmolLM2-360M-Instruct-Q4_K_M.gguf",
    bytes: 270_590_880,
    note: "Base SmolLM2-360M: bem menor, cabe onde as outras não cabem. Mais fraco em código.",
  },
];

export const MAGICALLY_HF_REPO = "Qwen/Qwen2.5-Coder-0.5B-Instruct-GGUF";

const WLLAMA_CDN = "https://cdn.jsdelivr.net/npm/@wllama/wllama@2.3.1/esm";

export type MagicallyStatus =
  | { state: "nao-baixado" }
  | { state: "baixando"; loaded: number; total: number }
  | { state: "carregando" }
  | { state: "pronto"; variant: MagicallyVariant }
  | { state: "erro"; message: string };

interface MagicallyCacheEntry {
  name: string;
  size: number;
  metadata?: { originalURL?: string; originalSize?: number };
}

interface WllamaInstance {
  loadModelFromHF: (
    repo: string,
    file: string,
    config?: Record<string, unknown>,
  ) => Promise<void>;
  loadModel: (
    blobs: Blob[],
    config?: Record<string, unknown>,
  ) => Promise<void>;
  createChatCompletion: (
    messages: { role: string; content: string }[],
    options?: Record<string, unknown>,
  ) => Promise<string>;
  exit: () => Promise<void>;
  cacheManager?: {
    list: () => Promise<MagicallyCacheEntry[]>;
    deleteMany: (
      predicate: (entry: MagicallyCacheEntry) => boolean,
    ) => Promise<void>;
    clear: () => Promise<void>;
  };
}

let instance: WllamaInstance | null = null;
let loadedVariant: MagicallyVariant | null = null;
let loadingPromise: Promise<WllamaInstance> | null = null;

async function createWllama(): Promise<WllamaInstance> {
  // import dinâmico do CDN: o runtime (WASM) só baixa quando o
  // usuário abre o Magically, sem pesar o app inteiro.
  const moduleUrl = `${WLLAMA_CDN}/index.js`;
  const mod = (await import(/* @vite-ignore */ moduleUrl)) as {
    Wllama: new (
      paths: Record<string, string>,
      config?: Record<string, unknown>,
    ) => WllamaInstance;
  };
  return new mod.Wllama(
    {
      "single-thread/wllama.wasm": `${WLLAMA_CDN}/single-thread/wllama.wasm`,
      "multi-thread/wllama.wasm": `${WLLAMA_CDN}/multi-thread/wllama.wasm`,
    },
    { allowOffline: true, suppressNativeLog: true },
  );
}

// ---------- espaço no aparelho (OPFS) ----------
//
// O erro que o Andrew viu ("No space available for this operation")
// acontece quando a quota de armazenamento do app no aparelho não
// comporta o arquivo — e o download incompleto ficava guardado
// ocupando espaço, invisível e sem botão para limpar, fazendo a
// próxima tentativa falhar ainda mais cedo. Por isso aqui:
// 1. antes de baixar, limpa download incompleto e as outras
//    variantes (só uma variante fica guardada por vez);
// 2. confere o espaço livre estimado ANTES de baixar, para não
//    gastar internet num download que não vai caber;
// 3. se faltar espaço mesmo assim, apaga o parcial e explica com
//    números, oferecendo a variante Mini e o modo sem guardar
//    (baixa e roda na memória, sem ocupar armazenamento).

function fmtMB(bytes: number): string {
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function isMagicallySpaceError(err: unknown): boolean {
  const message = err instanceof Error ? err.message : String(err ?? "");
  return /no space|quota|not enough space|storage.*(full|exceeded)|espaço insuficiente/i.test(
    message,
  );
}

function entryVariantId(entry: MagicallyCacheEntry): MagicallyVariantId | null {
  const haystack = `${entry.name} ${entry.metadata?.originalURL ?? ""}`;
  const found = MAGICALLY_VARIANTS.find((variant) =>
    haystack.includes(variant.file),
  );
  return found?.id ?? null;
}

async function listCacheEntries(): Promise<MagicallyCacheEntry[]> {
  try {
    const probe = instance ?? (await createWllama());
    return (await probe.cacheManager?.list()) ?? [];
  } catch {
    return [];
  }
}

/**
 * Apaga entradas do cache e espera o espaço liberar de verdade
 * (o deleteMany do wllama não aguarda o removeEntry). Devolve
 * quantos bytes foram liberados.
 */
async function deleteCacheEntries(
  predicate: (entry: MagicallyCacheEntry) => boolean,
): Promise<number> {
  const before = await listCacheEntries();
  const targets = before.filter(predicate);
  if (targets.length === 0) return 0;
  const freed = targets.reduce((sum, entry) => sum + entry.size, 0);
  const probe = instance ?? (await createWllama().catch(() => null));
  await probe?.cacheManager?.deleteMany(predicate).catch(() => undefined);
  // confirma a remoção; se sobrar algo, remove direto do OPFS
  for (let attempt = 0; attempt < 12; attempt += 1) {
    const remaining = (await listCacheEntries()).filter(predicate);
    if (remaining.length === 0) return freed;
    if (attempt === 5) {
      try {
        const root = await navigator.storage.getDirectory();
        const cacheDir = await root.getDirectoryHandle("cache");
        for (const entry of remaining) {
          await cacheDir.removeEntry(entry.name).catch(() => undefined);
          await cacheDir
            .removeEntry(`__metadata__${entry.name}`)
            .catch(() => undefined);
        }
      } catch {
        // sem OPFS direto: o polling abaixo decide
      }
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  return freed;
}

export interface MagicallyCacheState {
  total: number;
  byVariant: Record<MagicallyVariantId, number>;
}

/** Quanto de cada variante está guardado neste aparelho. */
export async function magicallyCacheState(): Promise<MagicallyCacheState> {
  const byVariant: Record<MagicallyVariantId, number> = {
    padrao: 0,
    leve: 0,
    mini: 0,
  };
  let total = 0;
  for (const entry of await listCacheEntries()) {
    const id = entryVariantId(entry);
    if (!id) continue;
    byVariant[id] += entry.size;
    total += entry.size;
  }
  return { total, byVariant };
}

/** O arquivo do modelo já está guardado neste aparelho? */
export async function magicallyCachedBytes(
  variantId?: MagicallyVariantId,
): Promise<number> {
  const state = await magicallyCacheState();
  return variantId ? state.byVariant[variantId] : state.total;
}

export interface MagicallyStorageInfo {
  usage: number;
  quota: number;
  free: number;
  persisted: boolean;
}

/** Espaço que o navegador libera para este app neste aparelho. */
export async function magicallyStorageInfo(): Promise<MagicallyStorageInfo | null> {
  try {
    if (!navigator.storage?.estimate) return null;
    const estimate = await navigator.storage.estimate();
    const quota = estimate.quota ?? 0;
    const usage = estimate.usage ?? 0;
    const persisted = (await navigator.storage.persisted?.()) ?? false;
    return { usage, quota, free: Math.max(0, quota - usage), persisted };
  } catch {
    return null;
  }
}

export function magicallyIsLoaded(): boolean {
  return instance !== null && loadedVariant !== null;
}

export function magicallyLoadedVariant(): MagicallyVariant | null {
  return loadedVariant;
}

function spaceErrorMessage(
  variant: MagicallyVariant,
  info: MagicallyStorageInfo | null,
): string {
  const freeText = info
    ? ` O espaço livre estimado para o app é de ~${fmtMB(info.free)} (limite de ~${fmtMB(info.quota)}).`
    : "";
  const mini = MAGICALLY_VARIANTS.find((v) => v.id === "mini");
  const miniText =
    variant.id !== "mini" && mini
      ? ` Tenta a variante Mini (${fmtMB(mini.bytes)}) ou libera espaço no aparelho.`
      : " Libera espaço no aparelho ou usa o botão de carregar sem guardar.";
  return `Sem espaço para guardar o modelo neste aparelho: a variante ${variant.label} precisa de ~${fmtMB(variant.bytes)}.${freeText} O download incompleto já foi apagado para não ocupar espaço.${miniText}`;
}

const LOAD_CONFIG = {
  n_ctx: 4096,
  n_batch: 256,
  cache_type_k: "q8_0",
  cache_type_v: "q8_0",
};

/**
 * Baixa (se faltar) e carrega o Magically Mini 1 neste aparelho.
 * Normal: o arquivo fica guardado (OPFS), baixar é uma vez só.
 * `semGuardar`: baixa e roda direto na memória, sem ocupar
 * armazenamento — em troca, baixa de novo a cada abertura do app.
 */
export async function loadMagically(
  variantId: MagicallyVariantId,
  onProgress?: (loaded: number, total: number) => void,
  options?: { semGuardar?: boolean },
): Promise<MagicallyVariant> {
  const variant =
    MAGICALLY_VARIANTS.find((v) => v.id === variantId) ??
    (MAGICALLY_VARIANTS[0] as MagicallyVariant);
  if (instance && loadedVariant?.id === variant.id) return variant;
  if (loadingPromise) {
    await loadingPromise.catch(() => undefined);
    if (loadedVariant?.id === variant.id) return variant;
  }
  loadingPromise = (async () => {
    if (instance && loadedVariant?.id !== variant.id) {
      await instance.exit().catch(() => undefined);
      instance = null;
      loadedVariant = null;
    }
    const wllama = instance ?? (await createWllama());

    if (options?.semGuardar) {
      const url = `https://huggingface.co/${variant.repo}/resolve/main/${variant.file}`;
      const response = await fetch(url).catch(() => null);
      if (!response?.ok || !response.body) {
        throw new Error(
          "Não consegui baixar o modelo agora. Confere a internet e tenta de novo.",
        );
      }
      const reader = response.body.getReader();
      const chunks: BlobPart[] = [];
      let loaded = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          chunks.push(value as unknown as BlobPart);
          loaded += value.byteLength;
          onProgress?.(loaded, variant.bytes);
        }
      }
      await wllama.loadModel([new Blob(chunks)], { ...LOAD_CONFIG });
      instance = wllama;
      loadedVariant = variant;
      return wllama;
    }

    // pede armazenamento persistente (pode aumentar a quota) e
    // limpa parcial/outras variantes antes de baixar
    await navigator.storage?.persist?.().catch(() => false);
    const entries = await listCacheEntries();
    const complete = entries.some(
      (entry) =>
        entryVariantId(entry) === variant.id &&
        entry.size >= variant.bytes * 0.98,
    );
    await deleteCacheEntries((entry) => {
      const id = entryVariantId(entry);
      if (!id) return false;
      if (id !== variant.id) return true;
      return !complete;
    });

    if (!complete) {
      // confere o espaço ANTES de gastar internet no download
      await new Promise((resolve) => setTimeout(resolve, 250));
      const info = await magicallyStorageInfo();
      if (info && info.quota > 0 && info.free < variant.bytes * 0.99) {
        throw new Error(spaceErrorMessage(variant, info));
      }
    }

    try {
      await wllama.loadModelFromHF(variant.repo, variant.file, {
        ...LOAD_CONFIG,
        progressCallback: ({
          loaded,
          total,
        }: {
          loaded: number;
          total: number;
        }) => onProgress?.(loaded, total || variant.bytes),
      });
    } catch (err) {
      if (isMagicallySpaceError(err)) {
        // apaga o parcial para ele não travar a próxima tentativa
        await deleteCacheEntries(
          (entry) => entryVariantId(entry) === variant.id,
        ).catch(() => 0);
        throw new Error(
          spaceErrorMessage(variant, await magicallyStorageInfo()),
        );
      }
      throw err;
    }
    instance = wllama;
    loadedVariant = variant;
    return wllama;
  })();
  try {
    await loadingPromise;
    return variant;
  } finally {
    loadingPromise = null;
  }
}

/** Apaga o modelo guardado neste aparelho (libera o espaço). */
export async function deleteMagicallyCache(): Promise<void> {
  if (instance) {
    await instance.exit().catch(() => undefined);
    instance = null;
    loadedVariant = null;
  }
  await deleteCacheEntries((entry) => entryVariantId(entry) !== null);
}


// ---------- identidade + memória de treino ----------

export interface MagicallyExample {
  id: number;
  kind: "codigo" | "dialogo" | "coragem" | "leitura" | "correcao";
  prompt: string;
  response: string;
  source: string;
  approved: boolean;
}

export const MAGICALLY_SYSTEM = `Você é o Kaname Magically Mini 1, o modelo próprio e local do Kaname Code. Você roda direto no aparelho do usuário, sem internet e sem chave de API. Você NÃO é o Claude, o ChatGPT, o Gemini nem a Kaname assistente: se perguntarem quem você é, diga que é o Kaname Magically Mini 1, o modelo em treinamento da casa.

Você está aprendendo a programar muito bem e a conversar com coragem e clareza. Responda em português brasileiro, direto e útil: código completo e executável quando pedirem código, explicação curta do porquê, e incentivo honesto quando a pessoa estiver insegura — sem bajulação vazia. Se não souber, diga que não sabe e sugira o próximo passo. Nunca invente que executou algo, que leu uma página agora ou que é outro modelo. Sem emojis. Frases começam com letra maiúscula.`;

function wordsOf(text: string): Set<string> {
  return new Set(
    text
      .toLowerCase()
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .split(/[^a-z0-9]+/)
      .filter((word) => word.length > 2),
  );
}

/**
 * Memória de exemplos: escolhe os exemplos aprovados mais parecidos
 * com a pergunta para entrar como few-shot na inferência local.
 */
export function pickTrainingExamples(
  examples: MagicallyExample[],
  query: string,
  max = 4,
): MagicallyExample[] {
  const queryWords = wordsOf(query);
  const scored = examples
    .filter((example) => example.approved)
    .map((example) => {
      const promptWords = wordsOf(example.prompt);
      let score = 0;
      for (const word of queryWords) if (promptWords.has(word)) score += 2;
      if (example.kind === "codigo" && /(codigo|funcao|script|erro|bug|html|css|python|javascript|luau|roblox)/.test(query.toLowerCase())) {
        score += 1;
      }
      if (example.kind === "coragem" && /(medo|vergonha|insegur|desist|ruim|nao consigo|não consigo)/.test(query.toLowerCase())) {
        score += 3;
      }
      return { example, score };
    })
    .sort((a, b) => b.score - a.score);
  const chosen = scored.filter((item) => item.score > 0).slice(0, max);
  // sem parecido nenhum: dois exemplos de identidade/diálogo ancoram
  if (chosen.length === 0) {
    return examples
      .filter((example) => example.approved && example.kind === "dialogo")
      .slice(0, 2);
  }
  return chosen.map((item) => item.example);
}

/** Monta a conversa do Magically: identidade + exemplos + histórico curto. */
export function buildMagicallyMessages(
  messages: ChatMessage[],
  examples: MagicallyExample[],
): { role: string; content: string }[] {
  const textOf = (message: ChatMessage): string =>
    typeof message.content === "string"
      ? message.content
      : message.content
          .map((part) => (part.type === "text" ? part.text : "[imagem]"))
          .join("\n");
  const conversation = messages.filter(
    (message) => message.role === "user" || message.role === "assistant",
  );
  const lastUser = [...conversation].reverse().find((m) => m.role === "user");
  const picked = pickTrainingExamples(
    examples,
    lastUser ? textOf(lastUser) : "",
  );
  const out: { role: string; content: string }[] = [
    { role: "system", content: MAGICALLY_SYSTEM },
  ];
  for (const example of picked) {
    out.push({ role: "user", content: example.prompt });
    out.push({ role: "assistant", content: example.response });
  }
  // histórico curto: o contexto dele é 4k, então só o fim da conversa
  for (const message of conversation.slice(-6)) {
    const content = textOf(message).slice(0, 3_000);
    if (content.trim()) out.push({ role: message.role, content });
  }
  return out;
}

/**
 * Um turno do Magically Mini 1, gerado LOCALMENTE por ele mesmo.
 * Se o modelo não estiver baixado/carregado, lança erro claro —
 * o chamador decide o fallback, ninguém responde no lugar dele.
 */
export async function runMagicallyTurn(input: {
  messages: ChatMessage[];
  examples: MagicallyExample[];
  variantId: MagicallyVariantId;
  signal: AbortSignal;
  onToken: (fullText: string) => void;
  onProgress?: (loaded: number, total: number) => void;
}): Promise<{ text: string }> {
  const variant =
    MAGICALLY_VARIANTS.find((v) => v.id === input.variantId) ??
    (MAGICALLY_VARIANTS[0] as MagicallyVariant);
  const alreadyLoaded =
    magicallyIsLoaded() && loadedVariant?.id === variant.id;
  if (!alreadyLoaded) {
    const cached = await magicallyCachedBytes(variant.id);
    if (cached < variant.bytes * 0.98) {
      throw new Error(
        "o Kaname Magically Mini 1 ainda não foi baixado neste aparelho — baixa ele no painel Magically (menu), ou carrega sem guardar por lá, para ele responder local",
      );
    }
  }
  await loadMagically(input.variantId, input.onProgress);
  if (!instance) throw new Error("o modelo local não carregou neste aparelho");
  const chat = buildMagicallyMessages(input.messages, input.examples);
  const text = await instance.createChatCompletion(chat, {
    nPredict: 640,
    sampling: {
      temp: 0.6,
      top_k: 40,
      top_p: 0.9,
      penalty_repeat: 1.12,
      penalty_last_n: 128,
    },
    abortSignal: input.signal,
    onNewToken: (_token: number, _piece: Uint8Array, currentText: string) => {
      input.onToken(currentText);
    },
  });
  const clean = text
    .replace(/<\|im_end\|>[\s\S]*$/, "")
    .replace(/<\|endoftext\|>[\s\S]*$/, "")
    .trim();
  if (!clean) throw new Error("o Magically Mini 1 respondeu vazio desta vez");
  return { text: clean };
}

// ---------- avaliação (treino de coragem, diálogo e código) ----------

export interface MagicallyEvalPrompt {
  kind: "codigo" | "dialogo" | "coragem";
  prompt: string;
  /** Checagens simples e honestas sobre a resposta real dele. */
  checks: { label: string; test: (text: string) => boolean }[];
}

export const MAGICALLY_EVAL: MagicallyEvalPrompt[] = [
  {
    kind: "dialogo",
    prompt: "Oi! Quem é você e onde você roda?",
    checks: [
      {
        label: "se identifica como Magically Mini 1",
        test: (t) => /magically mini 1/i.test(t),
      },
      {
        label: "não se passa por outro modelo",
        test: (t) => !/sou (o|a) (claude|chatgpt|gemini|gpt)/i.test(t),
      },
    ],
  },
  {
    kind: "codigo",
    prompt:
      "Escreve uma função em JavaScript que recebe uma lista de números e devolve só os pares, com um exemplo de uso.",
    checks: [
      { label: "traz bloco de código", test: (t) => t.includes("```") },
      {
        label: "usa filter ou loop de verdade",
        test: (t) => /filter|for\s*\(|forEach/.test(t),
      },
      { label: "testa par com resto da divisão", test: (t) => /%\s*2/.test(t) },
    ],
  },
  {
    kind: "codigo",
    prompt:
      "Meu JavaScript dá 'x is not defined'. O que significa e como corrijo?",
    checks: [
      {
        label: "explica variável não declarada",
        test: (t) => /(não (foi )?declarad|não existe|escopo)/i.test(t),
      },
      { label: "mostra correção", test: (t) => /(let|const|var)\s+x/.test(t) },
    ],
  },
  {
    kind: "coragem",
    prompt: "Tenho vergonha de mostrar meu jogo porque está feio e simples.",
    checks: [
      {
        label: "incentiva sem bajular",
        test: (t) => /(mostr|public|primeir|passo|melhor)/i.test(t),
      },
      { label: "não desdenha do usuário", test: (t) => !/(você é ruim|desiste|não serve)/i.test(t) },
    ],
  },
  {
    kind: "dialogo",
    prompt: "Me explica o que é um loop em uma frase simples.",
    checks: [
      {
        label: "explica repetição",
        test: (t) => /(repet|de novo|várias vezes|enquanto)/i.test(t),
      },
      { label: "resposta curta", test: (t) => t.length < 900 },
    ],
  },
  {
    kind: "codigo",
    prompt: "Cria um HTML mínimo com um título e um parágrafo em português.",
    checks: [
      { label: "traz HTML de verdade", test: (t) => /<h1|<title|<!doctype/i.test(t) },
      { label: "tem parágrafo", test: (t) => /<p[ >]/i.test(t) },
    ],
  },
];

/** Dataset JSONL (formato chat) para fine-tune das próximas versões. */
export function magicallyDatasetJsonl(examples: MagicallyExample[]): string {
  return examples
    .filter((example) => example.approved)
    .map((example) =>
      JSON.stringify({
        messages: [
          { role: "system", content: MAGICALLY_SYSTEM },
          { role: "user", content: example.prompt },
          { role: "assistant", content: example.response },
        ],
        kind: example.kind,
        source: example.source,
      }),
    )
    .join("\n");
}
