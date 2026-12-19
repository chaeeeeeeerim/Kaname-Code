// Cliente GitHub do Kaname Code — direto do navegador para api.github.com.
// Sem token: repos públicos (60 req/hora). Com token (guardado só no
// aparelho): repos privados, lista dos seus repos e escrita de verdade
// no repositório — ler/listar/buscar arquivos, branches, commits,
// escrever/editar/apagar/mover arquivos com commit (um ou vários de uma
// vez), pull requests e issues. É isto que as ferramentas github_*
// expõem ao modelo (lib/githubTools.ts).

import { bytesToBase64 } from "@hatch/space-sdk/client";
import { base64DecodeRust, base64EncodeRust } from "./rustCore";

const BASE = "https://api.github.com";

/**
 * Login por código (device flow): o GitHub exige um OAuth App. Por
 * padrão usamos o Client ID público do GitHub CLI (o login oficial por
 * código — na tela do GitHub o app aparece como "GitHub CLI"), para
 * entrar sem configurar nada. Quem preferir pode criar o próprio OAuth
 * App chamado Kaname Code, ligar o Device Flow e colar o Client ID no
 * painel (avançado) — aí a tela mostra o nome do app dele.
 */
export const DEFAULT_GH_CLIENT_ID = "178c6fc778ccc68e1d6a";
export const GH_DEVICE_URL = "https://github.com/login/device";

export interface GHRepo {
  fullName: string;
  description: string | null;
  private: boolean;
  defaultBranch: string;
  language: string | null;
  stars: number;
  updatedAt: string;
  htmlUrl: string;
  forks: number;
  openIssues: number;
  /** true/false quando o GitHub informa a permissão; null sem token. */
  canPush: boolean | null;
}

export interface GHTreeItem {
  path: string;
  type: "blob" | "tree";
  size: number | null;
}

export interface GHFile {
  path: string;
  content: string;
  sha: string;
  size: number;
}

export interface GHUser {
  login: string;
  name: string | null;
  avatarUrl: string;
  publicRepos: number;
  htmlUrl: string;
  followers: number;
  following: number;
}

function headers(token: string | null): Record<string, string> {
  const h: Record<string, string> = {
    Accept: "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28",
  };
  if (token) h.Authorization = `Bearer ${token}`;
  return h;
}

/**
 * Erro HTTP do GitHub com o status e a mensagem original guardados,
 * para o código decidir pelo tipo do erro — não pelo texto traduzido.
 * Importante: repo VAZIO (nenhum commit) responde 409 "Git Repository
 * is empty." na Git Data API (árvore, ref, commits) e 404 "This
 * repository is empty." na Contents API. Isso NÃO é conflito de
 * arquivo: listar devolve vazio e escrever inicializa o repo pela
 * Contents API (PUT /contents), como manda a doc do GitHub.
 */
export class GithubApiError extends Error {
  readonly status: number;
  readonly githubMessage: string;
  constructor(status: number, githubMessage: string, message: string) {
    super(message);
    this.name = "GithubApiError";
    this.status = status;
    this.githubMessage = githubMessage;
  }
}

/** Repo sem nenhum commit ainda (409/404 com "empty" na mensagem). */
export function isEmptyRepoError(err: unknown): boolean {
  return err instanceof GithubApiError && /empty/i.test(err.githubMessage);
}

function isNotFoundError(err: unknown): boolean {
  return err instanceof GithubApiError && err.status === 404;
}

