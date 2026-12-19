// Ferramentas GitHub do modelo 
//
// Quando um repo está escolhido neste chat, o modelo recebe estas
// ferramentas de verdade (tool calling do OpenRouter) e consegue
// trabalhar no repositório como o Claude Code: listar e ler arquivos,
// buscar no código, ver/criar/trocar/apagar branches, ver commits e
// diffs, escrever/editar/apagar/mover arquivos commitando (um ou
// vários de uma vez), abrir pull request e issue, comparar branches.
//
// Leitura em repo público funciona sem login; escrita exige o login do
// GitHub feito no aparelho (token só no localStorage, nunca no
// servidor). Cada chamada aparece no terminal como nota ⏺/⎿.

import type { ToolCall, ToolDef } from "./openrouter";
import {
  commitFiles,
  compareBranches,
  createBranch,
  createIssue,
  createPull,
  deleteBranch,
  fetchBranchesDetailed,
  fetchCommit,
  fetchCommits,
  fetchFileText,
  fetchRepo,
  fetchTree,
  listIssues,
  listPulls,
  looksLikeTextFile,
  searchCode,
  validateBranchName,
  validateRepoPath,
  type CommitFileChange,
} from "./github";

const branchProp = {
  type: "string",
  description: "branch (padrão: a branch atual deste chat)",
};
const messageProp = {
  type: "string",
  description: "mensagem do commit, curta e clara (ex.: 'fix: corrige o dano do combate')",
};

