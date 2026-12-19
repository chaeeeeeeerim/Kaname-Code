// Ponte para o núcleo Rust do Kaname Code (rust/kaname-core/src/lib.rs,
// compilado para WebAssembly e embutido em rustCoreWasm.ts).
//
// As rotinas pesadas que travavam a interface num celular fraco —
// buscar termo em todos os arquivos de um plugin pesado, relevância
// dos arquivos do pacote, CRC32 do ZIP de código-fonte, base64 do
// GitHub, busca fuzzy — rodam no Rust compilado. A casca visual
// continua web porque é assim que um Space roda no navegador.
//
// Carregamento preguiçoso: o módulo só instancia no primeiro uso (ou
// quando o app chama initRustCore() depois de abrir), então abrir o
// app não paga esse custo. Se o WebAssembly não estiver disponível
// ou falhar, cada função cai para o caminho JavaScript equivalente,
// com a mesma semântica — nenhuma função some, só fica no JS.

import { RUST_CORE_WASM_BASE64 } from "./rustCoreWasm";

interface RustExports {
  memory: WebAssembly.Memory;
  kc_version: () => number;
  kc_alloc: (len: number) => number;
  kc_dealloc: (ptr: number, len: number) => void;
  kc_crc32: (ptr: number, len: number) => number;
  kc_count_occurrences: (
    hayPtr: number,
    hayLen: number,
    needlePtr: number,
    needleLen: number,
    cap: number,
  ) => number;
  kc_search_positions: (
    hayPtr: number,
    hayLen: number,
    needlePtr: number,
    needleLen: number,
    outPtr: number,
    maxOut: number,
  ) => number;
  kc_relevance_hits: (
    hayPtr: number,
    hayLen: number,
    termsPtr: number,
    termsLen: number,
    capPerTerm: number,
  ) => number;
  kc_search_files: (
    blobPtr: number,
    blobLen: number,
    offsetsPtr: number,
    fileCount: number,
    needlePtr: number,
    needleLen: number,
    maxPerFile: number,
    outPtr: number,
    maxOut: number,
  ) => number;
  kc_relevance_files: (
    blobPtr: number,
    blobLen: number,
    offsetsPtr: number,
    fileCount: number,
    termsPtr: number,
    termsLen: number,
    capPerTerm: number,
    headLimit: number,
    outPtr: number,
  ) => void;
  kc_fuzzy_score: (
    queryPtr: number,
    queryLen: number,
    candPtr: number,
    candLen: number,
  ) => number;
  kc_base64_encode: (
    inPtr: number,
    inLen: number,
    outPtr: number,
    outCap: number,
  ) => number;
  kc_base64_decode: (
    inPtr: number,
    inLen: number,
    outPtr: number,
    outCap: number,
  ) => number;
}

let exports_: RustExports | null = null;
let initPromise: Promise<boolean> | null = null;
let initFailed = false;

const encoder = new TextEncoder();
const decoder = new TextDecoder();

/** Estado do núcleo para a UI (App Preferences / teste de extensão). */
export function rustCoreStatus(): "rust" | "js" | "carregando" {
  if (exports_) return "rust";
  if (initFailed) return "js";
  return "carregando";
}

export function rustCoreReady(): boolean {
  return exports_ !== null;
}

/** Instancia o módulo Rust (uma vez só). Devolve se ele está ativo. */
export function initRustCore(): Promise<boolean> {
  if (exports_) return Promise.resolve(true);
  if (initFailed) return Promise.resolve(false);
  if (!initPromise) {
    initPromise = (async () => {
      try {
        if (typeof WebAssembly === "undefined") throw new Error("sem WebAssembly");
        const binary = atob(RUST_CORE_WASM_BASE64);
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
        const { instance } = await WebAssembly.instantiate(bytes, {});
        const candidate = instance.exports as unknown as RustExports;
        if (candidate.kc_version() !== 1) throw new Error("versão da ABI inesperada");
        exports_ = candidate;
        return true;
      } catch {
        initFailed = true;
        return false;
      }
    })();
  }
  return initPromise;
}

// Escreve bytes na memória do módulo; quem chama libera com kc_dealloc.
// A memória pode crescer no alloc e invalidar views antigas, por isso
// a view é criada depois de alocar, a cada escrita.
function writeBytes(ex: RustExports, bytes: Uint8Array): number {
  if (bytes.length === 0) return 0;
  const ptr = ex.kc_alloc(bytes.length);
  new Uint8Array(ex.memory.buffer, ptr, bytes.length).set(bytes);
  return ptr;
}