async function gh<T>(path: string, token: string | null, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${BASE}${path}`, {
     ...init,
      headers: {...headers(token),...(init?.headers ?? {}) },
    });
  } catch {
    throw new Error("Não consegui falar com o GitHub (sem internet ou rede bloqueada). Confere a conexão e tenta de novo.");
  }
  if (!res.ok) {
    let msg = "";
    try {
      const j = (await res.json()) as { message?: string };
      msg = j.message ?? "";
    } catch {
      /* corpo vazio */
    }
    const fail = (message: string): never => {
      throw new GithubApiError(res.status, msg, message);
    };
    if (/empty/i.test(msg)) {
      fail(
        "Não encontrado: o repositório está vazio (nenhum commit ainda). " +
          "Listar arquivos/commits devolve vazio e escrever um arquivo cria o primeiro commit.",
      );
    }
    if (res.status === 401) fail("Token do GitHub inválido ou expirado.");
    if (
      res.status === 403 &&
      /resource not accessible|must have admin|permission|not authorized|write access/i.test(msg)
    ) {
      fail(
        `Sem permissão para isso neste repo (${msg}). Para escrever/commitar você precisa estar logado no GitHub (/login) com uma conta que tenha acesso de escrita ao repositório.`,
      );
    }
    if (res.status === 403 && msg.toLowerCase().includes("rate limit")) {
      fail(
        token
          ? "Limite de requisições do GitHub atingido. Espera um pouco e tenta de novo."
          : "Limite sem token atingido (60/hora). Conecte um token do GitHub para subir para 5000/hora.",
      );
    }
    if (res.status === 404) fail("Não encontrado no GitHub (repo privado sem token também dá 404).");
    if (res.status === 409) {
      fail(
        `Conflito no GitHub${msg ? `: ${msg}` : ""}. ` +
          "Algo mudou no repositório desde a leitura — relê o arquivo/branch e tenta de novo.",
      );
    }
    if (res.status === 422) fail(`GitHub recusou: ${msg || "dados inválidos"}`);
    fail(`GitHub respondeu ${res.status}${msg ? `: ${msg}` : ""}`);
  }
  return (await res.json()) as T;
}

interface RawRepo {
  full_name: string;
  description: string | null;
  private: boolean;
  default_branch: string;
  language: string | null;
  stargazers_count: number;
  updated_at: string;
  html_url?: string;
  forks_count?: number;
  open_issues_count?: number;
  permissions?: { push?: boolean; admin?: boolean; maintain?: boolean };
}

function toRepo(r: RawRepo): GHRepo {
  return {
    fullName: r.full_name,
    description: r.description,
    private: r.private,
    defaultBranch: r.default_branch,
    language: r.language,
    stars: r.stargazers_count,
    updatedAt: r.updated_at,
    htmlUrl: r.html_url ?? `https://github.com/${r.full_name}`,
    forks: r.forks_count ?? 0,
    openIssues: r.open_issues_count ?? 0,
    canPush: r.permissions
      ? Boolean(r.permissions.push || r.permissions.admin || r.permissions.maintain)
      : null,
  };
}

