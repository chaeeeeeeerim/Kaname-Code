// Ícones de modelos e provedores.
//
// Prioridade: thumbnail que o provedor informa no catálogo (provedor
// personalizado), marca real da família do modelo (Claude, GPT,
// Gemini, Llama…), marca do provedor de API (Groq, Hugging Face…) e,
// por último, monograma limpo. As marcas são vetores embutidos em
// providerIcons.ts — nada de imagem quebrada ou ícone minúsculo.

import { useEffect, useState } from "react";
import { PROVIDER_BRANDS } from "./providerIcons";
import { Marshmallow } from "./Marshmallow";
import { parseModelRef, type ORModel } from "../lib/openrouter";

const FAMILY_ALIASES: Record<string, string> = {
  "deepseek-ai": "deepseek",
  "meta-llama": "meta",
  "mistralai": "mistralai",
  "z-ai": "z-ai",
  "zai": "z-ai",
  "x-ai": "x-ai",
  "xai": "x-ai",
  "moonshotai": "moonshotai",
  "moonshot": "moonshotai",
  "google": "gemini",
  "anthropic": "claude",
  "openai": "openai",
  "qwen": "qwen",
  "alibaba": "qwen",
  "nvidia": "nvidia",
  "amazon": "amazon",
  "cohere": "cohere",
  "perplexity": "perplexity",
  "microsoft": "microsoft",
  "ibm": "ibm",
  "tencent": "tencent",
  "baidu": "baidu",
  "bytedance": "bytedance",
  "xiaomi": "xiaomi",
  "upstage": "upstage",
  "minimax": "minimax",
  "stepfun": "stepfun",
  "liquid": "liquid",
  "reka": "reka",
  "sakana": "sakana",
  "morph": "morph",
  "huggingface": "huggingface",
  "hugging-face": "huggingface",
  "groq": "groq",
  "openrouter": "openrouter",
  "github": "github",
  "custom": "custom",
  "kaname": "kaname",
};

function normalizeSlug(raw: string): string {
  const slug = raw.trim().toLowerCase().replace(/^~/, "").replace(/[\s_]+/g, "-");
  return FAMILY_ALIASES[slug] ?? slug;
}