export const GITHUB_TOOLS: ToolDef[] = [
  {
    type: "function",
    function: {
      name: "github_repo_info",
      description:
        "[GitHub] Informações do repositório deste chat: descrição, branch padrão, linguagem, se é privado e se você tem permissão de escrita.",
      parameters: { type: "object", properties: {}, required: [] },
    },
  },
  {
    type: "function",
    function: {
      name: "github_list_files",
      description:
        "[GitHub] Lista os arquivos e pastas do repositório (árvore completa, ou só dentro de uma pasta com path). Use para conhecer o projeto antes de ler/editar.",
      parameters: {
        type: "object",
        properties: {
          path: { type: "string", description: "pasta para listar só dentro dela (ex.: src)" },
          branch: branchProp,
        },
        required: [],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "github_read_file",
      description:
        "[GitHub] Lê o conteúdo de um arquivo do repositório. Arquivo grande: use start_line/end_line para ler em partes.",
      parameters: {
        type: "object",
        properties: {
          path: { type: "string", description: "caminho do arquivo (ex.: src/App.tsx)" },
          branch: branchProp,
          start_line: { type: "number", description: "primeira linha (1 = começo)" },
          end_line: { type: "number", description: "última linha" },
        },
        required: ["path"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "github_search_code",
      description:
        "[GitHub] Busca um texto/termo no código do repositório e mostra os arquivos e trechos onde aparece.",
      parameters: {
        type: "object",
        properties: {
          query: { type: "string", description: "termo a buscar (ex.: nome de função)" },
          branch: branchProp,
        },
        required: ["query"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "github_list_branches",
      description: "[GitHub] Lista todas as branches do repositório, marcando a atual e a padrão.",
      parameters: { type: "object", properties: {}, required: [] },
    },
  },
  {
    type: "function",
    function: {
      name: "github_switch_branch",
      description:
        "[GitHub] Troca a branch atual deste chat (as próximas leituras/escritas passam a ser nela).",
      parameters: {
        type: "object",
        properties: { branch: { type: "string", description: "nome da branch" } },
        required: ["branch"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "github_create_branch",
      description:
        "[GitHub] Cria uma branch nova a partir de outra (padrão: a atual) e já troca para ela, salvo switch=false. Exige login no GitHub.",
      parameters: {
        type: "object",
        properties: {
          branch: { type: "string", description: "nome da branch nova (ex.: feat/combate)" },
          from_branch: { type: "string", description: "branch de origem (padrão: a atual)" },
          switch: { type: "boolean", description: "trocar para a branch nova (padrão: true)" },
        },
        required: ["branch"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "github_delete_branch",
      description:
        "[GitHub] Apaga uma branch. Só use se o usuário pedir explicitamente. Branch padrão e a atual são recusadas. Exige login.",
      parameters: {
        type: "object",
        properties: { branch: { type: "string", description: "nome da branch a apagar" } },
        required: ["branch"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "github_list_commits",
      description:
        "[GitHub] Lista commits recentes da branch (ou só os que mexeram num arquivo, com path).",
      parameters: {
        type: "object",
        properties: {
          branch: branchProp,
          path: { type: "string", description: "só commits que tocaram neste arquivo" },
          limit: { type: "number", description: "quantos commits (padrão 20, máx. 100)" },
        },
        required: [],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "github_get_commit",
      description:
        "[GitHub] Detalhes de um commit: mensagem, autor, arquivos alterados e o diff (patch) de cada um.",
      parameters: {
        type: "object",
        properties: { sha: { type: "string", description: "sha do commit (pode ser o curto)" } },
        required: ["sha"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "github_write_file",
      description:
        "[GitHub] Cria ou sobrescreve um arquivo inteiro no repositório e commita. Exige login no GitHub. Para mudança pequena em arquivo existente, prefira github_edit_file.",
      parameters: {
        type: "object",
        properties: {
          path: { type: "string", description: "caminho do arquivo (ex.: src/novo.ts)" },
          content: { type: "string", description: "conteúdo completo do arquivo" },
          message: messageProp,
          branch: branchProp,
        },
        required: ["path", "content", "message"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "github_edit_file",
      description:
        "[GitHub] Edita um arquivo trocando um trecho exato (find) por outro (replace) e commita. Leia o arquivo antes para copiar o trecho exato. Exige login.",
      parameters: {
        type: "object",
        properties: {
          path: { type: "string", description: "caminho do arquivo" },
          find: { type: "string", description: "trecho exato atual, com contexto suficiente para ser único" },
          replace: { type: "string", description: "trecho novo que entra no lugar" },
          replace_all: { type: "boolean", description: "trocar todas as ocorrências (padrão: false, exige trecho único)" },
          message: messageProp,
          branch: branchProp,
        },
        required: ["path", "find", "replace", "message"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "github_commit_files",
      description:
        "[GitHub] Commita vários arquivos de uma vez (criar/sobrescrever com content, apagar com delete=true) num único commit. Exige login.",
      parameters: {
        type: "object",
        properties: {
          message: messageProp,
          branch: branchProp,
          files: {
            type: "array",
            description: "arquivos do commit",
            items: {
              type: "object",
              properties: {
                path: { type: "string", description: "caminho do arquivo" },
                content: { type: "string", description: "conteúdo completo novo" },
                delete: { type: "boolean", description: "true para apagar o arquivo" },
              },
              required: ["path"],
            },
          },
        },
        required: ["message", "files"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "github_delete_file",
      description:
        "[GitHub] Apaga um arquivo do repositório com commit. Só use se o usuário pedir. Exige login.",
      parameters: {
        type: "object",
        properties: {
          path: { type: "string", description: "caminho do arquivo" },
          message: messageProp,
          branch: branchProp,
        },
        required: ["path", "message"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "github_move_file",
      description:
        "[GitHub] Move/renomeia um arquivo de texto (from → to) num único commit. Exige login.",
      parameters: {
        type: "object",
        properties: {
          from: { type: "string", description: "caminho atual" },
          to: { type: "string", description: "caminho novo" },
          message: messageProp,
          branch: branchProp,
        },
        required: ["from", "to", "message"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "github_compare_branches",
      description:
        "[GitHub] Compara duas branches: quantos commits uma está à frente/atrás e quais arquivos mudam.",
      parameters: {
        type: "object",
        properties: {
          base: { type: "string", description: "branch base (ex.: main)" },
          head: { type: "string", description: "branch comparada (ex.: feat/combate)" },
        },
        required: ["base", "head"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "github_list_pull_requests",
      description: "[GitHub] Lista pull requests do repositório (open por padrão).",
      parameters: {
        type: "object",
        properties: {
          state: { type: "string", description: "open, closed ou all (padrão: open)" },
        },
        required: [],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "github_create_pull_request",
      description:
        "[GitHub] Abre um pull request da branch head (padrão: a atual) para a base (padrão: branch padrão do repo). Exige login.",
      parameters: {
        type: "object",
        properties: {
          title: { type: "string", description: "título do PR" },
          body: { type: "string", description: "descrição do PR em markdown" },
          head: { type: "string", description: "branch de origem (padrão: a atual)" },
          base: { type: "string", description: "branch de destino (padrão: a padrão do repo)" },
        },
        required: ["title"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "github_list_issues",
      description: "[GitHub] Lista issues do repositório (open por padrão).",
      parameters: {
        type: "object",
        properties: {
          state: { type: "string", description: "open, closed ou all (padrão: open)" },
        },
        required: [],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "github_create_issue",
      description: "[GitHub] Cria uma issue no repositório. Exige login.",
      parameters: {
        type: "object",
        properties: {
          title: { type: "string", description: "título da issue" },
          body: { type: "string", description: "descrição da issue em markdown" },
        },
        required: ["title"],
      },
    },
  },
];

export const GITHUB_TOOL_NAMES = new Set(GITHUB_TOOLS.map((t) => t.function.name));

export interface GithubToolContext {
  repo: string;
  branch: string;
  token: string;
  note: (text: string, kind?: "info" | "warn" | "error" | "tool" | "success") => void;
  /** Branch trocou: salva no chat e recarrega a árvore. */
  onBranchChange: (branch: string) => void;
  /** Algo foi escrito: recarrega árvore/branches na tela. */
  onRepoChanged: (branch: string) => void;
}

function fmtSize(size: number | null): string {
  if (size === null) return "";
  if (size < 1024) return `${size} B`;
  return `${(size / 1024).toFixed(size < 10240 ? 1 : 0)} KB`;
}

function fmtDate(iso: string): string {
  if (!iso) return "";
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? iso
    : d.toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });
}

const READ_CAP = 30_000;
const LIST_CAP = 600;

/**
 * Cria o executor das ferramentas github_* para o repo/branch deste
 * chat. A branch atual é mutável aqui dentro: github_switch_branch e
 * github_create_branch mudam para onde as chamadas seguintes apontam.
 */
export function createGithubToolRunner(ctx: GithubToolContext) {
  let currentBranch = ctx.branch;
  const token = ctx.token || null;

  const str = (args: Record<string, unknown>, key: string): string =>
    typeof args[key] === "string" ? (args[key] as string) : "";
  const branchOf = (args: Record<string, unknown>): string =>
    str(args, "branch").trim() || currentBranch;

  const requireToken = (action: string): string => {
    if (!token) {
      throw new Error(
        `para ${action} precisa estar logado no GitHub. O usuário entra pelo código em /login (sem colar token) — avisa ele disso em vez de fingir que fez.`,
      );
    }
    return token;
  };

  const checkPath = (path: string): string => {
    const p = path.trim().replace(/^\.\//, "");
    const err = validateRepoPath(p);
    if (err) throw new Error(`caminho inválido "${path}": ${err}`);
    return p;
  };

  const checkBranch = (name: string): string => {
    const b = name.trim();
    const err = validateBranchName(b);
    if (err) throw new Error(`branch inválida "${name}": ${err}`);
    return b;
  };

  const doCommit = async (
    branch: string,
    message: string,
    changes: CommitFileChange[],
    label: string,
  ): Promise<string> => {
    const tk = requireToken("escrever/commitar no repositório");
    const msg = message.trim() || "chore: atualização pelo Kaname Code";
    const result = await commitFiles(ctx.repo, branch, msg, changes, tk);
    ctx.note(
      `⎿ commit ${result.commitSha.slice(0, 7)} em ${branch} · ${changes.length} arquivo(s)\n⎿ ${result.commitUrl}`,
      "success",
    );
    ctx.onRepoChanged(branch);
    return (
      `${label} feito e commitado de verdade em ${ctx.repo}@${branch}.\n` +
      `Commit: ${result.commitSha.slice(0, 7)} — "${msg}"\n` +
      `Arquivos: ${changes.map((c) => `${c.content === null ? "apagado " : ""}${c.path}`).join(", ")}\n` +
      `Link: ${result.commitUrl}\n` +
      `Confirme ao usuário com o sha curto e o link.`
    );
  };

  const run = async (call: ToolCall): Promise<string> => {
    let args: Record<string, unknown> = {};
    try {
      const parsed = JSON.parse(call.arguments || "{}") as unknown;
      if (parsed && typeof parsed === "object") args = parsed as Record<string, unknown>;
    } catch {
      return "Argumentos inválidos: não é JSON válido. Chama a ferramenta de novo com argumentos corretos.";
    }
    try {
      switch (call.name) {
        case "github_repo_info": {
          ctx.note(`⏺ GitHubRepo(${ctx.repo})`, "tool");
          const info = await fetchRepo(ctx.repo, token);
          const branches = await fetchBranchesDetailed(ctx.repo, token).catch(() => []);
          ctx.note(
            `⎿ ${info.private ? "privado" : "público"} · branch padrão ${info.defaultBranch} · ${branches.length} branch(es) · escrita: ${info.canPush === null ? "sem login" : info.canPush ? "permitida" : "sem permissão"}`,
            "tool",
          );
          return [
            `Repositório: ${info.fullName} (${info.private ? "privado" : "público"})`,
            info.description ? `Descrição: ${info.description}` : null,
            `Branch padrão: ${info.defaultBranch} · branch atual deste chat: ${currentBranch}`,
            `Branches (${branches.length}): ${branches.map((b) => b.name).join(", ") || "nenhuma"}`,
            branches.length === 0
              ? "Repositório vazio: nenhum commit ainda. github_write_file cria o primeiro arquivo e o commit inicial."
              : null,
            info.language ? `Linguagem principal: ${info.language}` : null,
            `Estrelas: ${info.stars} · forks: ${info.forks} · issues abertas: ${info.openIssues}`,
            `Permissão de escrita: ${info.canPush === null ? "desconhecida (sem login no GitHub — leitura de repo público funciona; para escrever, /login)" : info.canPush ? "sim, pode escrever/commitar" : "NÃO — esta conta não tem escrita neste repo"}`,
            `URL: ${info.htmlUrl}`,
          ]
            .filter(Boolean)
            .join("\n");
        }

        case "github_list_files": {
          const branch = branchOf(args);
          const prefix = str(args, "path").trim().replace(/\/$/, "");
          ctx.note(`⏺ GitHubListFiles(${ctx.repo}@${branch}${prefix ? `/${prefix}` : ""})`, "tool");
          const { items, truncated } = await fetchTree(ctx.repo, branch, token);
          const filtered = prefix
            ? items.filter((i) => i.path === prefix || i.path.startsWith(`${prefix}/`))
            : items;
          if (filtered.length === 0) {
            ctx.note(`⎿ nenhum arquivo${prefix ? ` em ${prefix}` : ""}`, "tool");
            return prefix
              ? `Nenhum arquivo em "${prefix}" na branch ${branch}. Lista a raiz (sem path) para ver as pastas que existem.`
              : `O repositório ${ctx.repo}@${branch} está vazio (nenhum arquivo, nenhum commit ainda). ` +
                  "Isso é normal num repo novo: cria o primeiro arquivo com github_write_file, que inicializa o repositório e commita de verdade.";
          }
          const shown = filtered.slice(0, LIST_CAP);
          const lines = shown.map((i) =>
            i.type === "tree" ? `${i.path}/` : `${i.path}${i.size !== null ? ` (${fmtSize(i.size)})` : ""}`,
          );
          const fileCount = filtered.filter((i) => i.type === "blob").length;
          ctx.note(
            `⎿ ${fileCount} arquivo(s)${prefix ? ` em ${prefix}` : ""} na branch ${branch}${truncated ? " · árvore truncada pelo GitHub (repo gigante)" : ""}`,
            "tool",
          );
          return (
            `Arquivos de ${ctx.repo}@${branch}${prefix ? ` em ${prefix}/` : ""} (${fileCount} arquivos, ${filtered.length - fileCount} pastas):\n` +
            lines.join("\n") +
            (filtered.length > LIST_CAP
              ? `\n… e mais ${filtered.length - LIST_CAP} itens (lista uma pasta específica com path para ver o resto)`
              : "") +
            (truncated ? "\n[árvore truncada pelo GitHub: repo muito grande, lista por pasta]" : "")
          );
        }

        case "github_read_file": {
          const branch = branchOf(args);
          const path = checkPath(str(args, "path"));
          ctx.note(`⏺ GitHubRead(${path}@${branch})`, "tool");
          const content = await fetchFileText(ctx.repo, path, branch, token);
          const allLines = content.split("\n");
          const start = Math.max(1, Math.floor(Number(args.start_line) || 1));
          const end = Math.min(
            allLines.length,
            Math.floor(Number(args.end_line) || allLines.length),
          );
          const slice = allLines.slice(start - 1, end).join("\n");
          const capped = slice.length > READ_CAP;
          ctx.note(
            `⎿ ${allLines.length} linhas · ${fmtSize(content.length)}${start > 1 || end < allLines.length ? ` · mostrando ${start}–${end}` : ""}`,
            "tool",
          );
          return (
            `Arquivo ${path} (${ctx.repo}@${branch}, ${allLines.length} linhas, ${fmtSize(content.length)}` +
            `${start > 1 || end < allLines.length ? `, linhas ${start}–${end}` : ""}):\n---\n` +
            (capped ? slice.slice(0, READ_CAP) : slice) +
            (capped
              ? `\n---\n[conteúdo cortado em ${READ_CAP.toLocaleString("pt-BR")} caracteres — lê o resto com start_line/end_line]`
              : "")
          );
        }

        case "github_search_code": {
          const branch = branchOf(args);
          const query = str(args, "query").trim();
          if (!query) throw new Error("query vazia: passa o termo a buscar.");
          ctx.note(`⏺ GitHubSearch("${query.slice(0, 60)}" em ${ctx.repo}@${branch})`, "tool");
          if (token) {
            const { total, hits } = await searchCode(ctx.repo, query, token);
            ctx.note(`⎿ ${total} resultado(s)`, "tool");
            if (hits.length === 0) return `Nada encontrado para "${query}" em ${ctx.repo}.`;
            return (
              `${total} arquivo(s) com "${query}" em ${ctx.repo} (busca do GitHub, branch padrão):\n` +
              hits
                .map(
                  (h) =>
                    `- ${h.path}` +
                    (h.fragments.length
                      ? `\n${h.fragments.map((f) => `  ${f.trim().split("\n").slice(0, 3).join("\n  ")}`).join("\n")}`
                      : ""),
                )
                .join("\n")
            );
          }
          // sem login a busca do GitHub não funciona: procura lendo os
          // arquivos de texto da branch (raw, sem gastar o limite da API)
          const { items } = await fetchTree(ctx.repo, branch, null);
          const candidates = items
            .filter((i) => i.type === "blob" && looksLikeTextFile(i.path, i.size) && (i.size ?? 0) <= 200_000)
            .slice(0, 150);
          const needle = query.toLowerCase();
          const hits: { path: string; lines: string[] }[] = [];
          for (let i = 0; i < candidates.length && hits.length < 30; i += 8) {
            const batch = candidates.slice(i, i + 8);
            const texts = await Promise.all(
              batch.map((f) =>
                fetchFileText(ctx.repo, f.path, branch, null).catch(() => null),
              ),
            );
            batch.forEach((f, idx) => {
              const text = texts[idx];
              if (!text) return;
              const matched = text
                .split("\n")
                .map((line, n) => ({ line, n: n + 1 }))
                .filter((l) => l.line.toLowerCase().includes(needle))
                .slice(0, 3);
              if (matched.length > 0) {
                hits.push({
                  path: f.path,
                  lines: matched.map((m) => `  L${m.n}: ${m.line.trim().slice(0, 160)}`),
                });
              }
            });
          }
          ctx.note(`⎿ ${hits.length} arquivo(s) com o termo (busca local, sem login)`, "tool");
          if (hits.length === 0) {
            return `Nada encontrado para "${query}" nos ${candidates.length} arquivos de texto lidos de ${ctx.repo}@${branch}.`;
          }
          return (
            `Arquivos com "${query}" em ${ctx.repo}@${branch}:\n` +
            hits.map((h) => `- ${h.path}\n${h.lines.join("\n")}`).join("\n")
          );
        }

        case "github_list_branches": {
          ctx.note(`⏺ GitHubBranches(${ctx.repo})`, "tool");
          const [branches, info] = await Promise.all([
            fetchBranchesDetailed(ctx.repo, token),
            fetchRepo(ctx.repo, token).catch(() => null),
          ]);
          ctx.note(
            `⎿ ${branches.length} branch(es) · atual: ${currentBranch}${info ? ` · padrão: ${info.defaultBranch}` : ""}`,
            "tool",
          );
          if (branches.length === 0) return `O repositório ${ctx.repo} ainda não tem branches (repo vazio?).`;
          return (
            `Branches de ${ctx.repo} (${branches.length}):\n` +
            branches
              .map(
                (b) =>
                  `- ${b.name} (${b.sha.slice(0, 7)})` +
                  `${b.name === currentBranch ? " ← atual deste chat" : ""}` +
                  `${info && b.name === info.defaultBranch ? " · padrão" : ""}` +
                  `${b.protected ? " · protegida" : ""}`,
              )
              .join("\n")
          );
        }

        case "github_switch_branch": {
          const branch = checkBranch(str(args, "branch"));
          ctx.note(`⏺ GitHubSwitchBranch(${branch})`, "tool");
          const branches = await fetchBranchesDetailed(ctx.repo, token);
          if (!branches.some((b) => b.name === branch)) {
            throw new Error(
              `branch "${branch}" não existe. Branches: ${branches.map((b) => b.name).join(", ") || "nenhuma"}. Cria com github_create_branch se for o caso.`,
            );
          }
          currentBranch = branch;
          ctx.onBranchChange(branch);
          ctx.note(`⎿ agora trabalhando em ${ctx.repo}@${branch}`, "success");
          return `Branch deste chat trocada para ${branch}. Leituras e escritas seguintes vão para ${ctx.repo}@${branch}.`;
        }

        case "github_create_branch": {
          const branch = checkBranch(str(args, "branch"));
          const from = str(args, "from_branch").trim() || currentBranch;
          const tk = requireToken("criar branch");
          ctx.note(`⏺ GitHubCreateBranch(${branch} a partir de ${from})`, "tool");
          const created = await createBranch(ctx.repo, branch, from, tk);
          const shouldSwitch = args.switch !== false;
          if (shouldSwitch) {
            currentBranch = branch;
            ctx.onBranchChange(branch);
          }
          ctx.onRepoChanged(currentBranch);
          ctx.note(
            `⎿ branch ${branch} criada (${created.sha.slice(0, 7)})${shouldSwitch ? " e selecionada neste chat" : ""}`,
            "success",
          );
          return `Branch ${branch} criada a partir de ${from} em ${ctx.repo}${shouldSwitch ? " e já é a branch atual deste chat" : ""}.`;
        }

        case "github_delete_branch": {
          const branch = checkBranch(str(args, "branch"));
          const tk = requireToken("apagar branch");
          if (branch === currentBranch) {
            throw new Error(`"${branch}" é a branch atual deste chat — troca de branch antes de apagar.`);
          }
          const info = await fetchRepo(ctx.repo, tk);
          if (branch === info.defaultBranch) {
            throw new Error(`"${branch}" é a branch padrão do repo — não apago.`);
          }
          ctx.note(`⏺ GitHubDeleteBranch(${branch})`, "tool");
          await deleteBranch(ctx.repo, branch, tk);
          ctx.onRepoChanged(currentBranch);
          ctx.note(`⎿ branch ${branch} apagada`, "success");
          return `Branch ${branch} apagada de ${ctx.repo}.`;
        }

        case "github_list_commits": {
          const branch = branchOf(args);
          const path = str(args, "path").trim() || undefined;
          const limit = Math.min(100, Math.max(1, Math.floor(Number(args.limit) || 20)));
          ctx.note(
            `⏺ GitHubCommits(${ctx.repo}@${branch}${path ? ` · ${path}` : ""})`,
            "tool",
          );
          const commits = await fetchCommits(ctx.repo, branch, token, limit, path);
          ctx.note(`⎿ ${commits.length} commit(s)`, "tool");
          if (commits.length === 0) return `Nenhum commit em ${ctx.repo}@${branch}${path ? ` tocando ${path}` : ""}.`;
          return (
            `Commits de ${ctx.repo}@${branch}${path ? ` em ${path}` : ""} (mais recentes primeiro):\n` +
            commits
              .map(
                (c) =>
                  `- ${c.sha.slice(0, 7)} · ${c.message.split("\n")[0]} · ${c.author} · ${fmtDate(c.date)}`,
              )
              .join("\n")
          );
        }

        case "github_get_commit": {
          const sha = str(args, "sha").trim();
          if (!sha) throw new Error("sha vazio: passa o sha do commit.");
          ctx.note(`⏺ GitHubCommit(${sha.slice(0, 12)})`, "tool");
          const commit = await fetchCommit(ctx.repo, sha, token);
          ctx.note(
            `⎿ ${commit.files.length} arquivo(s) · +${commit.additions} −${commit.deletions}`,
            "tool",
          );
          const patchCap = 6_000;
          return (
            `Commit ${commit.sha.slice(0, 7)} em ${ctx.repo}\n` +
            `Mensagem: ${commit.message}\nAutor: ${commit.author} · ${fmtDate(commit.date)}\n` +
            `Mudanças: +${commit.additions} −${commit.deletions} em ${commit.files.length} arquivo(s)\n` +
            commit.files
              .map(
                (f) =>
                  `- ${f.path} (${f.status}, +${f.additions} −${f.deletions})` +
                  (f.patch
                    ? `\n${f.patch.length > patchCap ? `${f.patch.slice(0, patchCap)}\n[diff cortado]` : f.patch}`
                    : ""),
              )
              .join("\n") +
            `\nLink: ${commit.htmlUrl}`
          );
        }

        case "github_write_file": {
          const branch = branchOf(args);
          const path = checkPath(str(args, "path"));
          const content = str(args, "content");
          ctx.note(`⏺ GitHubWrite(${path}@${branch})`, "tool");
          return await doCommit(branch, str(args, "message"), [{ path, content }], `Arquivo ${path} escrito`);
        }

        case "github_edit_file": {
          const branch = branchOf(args);
          const path = checkPath(str(args, "path"));
          const find = str(args, "find");
          const replace = str(args, "replace");
          if (!find) throw new Error("find vazio: passa o trecho exato a trocar.");
          ctx.note(`⏺ GitHubEdit(${path}@${branch})`, "tool");
          const content = await fetchFileText(ctx.repo, path, branch, token);
          const occurrences = content.split(find).length - 1;
          if (occurrences === 0) {
            throw new Error(
              `trecho não encontrado em ${path}. Lê o arquivo com github_read_file e copia o trecho exato (espaços e quebras contam).`,
            );
          }
          if (occurrences > 1 && args.replace_all !== true) {
            throw new Error(
              `trecho aparece ${occurrences} vezes em ${path}. Inclui mais contexto no find para ser único, ou usa replace_all=true.`,
            );
          }
          const next =
            args.replace_all === true
              ? content.split(find).join(replace)
              : content.replace(find, replace);
          if (next === content) throw new Error("a edição não muda nada (find igual ao replace).");
          return await doCommit(
            branch,
            str(args, "message"),
            [{ path, content: next }],
            `Arquivo ${path} editado (${occurrences} ocorrência(s))`,
          );
        }

        case "github_commit_files": {
          const branch = branchOf(args);
          const rawFiles = Array.isArray(args.files) ? args.files : [];
          if (rawFiles.length === 0) throw new Error("files vazio: passa ao menos um arquivo.");
          if (rawFiles.length > 50) throw new Error("máximo de 50 arquivos por commit.");
          const changes: CommitFileChange[] = [];
          let totalChars = 0;
          for (const raw of rawFiles) {
            const f = (raw ?? {}) as Record<string, unknown>;
            const path = checkPath(str(f, "path"));
            if (f.delete === true) {
              changes.push({ path, content: null });
              continue;
            }
            const content = str(f, "content");
            if (content.length > 500_000) {
              throw new Error(`${path} é grande demais para um commit pelo app (500 mil caracteres).`);
            }
            totalChars += content.length;
            changes.push({ path, content });
          }
          if (totalChars > 2_000_000) {
            throw new Error("commit grande demais (2 milhões de caracteres no total). Divide em commits menores.");
          }
          ctx.note(
            `⏺ GitHubCommit(${changes.length} arquivo(s) em ${ctx.repo}@${branch})`,
            "tool",
          );
          return await doCommit(branch, str(args, "message"), changes, "Commit");
        }

        case "github_delete_file": {
          const branch = branchOf(args);
          const path = checkPath(str(args, "path"));
          ctx.note(`⏺ GitHubDelete(${path}@${branch})`, "tool");
          // confirma que existe, para não commitar um apagar vazio
          await fetchFileText(ctx.repo, path, branch, token);
          return await doCommit(branch, str(args, "message"), [{ path, content: null }], `Arquivo ${path} apagado`);
        }

        case "github_move_file": {
          const branch = branchOf(args);
          const from = checkPath(str(args, "from"));
          const to = checkPath(str(args, "to"));
          if (from === to) throw new Error("from e to são o mesmo caminho.");
          ctx.note(`⏺ GitHubMove(${from} → ${to}@${branch})`, "tool");
          const content = await fetchFileText(ctx.repo, from, branch, token);
          const destExists = await fetchFileText(ctx.repo, to, branch, token)
            .then(() => true)
            .catch(() => false);
          if (destExists) throw new Error(`já existe um arquivo em ${to} — não sobrescrevo num mover.`);
          return await doCommit(
            branch,
            str(args, "message"),
            [
              { path: to, content },
              { path: from, content: null },
            ],
            `Arquivo movido de ${from} para ${to}`,
          );
        }

        case "github_compare_branches": {
          const base = checkBranch(str(args, "base"));
          const head = checkBranch(str(args, "head"));
          ctx.note(`⏺ GitHubCompare(${base}...${head})`, "tool");
          const cmp = await compareBranches(ctx.repo, base, head, token);
          ctx.note(
            `⎿ ${head} está ${cmp.aheadBy} commit(s) à frente e ${cmp.behindBy} atrás de ${base} · ${cmp.files.length} arquivo(s) diferentes`,
            "tool",
          );
          return (
            `Comparação ${base}...${head} em ${ctx.repo}: ${cmp.status}, ${head} está ${cmp.aheadBy} commit(s) à frente e ${cmp.behindBy} atrás (${cmp.totalCommits} commits no total).\n` +
            (cmp.files.length
              ? `Arquivos diferentes:\n${cmp.files
                  .slice(0, 100)
                  .map((f) => `- ${f.path} (${f.status}, +${f.additions} −${f.deletions})`)
                  .join("\n")}`
              : "Nenhum arquivo diferente.") +
            `\nLink: ${cmp.htmlUrl}`
          );
        }

        case "github_list_pull_requests": {
          const stateRaw = str(args, "state").trim().toLowerCase();
          const state = stateRaw === "closed" || stateRaw === "all" ? stateRaw : "open";
          ctx.note(`⏺ GitHubPulls(${ctx.repo} · ${state})`, "tool");
          const pulls = await listPulls(ctx.repo, state, token);
          ctx.note(`⎿ ${pulls.length} pull request(s)`, "tool");
          if (pulls.length === 0) return `Nenhum pull request ${state} em ${ctx.repo}.`;
          return (
            `Pull requests (${state}) de ${ctx.repo}:\n` +
            pulls
              .map(
                (p) =>
                  `- #${p.number} ${p.title} (${p.head} → ${p.base}, ${p.author}${p.draft ? ", rascunho" : ""}) ${p.htmlUrl}`,
              )
              .join("\n")
          );
        }

        case "github_create_pull_request": {
          const tk = requireToken("abrir pull request");
          const title = str(args, "title").trim();
          if (!title) throw new Error("title vazio: passa o título do PR.");
          const head = str(args, "head").trim() || currentBranch;
          let base = str(args, "base").trim();
          if (!base) base = (await fetchRepo(ctx.repo, tk)).defaultBranch;
          if (head === base) {
            throw new Error(`head e base são a mesma branch (${head}) — cria uma branch nova, commita nela e abre o PR dela para ${base}.`);
          }
          ctx.note(`⏺ GitHubCreatePull(${head} → ${base})`, "tool");
          const pr = await createPull(ctx.repo, title, str(args, "body"), head, base, tk);
          ctx.note(`⎿ PR #${pr.number} aberto · ${pr.htmlUrl}`, "success");
          return `Pull request #${pr.number} aberto em ${ctx.repo}: "${pr.title}" (${head} → ${base}).\nLink: ${pr.htmlUrl}`;
        }

        case "github_list_issues": {
          const stateRaw = str(args, "state").trim().toLowerCase();
          const state = stateRaw === "closed" || stateRaw === "all" ? stateRaw : "open";
          ctx.note(`⏺ GitHubIssues(${ctx.repo} · ${state})`, "tool");
          const issues = await listIssues(ctx.repo, state, token);
          ctx.note(`⎿ ${issues.length} issue(s)`, "tool");
          if (issues.length === 0) return `Nenhuma issue ${state} em ${ctx.repo}.`;
          return (
            `Issues (${state}) de ${ctx.repo}:\n` +
            issues
              .map(
                (i) =>
                  `- #${i.number} ${i.title} (${i.author}, ${i.comments} comentário(s)${i.labels.length ? `, ${i.labels.join("/")}` : ""}) ${i.htmlUrl}`,
              )
              .join("\n")
          );
        }

        case "github_create_issue": {
          const tk = requireToken("criar issue");
          const title = str(args, "title").trim();
          if (!title) throw new Error("title vazio: passa o título da issue.");
          ctx.note(`⏺ GitHubCreateIssue(${title.slice(0, 60)})`, "tool");
          const issue = await createIssue(ctx.repo, title, str(args, "body"), tk);
          ctx.note(`⎿ issue #${issue.number} criada · ${issue.htmlUrl}`, "success");
          return `Issue #${issue.number} criada em ${ctx.repo}: "${issue.title}".\nLink: ${issue.htmlUrl}`;
        }

        default:
          return `Ferramenta GitHub desconhecida: ${call.name}`;
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : "erro desconhecido";
      ctx.note(`⎿ ${call.name} falhou: ${msg}`, "error");
      return `A ferramenta ${call.name} falhou: ${msg}. Explique isso ao usuário sem fingir que funcionou, e tenta outro caminho se fizer sentido (ex.: listar arquivos para conferir o caminho/branch).`;
    }
  };

  return run;
}