export function parseRepoInput(input: string): string | null {
  const cleaned = input
    .trim()
    .replace(/^https?:\/\/(www\.)?github\.com\//i, "")
    .replace(/\.git$/i, "")
    .replace(/\/$/, "");
  const parts = cleaned.split("/").filter(Boolean);
  if (parts.length < 2) return null;
  const [owner, repo] = parts;
  if (!owner || !repo) return null;
  return `${owner}/${repo}`;
}

export async function fetchRepo(fullName: string, token: string | null): Promise<GHRepo> {
  return toRepo(await gh<RawRepo>(`/repos/${fullName}`, token));
}

/** Seus repos (próprios, colaboração e orgs), mais recentes primeiro. */
export async function fetchMyRepos(token: string): Promise<GHRepo[]> {
  const all: GHRepo[] = [];
  for (let page = 1; page <= 3; page++) {
    const rows = await gh<RawRepo[]>(
      `/user/repos?per_page=100&sort=updated&page=${page}`,
      token,
    );
    all.push(...rows.map(toRepo));
    if (rows.length < 100) break;
  }
  return all;
}

export async function fetchUser(token: string): Promise<GHUser> {
  const u = await gh<{
    login: string;
    name: string | null;
    avatar_url: string;
    public_repos: number;
    html_url: string;
    followers: number;
    following: number;
  }>("/user", token);
  return {
    login: u.login,
    name: u.name,
    avatarUrl: u.avatar_url,
    publicRepos: u.public_repos,
    htmlUrl: u.html_url,
    followers: u.followers,
    following: u.following,
  };
}

export async function fetchBranches(fullName: string, token: string | null): Promise<string[]> {
  const rows = await gh<{ name: string }[]>(`/repos/${fullName}/branches?per_page=100`, token);
  return rows.map((b) => b.name);
}

export async function fetchTree(
  fullName: string,
  branch: string,
  token: string | null,
): Promise<{ items: GHTreeItem[]; truncated: boolean }> {
  let data: {
    tree: { path: string; type: string; size?: number }[];
    truncated: boolean;
  };
  try {
    data = await gh(
      `/repos/${fullName}/git/trees/${encodeURIComponent(branch)}?recursive=1`,
      token,
    );
  } catch (err) {
    // repo vazio: a Git Data API responde 409 "Git Repository is
    // empty." — para quem lista, isso é só uma árvore vazia
    if (isEmptyRepoError(err)) return { items: [], truncated: false };
    if (isNotFoundError(err)) {
      throw new Error(
        `Branch "${branch}" não encontrada em ${fullName} (ou repo privado sem login). ` +
          "Confere as branches existentes e escolhe uma delas.",
      );
    }
    throw err;
  }
  const items = data.tree
    .filter((t) => t.type === "blob" || t.type === "tree")
    .map((t) => ({
      path: t.path,
      type: t.type as "blob" | "tree",
      size: t.size ?? null,
    }))
    .sort((a, b) => a.path.localeCompare(b.path));
  return { items, truncated: data.truncated };
}

/**
 * Árvore de uma subpasta do repo (para quando a árvore recursiva da
 * raiz vem truncada em repos gigantes: busca skills/, plugins/ etc.
 * separadamente). Caminhos voltam já com o prefixo da pasta.
 */
export async function fetchSubtree(
  fullName: string,
  branch: string,
  dir: string,
  token: string | null,
): Promise<{ items: GHTreeItem[]; truncated: boolean }> {
  const ref = `${encodeURIComponent(branch)}:${dir.split("/").map(encodeURIComponent).join("/")}`;
  let data: {
    tree: { path: string; type: string; size?: number }[];
    truncated: boolean;
  };
  try {
    data = await gh(`/repos/${fullName}/git/trees/${ref}?recursive=1`, token);
  } catch (err) {
    if (isEmptyRepoError(err)) return { items: [], truncated: false };
    throw err;
  }
  const items = data.tree
    .filter((t) => t.type === "blob" || t.type === "tree")
    .map((t) => ({
      path: `${dir}/${t.path}`,
      type: t.type as "blob" | "tree",
      size: t.size ?? null,
    }));
  return { items, truncated: data.truncated };
}

function decodeBase64Utf8(b64: string): string {
  // Núcleo Rust decodifica direto para bytes (sem o laço char a char
  // sobre a string binária, que travava em arquivo grande); sem
  // WebAssembly ou base64 inválido, o caminho antigo resolve.
  const rustBytes = base64DecodeRust(b64);
  if (rustBytes) return new TextDecoder().decode(rustBytes);
  const binary = atob(b64.replace(/\n/g, ""));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}

function encodeBase64Utf8(text: string): string {
  const bytes = new TextEncoder().encode(text);
  return base64EncodeRust(bytes) ?? bytesToBase64(bytes);
}

export async function fetchFile(
  fullName: string,
  path: string,
  branch: string,
  token: string | null,
): Promise<GHFile> {
  const data = await gh<{ content?: string; encoding?: string; sha: string; size: number }>(
    `/repos/${fullName}/contents/${path.split("/").map(encodeURIComponent).join("/")}?ref=${encodeURIComponent(branch)}`,
    token,
  );
  if (data.encoding !== "base64" || data.content === undefined) {
    throw new Error("Esse arquivo é grande demais ou binário — não dá para anexar como texto.");
  }
  return { path, content: decodeBase64Utf8(data.content), sha: data.sha, size: data.size };
}

/**
 * Texto de um arquivo do repo, mesmo se ele for GRANDE: a Contents API
 * comum para de devolver conteúdo acima de 1 MB, então aqui vai pelo
 * caminho raw — raw.githubusercontent.com em repo público (sem gastar
 * o limite de 60 req/hora da API, essencial para plugin pesado com
 * centenas de arquivos) ou Contents API com mídia raw quando há token
 * (repo privado, arquivos de até 100 MB).
 */
export async function fetchFileText(
  fullName: string,
  path: string,
  branch: string,
  token: string | null,
): Promise<string> {
  const encodedPath = path.split("/").map(encodeURIComponent).join("/");
  if (!token) {
    try {
      const res = await fetch(
        `https://raw.githubusercontent.com/${fullName}/${branch.split("/").map(encodeURIComponent).join("/")}/${encodedPath}`,
      );
      if (res.ok) return await res.text();
    } catch {
      /* cai para a API abaixo */
    }
  }
  let res: Response;
  try {
    res = await fetch(
      `${BASE}/repos/${fullName}/contents/${encodedPath}?ref=${encodeURIComponent(branch)}`,
      {
        headers: {
         ...headers(token),
          Accept: "application/vnd.github.raw+json",
        },
      },
    );
  } catch {
    throw new Error("Não consegui falar com o GitHub (sem internet ou rede bloqueada). Confere a conexão e tenta de novo.");
  }
  if (!res.ok) {
    if (res.status === 404) throw new Error("Não encontrado no GitHub (repo privado sem token também dá 404).");
    if (res.status === 403) {
      throw new Error(
        token
          ? "Limite de requisições do GitHub atingido. Espera um pouco e tenta de novo."
          : "Limite sem token atingido (60/hora). Conecte um token do GitHub para subir para 5000/hora.",
      );
    }
    throw new Error(`GitHub respondeu ${res.status} ao ler ${path}`);
  }
  return await res.text();
}

export interface CommitResult {
  commitUrl: string;
  commitSha: string;
  created: boolean;
}

/** Cria ou atualiza um arquivo no repo (Contents API). Exige token com escrita. */
export async function commitFile(
  fullName: string,
  path: string,
  content: string,
  message: string,
  branch: string,
  token: string,
): Promise<CommitResult> {
  // descobre se já existe (precisa do sha para atualizar). Arquivo
  // novo — inclusive o primeiro arquivo de um repo vazio, que a
  // Contents API inicializa com este PUT — dá 404 aqui e segue sem sha.
  let sha: string | undefined;
  try {
    const existing = await fetchFile(fullName, path, branch, token);
    sha = existing.sha;
  } catch (err) {
    if (!isNotFoundError(err) && !isEmptyRepoError(err)) throw err;
  }
  const data = await gh<{ commit: { html_url: string; sha: string } }>(
    `/repos/${fullName}/contents/${path.split("/").map(encodeURIComponent).join("/")}`,
    token,
    {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        message,
        content: encodeBase64Utf8(content),
        branch,
       ...(sha ? { sha } : {}),
      }),
    },
  );
  return { commitUrl: data.commit.html_url, commitSha: data.commit.sha, created: !sha };
}