/** Família do modelo a partir do id remoto (claude-… → claude). */
export function familyOfRemote(remoteId: string): string {
  const id = remoteId.toLowerCase().replace(/^models\//, "");
  const head = id.split("/")[0] ?? id;
  if (id.includes("/") && PROVIDER_BRANDS[normalizeSlug(head)]) {
    return normalizeSlug(head);
  }
  const patterns: [RegExp, string][] = [
    [/claude/, "claude"],
    [/(^|[-/])(gpt|chatgpt|codex|o[1345])([-/]|$)/, "openai"],
    [/gemini|gemma/, "gemini"],
    [/llama/, "meta"],
    [/qwen|qwq/, "qwen"],
    [/deepseek/, "deepseek"],
    [/grok/, "x-ai"],
    [/kimi/, "moonshotai"],
    [/(^|[-/])glm/, "z-ai"],
    [/nemotron/, "nvidia"],
    [/(^|[-/])nova/, "amazon"],
    [/command/, "cohere"],
    [/sonar/, "perplexity"],
    [/(^|[-/])phi/, "microsoft"],
    [/granite/, "ibm"],
    [/hunyuan/, "tencent"],
    [/ernie/, "baidu"],
    [/doubao|seed/, "bytedance"],
    [/mimo/, "xiaomi"],
    [/solar/, "upstage"],
    [/minimax|abab/, "minimax"],
    [/mistral|devstral|codestral|mixtral|ministral|magistral/, "mistralai"],
    [/step-?\d/, "stepfun"],
    [/lfm|liquid/, "liquid"],
    [/reka/, "reka"],
  ];
  for (const [pattern, slug] of patterns) {
    if (pattern.test(id)) return slug;
  }
  return normalizeSlug(head);
}

/**
 * Família/marca do modelo: "openrouter::anthropic/claude-…" → "claude",
 * "groq::openai/gpt-oss-120b" → "openai". É o que os filtros da
 * biblioteca usam.
 */
export function providerOf(modelId: string, ownedBy?: string): string {
  if (ownedBy) return normalizeSlug(ownedBy);
  const { providerId, remoteId } = parseModelRef(modelId);
  if (providerId === "kaname") return "kaname";
  return familyOfRemote(remoteId);
}

function prettySlug(slug: string): string {
  return slug
    .split("-")
    .map((w) => (w ? w[0]?.toUpperCase() + w.slice(1) : w))
    .join(" ");
}

export function providerLabel(modelId: string, ownedBy?: string): string {
  const slug = providerOf(modelId, ownedBy);
  if (slug === "kaname") return "Kaname (extra)";
  return PROVIDER_BRANDS[slug]?.label ?? prettySlug(slug);
}

function fallbackColor(slug: string): string {
  let hash = 0;
  for (let i = 0; i < slug.length; i++) hash = (hash * 31 + slug.charCodeAt(i)) >>> 0;
  return `hsl(${hash % 360} 70% 74%)`;
}

function monogram(slug: string): string {
  const label = PROVIDER_BRANDS[slug]?.label ?? prettySlug(slug);
  const words = label.replace(/[^A-Za-zÀ-ÿ0-9 ]/g, " ").split(/\s+/).filter(Boolean);
  if (words.length >= 2) return `${words[0]?.[0] ?? ""}${words[1]?.[0] ?? ""}`.toUpperCase();
  return (words[0]?.slice(0, 2) ?? "?").toUpperCase();
}

function BrandGlyph({ slug, size }: { slug: string; size: number }) {
  const brand = PROVIDER_BRANDS[slug];
  const glyph = Math.max(10, Math.round(size * 0.72));
  if (brand && brand.paths.length > 0) {
    return (
      <svg
        width={glyph}
        height={glyph}
        viewBox="0 0 24 24"
        fillRule="evenodd"
        aria-hidden="true"
        className="block shrink-0"
        style={{ color: brand.color }}
      >
        {brand.paths.map((d, i) => (
          <path key={i} d={d} fill={brand.fills?.[i] ?? "currentColor"} />
        ))}
      </svg>
    );
  }
  return (
    <span
      aria-hidden="true"
      className="block shrink-0 font-bold"
      style={{
        color: brand?.color ?? fallbackColor(slug),
        fontSize: Math.max(9, Math.round(size * 0.32)),
        lineHeight: 1,
        letterSpacing: "-0.02em",
      }}
    >
      {monogram(slug)}
    </span>
  );
}

function Tile({
  slug,
  size,
  children,
}: {
  slug: string;
  size: number;
  children?: React.ReactNode;
}) {
  const radius = Math.max(4, Math.round(size * 0.28));
  if (slug === "kaname") {
    return (
      <span
        aria-hidden="true"
        className="flex shrink-0 select-none items-center justify-center overflow-hidden"
        style={{
          width: size,
          height: size,
          borderRadius: radius,
          background: "rgb(var(--accent-rgb)/0.16)",
          boxShadow: "inset 0 0 0 1px rgb(var(--accent-rgb)/0.35)",
        }}
      >
        <Marshmallow size={Math.round(size * 0.78)} />
      </span>
    );
  }
  return (
    <span
      aria-hidden="true"
      className="flex shrink-0 select-none items-center justify-center overflow-hidden"
      style={{
        width: size,
        height: size,
        borderRadius: radius,
        background: "#2b2b2a",
        boxShadow: "inset 0 0 0 1px rgba(255,255,255,0.09)",
      }}
    >
      {children ?? <BrandGlyph slug={slug} size={size} />}
    </span>
  );
}

/** Ícone de um provedor de API (OpenRouter, Groq, GitHub, personalizado…). */
export function ProviderIcon({
  providerId,
  slug,
  size = 40,
}: {
  providerId?: string;
  slug?: string;
  size?: number;
}) {
  const resolved = normalizeSlug(slug ?? providerId ?? "custom");
  return <Tile slug={resolved} size={size} />;
}

// Thumbnail remota: baixa os bytes uma vez e mostra via object URL;
// se o provedor bloquear (CORS/formato), cai na marca sem quebrar.
const thumbnailCache = new Map<string, Promise<string | null>>();

function loadThumbnail(url: string): Promise<string | null> {
  const cached = thumbnailCache.get(url);
  if (cached) return cached;
  const promise = (async () => {
    try {
      const res = await fetch(url);
      if (!res.ok) return null;
      const blob = await res.blob();
      if (!blob.type.startsWith("image/")) return null;
      return URL.createObjectURL(blob);
    } catch {
      return null;
    }
  })();
  thumbnailCache.set(url, promise);
  return promise;
}

function Thumbnail({ url, size, fallback }: { url: string; size: number; fallback: React.ReactNode }) {
  const [src, setSrc] = useState<string | null>(
    url.startsWith("data:") ? url : null,
  );
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let alive = true;
    setFailed(false);
    if (url.startsWith("data:")) {
      setSrc(url);
      return () => {
        alive = false;
      };
    }
    setSrc(null);
    void loadThumbnail(url).then((objectUrl) => {
      if (!alive) return;
      if (objectUrl) setSrc(objectUrl);
      else setFailed(true);
    });
    return () => {
      alive = false;
    };
  }, [url]);
  if (failed || !src) return <>{fallback}</>;
  return (
    <img
      src={src}
      alt=""
      width={size}
      height={size}
      className="block h-full w-full object-cover"
      onError={() => setFailed(true)}
    />
  );
}

/**
 * Azulejo com a marca do modelo. Aceita só o id (referência da cadeia)
 * ou o modelo inteiro do catálogo (usa família, provedor e thumbnail).
 */
export function ModelIcon({
  modelId,
  model,
  providerId,
  ownedBy,
  thumbnailUrl,
  size = 40,
}: {
  modelId?: string;
  model?: ORModel;
  providerId?: string;
  ownedBy?: string;
  thumbnailUrl?: string | null;
  size?: number;
}) {
  const id = model?.id ?? modelId ?? "";
  const family = providerOf(id, model?.ownedBy ?? ownedBy);
  const apiProvider = model?.providerId ?? providerId ?? parseModelRef(id).providerId;
  const slug =
    family && (PROVIDER_BRANDS[family] || family !== "custom")
      ? family
      : normalizeSlug(apiProvider);
  const thumb = model?.thumbnailUrl ?? thumbnailUrl ?? null;
  return (
    <Tile slug={slug} size={size}>
      {thumb ? (
        <Thumbnail url={thumb} size={size} fallback={<BrandGlyph slug={slug} size={size} />} />
      ) : undefined}
    </Tile>
  );
}
