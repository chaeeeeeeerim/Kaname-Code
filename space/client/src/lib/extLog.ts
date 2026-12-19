// Registro de execução e uso das extensões, guardado só neste
// aparelho (localStorage): quais ferramentas rodaram de verdade,
// quanto demoraram, se falharam, e quantas vezes cada extensão foi
// ativada. É o que o painel de extensões mostra como saúde/uso —
// extensão útil é a que o modelo chama e funciona, não a que só
// ocupa contexto.

export interface ExtExecution {
  /** Quando rodou (epoch ms). */
  at: number;
  /** Nome da ferramenta chamada pelo modelo. */
  tool: string;
  /** Extensão dona da ferramenta ("@mobile-app-skill", "#context7"…). */
  ext: string | null;
  ok: boolean;
  /** Duração em ms. */
  ms: number;
}

export interface ExtUsage {
  uses: number;
  lastAt: number;
}

const LOG_KEY = "kaname-code:ext-exec-log-v1";
const USAGE_KEY = "kaname-code:ext-usage-v1";
const LOG_MAX = 120;

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeJson(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* armazenamento indisponível: o registro é opcional */
  }
}

export function logExtExecution(entry: Omit<ExtExecution, "at">): void {
  const log = readJson<ExtExecution[]>(LOG_KEY, []);
  log.unshift({ ...entry, at: Date.now() });
  writeJson(LOG_KEY, log.slice(0, LOG_MAX));
}

export function loadExtExecutions(): ExtExecution[] {
  const log = readJson<ExtExecution[]>(LOG_KEY, []);
  return Array.isArray(log) ? log : [];
}

export function clearExtExecutions(): void {
  writeJson(LOG_KEY, []);
}

/** Marca que a extensão foi ativada numa mensagem (menção ou fixada). */
export function recordExtUse(mention: string): void {
  const usage = readJson<Record<string, ExtUsage>>(USAGE_KEY, {});
  const current = usage[mention] ?? { uses: 0, lastAt: 0 };
  usage[mention] = { uses: current.uses + 1, lastAt: Date.now() };
  writeJson(USAGE_KEY, usage);
}

export function loadExtUsage(): Record<string, ExtUsage> {
  const usage = readJson<Record<string, ExtUsage>>(USAGE_KEY, {});
  return usage && typeof usage === "object" ? usage : {};
}