const TEXT_EXTENSIONS = new Set([
  "ts", "tsx", "js", "jsx", "mjs", "cjs", "json", "md", "txt", "lua", "luau",
  "py", "rb", "go", "rs", "java", "kt", "c", "h", "cpp", "hpp", "cs", "php",
  "html", "css", "scss", "vue", "svelte", "sh", "bash", "yml", "yaml", "toml",
  "sql", "xml", "svg", "env", "gitignore", "dockerfile", "cfg", "ini", "csv",
]);

export function looksLikeTextFile(path: string, size: number | null): boolean {
  if (size !== null && size > 400_000) return false;
  const base = path.split("/").pop() ?? path;
  if (!base.includes(".")) {
    return ["dockerfile", "makefile", "license", "readme"].includes(base.toLowerCase());
  }
  const ext = base.split(".").pop()?.toLowerCase() ?? "";
  return TEXT_EXTENSIONS.has(ext);
}

// ---------- repositório de verdade: branches, commits, escrita ----------
// Estas são as operações por trás das ferramentas github_* do modelo e
// dos comandos /arquivos, /branches e /commits. Leitura funciona em repo
// público sem token; escrita exige token com acesso de escrita.

/** Valida um caminho dentro do repo. Devolve o erro, ou null se ok. */
export function validateRepoPath(path: string): string | null {
  const p = path.trim();
  if (!p) return "caminho vazio";
  if (p.startsWith("/") || p.startsWith("\\")) return "caminho não pode começar com /";
  if (p.includes("\\")) return "usa / para separar pastas, não \\";
  if (p.split("/").some((seg) => seg === ".." || seg === "." || seg === ""))
    return "caminho com..,. ou trecho vazio não vale";
  if (p === ".git" || p.startsWith(".git/")) return "não dá para escrever dentro de.git";
  if (p.length > 400) return "caminho longo demais";
  return null;
}

