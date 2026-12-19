// Plugins (@), Skills (&) e Connectors MCP (#) do Kaname Code.
//
// Extensão aqui NÃO é só uma instruçãozinha: o pacote inteiro é
// instalado (skills internas, commands/, agents/, scripts/,
// references/, templates/ e.mcp.json) e, quando a extensão está
// ativa, o modelo ganha ferramentas de verdade (lib/extRuntime.ts):
// carregar a skill interna certa na hora certa, executar os scripts
// JavaScript do pacote numa caixa isolada com os arquivos do projeto,
// rodar código de análise/transformação, fazer o preflight do repo
// (checagens determinísticas de loja/segurança/config) e chamar APIs
// HTTP. Script Python/shell e CLI de computador (asc, gplay, Xcode…)
// não rodam no navegador — o inventário de capacidades marca isso com
// honestidade, em vez de fingir.
//
// - Plugin @nome: pacote instalado de um repositório (manifesto
//  .claude-plugin/plugin.json, README e todos os arquivos acima).
// - Skill &nome: SKILL.md + arquivos vizinhos da pasta da skill
//   (references/, scripts/, assets/…). Mencionar &nome ativa a skill
//   e as ferramentas de execução na mensagem.
// - Connector #nome: servidor MCP remoto configurado (URL + transporte
//   + token guardado só no aparelho). Mencionar #nome entrega as
//   ferramentas do servidor para o modelo chamar de verdade. Plugin/
//   skill com.mcp.json embutido conecta os servidores dele ao ativar.
//
// Instalar: "instala dono/repo como plugin" no prompt, comandos
// /plugins /skills /connectors, ou o painel de extensões.

import {
  fetchFileText,
  fetchRepo,
  fetchSubtree,
  fetchTree,
  parseRepoInput,
  type GHTreeItem,
} from "./github";
import type { McpTool, McpTransport } from "./mcp";
import {
  bytePosToIndex,
  hasExtensionIndex,
  indexExtensionFiles,
  relevanceExtensionIndex,
  relevanceHits,
  searchExtensionIndex,
  searchTextPositions,
} from "./rustCore";

export type ExtKind = "plugin" | "skill" | "connector";

export const SIGIL: Record<ExtKind, string> = {
  plugin: "@",
  skill: "&",
  connector: "#",
};

export const KIND_LABEL: Record<ExtKind, string> = {
  plugin: "plugin",
  skill: "skill",
  connector: "connector",
};

export interface ExtFile {
  path: string;
  content: string;
}

export interface PluginContent {
  instructions: string;
  files: ExtFile[];
  version?: string;
  author?: string;
  /** Config MCP declarada no manifesto (objeto mcpServers), como JSON. */
  mcpConfig?: string;
}

export interface SkillContent {
  instructions: string;
  /** Arquivos vizinhos do SKILL.md (references/, scripts/, assets/…). */
  files?: ExtFile[];
  /** allowed-tools do frontmatter, quando a skill declara. */
  allowedTools?: string;
}

export interface ConnectorContent {
  url: string;
  transport: McpTransport;
  /** Nome do header de autenticação (o token em si fica só no aparelho). */
  authHeader: string;
  serverName?: string;
  serverVersion?: string;
  instructions?: string;
  tools: McpTool[];
  lastTestedAt?: string;
}

export type ExtContent = PluginContent | SkillContent | ConnectorContent;

export interface Extension {
  id: number;
  kind: ExtKind;
  slug: string;
  name: string;
  description: string;
  source: string;
  content: ExtContent;
  enabled: boolean;
  pinned: boolean;
  createdAt: string;
  updatedAt: string;
  /** false = só metadados (listagem leve); conteúdo carrega sob demanda */
  contentLoaded?: boolean;
  contentChars?: number;
  instructionsChars?: number;
  fileCount?: number;
  toolCount?: number;
}

/** Rascunho para salvar (id null = novo; slug igual atualiza o existente). */
export interface ExtensionDraft {
  id: number | null;
  kind: ExtKind;
  slug: string;
  name: string;
  description: string;
  source: string;
  content: ExtContent;
  enabled: boolean;
  pinned: boolean;
}

export function parseExtension(row: {
  id: number;
  kind: ExtKind;
  slug: string;
  name: string;
  description: string;
  source: string;
  content: string;
  enabled: boolean;
  pinned: boolean;
  createdAt: string;
  updatedAt: string;
  contentLoaded?: boolean;
  contentChars?: number;
  instructionsChars?: number;
  fileCount?: number;
  toolCount?: number;
}): Extension {
  let content: ExtContent = { instructions: "" };
  try {
    const parsed = JSON.parse(row.content) as ExtContent;
    if (parsed && typeof parsed === "object") content = parsed;
  } catch {
    /* conteúdo ilegível: trata como vazio */
  }
  if (row.kind === "plugin") {
    const c = content as PluginContent;
    content = {
      instructions: c.instructions ?? "",
      files: Array.isArray(c.files) ? c.files : [],
      version: c.version,
      author: c.author,
     ...(typeof c.mcpConfig === "string" ? { mcpConfig: c.mcpConfig } : {}),
    };
  } else if (row.kind === "skill") {
    const c = content as SkillContent;
    content = {
      instructions: c.instructions ?? "",
      files: Array.isArray(c.files) ? c.files : [],
     ...(typeof c.allowedTools === "string" && c.allowedTools
        ? { allowedTools: c.allowedTools }
        : {}),
    };
  } else {
    const c = content as ConnectorContent;
    content = {
      url: c.url ?? "",
      transport: c.transport === "sse" ? "sse" : "http",
      authHeader: c.authHeader || "Authorization",
      serverName: c.serverName,
      serverVersion: c.serverVersion,
      instructions: c.instructions,
      tools: Array.isArray(c.tools) ? c.tools : [],
      lastTestedAt: c.lastTestedAt,
    };
  }
  return {...row, content };
}

export function slugify(input: string): string {
  const slug = input
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64)
    .replace(/-+$/g, "");
  return slug || "extensao";
}

/**
 * Chave da versão instalada de uma extensão (id + última atualização +
 * forma do conteúdo). É a chave dos caches e do índice residente no
 * núcleo Rust: reinstalar/editar muda a chave e nada velho é reusado.
 */
export function extensionVersionKey(ext: Extension): string {
  const files = ext.kind === "connector" ? 0 : extensionFiles(ext).length;
  return `${ext.id}:${ext.updatedAt}:${files}`;
}

// Analisar o pacote (inventário) e somar o tamanho percorrem todos os
// arquivos; com plugin pesado isso rodava a cada render do card e a
// cada mensagem. Cache por versão instalada — o conteúdo só muda
// quando a chave muda.
const charsCache = new Map<string, number>();

/** Tamanho aproximado do que a extensão injeta no contexto (caracteres). */
export function extensionChars(ext: Extension): number {
  if (ext.contentLoaded === false) return ext.contentChars ?? 0;
  const key = extensionVersionKey(ext);
  const cached = charsCache.get(key);
  if (cached !== undefined) return cached;
  const value = extensionCharsUncached(ext);
  if (charsCache.size > 128) charsCache.clear();
  charsCache.set(key, value);
  return value;
}

function extensionCharsUncached(ext: Extension): number {
  if (ext.kind === "connector") {
    const c = ext.content as ConnectorContent;
    return c.tools.reduce((s, t) => s + t.name.length + t.description.length + JSON.stringify(t.inputSchema ?? {}).length, 0);
  }
  if (ext.kind === "plugin") {
    const c = ext.content as PluginContent;
    return c.instructions.length + c.files.reduce((s, f) => s + f.content.length, 0);
  }
  const c = ext.content as SkillContent;
  return c.instructions.length + (c.files ?? []).reduce((s, f) => s + f.content.length, 0);
}

// ---------- menções @ & # ----------

export interface Mention {
  kind: ExtKind;
  slug: string;
  raw: string;
}

// Tokens comuns de código que começam com @/# e NÃO são menção.
const NOT_MENTIONS = new Set([
  "include", "define", "ifdef", "ifndef", "endif", "pragma", "media",
  "import", "keyframes", "font-face", "charset", "supports", "app",
  "route", "staticmethod", "classmethod", "property", "override",
  "abstractmethod", "dataclass", "deprecated", "main", "test", "tests",
  "param", "returns", "return", "type", "see", "todo", "fixme", "note",
  "author", "version", "since", "example", "channel", "everyone", "here",
]);

function stripCode(text: string): string {
  return text
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/`[^`\n]*`/g, " ");
}

/** Encontra menções @plugin, &skill e #connector fora de blocos de código. */
export function parseMentions(text: string): Mention[] {
  const clean = stripCode(text);
  const found: Mention[] = [];
  const seen = new Set<string>();
  const re = /(?:^|[\s(>«"'])([@&#])([A-Za-z][A-Za-z0-9_-]{1,63})/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(clean)) !== null) {
    const sigil = match[1] ?? "";
    const rawSlug = match[2] ?? "";
    const slug = slugify(rawSlug);
    if (NOT_MENTIONS.has(slug)) continue;
    const kind: ExtKind = sigil === "@" ? "plugin" : sigil === "&" ? "skill" : "connector";
    const key = `${kind}:${slug}`;
    if (seen.has(key)) continue;
    seen.add(key);
    found.push({ kind, slug, raw: `${sigil}${rawSlug}` });
  }
  return found;
}

/** Token de menção sendo digitado antes do cursor (para autocomplete). */
export function mentionTokenAt(
  textBeforeCaret: string,
): { kind: ExtKind; query: string; start: number } | null {
  const match = /(?:^|\s)([@&#])([A-Za-z0-9_-]*)$/.exec(textBeforeCaret);
  if (!match) return null;
  const sigil = match[1] ?? "";
  const query = match[2] ?? "";
  const kind: ExtKind = sigil === "@" ? "plugin" : sigil === "&" ? "skill" : "connector";
  return { kind, query: query.toLowerCase(), start: textBeforeCaret.length - query.length - 1 };
}

// ---------- SKILL.md / frontmatter ----------

export interface SkillDoc {
  name: string;
  description: string;
  body: string;
  /** allowed-tools / argument-hint do frontmatter, quando declarados. */
  allowedTools?: string;
  argumentHint?: string;
}

/**
 * Frontmatter YAML simples, linha a linha: campos `chave: valor`,
 * continuações indentadas e escalares de bloco (`>`, `|-`).
 */
function parseFrontmatterFields(block: string): Record<string, string> {
  const fields: Record<string, string> = {};
  let currentKey: string | null = null;
  for (const line of block.split("\n")) {
    const fieldMatch = /^([A-Za-z][A-Za-z0-9_-]*):\s?(.*)$/.exec(line);
    if (fieldMatch && !/^\s/.test(line)) {
      currentKey = fieldMatch[1] ?? null;
      const value = (fieldMatch[2] ?? "").trim();
      if (currentKey) {
        fields[currentKey] = /^[>|][+-]?$/.test(value)
          ? ""
          : value.replace(/^["']|["']$/g, "").trim();
      }
    } else if (currentKey && /^\s+\S/.test(line)) {
      const extra = line.trim();
      fields[currentKey] = fields[currentKey]
        ? `${fields[currentKey]} ${extra}`
        : extra;
    }
  }
  for (const key of Object.keys(fields)) {
    fields[key] = (fields[key] ?? "").replace(/\s+/g, " ").trim();
  }
  return fields;
}

/** Lê o frontmatter YAML simples de um SKILL.md/comando/agente. */
export function parseSkillDoc(markdown: string, fallbackName: string): SkillDoc {
  let name = fallbackName;
  let description = "";
  let allowedTools: string | undefined;
  let argumentHint: string | undefined;
  let body = markdown.trim();
  const fm = /^---\s*\n([\s\S]*?)\n---\s*\n?/.exec(markdown);
  if (fm) {
    body = markdown.slice(fm[0].length).trim();
    const fields = parseFrontmatterFields(fm[1] ?? "");
    if (fields.name) name = fields.name;
    if (fields.description) description = fields.description;
    const tools = fields["allowed-tools"] ?? fields.allowed_tools ?? fields.tools;
    if (tools) allowedTools = tools.replace(/^- /, "").replace(/ - /g, ", ").slice(0, 400);
    const hint = fields["argument-hint"] ?? fields.argument_hint;
    if (hint) argumentHint = hint.slice(0, 200);
  }
  if (!description) {
    const firstPara = body
      .split(/\n\s*\n/)
      .map((p) => p.replace(/^#+\s*/gm, "").trim())
      .find((p) => p.length > 20 && !p.startsWith("```"));
    if (firstPara) description = firstPara.replace(/\s+/g, " ").slice(0, 220);
  }
  const titleMatch = /^#\s+(.+)$/m.exec(body);
  if (name === fallbackName && titleMatch?.[1]) name = titleMatch[1].trim();
  return {
    name,
    description,
    body,
   ...(allowedTools ? { allowedTools } : {}),
   ...(argumentHint ? { argumentHint } : {}),
  };
}

