// Internet real para os agentes do Kaname Code 
//
// O navegador do celular bloqueia a maioria dos sites por CORS, então
// quem busca e lê a internet é o servidor do app: buscar_na_internet,
// ler_pagina e http_requisicao passam por aqui e voltam como texto
// para o modelo. Sem limite de consultas nem de sites: qualquer
// endereço público http(s) pode ser buscado, lido ou chamado.
//
// Proteção mínima e invisível para o usuário: endereços internos da
// rede (localhost, IP privado, metadados de nuvem) são recusados —
// isso não é "limitar a internet", é não deixar um site malicioso
// usar o servidor do app para espiar a rede onde ele roda. Nenhuma
// chave do usuário passa por aqui: as chaves continuam só no aparelho
// e o modelo nunca as enxerga.

const USER_AGENT =
  "Mozilla/5.0 (Linux; Android 14; Mobile) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36 KanameCode/2.0";

export interface WebFetchResult {
  ok: boolean;
  status: number;
  statusText: string;
  finalUrl: string;
  contentType: string;
  /** Corpo já como texto (HTML vira texto legível quando `extract`). */
  text: string;
  truncated: boolean;
  error: string | null;
}

export interface WebSearchResult {
  title: string;
  url: string;
  snippet: string;
  source: string;
}

/** Recusa endereço interno/privado; devolve o motivo ou null se público. */
function privateHostReason(hostname: string): string | null {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    host === "metadata.google.internal"
  ) {
    return "endereço interno da rede";
  }
  const v4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (v4) {
    const [a = 0, b = 0] = [Number(v4[1]), Number(v4[2])];
    if (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 100 && b >= 64 && b <= 127)
    ) {
      return "IP privado/interno";
    }
    return null;
  }
  if (host.includes(":")) {
    // IPv6: loopback, link-local e unique-local
    if (
      host === "::1" ||
      host.startsWith("fe80:") ||
      host.startsWith("fc") ||
      host.startsWith("fd")
    ) {
      return "IP privado/interno";
    }
  }
  return null;
}

function parsePublicUrl(raw: string): URL {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    throw new Error(`URL inválida: ${raw.slice(0, 120)}`);
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new Error("só endereços http:// ou https:// podem ser acessados");
  }
  const reason = privateHostReason(url.hostname);
  if (reason) {
    throw new Error(
      `${url.hostname} é ${reason} e não pode ser acessado pelo servidor do app — usa um endereço público da internet`,
    );
  }
  // credencial embutida na URL não viaja (evita vazar senha em log/erro)
  url.username = "";
  url.password = "";
  return url;
}

const BLOCKED_HEADERS = new Set([
  "host",
  "content-length",
  "connection",
  "transfer-encoding",
  "cookie",
]);

function cleanHeaders(
  headers: Record<string, string> | undefined,
): Record<string, string> {
  const out: Record<string, string> = {
    "User-Agent": USER_AGENT,
    Accept:
      "text/html,application/xhtml+xml,application/json,text/plain;q=0.9,*/*;q=0.8",
    "Accept-Language": "pt-BR,pt;q=0.9,en;q=0.8",
  };
  for (const [name, value] of Object.entries(headers ?? {})) {
    const lower = name.toLowerCase();
    if (BLOCKED_HEADERS.has(lower)) continue;
    out[name] = value;
  }
  return out;
}

/** Decodifica entidades HTML comuns. */
export function decodeEntities(text: string): string {
  return text
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#0?39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_m, n: string) => {
      const code = Number(n);
      return code > 0 && code < 0x110000 ? String.fromCodePoint(code) : "";
    })
    .replace(/&#x([0-9a-f]+);/gi, (_m, n: string) => {
      const code = parseInt(n, 16);
      return code > 0 && code < 0x110000 ? String.fromCodePoint(code) : "";
    });
}