/** Valida um nome de branch (regras do git check-ref-format, resumidas). */
export function validateBranchName(name: string): string | null {
  const b = name.trim();
  if (!b) return "nome de branch vazio";
  if (b.length > 200) return "nome de branch longo demais";
  if (/[\s~^:?*[\\]/.test(b)) return "branch não pode ter espaço nem ~ ^ : ? * [ \\";
  if (b.startsWith("/") || b.endsWith("/") || b.endsWith(".") || b.endsWith(".lock"))
    return "branch não pode começar/terminar com / nem terminar com. ou.lock";
  if (b.includes("..") || b.includes("//") || b.includes("@{")) return "branch com.., // ou @{ não vale";
  return null;
}

export interface GHBranch {
  name: string;
  sha: string;
  protected: boolean;
}

export async function fetchBranchesDetailed(
  fullName: string,
  token: string | null,
): Promise<GHBranch[]> {
  const all: GHBranch[] = [];
  for (let page = 1; page <= 5; page++) {
    const rows = await gh<{ name: string; commit: { sha: string }; protected: boolean }[]>(
      `/repos/${fullName}/branches?per_page=100&page=${page}`,
      token,
    );
    all.push(...rows.map((b) => ({ name: b.name, sha: b.commit.sha, protected: b.protected })));
    if (rows.length < 100) break;
  }
  return all;
}

export interface GHCommitSummary {
  sha: string;
  message: string;
  author: string;
  date: string;
  htmlUrl: string;
}

interface RawCommit {
  sha: string;
  html_url: string;
  commit: { message: string; author: { name: string; date: string } | null };
  author: { login: string } | null;
}

function toCommitSummary(c: RawCommit): GHCommitSummary {
  return {
    sha: c.sha,
    message: c.commit.message,
    author: c.author?.login ?? c.commit.author?.name ?? "desconhecido",
    date: c.commit.author?.date ?? "",
    htmlUrl: c.html_url,
  };
}

export async function fetchCommits(
  fullName: string,
  branch: string,
  token: string | null,
  limit = 20,
  path?: string,
): Promise<GHCommitSummary[]> {
  const qs = new URLSearchParams({
    sha: branch,
    per_page: String(Math.min(100, Math.max(1, limit))),
  });
  if (path) qs.set("path", path);
  let rows: RawCommit[];
  try {
    rows = await gh<RawCommit[]>(`/repos/${fullName}/commits?${qs.toString()}`, token);
  } catch (err) {
    // repo vazio responde 409 aqui: nenhum commit, sem erro
    if (isEmptyRepoError(err)) return [];
    throw err;
  }
  return rows.map(toCommitSummary);
}

export interface GHCommitDetail extends GHCommitSummary {
  additions: number;
  deletions: number;
  files: { path: string; status: string; additions: number; deletions: number; patch: string | null }[];
}

export async function fetchCommit(
  fullName: string,
  sha: string,
  token: string | null,
): Promise<GHCommitDetail> {
  const data = await gh<
    RawCommit & {
      stats?: { additions: number; deletions: number };
      files?: {
        filename: string;
        status: string;
        additions: number;
        deletions: number;
        patch?: string;
      }[];
    }
  >(`/repos/${fullName}/commits/${encodeURIComponent(sha)}`, token);
  return {
   ...toCommitSummary(data),
    additions: data.stats?.additions ?? 0,
    deletions: data.stats?.deletions ?? 0,
    files: (data.files ?? []).map((f) => ({
      path: f.filename,
      status: f.status,
      additions: f.additions,
      deletions: f.deletions,
      patch: f.patch ?? null,
    })),
  };
}

export interface GHSearchHit {
  path: string;
  fragments: string[];
}

/** Busca de código via API (exige login; procura na branch padrão). */
export async function searchCode(
  fullName: string,
  query: string,
  token: string,
): Promise<{ total: number; hits: GHSearchHit[] }> {
  const q = `repo:${fullName} ${query}`;
  const data = await gh<{
    total_count: number;
    items: { path: string; text_matches?: { fragment: string }[] }[];
  }>(`/search/code?q=${encodeURIComponent(q)}&per_page=30`, token, {
    headers: { Accept: "application/vnd.github.text-match+json" },
  });
  return {
    total: data.total_count,
    hits: data.items.map((i) => ({
      path: i.path,
      fragments: (i.text_matches ?? []).map((m) => m.fragment),
    })),
  };
}

async function fetchBranchSha(
  fullName: string,
  branch: string,
  token: string | null,
): Promise<string> {
  const data = await gh<{ object: { sha: string } }>(
    `/repos/${fullName}/git/ref/heads/${branch.split("/").map(encodeURIComponent).join("/")}`,
    token,
  );
  return data.object.sha;
}

export async function createBranch(
  fullName: string,
  newBranch: string,
  fromBranch: string,
  token: string,
): Promise<{ name: string; sha: string }> {
  let sha: string;
  try {
    sha = await fetchBranchSha(fullName, fromBranch, token);
  } catch (err) {
    if (isEmptyRepoError(err)) {
      throw new Error(
        "O repositório está vazio (nenhum commit), então ainda não há branch para criar outra a partir dela. " +
          "Escreve o primeiro arquivo (github_write_file) — isso cria o commit inicial e a branch — e depois cria branches.",
      );
    }
    if (isNotFoundError(err)) {
      throw new Error(`Branch de origem "${fromBranch}" não existe em ${fullName}.`);
    }
    throw err;
  }
  try {
    await gh(`/repos/${fullName}/git/refs`, token, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ref: `refs/heads/${newBranch}`, sha }),
    });
  } catch (err) {
    if (err instanceof Error && /already exists/i.test(err.message)) {
      throw new Error(`A branch ${newBranch} já existe.`);
    }
    throw err;
  }
  return { name: newBranch, sha };
}