function firstParagraph(markdown: string): string {
  const clean = markdown
    .replace(/^---\s*\n[\s\S]*?\n---\s*\n?/, "")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1");
  const para = clean
    .split(/\n\s*\n/)
    .map((p) => p.replace(/^#+\s*/gm, "").replace(/[*_`>]/g, "").trim())
    .find((p) => p.length > 25 && !p.startsWith("```") && !p.startsWith("|"));
  return para ? para.replace(/\s+/g, " ").slice(0, 260) : "";
}

// Plugins MUITO PESADOS são bem-vindos: um marketplace com centenas de
// arquivos e vários MB instala inteiro (até os tetos abaixo, que são
// folgados de propósito). O que NÃO vai inteiro é o prompt: na hora de
// usar, o Kaname Code injeta só o que cabe no contexto do modelo e o
// resto fica acessível pelas ferramentas buscar_no_plugin /
// ler_arquivo_plugin (ver activeExtensionsContext).
const MAX_FILE_CHARS = 800_000;
const MAX_TOTAL_CHARS = 7_500_000;
const MAX_PLUGIN_FILES = 1_000;
const MAX_SKILLS_PER_REPO = 300;
/** Arquivo maior que isso nem baixa: entra só o aviso no lugar dele. */
const MAX_DOWNLOAD_BYTES = 10_000_000;

function cap(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max)}\n\n[…arquivo cortado pelo Kaname Code: ${text.length.toLocaleString("pt-BR")} caracteres no total. Reinstala o plugin ou pede o trecho que falta.]` : text;
}

/** Tamanho legível (KB/MB) para mostrar o peso de uma extensão. */
export function formatExtSize(chars: number): string {
  if (chars < 1024) return `${chars} B`;
  if (chars < 1024 * 1024) return `${Math.max(1, Math.round(chars / 1024))} KB`;
  return `${(chars / (1024 * 1024)).toFixed(1).replace(".", ",")} MB`;
}

/**
 * Custo real da extensão no contexto, em tokens estimados: as
 * instruções que entram quando ela é invocada (o &tokenoptimizer
 * mostrava ~1.305 tokens e não otimizava nada — agora o custo fica
 * visível no inventário antes de usar).
 */
export function extensionContextTokens(ext: Extension): number {
  const chars =
    ext.instructionsChars ??
    (ext.kind === "connector"
      ? extensionChars(ext)
      : ((ext.content as PluginContent | SkillContent).instructions?.length ?? 0));
  return Math.max(0, Math.round(chars / 3.6));
}

/** Acima disso a extensão é "pesada": usa leitura sob demanda. */
export function isHeavyExtension(ext: Extension): boolean {
  return extensionChars(ext) > 170_000;
}

// ---------- capacidades reais do pacote ----------
//
// O que a extensão traz além de texto: skills internas (cada SKILL.md
// do pacote, carregável na hora certa), comandos /nome, agentes,
// scripts (os de JavaScript rodam de verdade na caixa isolada do
// extRuntime, com os arquivos do projeto; Python/shell/CLI de
// computador não rodam no navegador e são marcados como tal),
// servidores MCP embutidos (.mcp.json), referências e templates.

export interface ExtSubSkill {
  name: string;
  slug: string;
  description: string;
  path: string;
}

export interface ExtCommand {
  name: string;
  description: string;
  argumentHint?: string;
  path: string;
}

export interface ExtAgent {
  name: string;
  description: string;
  path: string;
}

export interface ExtScript {
  path: string;
  lang: "javascript" | "python" | "shell" | "typescript" | "outro";
  /** Roda aqui, na caixa isolada do aparelho? */
  runnable: boolean;
  reason: string;
}

export interface ExtMcpServer {
  name: string;
  url: string;
  transport: McpTransport;
  authHeader: string;
}

export interface ExtCapabilities {
  subSkills: ExtSubSkill[];
  commands: ExtCommand[];
  agents: ExtAgent[];
  scripts: ExtScript[];
  /** Servidores MCP remotos embutidos no pacote (conectam ao ativar). */
  mcpServers: ExtMcpServer[];
  /** Servidores MCP locais (command/stdio): não rodam no navegador. */
  mcpLocal: string[];
  references: number;
  templates: number;
  hooks: number;
  totalFiles: number;
}

/** Arquivos instalados de um plugin/skill (connector não tem). */
export function extensionFiles(ext: Extension): ExtFile[] {
  if (ext.kind === "plugin") return (ext.content as PluginContent).files;
  if (ext.kind === "skill") return (ext.content as SkillContent).files ?? [];
  return [];
}

const NODE_ONLY_RE =
  /(?:require\(|from\s+|import\s+)['"](?:node:)?(child_process|net|dgram|worker_threads|cluster|tls|readline|puppeteer|playwright)['"]|createServer\s*\(|\.node['"]/;

export function scriptInfo(path: string, content: string): ExtScript {
  const ext = path.split(".").pop()?.toLowerCase() ?? "";
  if (ext === "py") {
    return {
      path,
      lang: "python",
      runnable: false,
      reason:
        "Python não roda no navegador — precisa de computador; se for só processamento de dados ou API pública, o modelo reimplementa a lógica em JavaScript na caixa isolada",
    };
  }
  if (ext === "sh" || ext === "bash" || ext === "zsh") {
    return {
      path,
      lang: "shell",
      runnable: false,
      reason: "script de shell precisa de um computador/terminal de verdade",
    };
  }
  if (ext === "ts" || ext === "tsx") {
    return {
      path,
      lang: "typescript",
      runnable: false,
      reason: "TypeScript precisa compilar — o modelo pode converter para JavaScript e rodar na caixa isolada",
    };
  }
  if (ext === "js" || ext === "mjs" || ext === "cjs") {
    if (NODE_ONLY_RE.test(content)) {
      return {
        path,
        lang: "javascript",
        runnable: false,
        reason: "usa recursos só do Node/computador (processo filho, rede crua, navegador automatizado…)",
      };
    }
    return {
      path,
      lang: "javascript",
      runnable: true,
      reason: "roda aqui na caixa isolada, com os arquivos da extensão e do projeto",
    };
  }
  return {
    path,
    lang: "outro",
    runnable: false,
    reason: "formato que não executa no navegador",
  };
}

function isScriptPath(path: string, content: string): boolean {
  if (/(^|\/)(node_modules|\.git)\//i.test(path)) return false;
  const inScriptsDir = /(^|\/)(scripts|bin)\//i.test(path);
  const ext = path.split(".").pop()?.toLowerCase() ?? "";
  if (inScriptsDir && ["js", "mjs", "cjs", "py", "sh", "bash", "ts", "rb", "pl"].includes(ext)) {
    return true;
  }
  if (inScriptsDir && !path.split("/").pop()?.includes(".") && content.startsWith("#!")) {
    return true;
  }
  return false;
}

const capsCache = new Map<string, ExtCapabilities>();

/** Inventário do que o pacote realmente traz (sem baixar nada). */
export function analyzeExtension(ext: Extension): ExtCapabilities {
  if (ext.contentLoaded === false) {
    return {
      subSkills: [],
      commands: [],
      agents: [],
      scripts: [],
      mcpServers: [],
      mcpLocal: [],
      references: 0,
      templates: 0,
      hooks: 0,
      totalFiles: ext.fileCount ?? 0,
    };
  }
  const key = extensionVersionKey(ext);
  const cached = capsCache.get(key);
  if (cached) return cached;
  const caps = analyzeExtensionUncached(ext);
  if (capsCache.size > 64) capsCache.clear();
  capsCache.set(key, caps);
  return caps;
}

function analyzeExtensionUncached(ext: Extension): ExtCapabilities {
  const caps: ExtCapabilities = {
    subSkills: [],
    commands: [],
    agents: [],
    scripts: [],
    mcpServers: [],
    mcpLocal: [],
    references: 0,
    templates: 0,
    hooks: 0,
    totalFiles: 0,
  };
  if (ext.kind === "connector") return caps;
  const files = extensionFiles(ext);
  caps.totalFiles = files.length;
  const seenSkill = new Set<string>();
  const mcpTexts: string[] = [];
  if (ext.kind === "plugin") {
    const mcpConfig = (ext.content as PluginContent).mcpConfig;
    if (mcpConfig) mcpTexts.push(mcpConfig);
  }
  for (const file of files) {
    const path = file.path;
    if (/(^|\/)SKILL\.md$/i.test(path)) {
      const folder = path.split("/").slice(-2, -1)[0] ?? "skill";
      const doc = parseSkillDoc(file.content, folder);
      const slug = slugify(doc.name || folder);
      if (!seenSkill.has(slug)) {
        seenSkill.add(slug);
        caps.subSkills.push({
          name: doc.name,
          slug,
          description: doc.description,
          path,
        });
      }
      continue;
    }
    const commandMatch = /(^|\/)commands\/([^/]+)\.md$/i.exec(path);
    if (commandMatch?.[2] && commandMatch[2].toLowerCase() !== "readme") {
      const doc = parseSkillDoc(file.content, commandMatch[2]);
      caps.commands.push({
        name: slugify(commandMatch[2]),
        description: doc.description,
       ...(doc.argumentHint ? { argumentHint: doc.argumentHint } : {}),
        path,
      });
      continue;
    }
    const agentMatch = /(^|\/)agents\/([^/]+)\.md$/i.exec(path);
    if (agentMatch?.[2] && agentMatch[2].toLowerCase() !== "readme") {
      const doc = parseSkillDoc(file.content, agentMatch[2]);
      caps.agents.push({
        name: slugify(doc.name || agentMatch[2]),
        description: doc.description,
        path,
      });
      continue;
    }
    if (isScriptPath(path, file.content)) {
      caps.scripts.push(scriptInfo(path, file.content));
      continue;
    }
    if (/(^|\/)(\.mcp|mcp)\.json$/i.test(path)) {
      mcpTexts.push(file.content);
      continue;
    }
    if (/(^|\/)hooks(\/|\.json$)/i.test(path)) caps.hooks += 1;
    else if (/(^|\/)(templates?|assets)\//i.test(path)) caps.templates += 1;
    else if (/(^|\/)references?\//i.test(path)) caps.references += 1;
  }
  for (const text of mcpTexts) {
    try {
      for (const entry of parseMcpConfigJson(text)) {
        if (entry.url) {
          if (!caps.mcpServers.some((s) => s.url === entry.url)) {
            caps.mcpServers.push({
              name: entry.name,
              url: entry.url,
              transport: entry.transport,
              authHeader: entry.authHeader,
            });
          }
        } else if (!caps.mcpLocal.includes(entry.name)) {
          caps.mcpLocal.push(entry.name);
        }
      }
    } catch {
      /* config MCP ilegível: ignora no inventário */
    }
  }
  caps.subSkills.sort((a, b) => a.slug.localeCompare(b.slug));
  caps.commands.sort((a, b) => a.name.localeCompare(b.name));
  caps.agents.sort((a, b) => a.name.localeCompare(b.name));
  caps.scripts.sort((a, b) => a.path.localeCompare(b.path));
  return caps;
}

export function hasCapabilities(caps: ExtCapabilities): boolean {
  return (
    caps.subSkills.length > 0 ||
    caps.commands.length > 0 ||
    caps.agents.length > 0 ||
    caps.scripts.length > 0 ||
    caps.mcpServers.length > 0 ||
    caps.mcpLocal.length > 0 ||
    caps.templates > 0 ||
    caps.references > 0
  );
}

/** Resumo em uma linha: "52 skills internas · 29 scripts (1 roda aqui…)". */
export function capabilitiesSummary(caps: ExtCapabilities): string {
  const parts: string[] = [];
  if (caps.subSkills.length > 0) {
    parts.push(
      `${caps.subSkills.length} skill${caps.subSkills.length === 1 ? "" : "s"} interna${caps.subSkills.length === 1 ? "" : "s"}`,
    );
  }
  if (caps.scripts.length > 0) {
    const runnable = caps.scripts.filter((s) => s.runnable).length;
    const computer = caps.scripts.length - runnable;
    const detail =
      runnable > 0 && computer > 0
        ? ` (${runnable} roda${runnable === 1 ? "" : "m"} aqui · ${computer} precisa${computer === 1 ? "" : "m"} de computador)`
        : runnable > 0
          ? " (rodam aqui)"
          : " (precisam de computador)";
    parts.push(`${caps.scripts.length} script${caps.scripts.length === 1 ? "" : "s"}${detail}`);
  }
  if (caps.commands.length > 0) {
    parts.push(
      `${caps.commands.length} comando${caps.commands.length === 1 ? "" : "s"} (${caps.commands
        .slice(0, 3)
        .map((c) => `/${c.name}`)
        .join(" ")}${caps.commands.length > 3 ? "…" : ""})`,
    );
  }
  if (caps.agents.length > 0) {
    parts.push(`${caps.agents.length} agente${caps.agents.length === 1 ? "" : "s"}`);
  }
  if (caps.mcpServers.length > 0) {
    parts.push(`MCP embutido: ${caps.mcpServers.map((s) => s.name).join(", ")}`);
  }
  if (caps.templates > 0) parts.push(`${caps.templates} templates/assets`);
  if (caps.references > 0) parts.push(`${caps.references} referências`);
  return parts.join(" · ");
}

/** Roda tarefas com concorrência limitada (plugin pesado baixa em paralelo). */
async function mapPool<T, R>(
  items: T[],
  concurrency: number,
  fn: (item: T, index: number) => Promise<R>,
  onProgress?: (done: number, total: number) => void,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  let done = 0;
  const workers = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    for (;;) {
      const index = next;
      next += 1;
      const item = items[index];
      if (item === undefined) return;
      results[index] = await fn(item, index);
      done += 1;
      onProgress?.(done, items.length);
    }
  });
  await Promise.all(workers);
  return results;
}

// ---------- instalação a partir de repositório ----------

export interface InstallResult {
  drafts: ExtensionDraft[];
  warnings: string[];
}

async function fetchTextFile(
  repo: string,
  path: string,
  branch: string,
  token: string | null,
): Promise<string | null> {
  try {
    return await fetchFileText(repo, path, branch, token);
  } catch {
    return null;
  }
}

function isSkillPath(path: string): boolean {
  if (/(^|\/)templates?\//i.test(path)) return false;
  // SKILL.md na raiz, em skills/nome/ ou aninhado em marketplace
  // (plugins/nome/skills/outra/SKILL.md) — plugin pesado tem de tudo.
  return /(^|\/)SKILL\.md$/i.test(path) && path.split("/").length <= 8;
}

export type InstallProgress = (text: string) => void;

interface RepoFile {
  path: string;
  size: number;
}

const PACKAGE_TEXT_EXTS = new Set([
  "md", "markdown", "txt", "json", "yaml", "yml", "toml", "xml", "csv",
  "js", "mjs", "cjs", "ts", "py", "sh", "bash", "rb", "pl", "html", "css", "svg",
]);

function isPackageTextFile(path: string): boolean {
  const base = path.split("/").pop() ?? path;
  if (!base.includes(".")) return /^(license|readme|makefile|dockerfile)$/i.test(base);
  return PACKAGE_TEXT_EXTS.has(base.split(".").pop()?.toLowerCase() ?? "");
}

/** Prioridade dentro do pacote: script (função!) e referência primeiro. */
function packageFilePriority(path: string): number {
  if (/(^|\/)scripts\//i.test(path)) return 0;
  if (/(^|\/)references?\//i.test(path)) return 1;
  if (/(^|\/)(commands|agents)\//i.test(path)) return 2;
  if (/(^|\/)(templates?|assets)\//i.test(path)) return 3;
  return 4;
}

/**
 * Arquivos vizinhos de um SKILL.md: a pasta inteira da skill
 * (scripts/, references/, assets/…) — é onde mora a função de
 * verdade do pacote, não só a instrução. Skill na raiz do repo pega
 * só as pastas de pacote da raiz, para não engolir o repo todo.
 */
function skillSiblingFiles(
  skillPath: string,
  files: RepoFile[],
  allSkillPaths: string[],
): { file: RepoFile; relPath: string }[] {
  const folder = skillPath.replace(/\/?SKILL\.md$/i, "");
  const nestedFolders = allSkillPaths
    .filter((p) => p !== skillPath)
    .map((p) => p.replace(/\/?SKILL\.md$/i, ""))
    .filter((f) => f && (folder ? f.startsWith(`${folder}/`) : true));
  const candidates: { file: RepoFile; relPath: string }[] = [];
  for (const file of files) {
    const path = file.path;
    if (path === skillPath) continue;
    if (/(^|\/)(node_modules|\.git|\.github)\//i.test(path)) continue;
    if (!isPackageTextFile(path)) continue;
    let relPath: string | null = null;
    if (folder) {
      if (!path.startsWith(`${folder}/`)) continue;
      relPath = path.slice(folder.length + 1);
    } else if (/^(scripts|references?|assets|templates?|commands|agents)\//i.test(path)) {
      relPath = path;
    }
    if (!relPath || relPath.split("/").length > 5) continue;
    if (nestedFolders.some((f) => path === `${f}/SKILL.md` || path.startsWith(`${f}/`))) {
      continue;
    }
    candidates.push({ file, relPath });
  }
  return candidates.sort(
    (a, b) =>
      packageFilePriority(a.relPath) - packageFilePriority(b.relPath) ||
      a.file.size - b.file.size ||
      a.relPath.localeCompare(b.relPath),
  );
}

const MAX_SKILL_FILES = 80;
const MAX_SKILL_FILES_CHARS = 2_000_000;

async function installSkillsFromRepo(
  repo: string,
  branch: string,
  files: RepoFile[],
  token: string | null,
  onProgress?: InstallProgress,
): Promise<InstallResult> {
  const skillPaths = files.map((f) => f.path).filter(isSkillPath);
  const warnings: string[] = [];
  if (skillPaths.length > MAX_SKILLS_PER_REPO) {
    warnings.push(
      `repo com ${skillPaths.length} skills — instalei as primeiras ${MAX_SKILLS_PER_REPO}`,
    );
  }
  const chosen = skillPaths.slice(0, MAX_SKILLS_PER_REPO);
  if (chosen.length > 0) {
    let siblingTotal = 0;
    let siblingSkipped = 0;
    const drafts = await mapPool(
      chosen,
      10,
      async (path): Promise<ExtensionDraft | null> => {
        const raw = await fetchTextFile(repo, path, branch, token);
        if (!raw) return null;
        const folder = path.split("/").slice(-2, -1)[0] ?? repo.split("/")[1] ?? "skill";
        const doc = parseSkillDoc(raw, folder);
        // pacote da skill: scripts/referências/templates vizinhos
        const siblings = skillSiblingFiles(path, files, skillPaths);
        const skillFiles: ExtFile[] = [];
        let budget = MAX_SKILL_FILES_CHARS;
        for (const { file, relPath } of siblings) {
          if (skillFiles.length >= MAX_SKILL_FILES || file.size > MAX_DOWNLOAD_BYTES) {
            siblingSkipped += 1;
            continue;
          }
          const cost = Math.min(file.size || MAX_FILE_CHARS, MAX_FILE_CHARS);
          if (cost > budget && skillFiles.length > 0) {
            siblingSkipped += 1;
            continue;
          }
          budget -= cost;
          const content = await fetchTextFile(repo, file.path, branch, token);
          if (content === null) {
            siblingSkipped += 1;
            continue;
          }
          skillFiles.push({ path: relPath, content: cap(content, MAX_FILE_CHARS) });
          siblingTotal += 1;
        }
        skillFiles.sort((a, b) => a.path.localeCompare(b.path));
        return {
          id: null,
          kind: "skill",
          slug: slugify(doc.name || folder),
          name: doc.name.slice(0, 120),
          description: doc.description.slice(0, 1000),
          source: `${repo} · ${path}`.slice(0, 500),
          content: {
            instructions: cap(doc.body, MAX_FILE_CHARS),
            files: skillFiles,
           ...(doc.allowedTools ? { allowedTools: doc.allowedTools } : {}),
          },
          enabled: true,
          pinned: false,
        };
      },
      (done, total) => onProgress?.(`baixando skills e os arquivos delas… ${done}/${total}`),
    );
    const ok = drafts.filter((d): d is ExtensionDraft => d !== null);
    const failed = chosen.length - ok.length;
    if (failed > 0) warnings.push(`não consegui ler ${failed} SKILL.md do repo`);
    if (siblingTotal > 0) {
      warnings.push(
        `pacote completo: junto das skills vieram ${siblingTotal} arquivo(s) vizinhos (scripts, referências, templates) — script JavaScript roda aqui na caixa isolada; Python/shell fica marcado como “precisa de computador”`,
      );
    }
    if (siblingSkipped > 0) {
      warnings.push(`${siblingSkipped} arquivo(s) vizinhos ficaram de fora pelo teto de tamanho da skill`);
    }
    if (ok.length > 0) return { drafts: ok, warnings };
  }
  // sem SKILL.md: o README vira a skill
  const readmePath = files.map((f) => f.path).find((p) => /^readme\.md$/i.test(p));
  if (readmePath) {
    const raw = await fetchTextFile(repo, readmePath, branch, token);
    if (raw) {
      const repoName = repo.split("/")[1] ?? "skill";
      const doc = parseSkillDoc(raw, repoName);
      return {
        drafts: [
          {
            id: null,
            kind: "skill",
            slug: slugify(repoName),
            name: doc.name.slice(0, 120),
            description: (doc.description || firstParagraph(raw)).slice(0, 1000),
            source: `${repo} · ${readmePath} (sem SKILL.md, usei o README)`.slice(0, 500),
            content: { instructions: cap(doc.body, MAX_FILE_CHARS) },
            enabled: true,
            pinned: false,
          },
        ],
        warnings: ["esse repo não tem SKILL.md — instalei o README como instruções da skill"],
      };
    }
  }
  throw new Error(
    `não achei SKILL.md nem README.md em ${repo}. Uma skill precisa de um arquivo SKILL.md (na raiz ou em skills/nome/SKILL.md).`,
  );
}

interface PluginManifest {
  name?: string;
  description?: string;
  version?: string;
  author?: string | { name?: string };
  /** Servidores MCP declarados no manifesto (objeto ou caminho). */
  mcpServers?: unknown;
}

/**
 * Arquivos que fazem parte do plugin, em qualquer layout: plugin
 * simples (skills/, commands/, agents/ na raiz), marketplace pesado
 * (plugins/nome/skills/…, plugins/nome/agents/…), referências dentro
 * das skills e manifestos aninhados. O pacote INTEIRO entra — não só
 * os.md: scripts/ (a função de verdade), templates/, assets/ de
 * texto,.mcp.json (servidor MCP embutido) e hooks/.
 */
function pluginFilePriority(path: string): number | null {
  if (/(^|\/)(node_modules|\.git|\.github)\//i.test(path)) return null;
  if (path.split("/").length > 10) return null;
  if (/(^|\/)(CLAUDE|AGENTS)\.md$/i.test(path)) return 0;
  if (isSkillPath(path)) return 1;
  if (/(^|\/)(\.mcp|mcp)\.json$/i.test(path)) return 1;
  if (/(^|\/)scripts\/[^/]+\.(js|mjs|cjs|py|sh|bash|ts|rb|pl)$/i.test(path)) return 2;
  if (/(^|\/)scripts\//i.test(path) && isPackageTextFile(path)) return 3;
  if (/(^|\/)(commands|agents)\/[^/]+\.(md|yaml|yml)$/i.test(path)) return 2;
  if (/(^|\/)skills\/.+\.(md|txt|json|yaml|yml)$/i.test(path)) return 3;
  if (/(^|\/)references?\//i.test(path) && isPackageTextFile(path)) return 3;
  if (/(^|\/)\.claude\/.+\.md$/i.test(path)) return 3;
  if (/(^|\/)(templates?|assets)\//i.test(path) && isPackageTextFile(path)) return 4;
  if (/(^|\/)hooks(\/|\.json$)/i.test(path) && isPackageTextFile(path)) return 4;
  if (/(^|\/)plugin\.json$/i.test(path)) return 4;
  if (/^[^/]+\.md$/i.test(path)) return 5; // CREDITS, CHANGELOG etc. da raiz
  return null;
}

async function installPluginFromRepo(
  repo: string,
  branch: string,
  files: RepoFile[],
  token: string | null,
  onProgress?: InstallProgress,
): Promise<InstallResult> {
  const warnings: string[] = [];
  const paths = files.map((f) => f.path);
  let manifest: PluginManifest = {};
  const manifestPath = [".claude-plugin/plugin.json", "plugin.json"].find((p) => paths.includes(p));
  if (manifestPath) {
    const raw = await fetchTextFile(repo, manifestPath, branch, token);
    if (raw) {
      try {
        manifest = JSON.parse(raw) as PluginManifest;
      } catch {
        warnings.push(`o manifesto ${manifestPath} não é JSON válido — ignorei`);
      }
    }
  }

  const readmePath = paths.find((p) => /^readme\.md$/i.test(p));
  const readme = readmePath ? await fetchTextFile(repo, readmePath, branch, token) : null;
  const instructions = readme ? cap(readme, 300_000) : "";

  // Escolhe o que entra ANTES de baixar (a árvore já traz os tamanhos):
  // prioridade do tipo de arquivo, depois os menores primeiro para
  // caber o máximo de arquivos dentro do teto — mesmo pesado, instala.
  const wanted = files
    .map((f) => ({...f, priority: pluginFilePriority(f.path) }))
    .filter((f): f is RepoFile & { priority: number } => f.priority !== null)
    .sort((a, b) => a.priority - b.priority || a.size - b.size || a.path.localeCompare(b.path));

  let budget = MAX_TOTAL_CHARS - instructions.length;
  const chosen: RepoFile[] = [];
  let skipped = 0;
  for (const file of wanted) {
    if (chosen.length >= MAX_PLUGIN_FILES) {
      skipped += 1;
      continue;
    }
    const cost = Math.min(file.size || MAX_FILE_CHARS, MAX_FILE_CHARS);
    if (cost > budget && chosen.length > 0) {
      skipped += 1;
      continue;
    }
    budget -= cost;
    chosen.push(file);
  }
  if (skipped > 0) {
    warnings.push(
      `plugin gigante (${wanted.length} arquivos do pacote): instalei ${chosen.length} e ${skipped} ficaram de fora pelo teto de ${formatExtSize(MAX_TOTAL_CHARS)} — o essencial entrou primeiro`,
    );
  }
  if (chosen.length > 40) {
    onProgress?.(`plugin pesado: baixando ${chosen.length} arquivos…`);
  }

  let failed = 0;
  const downloaded = await mapPool(
    chosen,
    10,
    async (file): Promise<ExtFile | null> => {
      if (file.size > MAX_DOWNLOAD_BYTES) {
        return {
          path: file.path,
          content: `[arquivo de ${formatExtSize(file.size)} — grande demais para guardar no aparelho; o conteúdo dele não foi instalado]`,
        };
      }
      const raw = await fetchTextFile(repo, file.path, branch, token);
      if (raw === null) {
        failed += 1;
        return null;
      }
      return { path: file.path, content: cap(raw, MAX_FILE_CHARS) };
    },
    (done, total) => {
      if (total > 40) onProgress?.(`baixando arquivos do plugin… ${done}/${total}`);
    },
  );
  const pluginFiles = downloaded
    .filter((f): f is ExtFile => f !== null)
    .sort((a, b) => a.path.localeCompare(b.path));
  if (failed > 0) warnings.push(`não consegui baixar ${failed} arquivo(s) do plugin`);

  const repoName = repo.split("/")[1] ?? "plugin";
  const name = (manifest.name?.trim() || repoName).slice(0, 120);
  const description = (
    manifest.description?.trim() ||
    (readme ? firstParagraph(readme) : "") ||
    `Plugin instalado de ${repo}`
  ).slice(0, 1000);
  if (!readme && pluginFiles.length === 0 && !manifestPath) {
    throw new Error(
      `não achei cara de plugin em ${repo}: sem.claude-plugin/plugin.json, sem README.md e sem skills/commands/agents. Confere se é o repo certo.`,
    );
  }
  if (!manifestPath && pluginFiles.length > 0) {
    warnings.push("sem manifesto.claude-plugin/plugin.json na raiz — montei o plugin a partir do README e dos arquivos de instruções do repo");
  }
  const totalChars =
    instructions.length + pluginFiles.reduce((s, f) => s + f.content.length, 0);
  if (totalChars > 170_000) {
    warnings.push(
      `plugin pesado instalado: ${pluginFiles.length} arquivos, ${formatExtSize(totalChars)} — na hora de usar, carrego o que cabe no contexto do modelo e leio o resto sob demanda`,
    );
  }
  const author =
    typeof manifest.author === "string" ? manifest.author : manifest.author?.name;
  // MCP declarado direto no manifesto (objeto mcpServers) também entra:
  // ao ativar o plugin, o servidor remoto conecta e entrega as
  // ferramentas dele ao modelo, igual a um connector #.
  const mcpConfig =
    manifest.mcpServers && typeof manifest.mcpServers === "object"
      ? JSON.stringify({ mcpServers: manifest.mcpServers })
      : undefined;
  const draft: ExtensionDraft = {
    id: null,
    kind: "plugin",
    slug: slugify(name),
    name,
    description,
    source: repo,
    content: {
      instructions: instructions || description,
      files: pluginFiles,
     ...(manifest.version ? { version: String(manifest.version).slice(0, 40) } : {}),
     ...(author ? { author: String(author).slice(0, 120) } : {}),
     ...(mcpConfig ? { mcpConfig } : {}),
    },
    enabled: true,
    pinned: false,
  };
  const caps = analyzeExtension({...draft, id: 0, createdAt: "", updatedAt: "" });
  const summary = capabilitiesSummary(caps);
  if (summary) {
    warnings.push(
      `pacote completo instalado: ${summary}. Ao mencionar @${draft.slug}, o modelo carrega a skill interna certa na hora certa, executa script JavaScript na caixa isolada e ganha analisar_projeto/executar_codigo/http_requisicao — não é só instrução.`,
    );
  }
  return { drafts: [draft], warnings };
}

export interface McpConfigEntry {
  name: string;
  url: string | null;
  transport: McpTransport;
  authHeader: string;
  command: string | null;
}

/** Lê um JSON de config MCP no formato { mcpServers: { nome: {url|command} } }. */
export function parseMcpConfigJson(text: string): McpConfigEntry[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error("isso não é um JSON válido — cola a config no formato { \"mcpServers\": {... } }");
  }
  const root = parsed as Record<string, unknown>;
  const servers =
    (root.mcpServers as Record<string, unknown> | undefined) ??
    (root.mcp_servers as Record<string, unknown> | undefined) ??
    root;
  const entries: McpConfigEntry[] = [];
  for (const [name, raw] of Object.entries(servers)) {
    if (!raw || typeof raw !== "object") continue;
    const cfg = raw as Record<string, unknown>;
    const url = typeof cfg.url === "string" ? cfg.url : typeof cfg.serverUrl === "string" ? cfg.serverUrl : null;
    const command = typeof cfg.command === "string" ? cfg.command : null;
    if (!url && !command) continue;
    const type = typeof cfg.type === "string" ? cfg.type.toLowerCase() : "";
    const transport: McpTransport =
      type === "sse" || (url !== null && /\/sse\/?$/.test(url)) ? "sse" : "http";
    let authHeader = "Authorization";
    const headers = cfg.headers as Record<string, unknown> | undefined;
    if (headers) {
      const first = Object.keys(headers)[0];
      if (first) authHeader = first;
    }
    entries.push({ name, url, transport, authHeader, command });
  }
  if (entries.length === 0) {
    throw new Error("não achei nenhum servidor MCP nessa config (esperado: mcpServers com url ou command)");
  }
  return entries;
}

async function installConnectorsFromRepo(
  repo: string,
  branch: string,
  files: RepoFile[],
  token: string | null,
): Promise<InstallResult> {
  const paths = files.map((f) => f.path);
  const configPath = [".mcp.json", "mcp.json", ".claude-plugin/mcp.json"].find((p) =>
    paths.includes(p),
  );
  if (!configPath) {
    throw new Error(
      `não achei config MCP (.mcp.json) em ${repo}. Um connector precisa da URL de um servidor MCP remoto — configura na mão no painel de connectors, ou cola o JSON da config.`,
    );
  }
  const raw = await fetchTextFile(repo, configPath, branch, token);
  if (!raw) throw new Error(`não consegui ler ${configPath} de ${repo}`);
  const entries = parseMcpConfigJson(raw);
  const drafts: ExtensionDraft[] = [];
  const warnings: string[] = [];
  for (const entry of entries) {
    if (!entry.url) {
      warnings.push(
        `"${entry.name}" é um servidor MCP local (command: ${entry.command ?? "?"}) — ele roda no computador, não no navegador. Só connectors com URL remota funcionam aqui.`,
      );
      continue;
    }
    drafts.push({
      id: null,
      kind: "connector",
      slug: slugify(entry.name),
      name: entry.name.slice(0, 120),
      description: `Servidor MCP de ${repo}`,
      source: `${repo} · ${configPath}`.slice(0, 500),
      content: {
        url: entry.url,
        transport: entry.transport,
        authHeader: entry.authHeader,
        tools: [],
      },
      enabled: true,
      pinned: false,
    });
  }
  if (drafts.length === 0) {
    throw new Error(
      `a config MCP de ${repo} só tem servidor local (command) — no navegador só funciona servidor MCP remoto, com URL https. ${warnings.join(" ")}`,
    );
  }
  return { drafts, warnings };
}

/**
 * Instala plugin/skill/connector a partir de um repositório do GitHub
 * (dono/repo ou URL) ou de uma URL direta de arquivo.md. Plugin
 * pesado (marketplace com centenas de arquivos) instala inteiro:
 * baixa em paralelo pelo caminho raw e, se a árvore do repo vier
 * truncada pelo GitHub, busca as pastas do plugin separadamente.
 */
export async function installFromSource(
  kind: ExtKind,
  input: string,
  ghToken: string | null,
  onProgress?: InstallProgress,
): Promise<InstallResult> {
  const trimmed = input.trim();
  const repo = parseRepoInput(trimmed);
  const looksLikeFileUrl =
    /^https?:\/\//i.test(trimmed) &&
    (/\.(md|markdown|json)(\?|$)/i.test(trimmed) || trimmed.includes("raw.githubusercontent.com"));

  if (looksLikeFileUrl && kind !== "connector") {
    let text: string;
    try {
      const res = await fetch(trimmed);
      if (!res.ok) throw new Error(`a URL respondeu ${res.status}`);
      text = await res.text();
    } catch (err) {
      throw new Error(
        `não consegui baixar ${trimmed}: ${err instanceof Error ? err.message : "falha de rede"} (a URL precisa liberar CORS; raw.githubusercontent.com libera)`,
      );
    }
    const fileName = trimmed.split("/").pop()?.replace(/\.(md|markdown|json)$/i, "") ?? "extensao";
    const doc = parseSkillDoc(text, fileName);
    if (kind === "skill") {
      return {
        drafts: [
          {
            id: null, kind, slug: slugify(doc.name), name: doc.name.slice(0, 120),
            description: doc.description.slice(0, 1000), source: trimmed.slice(0, 500),
            content: { instructions: cap(doc.body, MAX_FILE_CHARS) },
            enabled: true, pinned: false,
          },
        ],
        warnings: [],
      };
    }
    return {
      drafts: [
        {
          id: null, kind, slug: slugify(doc.name), name: doc.name.slice(0, 120),
          description: (doc.description || firstParagraph(text)).slice(0, 1000),
          source: trimmed.slice(0, 500),
          content: { instructions: cap(text, MAX_FILE_CHARS), files: [] },
          enabled: true, pinned: false,
        },
      ],
      warnings: [],
    };
  }

  if (!repo) {
    throw new Error("formato esperado: dono/repo, URL do GitHub ou URL direta de um arquivo.md");
  }
  onProgress?.(`lendo ${repo}…`);
  const info = await fetchRepo(repo, ghToken);
  const tree = await fetchTree(repo, info.defaultBranch, ghToken);
  let items: GHTreeItem[] = tree.items;
  let truncated = tree.truncated;
  if (truncated) {
    // Repo gigante: a árvore recursiva veio cortada. Busca as pastas
    // onde plugin/skill mora, uma por uma, e junta tudo.
    onProgress?.("repo gigante: buscando as pastas do plugin separadamente…");
    const dirs = ["plugins", "skills", "commands", "agents", ".claude", ".claude-plugin"];
    const seen = new Set(items.map((i) => i.path));
    let stillTruncated = false;
    for (const dir of dirs) {
      try {
        const sub = await fetchSubtree(repo, info.defaultBranch, dir, ghToken);
        if (sub.truncated) stillTruncated = true;
        for (const item of sub.items) {
          if (!seen.has(item.path)) {
            seen.add(item.path);
            items.push(item);
          }
        }
      } catch {
        /* pasta não existe nesse repo: segue */
      }
    }
    truncated = stillTruncated;
  }
  const files: RepoFile[] = items
    .filter((i) => i.type === "blob")
    .map((i) => ({ path: i.path, size: i.size ?? 0 }));
  const result =
    kind === "skill"
      ? await installSkillsFromRepo(repo, info.defaultBranch, files, ghToken, onProgress)
      : kind === "plugin"
        ? await installPluginFromRepo(repo, info.defaultBranch, files, ghToken, onProgress)
        : await installConnectorsFromRepo(repo, info.defaultBranch, files, ghToken);
  if (truncated) {
    result.warnings.push("repo tão grande que até as pastas vieram truncadas pelo GitHub — pode ter ficado arquivo de fora");
  }
  return result;
}

// ---------- reinstalar extensão já existente ----------

/**
 * De onde uma extensão instalada pode ser reinstalada: o repo ou a URL
 * guardados na origem dela. Criada na mão / pré-instalada / sugestão
 * não tem repo aqui (quem chama resolve pelo rascunho original).
 */
export function reinstallSource(ext: Extension): string | null {
  const source = ext.source.trim();
  if (/^https?:\/\//i.test(source)) return source;
  const repoPart = source.split(" · ")[0] ?? "";
  return parseRepoInput(repoPart);
}

/**
 * Reinstala uma extensão da origem dela (repo/URL), atualizando o
 * conteúdo para a versão atual do repositório e PRESERVANDO id, slug
 * (as menções @nome continuam valendo), ligado/desligado e fixado.
 * Devolve o rascunho pronto para salvar; edições manuais no conteúdo
 * são sobrescritas — é o sentido de reinstalar.
 */
export async function reinstallFromSource(
  ext: Extension,
  ghToken: string | null,
  onProgress?: InstallProgress,
): Promise<{ draft: ExtensionDraft; warnings: string[] }> {
  const source = reinstallSource(ext);
  if (!source) {
    throw new Error(
      `${SIGIL[ext.kind]}${ext.slug} não veio de um repositório (origem: ${ext.source || "desconhecida"}) — reinstala instalando de novo pelo dono/repo, ou edita no card.`,
    );
  }
  const result = await installFromSource(ext.kind, source, ghToken, onProgress);
  const match =
    result.drafts.find((d) => d.slug === ext.slug) ??
    (result.drafts.length === 1 ? result.drafts[0] : undefined);
  if (!match) {
    throw new Error(
      `reinstalei ${source}, mas ${SIGIL[ext.kind]}${ext.slug} não está mais lá (achei: ${result.drafts.map((d) => `${SIGIL[d.kind]}${d.slug}`).join(" ") || "nada"}). A versão antiga continua instalada.`,
    );
  }
  let content = match.content;
  if (ext.kind === "connector") {
    const old = ext.content as ConnectorContent;
    const fresh = match.content as ConnectorContent;
    // mesma URL: mantém ferramentas já testadas; URL nova: testa de novo
    if (old.url === fresh.url) {
      content = {
       ...fresh,
        serverName: old.serverName,
        serverVersion: old.serverVersion,
        instructions: old.instructions,
        tools: old.tools,
        lastTestedAt: old.lastTestedAt,
      };
    }
  }
  return {
    draft: {
     ...match,
      id: ext.id,
      slug: ext.slug,
      content,
      enabled: ext.enabled,
      pinned: ext.pinned,
    },
    warnings: result.warnings,
  };
}

// ---------- contexto para o modelo ----------

/**
 * Índice leve das extensões ligadas (vai no prompt de sistema): só
 * menção + descrição curta, com teto de caracteres. O conteúdo de
 * nenhuma extensão entra aqui — só a invocada entra no contexto, e
 * o resto é lido sob demanda pelas ferramentas dela.
 */
export function extensionsCatalog(extensions: Extension[]): string {
  const enabled = extensions.filter((e) => e.enabled);
  if (enabled.length === 0) return "";
  const MAX_CATALOG_CHARS = 6_000;
  const lines: string[] = [];
  let used = 0;
  let hidden = 0;
  for (const e of enabled) {
    const desc = (e.description || e.name).replace(/\s+/g, " ").slice(0, 140);
    const cost =
      e.kind !== "connector" ? ` [custo ao invocar: ~${extensionContextTokens(e).toLocaleString("pt-BR")} tokens]` : "";
    const line = `- ${SIGIL[e.kind]}${e.slug} (${KIND_LABEL[e.kind]}${e.pinned ? ", fixado: sempre ativo" : ""}): ${desc}${cost}`;
    if (used + line.length > MAX_CATALOG_CHARS) {
      hidden += 1;
      continue;
    }
    lines.push(line);
    used += line.length + 1;
  }
  return `## Plugins, skills e connectors do Kaname Code (índice leve)

O usuário chama extensão pelo símbolo: plugin @nome, skill &nome, connector #nome. Só a extensão invocada (ou fixada) entra no contexto com instruções e ferramentas; as demais ficam neste índice leve. Extensão ativa ganha ferramentas de verdade (carregar parte do pacote, executar script/código em caixa isolada, analisar projeto, HTTP, buscar/ler arquivo do pacote). Script Python/shell e CLI de computador não rodam no navegador: faça o que der aqui e entregue o comando exato, sem fingir que rodou. Se o pedido combina com uma extensão não mencionada, sugere em uma linha: "quer que eu use @nome?".

Extensões instaladas e ligadas (${enabled.length}):
${lines.join("\n")}${hidden > 0 ? `\n- …e mais ${hidden} extensões no índice (teto de contexto do catálogo)` : ""}`;
}

/** Arquivos virtuais de uma extensão (instruções + arquivos do pacote). */
export function extensionVirtualFiles(ext: Extension): ExtFile[] {
  if (ext.kind === "plugin") {
    const c = ext.content as PluginContent;
    return [{ path: "instruções (README)", content: c.instructions },...c.files];
  }
  if (ext.kind === "skill") {
    const c = ext.content as SkillContent;
    return [{ path: "instruções", content: c.instructions },...(c.files ?? [])];
  }
  return [];
}

/**
 * Bloco de capacidades de uma extensão ativa: o inventário do pacote
 * e como usar as ferramentas que ele destrava. É o que transforma
 * "instruçãozinha" em função: skill interna carregável, script
 * executável, comando, MCP embutido — com o limite honesto do que
 * precisa de computador.
 */
export function capabilitiesContext(ext: Extension, maxChars = 7_000): string {
  const caps = analyzeExtension(ext);
  if (!hasCapabilities(caps)) return "";
  const mention = `${SIGIL[ext.kind]}${ext.slug}`;
  const lines: string[] = [
    `#### Capacidades reais de ${mention} (ferramentas, não só texto)`,
    "",
    `Pacote instalado: ${capabilitiesSummary(caps)}. Ferramentas destravadas nesta conversa: carregar_parte_extensao, executar_script_extensao, executar_codigo, analisar_projeto (com repo escolhido), http_requisicao, buscar_no_plugin, ler_arquivo_plugin${caps.mcpServers.length > 0 ? ", e as ferramentas do MCP embutido" : ""}.`,
  ];
  if (caps.subSkills.length > 0) {
    lines.push(
      "",
      `Skills internas de ${mention} — NÃO tente seguir todas de uma vez: na etapa certa, carregue a skill daquela etapa com carregar_parte_extensao(extensao="${ext.slug}", tipo="skill", nome="<nome>") e siga ela:`,
    );
    // orquestradora primeiro (nome parecido com o do pacote ou que se
    // declara orquestradora), depois o resto em ordem alfabética;
    // descrição encurta quando o pacote tem dezenas de skills, para o
    // índice inteiro caber sem cortar justamente a principal
    const descChars = caps.subSkills.length > 30 ? 72 : 150;
    const ordered = [...caps.subSkills].sort((a, b) => {
      const score = (s: ExtSubSkill) =>
        (s.slug === ext.slug || ext.slug.startsWith(s.slug) || s.slug.startsWith(ext.slug)
          ? 2
          : 0) + (/orquestrador|orchestrator/i.test(s.description) ? 1 : 0);
      return score(b) - score(a) || a.slug.localeCompare(b.slug);
    });
    for (const skill of ordered) {
      const desc = skill.description.replace(/\s+/g, " ").slice(0, descChars);
      lines.push(`- ${skill.slug}${desc ? `: ${desc}` : ""}`);
    }
  }
  if (caps.commands.length > 0) {
    lines.push(
      "",
      `Comandos de ${mention} (o usuário também pode digitar /nome no prompt): ${caps.commands
        .map((c) => `/${c.name}${c.description ? ` (${c.description.replace(/\s+/g, " ").slice(0, 90)})` : ""}`)
        .join("; ")}. Para executar um deles, carregar_parte_extensao(extensao="${ext.slug}", tipo="comando", nome="<nome>", argumentos="...").`,
    );
  }
  if (caps.agents.length > 0) {
    lines.push(
      "",
      `Agentes de ${mention}: ${caps.agents.map((a) => a.name).join(", ")} — carregue o papel com carregar_parte_extensao(tipo="agente") quando a tarefa pedir aquele especialista.`,
    );
  }
  if (caps.scripts.length > 0) {
    const runnable = caps.scripts.filter((s) => s.runnable);
    const computer = caps.scripts.filter((s) => !s.runnable);
    lines.push("", "Scripts do pacote:");
    for (const script of runnable.slice(0, 20)) {
      lines.push(
        `- RODÁVEL AQUI: ${script.path} — execute com executar_script_extensao(extensao="${ext.slug}", script="${script.path}", argumentos=[...]) em vez de simular a saída.`,
      );
    }
    if (runnable.length > 20) lines.push(`- …e mais ${runnable.length - 20} scripts rodáveis (buscar_no_plugin acha).`);
    if (computer.length > 0) {
      const langs = [...new Set(computer.map((s) => s.lang))].join("/");
      lines.push(
        `- PRECISAM DE COMPUTADOR (${computer.length} scripts ${langs}: ${computer
          .slice(0, 8)
          .map((s) => s.path)
          .join(", ")}${computer.length > 8 ? ", …" : ""}): não executam no navegador. Leia o script com ler_arquivo_plugin para entender o que ele faz; se for só processamento de dados/API pública, reimplemente a lógica com executar_codigo; se chamar CLI/local (asc, gplay, Xcode, gradle, chave.p8, keystore…), faça aqui a parte possível e entregue o comando exato para o usuário rodar no computador. Nunca afirme que um desses rodou.`,
      );
    }
  }
  if (caps.mcpServers.length > 0) {
    lines.push(
      "",
      `MCP embutido em ${mention}: ${caps.mcpServers.map((s) => s.name).join(", ")} — o servidor só conecta se o usuário aprovou aquele destino no card da extensão; aprovado, as ferramentas dele entram nesta conversa com prefixo ${ext.slug}__. Se não estiver conectado, não invente resultado dele: avise que falta aprovar em /plugins (ferramentas).`,
    );
  }
  if (caps.mcpLocal.length > 0) {
    lines.push(
      "",
      `MCP local de ${mention} (${caps.mcpLocal.join(", ")}): é servidor stdio de computador, não conecta no navegador.`,
    );
  }
  if (caps.hooks > 0) {
    lines.push(
      "",
      `Hooks do pacote (${caps.hooks}): rodam no computador do usuário (Claude Code), não aqui — não conte com eles.`,
    );
  }
  const text = lines.join("\n");
  return text.length > maxChars
    ? `${text.slice(0, maxChars)}\n[…inventário cortado: usa buscar_no_plugin para achar o resto do pacote]`
    : text;
}