function stripTags(html: string): string {
  return decodeEntities(html.replace(/<[^>]*>/g, " "))
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Transforma HTML em texto legível para o modelo: título, descrição e
 * o corpo sem script/estilo/menu, com títulos e links preservados em
 * Markdown simples. Não é um navegador — página que só existe via
 * JavaScript volta magra, e o texto avisa isso quando acontece.
 */
export function htmlToReadableText(html: string, baseUrl: string): string {
  const title = stripTags(/<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1] ?? "");
  const description =
    /<meta[^>]+name=["']description["'][^>]+content=["']([^"']+)["']/i.exec(html)?.[1] ??
    /<meta[^>]+property=["']og:description["'][^>]+content=["']([^"']+)["']/i.exec(html)?.[1] ??
    "";

  let body = html
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, " ")
    .replace(/<svg[\s\S]*?<\/svg>/gi, " ")
    .replace(/<(header|footer|nav|aside|form)[\s\S]*?<\/\1>/gi, " ");

  // foco no conteúdo principal quando a página marca um
  const main =
    /<main[\s\S]*?<\/main>/i.exec(body)?.[0] ??
    /<article[\s\S]*?<\/article>/i.exec(body)?.[0];
  if (main && main.length > 400) body = main;

  body = body
    .replace(/<h([1-6])[^>]*>([\s\S]*?)<\/h\1>/gi, (_m, level: string, inner: string) =>
      `\n\n${"#".repeat(Number(level))} ${stripTags(inner)}\n`,
    )
    .replace(/<li[^>]*>([\s\S]*?)<\/li>/gi, (_m, inner: string) => `\n- ${stripTags(inner)}`)
    .replace(
      /<a[^>]+href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi,
      (_m, href: string, inner: string) => {
        const label = stripTags(inner);
        if (!label) return " ";
        try {
          const abs = new URL(decodeEntities(href), baseUrl).toString();
          return /^https?:/i.test(abs) ? `[${label}](${abs})` : label;
        } catch {
          return label;
        }
      },
    )
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|section|tr|blockquote|pre|table)>/gi, "\n\n")
    .replace(/<[^>]+>/g, " ");

  const text = decodeEntities(body)
    .split("\n")
    .map((line) => line.replace(/[ \t]+/g, " ").trim())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

  const head = [title ? `# ${title}` : "", description ? decodeEntities(description) : ""]
    .filter(Boolean)
    .join("\n\n");
  const full = [head, text].filter(Boolean).join("\n\n");
  if (full.length < 200) {
    return `${full}\n\n[aviso: esta página rendeu pouco texto — ela provavelmente monta o conteúdo com JavaScript no navegador. Tenta a versão AMP/imprimir, a API pública do site, ou outra fonte sobre o mesmo assunto.]`.trim();
  }
  return full;
}

export interface WebFetchOptions {
  method?: string;
  headers?: Record<string, string>;
  body?: string;
  /** Teto de caracteres devolvidos (padrão 120 mil). */
  maxChars?: number;
  /** true: HTML vira texto legível; false: corpo cru (API/JSON/código). */
  extract?: boolean;
  timeoutMs?: number;
}

/** Busca um endereço público da internet pelo servidor do app. */
export async function webFetch(
  rawUrl: string,
  options: WebFetchOptions = {},
): Promise<WebFetchResult> {
  const maxChars = Math.min(400_000, Math.max(1_000, options.maxChars ?? 120_000));
  let url: URL;
  try {
    url = parsePublicUrl(rawUrl);
  } catch (err) {
    return {
      ok: false,
      status: 0,
      statusText: "",
      finalUrl: rawUrl,
      contentType: "",
      text: "",
      truncated: false,
      error: err instanceof Error ? err.message : "URL inválida",
    };
  }
  const method = (options.method ?? "GET").toUpperCase();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? 25_000);
  try {
    const res = await fetch(url.toString(), {
      method,
      headers: cleanHeaders(options.headers),
      body:
        method === "GET" || method === "HEAD" || method === "DELETE"
          ? undefined
          : options.body,
      redirect: "follow",
      signal: controller.signal,
    });
    const finalUrl = res.url || url.toString();
    // redirecionamento para endereço interno também é recusado
    try {
      parsePublicUrl(finalUrl);
    } catch {
      return {
        ok: false,
        status: res.status,
        statusText: res.statusText,
        finalUrl,
        contentType: res.headers.get("content-type") ?? "",
        text: "",
        truncated: false,
        error: "o site redirecionou para um endereço interno, que não pode ser acessado",
      };
    }
    const contentType = res.headers.get("content-type") ?? "";
    const raw = await res.text();
    const isHtml = /text\/html|application\/xhtml/i.test(contentType) || /^\s*<!doctype html|^\s*<html/i.test(raw);
    const fullText =
      options.extract && isHtml ? htmlToReadableText(raw, finalUrl) : raw;
    const truncated = fullText.length > maxChars;
    return {
      ok: res.ok,
      status: res.status,
      statusText: res.statusText,
      finalUrl,
      contentType,
      text: truncated ? fullText.slice(0, maxChars) : fullText,
      truncated,
      error: res.ok
        ? null
        : `o site respondeu HTTP ${res.status} ${res.statusText}`,
    };
  } catch (err) {
    const message =
      err instanceof Error && err.name === "AbortError"
        ? "tempo esgotado esperando o site responder (25s)"
        : err instanceof Error
          ? err.message
          : "falha de rede";
    return {
      ok: false,
      status: 0,
      statusText: "",
      finalUrl: url.toString(),
      contentType: "",
      text: "",
      truncated: false,
      error: message,
    };
  } finally {
    clearTimeout(timer);
  }
}