export async function deleteBranch(
  fullName: string,
  branch: string,
  token: string,
): Promise<void> {
  let res: Response;
  try {
    res = await fetch(
      `${BASE}/repos/${fullName}/git/refs/heads/${branch.split("/").map(encodeURIComponent).join("/")}`,
      { method: "DELETE", headers: headers(token) },
    );
  } catch {
    throw new Error("Não consegui falar com o GitHub (sem internet ou rede bloqueada). Confere a conexão e tenta de novo.");
  }
  if (!res.ok && res.status !== 204) {
    let msg = "";
    try {
      msg = ((await res.json()) as { message?: string }).message ?? "";
    } catch {
      /* corpo vazio */
    }
    if (res.status === 422) {
      throw new Error(`GitHub não deixou apagar a branch ${branch}${msg ? `: ${msg}` : ""} (branch padrão/protegida não apaga).`);
    }
    throw new Error(`GitHub respondeu ${res.status} ao apagar a branch${msg ? `: ${msg}` : ""}`);
  }
}

export interface CommitFileChange {
  path: string;
  /** Conteúdo novo do arquivo; null = apagar o arquivo. */
  content: string | null;
}

/**
 * Primeiro commit de um repo VAZIO. A Git Data API responde 409 "Git
 * Repository is empty." para tudo (ref, árvore, blob), então o repo
 * nasce pela Contents API (PUT /contents), como a doc do GitHub
 * manda. O primeiro arquivo inicializa repo+branch; os demais, se
 * houver, vão num commit normal da Git Data API logo em seguida.
 */
async function initializeEmptyRepo(
  fullName: string,
  branch: string,
  message: string,
  changes: CommitFileChange[],
  token: string,
): Promise<CommitResult & { files: string[] }> {
  const creates = changes.filter(
    (c): c is { path: string; content: string } => c.content !== null,
  );
  const [first,...rest] = creates;
  if (!first) {
    throw new Error(
      "O repositório está vazio (nenhum commit ainda) — não há arquivo para apagar. " +
        "Escreve um arquivo para criar o primeiro commit.",
    );
  }
  let firstResult: CommitResult;
  try {
    firstResult = await commitFile(fullName, first.path, first.content, message, branch, token);
  } catch (err) {
    // branch escolhida diferente da padrão num repo vazio: inicializa
    // na padrão e cria a escolhida a partir desse commit
    if (!isNotFoundError(err)) throw err;
    const info = await fetchRepo(fullName, token).catch(() => null);
    if (!info || info.defaultBranch === branch) throw err;
    firstResult = await commitFile(
      fullName,
      first.path,
      first.content,
      message,
      info.defaultBranch,
      token,
    );
    await createBranch(fullName, branch, info.defaultBranch, token);
  }
  if (rest.length === 0) {
    return {...firstResult, created: true, files: [first.path] };
  }
  const restResult = await commitFiles(fullName, branch, message, rest, token);
  return {...restResult, created: true, files: creates.map((c) => c.path) };
}