// Cache dos textos já codificados em UTF-8: buscar de novo no mesmo
// plugin (a conversa chama buscar_no_plugin várias vezes) não recodifica
// megabytes. Teto de ~24 MB; passou, limpa tudo (simples e previsível
// num aparelho com pouca memória).
const encodedCache = new Map<string, Uint8Array>();
let encodedCacheBytes = 0;
const ENCODED_CACHE_MAX = 24 * 1024 * 1024;

function encodeCached(text: string): Uint8Array {
  const hit = encodedCache.get(text);
  if (hit) return hit;
  const bytes = encoder.encode(text);
  if (bytes.length <= ENCODED_CACHE_MAX) {
    if (encodedCacheBytes + bytes.length > ENCODED_CACHE_MAX) {
      encodedCache.clear();
      encodedCacheBytes = 0;
    }
    encodedCache.set(text, bytes);
    encodedCacheBytes += bytes.length;
  }
  return bytes;
}

// ---------------------------------------------------------------------
// CRC32 (ZIP de código-fonte)
// ---------------------------------------------------------------------

const CRC_TABLE_JS = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

export function crc32(bytes: Uint8Array): number {
  const ex = exports_;
  if (ex && bytes.length > 0) {
    const ptr = writeBytes(ex, bytes);
    const result = ex.kc_crc32(ptr, bytes.length) >>> 0;
    ex.kc_dealloc(ptr, bytes.length);
    return result;
  }
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc = (CRC_TABLE_JS[(crc ^ byte) & 0xff] ?? 0) ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

// ---------------------------------------------------------------------
// Busca em texto (buscar_no_plugin) e relevância de arquivo
// ---------------------------------------------------------------------

/**
 * Posições (índice na string) das primeiras ocorrências de `needle`
 * (já em minúsculas) em `text`, sem sobrepor, no máximo `max`.
 * Insensível a maiúsculas ASCII e Latin-1 (CÓDIGO casa com código).
 */
export function searchTextPositions(text: string, needle: string, max: number): number[] {
  if (!needle || max <= 0) return [];
  const ex = exports_;
  if (ex) {
    const hayBytes = encodeCached(text);
    const needleBytes = encoder.encode(needle);
    const hayPtr = writeBytes(ex, hayBytes);
    const needlePtr = writeBytes(ex, needleBytes);
    const outPtr = ex.kc_alloc(max * 4);
    const written = ex.kc_search_positions(
      hayPtr,
      hayBytes.length,
      needlePtr,
      needleBytes.length,
      outPtr,
      max,
    );
    const bytePositions = new Uint32Array(ex.memory.buffer, outPtr, written).slice();
    ex.kc_dealloc(hayPtr, hayBytes.length);
    ex.kc_dealloc(needlePtr, needleBytes.length);
    ex.kc_dealloc(outPtr, max * 4);
    // posição em bytes UTF-8 -> índice na string (poucas posições,
    // decodificar o prefixo de cada uma é barato)
    return [...bytePositions].map(
      (bytePos) => decoder.decode(hayBytes.subarray(0, bytePos)).length,
    );
  }
  const lower = text.toLowerCase();
  const positions: number[] = [];
  let at = lower.indexOf(needle);
  while (at !== -1 && positions.length < max) {
    positions.push(at);
    at = lower.indexOf(needle, at + needle.length);
  }
  return positions;
}

/**
 * Soma das ocorrências dos termos (normalizados, sem acento) no texto,
 * com teto por termo — a parte pesada da relevância de arquivo de
 * plugin/skill quando o pacote entra no contexto.
 */
export function relevanceHits(text: string, terms: string[], capPerTerm: number): number {
  if (terms.length === 0) return 0;
  const ex = exports_;
  if (ex) {
    const hayBytes = encoder.encode(text);
    const termsBytes = encoder.encode(terms.join("\n"));
    const hayPtr = writeBytes(ex, hayBytes);
    const termsPtr = writeBytes(ex, termsBytes);
    const result = ex.kc_relevance_hits(
      hayPtr,
      hayBytes.length,
      termsPtr,
      termsBytes.length,
      capPerTerm,
    );
    ex.kc_dealloc(hayPtr, hayBytes.length);
    ex.kc_dealloc(termsPtr, termsBytes.length);
    return result;
  }
  const head = text.toLowerCase();
  let total = 0;
  for (const term of terms) {
    let hits = 0;
    let at = head.indexOf(term);
    while (at !== -1 && hits < capPerTerm) {
      hits += 1;
      at = head.indexOf(term, at + term.length);
    }
    total += hits;
  }
  return total;
}

// ---------------------------------------------------------------------
// Índice residente de pacote de extensão
//
// O pacote inteiro (plugin/skill pesado, megabytes) sobe UMA vez para
// a memória do módulo Rust e fica lá: buscar termo e calcular a
// relevância de todos os arquivos nas mensagens seguintes não
// recodifica nem recopía nada — era esse trabalho repetido, com
// cópias em minúsculas de megabytes, que travava a conversa. Teto de
// ~32 MB residentes; pacote novo expulsa o mais antigo.
// ---------------------------------------------------------------------

interface ResidentIndex {
  blobPtr: number;
  blobLen: number;
  offsetsPtr: number;
  fileCount: number;
}

const residentIndexes = new Map<string, ResidentIndex>();
let residentBytes = 0;
const RESIDENT_MAX = 32 * 1024 * 1024;

function dropResidentIndex(key: string): void {
  const ex = exports_;
  const index = residentIndexes.get(key);
  if (!index) return;
  residentIndexes.delete(key);
  residentBytes -= index.blobLen;
  if (ex) {
    ex.kc_dealloc(index.blobPtr, index.blobLen);
    ex.kc_dealloc(index.offsetsPtr, index.fileCount * 8);
  }
}

/**
 * Sobe os conteúdos dos arquivos de uma extensão para o índice
 * residente do Rust. `key` identifica a versão do pacote (id +
 * updatedAt): mesma chave de novo não faz nada. Devolve se indexou.
 */
export function indexExtensionFiles(key: string, contents: string[]): boolean {
  const ex = exports_;
  if (!ex || contents.length === 0) return false;
  if (residentIndexes.has(key)) return true;
  const encoded = contents.map((content) => encoder.encode(content));
  const total = encoded.reduce((sum, bytes) => sum + bytes.length, 0);
  if (total === 0 || total > RESIDENT_MAX) return false;
  while (residentBytes + total > RESIDENT_MAX && residentIndexes.size > 0) {
    const oldest = residentIndexes.keys().next().value;
    if (oldest === undefined) break;
    dropResidentIndex(oldest);
  }
  const blobPtr = ex.kc_alloc(total);
  const offsetsPtr = ex.kc_alloc(contents.length * 8);
  const blob = new Uint8Array(ex.memory.buffer, blobPtr, total);
  const offsets = new Uint32Array(ex.memory.buffer, offsetsPtr, contents.length * 2);
  let at = 0;
  encoded.forEach((bytes, i) => {
    blob.set(bytes, at);
    offsets[i * 2] = at;
    offsets[i * 2 + 1] = bytes.length;
    at += bytes.length;
  });
  residentIndexes.set(key, { blobPtr, blobLen: total, offsetsPtr, fileCount: contents.length });
  residentBytes += total;
  return true;
}

export function hasExtensionIndex(key: string): boolean {
  return residentIndexes.has(key);
}

/**
 * Busca no pacote indexado: pares (arquivo, posição em bytes UTF-8
 * dentro dele). `null` = sem índice (quem chama usa o caminho JS).
 */
export function searchExtensionIndex(
  key: string,
  needle: string,
  maxPerFile: number,
  maxTotal: number,
): { file: number; bytePos: number }[] | null {
  const ex = exports_;
  const index = residentIndexes.get(key);
  if (!ex || !index || !needle) return null;
  const needleBytes = encoder.encode(needle);
  const needlePtr = writeBytes(ex, needleBytes);
  const outPtr = ex.kc_alloc(maxTotal * 8);
  const written = ex.kc_search_files(
    index.blobPtr,
    index.blobLen,
    index.offsetsPtr,
    index.fileCount,
    needlePtr,
    needleBytes.length,
    maxPerFile,
    outPtr,
    maxTotal,
  );
  const pairs = new Uint32Array(ex.memory.buffer, outPtr, written * 2).slice();
  ex.kc_dealloc(needlePtr, needleBytes.length);
  ex.kc_dealloc(outPtr, maxTotal * 8);
  const results: { file: number; bytePos: number }[] = [];
  for (let i = 0; i < written; i++) {
    results.push({ file: pairs[i * 2] ?? 0, bytePos: pairs[i * 2 + 1] ?? 0 });
  }
  return results;
}

/**
 * Relevância textual de todos os arquivos do pacote indexado (um
 * placar por arquivo, olhando só os primeiros `headLimit` bytes de
 * cada um). `null` = sem índice.
 */
export function relevanceExtensionIndex(
  key: string,
  terms: string[],
  capPerTerm: number,
  headLimit: number,
): number[] | null {
  const ex = exports_;
  const index = residentIndexes.get(key);
  if (!ex || !index || terms.length === 0) return null;
  const termsBytes = encoder.encode(terms.join("\n"));
  const termsPtr = writeBytes(ex, termsBytes);
  const outPtr = ex.kc_alloc(index.fileCount * 4);
  ex.kc_relevance_files(
    index.blobPtr,
    index.blobLen,
    index.offsetsPtr,
    index.fileCount,
    termsPtr,
    termsBytes.length,
    capPerTerm,
    headLimit,
    outPtr,
  );
  const scores = new Uint32Array(ex.memory.buffer, outPtr, index.fileCount).slice();
  ex.kc_dealloc(termsPtr, termsBytes.length);
  ex.kc_dealloc(outPtr, index.fileCount * 4);
  return [...scores];
}

/** Posição em bytes UTF-8 -> índice na string (para recortar trecho). */
export function bytePosToIndex(text: string, bytePos: number): number {
  if (bytePos <= 0) return 0;
  const bytes = encodeCached(text);
  return decoder.decode(bytes.subarray(0, bytePos)).length;
}

// ---------------------------------------------------------------------
// Busca fuzzy (modelos, extensões): -1 = não casa; maior = melhor.
// ---------------------------------------------------------------------

export function fuzzyScore(query: string, candidate: string): number {
  if (!query) return 0;
  const ex = exports_;
  if (ex) {
    const queryBytes = encoder.encode(query);
    const candBytes = encoder.encode(candidate);
    const queryPtr = writeBytes(ex, queryBytes);
    const candPtr = writeBytes(ex, candBytes);
    const result = ex.kc_fuzzy_score(queryPtr, queryBytes.length, candPtr, candBytes.length);
    ex.kc_dealloc(queryPtr, queryBytes.length);
    ex.kc_dealloc(candPtr, candBytes.length);
    return result;
  }
  // mesmo algoritmo do Rust, sobre caracteres
  const q = query.toLowerCase();
  const c = candidate.toLowerCase();
  let score = 0;
  let qi = 0;
  let prevMatched = false;
  let firstMatchAt = Number.MAX_SAFE_INTEGER;
  for (let ci = 0; ci < c.length && qi < q.length; ci++) {
    if (c[ci] === q[qi]) {
      if (firstMatchAt === Number.MAX_SAFE_INTEGER) firstMatchAt = ci;
      score += 10;
      if (ci === 0) score += 15;
      else {
        const before = candidate[ci - 1] ?? "";
        if ("-_/. :@&#".includes(before)) score += 12;
        else if (/[a-z]/.test(before) && /[A-Z]/.test(candidate[ci] ?? "")) score += 8;
      }
      if (prevMatched) score += 6;
      prevMatched = true;
      qi += 1;
    } else {
      prevMatched = false;
    }
  }
  if (qi < q.length) return -1;
  score -= Math.min(firstMatchAt, 40);
  score -= Math.min(Math.floor(Math.max(0, candidate.length - query.length) / 8), 20);
  return score;
}

// ---------------------------------------------------------------------
// Base64 (ler/commitar arquivo no GitHub)
// ---------------------------------------------------------------------

/** Bytes -> base64 padrão. `null` = núcleo Rust indisponível. */
export function base64EncodeRust(bytes: Uint8Array): string | null {
  const ex = exports_;
  if (!ex) return null;
  if (bytes.length === 0) return "";
  const outCap = Math.ceil(bytes.length / 3) * 4;
  const inPtr = writeBytes(ex, bytes);
  const outPtr = ex.kc_alloc(outCap);
  const written = ex.kc_base64_encode(inPtr, bytes.length, outPtr, outCap);
  const out = new Uint8Array(ex.memory.buffer, outPtr, written).slice();
  ex.kc_dealloc(inPtr, bytes.length);
  ex.kc_dealloc(outPtr, outCap);
  return decoder.decode(out);
}

/** Base64 (com ou sem quebras) -> bytes. `null` = inválido ou sem Rust. */
export function base64DecodeRust(b64: string): Uint8Array | null {
  const ex = exports_;
  if (!ex) return null;
  const inBytes = encoder.encode(b64);
  if (inBytes.length === 0) return new Uint8Array(0);
  const outCap = Math.ceil(inBytes.length / 4) * 3 + 3;
  const inPtr = writeBytes(ex, inBytes);
  const outPtr = ex.kc_alloc(outCap);
  const written = ex.kc_base64_decode(inPtr, inBytes.length, outPtr, outCap);
  if (written === 0xffffffff) {
    ex.kc_dealloc(inPtr, inBytes.length);
    ex.kc_dealloc(outPtr, outCap);
    return null;
  }
  const out = new Uint8Array(ex.memory.buffer, outPtr, written).slice();
  ex.kc_dealloc(inPtr, inBytes.length);
  ex.kc_dealloc(outPtr, outCap);
  return out;
}