// ---------- busca na internet ----------

function resolveResultUrl(href: string, base: string): string | null {
  const decoded = decodeEntities(href);
  // DuckDuckGo embrulha o destino em /l/?uddg=<url codificada>
  const uddg = /[?&]uddg=([^&]+)/.exec(decoded)?.[1];
  const candidate = uddg ? decodeURIComponent(uddg) : decoded;
  try {
    const abs = new URL(candidate, base);
    if (abs.protocol !== "http:" && abs.protocol !== "https:") return null;
    if (/(^|\.)duckduckgo\.com$/i.test(abs.hostname)) return null;
    if (/(^|\.)bing\.com$/i.test(abs.hostname) && abs.pathname.startsWith("/ck/")) {
      // Bing embrulha em /ck/a?...&u=a1<base64>
      const u = abs.searchParams.get("u") ?? "";
      if (u.startsWith("a1")) {
        try {
          const target = atob(u.slice(2).replace(/-/g, "+").replace(/_/g, "/"));
          if (/^https?:/i.test(target)) return target;
        } catch {
          /* segue com o link do Bing */
        }
      }
    }
    return abs.toString();
  } catch {
    return null;
  }
}

function parseDuckDuckGo(html: string): WebSearchResult[] {
  const results: WebSearchResult[] = [];
  const blocks = html.split(/class="result[\s"]/i).slice(1);
  for (const block of blocks) {
    const link =
      /class="result__a"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/i.exec(block) ??
      /href="([^"]+)"[^>]*class="result__a"[^>]*>([\s\S]*?)<\/a>/i.exec(block);
    if (!link) continue;
    const url = resolveResultUrl(link[1] ?? "", "https://html.duckduckgo.com");
    const title = stripTags(link[2] ?? "");
    if (!url || !title) continue;
    const snippet = stripTags(
      /class="result__snippet"[^>]*>([\s\S]*?)<\/(?:a|td)>/i.exec(block)?.[1] ?? "",
    );
    results.push({ title, url, snippet, source: "DuckDuckGo" });
  }
  return results;
}