/**
 * Commit de verdade com um ou vários arquivos de uma vez (Git Data API:
 * blob → tree → commit → atualiza a branch). É o que permite ao modelo
 * escrever no repositório e commitar como o Claude Code faz. Repo
 * vazio é inicializado pela Contents API (ver initializeEmptyRepo);
 * conflito de verdade (branch andou durante o commit) tenta de novo
 * relendo a branch, em vez de só devolver o erro.
 */
export async function commitFiles(
  fullName: string,
  branch: string,
  message: string,
  changes: CommitFileChange[],
  token: string,
): Promise<CommitResult & { files: string[] }> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await commitFilesOnce(fullName, branch, message, changes, token);
    } catch (err) {
      const conflict =
        err instanceof GithubApiError &&
        !isEmptyRepoError(err) &&
        (err.status === 409 || /fast forward/i.test(err.githubMessage));
      if (!conflict || attempt >= 2) throw err;
      // a branch mudou no meio do caminho: relê o topo e refaz o
      // commit em cima dele (blob/tree são endereçados por conteúdo,
      // refazer não duplica nada)
    }
  }
}

async function commitFilesOnce(
  fullName: string,
  branch: string,
  message: string,
  changes: CommitFileChange[],
  token: string,
): Promise<CommitResult & { files: string[] }> {
  if (changes.length === 0) throw new Error("Nenhum arquivo para commitar.");
  let headSha: string;
  try {
    headSha = await fetchBranchSha(fullName, branch, token);
  } catch (err) {
    // repo vazio (409 "Git Repository is empty."): inicializa pela
    // Contents API — era aqui que o 409 virava "conflito" e travava
    // o primeiro arquivo (ex.: criar agents.md num repo novo)
    if (isEmptyRepoError(err)) {
      return initializeEmptyRepo(fullName, branch, message, changes, token);
    }
    if (isNotFoundError(err)) {
      throw new Error(
        `Branch "${branch}" não existe em ${fullName}. ` +
          "Cria a branch primeiro (github_create_branch) ou escolhe uma branch existente.",
      );
    }
    throw err;
  }
  const head = await gh<{ tree: { sha: string } }>(
    `/repos/${fullName}/git/commits/${headSha}`,
    token,
  );
  // preserva o modo (ex.: executável) dos arquivos que já existem
  const modes = new Map<string, string>();
  try {
    const tree = await gh<{ tree: { path: string; mode: string; type: string }[] }>(
      `/repos/${fullName}/git/trees/${head.tree.sha}?recursive=1`,
      token,
    );
    for (const t of tree.tree) if (t.type === "blob") modes.set(t.path, t.mode);
  } catch {
    /* sem modos: tudo vira 100644 */
  }
  const treeEntries: { path: string; mode: string; type: "blob"; sha: string | null }[] = [];
  for (const change of changes) {
    if (change.content === null) {
      treeEntries.push({ path: change.path, mode: modes.get(change.path) ?? "100644", type: "blob", sha: null });
      continue;
    }
    const blob = await gh<{ sha: string }>(`/repos/${fullName}/git/blobs`, token, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ content: change.content, encoding: "utf-8" }),
    });
    treeEntries.push({
      path: change.path,
      mode: modes.get(change.path) ?? "100644",
      type: "blob",
      sha: blob.sha,
    });
  }
  const newTree = await gh<{ sha: string }>(`/repos/${fullName}/git/trees`, token, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ base_tree: head.tree.sha, tree: treeEntries }),
  });
  if (newTree.sha === head.tree.sha) {
    throw new Error("Nada mudou: o conteúdo já é exatamente esse no repositório.");
  }
  const commit = await gh<{ sha: string; html_url: string }>(
    `/repos/${fullName}/git/commits`,
    token,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message, tree: newTree.sha, parents: [headSha] }),
    },
  );
  await gh(
    `/repos/${fullName}/git/refs/heads/${branch.split("/").map(encodeURIComponent).join("/")}`,
    token,
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sha: commit.sha, force: false }),
    },
  );
  return {
    commitUrl: commit.html_url,
    commitSha: commit.sha,
    created: false,
    files: changes.map((c) => c.path),
  };
}