function queryTerms(query: string): string[] {
  const stop = new Set([
    "para", "com", "que", "uma", "esse", "essa", "isso", "como", "mais",
    "plugin", "skill", "faz", "fazer", "quero", "usar", "usa", "the", "and",
  ]);
  return [
   ...new Set(
      query
        .normalize("NFD")
        .replace(/[̀-ͯ]/g, "")
        .toLowerCase()
        .split(/[^a-z0-9]+/)
        .filter((w) => w.length >= 3 && !stop.has(w)),
    ),
  ].slice(0, 24);
}

/** Bônus de caminho na relevância (SKILL.md, commands/, termo no nome). */
function filePathBonus(file: ExtFile, terms: string[]): number {
  let score = 0;
  if (/(^|\/)SKILL\.md$/i.test(file.path)) score += 6;
  if (/(^|\/)(commands|agents)\//i.test(file.path)) score += 4;
  if (/(CLAUDE|AGENTS)\.md$/i.test(file.path)) score += 5;
  if (terms.length > 0) {
    const path = file.path
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .toLowerCase();
    for (const term of terms) {
      if (path.includes(term)) score += 14;
    }
  }
  return score;
}

/**
 * Garante o pacote no índice residente do núcleo Rust (sobe uma vez
 * por versão instalada). Devolve a chave do índice, ou null quando o
 * Rust não está ativo — aí busca/relevância usam o caminho JS.
 */
export function ensureExtensionIndex(ext: Extension): string | null {
  if (ext.kind === "connector") return null;
  const key = extensionVersionKey(ext);
  if (hasExtensionIndex(key)) return key;
  const files = extensionVirtualFiles(ext);
  return indexExtensionFiles(
    key,
    files.map((f) => f.content),
  )
    ? key
    : null;
}

/**
 * Arquivos do pacote ordenados por relevância para o pedido, com o
 * placar de cada um pré-computado UMA vez. Antes, o comparador do
 * sort recalculava a relevância (cópia em minúsculas de 20 mil
 * caracteres por arquivo) a cada comparação — era um dos motivos de
 * travar ao usar plugin pesado. Agora a parte textual roda no núcleo
 * Rust sobre o índice residente; sem Rust, o mesmo cálculo em JS,
 * mas também uma vez por arquivo.
 */
function rankFilesByRelevance(
  ext: Extension,
  files: ExtFile[],
  terms: string[],
): { ranked: ExtFile[]; scoreOf: (file: ExtFile) => number } {
  const textual =
    terms.length === 0
      ? files.map(() => 0)
      : (() => {
          const indexKey = ensureExtensionIndex(ext);
          // o índice guarda instruções + arquivos; os placares dos
          // arquivos começam no segundo
          const indexed = indexKey
            ? relevanceExtensionIndex(indexKey, terms, 6, 20_000)
            : null;
          if (indexed && indexed.length === files.length + 1) {
            return indexed.slice(1);
          }
          return files.map((file) =>
            relevanceHits(file.content.slice(0, 20_000), terms, 6),
          );
        })();
  const scores = new Map<ExtFile, number>();
  files.forEach((file, i) => {
    scores.set(file, filePathBonus(file, terms) + (textual[i] ?? 0));
  });
  const ranked = [...files].sort(
    (a, b) =>
      (scores.get(b) ?? 0) - (scores.get(a) ?? 0) ||
      a.content.length - b.content.length,
  );
  return { ranked, scoreOf: (file) => scores.get(file) ?? 0 };
}

export interface ActiveContextOptions {
  /**
   * Orçamento total de caracteres para plugins/skills ativos, derivado
   * da janela de contexto do modelo. Plugin pesado NÃO estoura o
   * contexto: entra o mais relevante para o pedido e o resto fica no
   * índice, acessível por buscar_no_plugin / ler_arquivo_plugin.
   */
  budgetChars?: number;
  /** Pedido do usuário, para escolher os arquivos mais relevantes. */
  query?: string;
}

const DEFAULT_BUDGET_CHARS = 260_000;

/**
 * Instruções das extensões ativas nesta mensagem (mencionadas/fixadas),
 * respeitando o orçamento de contexto: plugin/skill leve entra inteiro;
 * pesado entra com instruções + arquivos mais relevantes + índice do
 * resto para leitura sob demanda.
 */
export function activeExtensionsContext(
  active: Extension[],
  options: ActiveContextOptions = {},
): string {
  const budget = Math.max(24_000, options.budgetChars ?? DEFAULT_BUDGET_CHARS);
  const terms = queryTerms(options.query ?? "");
  const textual = active.filter((e) => e.kind !== "connector");
  const share = textual.length > 0 ? Math.floor(budget / textual.length) : budget;
  const parts: string[] = [];

  for (const ext of active) {
    if (ext.kind === "connector") {
      const c = ext.content as ConnectorContent;
      const toolList = c.tools
        .map((t) => `- ${t.name}: ${t.description}`)
        .join("\n");
      parts.push(
        `### Connector ativo: #${ext.slug} (${ext.name})\n\nServidor MCP conectado${c.serverName ? ` (${c.serverName}${c.serverVersion ? ` ${c.serverVersion}` : ""})` : ""}. As ferramentas dele estão disponíveis para você chamar de verdade nesta conversa${toolList ? `:\n${toolList}` : ""}. Chame a ferramenta quando ela ajudar a responder com dados reais; não invente o resultado.${c.instructions ? `\n\nInstruções do servidor: ${c.instructions}` : ""}`,
      );
      continue;
    }

    const isPlugin = ext.kind === "plugin";
    const plugin = isPlugin ? (ext.content as PluginContent) : null;
    const instructions = isPlugin
      ? (plugin?.instructions ?? "")
      : (ext.content as SkillContent).instructions;
    const files = extensionFiles(ext);
    const totalChars = extensionChars(ext);
    const title = isPlugin
      ? `### Plugin ativo: @${ext.slug} (${ext.name}${plugin?.version ? ` v${plugin.version}` : ""})`
      : `### Skill ativa: &${ext.slug} (${ext.name})`;
    const intro = isPlugin
      ? "O usuário chamou este plugin para esta tarefa. Use as instruções e os arquivos dele como referência principal:"
      : "O usuário ativou esta skill para esta tarefa. Siga estas instruções:";
    const capsBlock = capabilitiesContext(ext);
    const capsText = capsBlock ? `\n\n${capsBlock}` : "";

    if (totalChars + capsBlock.length <= share) {
      const fileText = files
        .map((f) => `#### Arquivo do pacote: ${f.path}\n\n${f.content}`)
        .join("\n\n");
      parts.push(
        `${title}\n\n${intro}\n\n${instructions}${fileText ? `\n\n${fileText}` : ""}${capsText}`,
      );
      continue;
    }

    // Pesado: instruções (parte) + arquivos mais relevantes + índice.
    // Reserva espaço para o cabeçalho/orientação das ferramentas, o
    // inventário de capacidades e o índice, para o total respeitar o
    // orçamento de verdade.
    const indexReserve = Math.round(Math.min(26_000, Math.max(3_000, share * 0.15)));
    let remaining = share - 1_400 - indexReserve - capsBlock.length;
    const instructionsBudget = Math.min(
      instructions.length,
      Math.max(12_000, Math.floor(share * 0.35)),
    );
    const instructionsShown =
      instructions.length > instructionsBudget
        ? `${instructions.slice(0, instructionsBudget)}\n\n[…instruções cortadas: são ${formatExtSize(instructions.length)} no total. Leia o resto com ler_arquivo_plugin(plugin="${ext.slug}", caminho="instruções (README)", inicio=${instructionsBudget}).]`
        : instructions;
    remaining -= instructionsShown.length;

    const { ranked, scoreOf } = rankFilesByRelevance(ext, files, terms);
    const included: ExtFile[] = [];
    const leftOut: ExtFile[] = [];
    for (const file of ranked) {
      const cost = file.content.length + file.path.length + 32;
      if (cost <= remaining) {
        included.push(file);
        remaining -= cost;
      } else {
        leftOut.push(file);
      }
    }
    // arquivo relevante grande demais para o resto do orçamento entra cortado
    const firstLeft = leftOut[0];
    let partialNote = "";
    if (firstLeft && remaining > 8_000 && scoreOf(firstLeft) > 0) {
      const slice = Math.max(4_000, remaining - firstLeft.path.length - 220);
      included.push({
        path: firstLeft.path,
        content: `${firstLeft.content.slice(0, slice)}\n\n[…arquivo cortado aqui: ${formatExtSize(firstLeft.content.length)} no total. Continue com ler_arquivo_plugin(plugin="${ext.slug}", caminho="${firstLeft.path}", inicio=${slice}).]`,
      });
      leftOut.shift();
      partialNote = ` (um deles parcial)`;
    }

    const indexAll = leftOut.map(
      (f) => `- ${f.path} (${formatExtSize(f.content.length)})`,
    );
    const indexShown: string[] = [];
    let indexChars = 0;
    for (const line of indexAll) {
      if (indexChars + line.length + 1 > indexReserve) break;
      indexShown.push(line);
      indexChars += line.length + 1;
    }
    const indexLines = indexShown.join("\n");
    const indexExtra =
      leftOut.length > indexShown.length
        ? `\n- …e mais ${leftOut.length - indexShown.length} arquivos (usa buscar_no_plugin para achar pelo conteúdo)`
        : "";
    const includedText = included
      .map((f) => `#### Arquivo do plugin: ${f.path}\n\n${f.content}`)
      .join("\n\n");

    parts.push(
      `${title}\n\n${intro}\n\nEste ${isPlugin ? "plugin" : "skill"} é PESADO: ${formatExtSize(totalChars)} em ${files.length} arquivos. Para caber no seu contexto, já carreguei as instruções e os ${included.length} arquivos mais relevantes para este pedido${partialNote}. Os outros ${leftOut.length} arquivos NÃO estão aqui em cima, mas estão instalados e você lê qualquer um de verdade com as ferramentas:\n- buscar_no_plugin(plugin="${ext.slug}", termo="...") — procura um termo em TODOS os arquivos e devolve os trechos\n- ler_arquivo_plugin(plugin="${ext.slug}", caminho="...", inicio=0) — lê um arquivo (em partes, se for grande)\nAntes de responder algo que dependa de um arquivo que não foi carregado, busque/leia — não invente o conteúdo dele.\n\n${instructionsShown}${includedText ? `\n\n${includedText}` : ""}${leftOut.length > 0 ? `\n\n#### Índice dos arquivos não carregados de ${SIGIL[ext.kind]}${ext.slug}\n\n${indexLines}${indexExtra}` : ""}${capsText}`,
    );
  }
  return parts.join("\n\n---\n\n");
}

// ---------- ferramentas de leitura sob demanda (plugin pesado) ----------

export const PLUGIN_FILE_TOOLS = [
  {
    type: "function" as const,
    function: {
      name: "buscar_no_plugin",
      description:
        "Procura um termo em TODOS os arquivos de um plugin/skill pesado instalado (inclusive os que não foram carregados no contexto) e devolve os trechos encontrados com o caminho de cada arquivo. Use antes de responder algo que dependa do conteúdo do plugin.",
      parameters: {
        type: "object",
        properties: {
          plugin: { type: "string", description: "Slug do plugin/skill ativo, sem @ ou & (ex.: superpowers)" },
          termo: { type: "string", description: "Termo ou frase curta para procurar nos arquivos" },
        },
        required: ["plugin", "termo"],
      },
    },
  },
  {
    type: "function" as const,
    function: {
      name: "ler_arquivo_plugin",
      description:
        "Lê um arquivo de um plugin/skill pesado instalado pelo caminho (o índice no prompt lista os caminhos). Arquivo grande vem em partes: passe inicio para continuar de onde parou.",
      parameters: {
        type: "object",
        properties: {
          plugin: { type: "string", description: "Slug do plugin/skill ativo, sem @ ou &" },
          caminho: { type: "string", description: "Caminho do arquivo dentro do plugin, como aparece no índice" },
          inicio: { type: "number", description: "Caractere inicial da leitura (0 = começo; use o valor que a leitura anterior indicar para continuar)" },
        },
        required: ["plugin", "caminho"],
      },
    },
  },
];

export const PLUGIN_FILE_TOOL_NAMES = new Set(["buscar_no_plugin", "ler_arquivo_plugin"]);

/** Busca um termo nos arquivos de uma extensão; devolve trechos com caminho. */
export function searchExtensionFiles(ext: Extension, term: string): string {
  const needle = term.trim().toLowerCase();
  if (!needle) return "Passe um termo para buscar.";
  const files = extensionVirtualFiles(ext);
  const results: string[] = [];
  const pushSnippet = (file: ExtFile, at: number) => {
    const start = Math.max(0, at - 160);
    const snippet = file.content
      .slice(start, at + needle.length + 220)
      .replace(/\s+/g, " ")
      .trim();
    results.push(`- ${file.path}: …${snippet}…`);
  };
  // Caminho rápido: pacote residente no núcleo Rust — busca em todos
  // os arquivos sem alocar cópia em minúsculas de cada um (era o que
  // travava com plugin de megabytes). Sem Rust, o mesmo resultado
  // pelo caminho JS (searchTextPositions tem o fallback embutido).
  const indexKey = ensureExtensionIndex(ext);
  const indexed = indexKey ? searchExtensionIndex(indexKey, needle, 3, 14) : null;
  if (indexed) {
    for (const hit of indexed) {
      const file = files[hit.file];
      if (file) pushSnippet(file, bytePosToIndex(file.content, hit.bytePos));
    }
  } else {
    for (const file of files) {
      if (results.length >= 14) break;
      for (const at of searchTextPositions(file.content, needle, 3)) {
        if (results.length >= 14) break;
        pushSnippet(file, at);
      }
    }
  }
  if (results.length === 0) {
    return `Nenhum arquivo de ${SIGIL[ext.kind]}${ext.slug} contém "${term}". Tenta um termo mais curto ou sinônimo, ou lê um arquivo do índice com ler_arquivo_plugin.`;
  }
  return `Busca por "${term}" em ${SIGIL[ext.kind]}${ext.slug} (${files.length} arquivos, mostrando ${results.length} trecho(s)):\n${results.join("\n")}\n\nPara o arquivo inteiro, usa ler_arquivo_plugin(plugin="${ext.slug}", caminho="<caminho>").`;
}

/** Lê um arquivo (ou trecho) de uma extensão pelo caminho. */
export function readExtensionFile(
  ext: Extension,
  path: string,
  start = 0,
): string {
  const files = extensionVirtualFiles(ext);
  const wanted = path.trim().toLowerCase();
  const file =
    files.find((f) => f.path.toLowerCase() === wanted) ??
    files.find((f) => f.path.toLowerCase().endsWith(`/${wanted}`)) ??
    files.find((f) => f.path.toLowerCase().includes(wanted));
  if (!file) {
    const sample = files.slice(0, 30).map((f) => `- ${f.path}`).join("\n");
    return `Arquivo "${path}" não existe em ${SIGIL[ext.kind]}${ext.slug}. Alguns caminhos que existem:\n${sample}${files.length > 30 ? `\n…e mais ${files.length - 30} (usa buscar_no_plugin para achar pelo conteúdo)` : ""}`;
  }
  const from = Math.max(0, Math.min(Math.floor(start) || 0, file.content.length));
  const chunk = 20_000;
  const slice = file.content.slice(from, from + chunk);
  const rest = file.content.length - (from + slice.length);
  return `Arquivo ${file.path} de ${SIGIL[ext.kind]}${ext.slug} (caracteres ${from}–${from + slice.length} de ${file.content.length.toLocaleString("pt-BR")}):\n\n${slice}${rest > 0 ? `\n\n[…faltam ${rest.toLocaleString("pt-BR")} caracteres. Continua com ler_arquivo_plugin(plugin="${ext.slug}", caminho="${file.path}", inicio=${from + slice.length}).]` : ""}`;
}

/** Nome da função exposta ao modelo para uma ferramenta de connector. */
export function toolFunctionName(connectorSlug: string, toolName: string): string {
  const clean = `${connectorSlug}__${toolName}`.replace(/[^a-zA-Z0-9_-]/g, "_");
  return clean.slice(0, 64);
}

// ---------- sugestões prontas (instala com um toque) ----------

export interface Suggestion {
  kind: ExtKind;
  title: string;
  desc: string;
  /** repo para instalar via installFromSource, ou rascunho direto */
  repo?: string;
  draft?: ExtensionDraft;
}

export const SUGGESTIONS: Suggestion[] = [
  {
    kind: "plugin",
    title: "@mobile-app-skill — app mobile da ideia até as lojas",
    desc: "Pacote completo (deonmenezes/mobile-app-skill): 52 skills internas de Expo/SwiftUI/Kotlin, App Store e Google Play, com scripts e referências. Instala o pacote inteiro — ao usar, o modelo carrega a skill da etapa, roda o preflight do seu repo e monta código/config/metadados no GitHub. Envio para as lojas continua precisando das suas contas e, no iOS, de Mac ou build na nuvem.",
    repo: "deonmenezes/mobile-app-skill",
  },
  {
    kind: "connector",
    title: "#deepwiki — documentação de repos do GitHub",
    desc: "Servidor MCP público do DeepWiki: pergunta sobre qualquer repo público e ele responde com a documentação do código. Sem token.",
    draft: {
      id: null, kind: "connector", slug: "deepwiki", name: "DeepWiki",
      description: "Documentação e perguntas sobre repositórios públicos do GitHub (servidor MCP público, sem token)",
      source: "sugestão do Kaname Code",
      content: { url: "https://mcp.deepwiki.com/mcp", transport: "http", authHeader: "Authorization", tools: [] },
      enabled: true, pinned: false,
    },
  },
  {
    kind: "connector",
    title: "#context7 — docs atualizadas de bibliotecas",
    desc: "Servidor MCP público do Context7: documentação e exemplos atuais de bibliotecas e frameworks. Sem token para uso básico.",
    draft: {
      id: null, kind: "connector", slug: "context7", name: "Context7",
      description: "Documentação atualizada e exemplos de código de bibliotecas/frameworks (servidor MCP público)",
      source: "sugestão do Kaname Code",
      content: { url: "https://mcp.context7.com/mcp", transport: "http", authHeader: "Authorization", tools: [] },
      enabled: true, pinned: false,
    },
  },
  {
    kind: "skill",
    title: "Skills oficiais da Anthropic (repo)",
    desc: "Instala as skills do repositório anthropics/skills — cada SKILL.md vira uma &skill sua (frontend-design, webapp-testing, skill-creator…).",
    repo: "anthropics/skills",
  },
  {
    kind: "skill",
    title: "&testes — escrever testes que prestam",
    desc: "Skill pronta: quando você chamar &testes, o agente escreve testes cobrindo caminho feliz, bordas e erros, no framework do seu projeto.",
    draft: {
      id: null, kind: "skill", slug: "testes", name: "Testes",
      description: "Escrever testes automatizados cobrindo caminho feliz, casos de borda e erros",
      source: "sugestão do Kaname Code",
      content: {
        instructions: `# Testes

Quando esta skill estiver ativa, seu trabalho é escrever (ou melhorar) testes automatizados do código em questão.

## Método
1. Identifique o framework de testes do projeto (Vitest/Jest, pytest, Luau TestEZ, etc.) pelos arquivos anexados ou pelo contexto. Se não der para saber, pergunte em uma linha ou assuma o mais comum da stack e diga a suposição.
2. Cubra, nesta ordem: caminho feliz, casos de borda (vazio, zero, limite, nulo), caminhos de erro, e regressões de bugs já mencionados na conversa.
3. Um comportamento por teste, nome descrevendo o comportamento ("rejeita saque maior que o saldo"), Arrange/Act/Assert visível.
4. Nada de teste que só repete a implementação: teste comportamento observável. Mocks só nas fronteiras (rede, relógio, aleatoriedade, banco) — nunca mocke a unidade testada.
5. Entregue o arquivo de teste completo e executável, com o comando para rodar. Se algum teste expõe bug no código atual, aponte o bug separadamente em vez de ajustar o teste para passar.`,
      },
      enabled: true, pinned: false,
    },
  },
  {
    kind: "skill",
    title: "&seguranca — revisão de segurança",
    desc: "Skill pronta: &seguranca faz uma revisão focada em vulnerabilidades (injeção, auth, segredos, validação) com correção para cada achado.",
    draft: {
      id: null, kind: "skill", slug: "seguranca", name: "Segurança",
      description: "Revisão de segurança: injeção, autenticação, segredos expostos, validação de entrada",
      source: "sugestão do Kaname Code",
      content: {
        instructions: `# Revisão de segurança

Quando esta skill estiver ativa, revise o código como um auditor de segurança pragmático.

## O que procurar (nesta ordem)
1. **Segredos expostos**: chaves, tokens e senhas no código ou em logs. Correção: variável de ambiente + rotação da chave vazada.
2. **Injeção**: SQL/NoSQL/comando/XSS — entrada do usuário chegando sem parametrização ou escape.
3. **Autenticação e autorização**: rotas sem checagem, IDOR (acessar recurso de outro usuário trocando o id), sessão fraca, senha sem hash forte (bcrypt/argon2).
4. **Validação de entrada**: tipos, tamanhos, uploads (extensão, tamanho, onde salva), rate limiting em login e endpoints caros.
5. **Cliente nunca é confiável**: em jogos (Roblox) e apps, toda regra de valor/dano/moeda precisa ser validada no servidor.
6. **Dependências e config**: CORS aberto demais, headers de segurança, erros vazando stack trace.

## Formato
Achados por severidade (crítico/importante/sugestão), cada um com: onde está, como um atacante exploraria (em uma frase), e a correção em código. Se não achar nada sério, diga isso claramente.`,
      },
      enabled: true, pinned: false,
    },
  },
  {
    kind: "plugin",
    title: "@roblox-pro — kit Roblox/Luau",
    desc: "Plugin pronto com checklists de arquitetura, anti-exploit, DataStore e UI para jogos no Roblox. Chama com @roblox-pro.",
    draft: {
      id: null, kind: "plugin", slug: "roblox-pro", name: "Roblox Pro",
      description: "Kit de desenvolvimento Roblox/Luau: arquitetura, anti-exploit, DataStore, UI responsiva",
      source: "sugestão do Kaname Code",
      content: {
        instructions: `# Roblox Pro

Plugin de desenvolvimento de jogos no Roblox Studio. Quando ativo, todo código é Luau pensado para produção: tipado quando ajudar (\`--!strict\`), um sistema por ModuleScript, comentários em português e nomes de API do Roblox em inglês. Indique sempre onde cada script vai (ServerScriptService, StarterPlayerScripts, ReplicatedStorage…).`,
        files: [
          {
            path: "checklist-anti-exploit.md",
            content: `# Checklist anti-exploit

- [ ] Nenhum valor importante (moeda, dano, vida, inventário) é decidido no cliente
- [ ] Todo RemoteEvent/RemoteFunction valida tipos e intervalos dos argumentos no servidor
- [ ] Rate limit por jogador em remotes que disparam com frequência
- [ ] Distância/cooldown checados no servidor (não confie na posição que o cliente manda)
- [ ] DataStore só no servidor, com pcall + retry e UpdateAsync para não perder dados
- [ ] Nada de segredo (chaves de API) em scripts do cliente ou ReplicatedStorage`,
          },
          {
            path: "arquitetura.md",
            content: `# Arquitetura padrão

- ServerScriptService: sistemas do servidor (combate, economia, dados)
- ServerStorage: módulos e assets só do servidor
- ReplicatedStorage: módulos compartilhados, RemoteEvents, constantes
- StarterPlayerScripts: controladores do cliente (input, câmera, UI)
- StarterCharacterScripts: lógica por personagem (respawn limpa tudo)

Comunicação: RemoteEvent para avisos, RemoteFunction só quando precisa de resposta (com timeout mental: o cliente pode não responder). Estado compartilhado via Attributes quando fizer sentido.`,
          },
          {
            path: "ui-responsiva.md",
            content: `# UI responsiva no Roblox

- Use Scale no UDim2 (não só Offset) para funcionar em celular e PC
- UIAspectRatioConstraint em botões e painéis importantes
- UIListLayout/UIGridLayout em vez de posicionar item por item
- Teste em tela pequena: alvos de toque com pelo menos ~44px
- TweenService para abrir/fechar painéis (0.2–0.3s, EasingStyle.Quad)`,
          },
        ],
      },
      enabled: true, pinned: false,
    },
  },
];