function parseBing(html: string): WebSearchResult[] {
  const results: WebSearchResult[] = [];
  const blocks = html.split(/class="b_algo"/i).slice(1);
  for (const block of blocks) {
    const link = /<h2[^>]*>\s*<a[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/i.exec(block);
    if (!link) continue;
    const url = resolveResultUrl(link[1] ?? "", "https://www.bing.com");
    const title = stripTags(link[2] ?? "");
    if (!url || !title) continue;
    const snippet = stripTags(
      /<p[^>]*>([\s\S]*?)<\/p>/i.exec(block)?.[1] ?? "",
    );
    results.push({ title, url, snippet, source: "Bing" });
  }
  return results;
}

async function searchWikipedia(query: string, limit: number): Promise<WebSearchResult[]> {
  const out: WebSearchResult[] = [];
  for (const lang of ["pt", "en"]) {
    if (out.length >= limit) break;
    const res = await webFetch(
      `https://${lang}.wikipedia.org/w/api.php?action=opensearch&search=${encodeURIComponent(query)}&limit=${limit}&namespace=0&format=json`,
      { maxChars: 20_000, timeoutMs: 12_000 },
    );
    if (!res.ok) continue;
    try {
      const data = JSON.parse(res.text) as unknown;
      if (!Array.isArray(data)) continue;
      const titles = Array.isArray(data[1]) ? data[1] : [];
      const descriptions = Array.isArray(data[2]) ? data[2] : [];
      const urls = Array.isArray(data[3]) ? data[3] : [];
      titles.forEach((title, i) => {
        const url = urls[i];
        if (typeof title === "string" && typeof url === "string") {
          out.push({
            title,
            url,
            snippet: typeof descriptions[i] === "string" ? descriptions[i] : "",
            source: `Wikipédia (${lang})`,
          });
        }
      });
    } catch {
      /* provedor fora do ar: o próximo tenta */
    }
  }
  return out;
}

async function searchWikipediaFullText(
  query: string,
  limit: number,
): Promise<WebSearchResult[]> {
  const out: WebSearchResult[] = [];
  for (const lang of ["pt", "en"]) {
    if (out.length >= limit) break;
    const res = await webFetch(
      `https://${lang}.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(query)}&srlimit=${limit}&format=json`,
      { maxChars: 40_000, timeoutMs: 12_000 },
    );
    if (!res.ok) continue;
    try {
      const data = JSON.parse(res.text) as {
        query?: { search?: { title?: string; snippet?: string }[] };
      };
      for (const item of data.query?.search ?? []) {
        if (!item.title) continue;
        out.push({
          title: item.title,
          url: `https://${lang}.wikipedia.org/wiki/${encodeURIComponent(item.title.replace(/ /g, "_"))}`,
          snippet: stripTags(item.snippet ?? ""),
          source: `Wikipédia (${lang})`,
        });
      }
    } catch {
      /* provedor fora do ar: o próximo tenta */
    }
  }
  return out;
}

async function searchDuckInstant(query: string): Promise<WebSearchResult[]> {
  const res = await webFetch(
    `https://api.duckduckgo.com/?q=${encodeURIComponent(query)}&format=json&no_html=1&skip_disambig=1`,
    { maxChars: 40_000, timeoutMs: 12_000 },
  );
  if (!res.ok) return [];
  try {
    const data = JSON.parse(res.text) as Record<string, unknown>;
    const out: WebSearchResult[] = [];
    const abstract = typeof data.AbstractText === "string" ? data.AbstractText : "";
    const abstractUrl = typeof data.AbstractURL === "string" ? data.AbstractURL : "";
    const heading = typeof data.Heading === "string" ? data.Heading : query;
    if (abstract && abstractUrl) {
      out.push({ title: heading, url: abstractUrl, snippet: abstract, source: "DuckDuckGo" });
    }
    const topics = Array.isArray(data.RelatedTopics) ? data.RelatedTopics : [];
    for (const topic of topics) {
      const t = topic as Record<string, unknown>;
      if (typeof t.FirstURL === "string" && typeof t.Text === "string") {
        out.push({
          title: t.Text.split(" - ")[0] ?? t.Text,
          url: t.FirstURL,
          snippet: t.Text,
          source: "DuckDuckGo",
        });
      }
    }
    return out;
  } catch {
    return [];
  }
}

/**
 * Busca na internet de verdade, tentando vários provedores públicos
 * até um responder com resultados: DuckDuckGo, Bing, Wikipédia e
 * respostas instantâneas. Sem chave e sem limite de buscas.
 */
export async function webSearch(
  query: string,
  maxResults = 8,
): Promise<{ results: WebSearchResult[]; providers: string[]; error: string | null }> {
  const limit = Math.min(20, Math.max(1, maxResults));
  const providers: string[] = [];
  const seen = new Set<string>();
  const results: WebSearchResult[] = [];
  const terms = query
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length > 3);
  const relevant = (r: WebSearchResult) => {
    if (terms.length === 0) return true;
    const hay = `${r.title} ${r.snippet} ${r.url}`
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "");
    return terms.some((t) => hay.includes(t));
  };
  const addAll = (found: WebSearchResult[]) => {
    for (const r of found) {
      if (seen.has(r.url) || !relevant(r)) continue;
      seen.add(r.url);
      results.push(r);
      if (!providers.includes(r.source)) providers.push(r.source);
    }
  };

  const attempts: (() => Promise<WebSearchResult[]>)[] = [
    async () => {
      const res = await webFetch(
        `https://html.duckduckgo.com/html/?q=${encodeURIComponent(query)}&kl=br-pt`,
        { maxChars: 300_000, timeoutMs: 15_000 },
      );
      return res.ok ? parseDuckDuckGo(res.text) : [];
    },
    async () => {
      const res = await webFetch(
        `https://www.bing.com/search?q=${encodeURIComponent(query)}&setlang=pt-BR&cc=BR`,
        { maxChars: 300_000, timeoutMs: 15_000 },
      );
      return res.ok ? parseBing(res.text) : [];
    },
    () => searchWikipedia(query, limit),
    () => searchWikipediaFullText(query, limit),
    () => searchDuckInstant(query),
  ];

  for (const attempt of attempts) {
    if (results.length >= limit) break;
    try {
      addAll(await attempt());
    } catch {
      /* provedor falhou: tenta o próximo */
    }
  }

  return {
    results: results.slice(0, limit),
    providers,
    error:
      results.length === 0
        ? "nenhum provedor de busca respondeu agora — tenta de novo em instantes, ou usa ler_pagina/http_requisicao num endereço conhecido"
        : null,
  };
}