export interface GHPull {
  number: number;
  title: string;
  state: string;
  author: string;
  head: string;
  base: string;
  htmlUrl: string;
  draft: boolean;
}

export async function listPulls(
  fullName: string,
  state: "open" | "closed" | "all",
  token: string | null,
): Promise<GHPull[]> {
  const rows = await gh<
    {
      number: number;
      title: string;
      state: string;
      html_url: string;
      draft?: boolean;
      user: { login: string } | null;
      head: { ref: string };
      base: { ref: string };
    }[]
  >(`/repos/${fullName}/pulls?state=${state}&per_page=30&sort=updated&direction=desc`, token);
  return rows.map((p) => ({
    number: p.number,
    title: p.title,
    state: p.state,
    author: p.user?.login ?? "desconhecido",
    head: p.head.ref,
    base: p.base.ref,
    htmlUrl: p.html_url,
    draft: Boolean(p.draft),
  }));
}

export async function createPull(
  fullName: string,
  title: string,
  body: string,
  head: string,
  base: string,
  token: string,
): Promise<GHPull> {
  const p = await gh<{
    number: number;
    title: string;
    state: string;
    html_url: string;
    draft?: boolean;
    user: { login: string } | null;
    head: { ref: string };
    base: { ref: string };
  }>(`/repos/${fullName}/pulls`, token, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ title, body, head, base }),
  });
  return {
    number: p.number,
    title: p.title,
    state: p.state,
    author: p.user?.login ?? "desconhecido",
    head: p.head.ref,
    base: p.base.ref,
    htmlUrl: p.html_url,
    draft: Boolean(p.draft),
  };
}

export interface GHIssue {
  number: number;
  title: string;
  state: string;
  author: string;
  htmlUrl: string;
  comments: number;
  labels: string[];
}

export async function listIssues(
  fullName: string,
  state: "open" | "closed" | "all",
  token: string | null,
): Promise<GHIssue[]> {
  const rows = await gh<
    {
      number: number;
      title: string;
      state: string;
      html_url: string;
      comments: number;
      user: { login: string } | null;
      labels: ({ name: string } | string)[];
      pull_request?: unknown;
    }[]
  >(`/repos/${fullName}/issues?state=${state}&per_page=30&sort=updated&direction=desc`, token);
  return rows
    .filter((i) => !i.pull_request)
    .map((i) => ({
      number: i.number,
      title: i.title,
      state: i.state,
      author: i.user?.login ?? "desconhecido",
      htmlUrl: i.html_url,
      comments: i.comments,
      labels: i.labels.map((l) => (typeof l === "string" ? l : l.name)),
    }));
}

export async function createIssue(
  fullName: string,
  title: string,
  body: string,
  token: string,
): Promise<GHIssue> {
  const i = await gh<{
    number: number;
    title: string;
    state: string;
    html_url: string;
    comments: number;
    user: { login: string } | null;
    labels: ({ name: string } | string)[];
  }>(`/repos/${fullName}/issues`, token, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ title, body }),
  });
  return {
    number: i.number,
    title: i.title,
    state: i.state,
    author: i.user?.login ?? "desconhecido",
    htmlUrl: i.html_url,
    comments: i.comments,
    labels: i.labels.map((l) => (typeof l === "string" ? l : l.name)),
  };
}

export interface GHCompare {
  status: string;
  aheadBy: number;
  behindBy: number;
  totalCommits: number;
  htmlUrl: string;
  files: { path: string; status: string; additions: number; deletions: number }[];
}

export async function compareBranches(
  fullName: string,
  base: string,
  head: string,
  token: string | null,
): Promise<GHCompare> {
  const enc = (s: string) => s.split("/").map(encodeURIComponent).join("/");
  const data = await gh<{
    status: string;
    ahead_by: number;
    behind_by: number;
    total_commits: number;
    html_url: string;
    files?: { filename: string; status: string; additions: number; deletions: number }[];
  }>(`/repos/${fullName}/compare/${enc(base)}...${enc(head)}`, token);
  return {
    status: data.status,
    aheadBy: data.ahead_by,
    behindBy: data.behind_by,
    totalCommits: data.total_commits,
    htmlUrl: data.html_url,
    files: (data.files ?? []).map((f) => ({
      path: f.filename,
      status: f.status,
      additions: f.additions,
      deletions: f.deletions,
    })),
  };
}
