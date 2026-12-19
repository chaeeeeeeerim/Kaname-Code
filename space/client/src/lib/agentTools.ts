// Ferramentas principais do agente  — valem nas DUAS abas (Kaname e
// Kaname Code), em toda mensagem, sem precisar mencionar extensão:
//
// - Internet real e sem limite: buscar_na_internet, ler_pagina,
//   http_requisicao e baixar_para_ambiente (pelo servidor do app,
//   sem o bloqueio de CORS do navegador).
// - Artefatos: criar_artefato/atualizar_artefato/listar_artefatos —
//   site/app/documento que abre dentro do próprio app, igual ao
//   Claude, com console para testar (ler_console_artefato).
// - Ambiente interno: arquivos da conversa para criar/editar/apagar,
//   executar_codigo/executar_arquivo em teste na caixa isolada,
//   rodar_testes e construir_build (site vira HTML único + artefato).
//
// GitHub e extensões continuam sendo só do Kaname Code (githubTools.ts
// e extRuntime.ts) — na aba Kaname eles simplesmente não entram.

import { api } from "../api";
import {
  ARTIFACT_KIND_LABEL,
  detectArtifactKind,
  type Artifact,
  type ArtifactKind,
} from "./artifacts";
import { loadProjectSnapshot, runInSandbox, type SandboxResult } from "./extRuntime";
import type { ToolCall, ToolDef } from "./openrouter";
import {
  buildApkScaffold,
  buildWorkspace,
  isRunnableJs,
  isTestFile,
  normalizeWorkspacePath,
  workspaceTree,
  type WorkspaceFile,
} from "./workspace";
import { buildIpaScaffold } from "./xclaude";

export interface AgentToolsDeps {
  note: (text: string, kind?: "info" | "warn" | "error" | "tool" | "success") => void;
  /** Garante a conversa atual e devolve o id dela. */
  ensureSession: () => Promise<number>;
  /** Artefato criado/atualizado: anuncia na conversa e abre no app. */
  announceArtifact: (artifact: Artifact, updated: boolean) => void;
  /** Console (logs/erros) do último artefato aberto. */
  getArtifactConsole: () => string;
  /** Repo do chat (só Kaname Code): arquivos entram em /projeto/. */
  repo: { repo: string; branch: string; token: string | null } | null;
  /** Avisa a tela que arquivos/artefatos mudaram (recarregar listas). */
  onDataChanged: () => void;
  /** Commita arquivos no repo do chat (só Kaname Code com login):
   *  usado pelo construir_apk/construir_ipa para o Actions compilar. */
  commitToGithub?: (
    files: { path: string; content: string }[],
    message: string,
  ) => Promise<{ sha: string; url: string }>;
  /** Repos que o modelo pode tocar via HTTP: o selecionado no chat +
   *  os citados pelo usuário. Sem isso, API do GitHub para repo
   *  inventado é bloqueada (chat do Nexus AI, 2026-12-17). */
  allowedGithubRepos?: string[];
  /** Pedido explícito de artefato: vai direto para criar_artefato. */
  artifactRequired?: boolean;
  /** Busca web só quando o pedido realmente precisa dela. */
  allowWeb?: boolean;
}

/** Repo dono/nome de uma URL do GitHub (api ou web), ou null. */
function githubRepoFromUrl(url: string): string | null {
  try {
    const parsed = new URL(url);
    const host = parsed.hostname.toLowerCase();
    const parts = parsed.pathname.split("/").filter(Boolean);
    if (host === "api.github.com") {
      if (parts[0] === "repos" && parts[1] && parts[2]) {
        return `${parts[1]}/${parts[2]}`.toLowerCase();
      }
      return "__github_api_sem_repo__";
    }
    if (host === "github.com" || host === "raw.githubusercontent.com") {
      if (parts[0] && parts[1]) return `${parts[0]}/${parts[1]}`.toLowerCase();
      return "__github_sem_repo__";
    }
    return null;
  } catch {
    return null;
  }
}

const RESULT_CAP = 16_000;

function capText(text: string, cap: number = RESULT_CAP): string {
  return text.length > cap
    ? `${text.slice(0, cap)}\n\n[…cortado pelo Kaname Code: ${text.length.toLocaleString("pt-BR")} caracteres no total — pede a continuação com inicio=${cap} se precisar do resto]`
    : text;
}

function parseArgs(call: ToolCall): Record<string, unknown> | null {
  try {
    const parsed = JSON.parse(call.arguments || "{}") as unknown;
    return parsed && typeof parsed === "object"
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return null;
  }
}

export const AGENT_TOOLS: ToolDef[] = [
  {
    type: "function",
    function: {
      name: "buscar_na_internet",
      description:
        "Busca DE VERDADE na internet (DuckDuckGo, Bing, Wikipédia), sem limite de consultas. Use para qualquer fato atual, documentação, notícia, preço, versão de biblioteca ou dúvida que dependa do mundo real — nunca responda de memória o que dá para buscar. Devolve título, URL e resumo de cada resultado; depois lê as melhores fontes com ler_pagina e cita as fontes com link na resposta.",
      parameters: {
        type: "object",
        properties: {
          consulta: { type: "string", description: "o que buscar, como você digitaria num buscador" },
          quantidade: { type: "number", description: "quantos resultados (1-20, padrão 8)" },
        },
        required: ["consulta"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "ler_pagina",
      description:
        "Abre qualquer endereço público da internet e devolve o conteúdo como texto limpo (título, texto e links), sem bloqueio de CORS. Use para ler documentação, artigo, página de produto, README, changelog. Página gigante volta em partes: usa inicio para continuar de onde parou. Nunca invente o conteúdo de uma página que você não leu.",
      parameters: {
        type: "object",
        properties: {
          url: { type: "string", description: "URL completa https://…" },
          inicio: { type: "number", description: "a partir de qual caractere ler (continuação)" },
          maximo: { type: "number", description: "máximo de caracteres desta leitura (padrão 14000)" },
        },
        required: ["url"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "http_requisicao",
      description:
        "Chama qualquer API HTTP/HTTPS pública (GET/POST/PUT/PATCH/DELETE) e devolve status e corpo cru da resposta — para API JSON, webhook de teste, serviço público. Sem limite de chamadas e sem CORS. Nunca mande chave/token do usuário (você nem enxerga as chaves dele).",
      parameters: {
        type: "object",
        properties: {
          metodo: { type: "string", enum: ["GET", "POST", "PUT", "PATCH", "DELETE"], description: "método HTTP (padrão GET)" },
          url: { type: "string", description: "URL completa https://…" },
          cabecalhos: { type: "object", description: "headers extras como objeto {nome: valor}" },
          corpo: { type: "string", description: "corpo da requisição (ex.: JSON em texto)" },
        },
        required: ["url"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "baixar_para_ambiente",
      description:
        "Baixa um arquivo de texto da internet (código, JSON, CSV, documentação) direto para um arquivo do ambiente interno da conversa, para você ler/executar/usar depois com as ferramentas do ambiente.",
      parameters: {
        type: "object",
        properties: {
          url: { type: "string", description: "URL completa do arquivo" },
          caminho: { type: "string", description: "caminho no ambiente (ex.: dados/lista.json)" },
        },
        required: ["url", "caminho"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "criar_artefato",
      description:
        "Cria um ARTEFATO que abre dentro do próprio app (igual aos artefatos do Claude): site, app, jogo, visualização, calculadora, documento. Use SEMPRE que o usuário pedir um site/app/jogo/página interativa ou documento longo — em vez de despejar um bloco de código gigante na conversa. O código vai COMPLETO e autocontido: html = página inteira (CSS/JS embutidos, pode usar CDN); react = componente com export default function App(), hooks globais (useState etc.), Tailwind disponível, sem imports; svg = desenho vetorial; markdown = documento. O artefato abre na tela do usuário na hora e ele pode ver prévia, código e console.",
      parameters: {
        type: "object",
        properties: {
          titulo: { type: "string", description: "título curto do artefato" },
          tipo: { type: "string", enum: ["html", "react", "svg", "markdown", "codigo"], description: "tipo do artefato (padrão: detectado do código)" },
          linguagem: { type: "string", description: "linguagem do código (html, jsx, svg, markdown…)" },
          codigo: { type: "string", description: "código COMPLETO do artefato, sem cortes nem reticências" },
        },
        required: ["titulo", "codigo"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "atualizar_artefato",
      description:
        "Atualiza um artefato existente (mesmo id) com código novo completo — para corrigir erro do console, mudar visual ou adicionar função sem criar outro artefato. Reabre a prévia atualizada para o usuário.",
      parameters: {
        type: "object",
        properties: {
          id: { type: "number", description: "id do artefato (veio da criação ou de listar_artefatos)" },
          titulo: { type: "string", description: "novo título (opcional)" },
          tipo: { type: "string", enum: ["html", "react", "svg", "markdown", "codigo"], description: "tipo (opcional, mantém o atual)" },
          codigo: { type: "string", description: "código COMPLETO atualizado" },
        },
        required: ["id", "codigo"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "listar_artefatos",
      description:
        "Lista os artefatos já criados (id, título, tipo) para você atualizar o certo em vez de criar duplicado.",
      parameters: { type: "object", properties: {}, required: [] },
    },
  },
  {
    type: "function",
    function: {
      name: "ler_console_artefato",
      description:
        "Lê o console (logs e erros de JavaScript) do último artefato aberto no app — para diagnosticar por que um site/app quebrou e corrigir com atualizar_artefato.",
      parameters: { type: "object", properties: {}, required: [] },
    },
  },
  {
    type: "function",
    function: {
      name: "listar_arquivos_ambiente",
      description:
        "Lista os arquivos do ambiente interno desta conversa (seu espaço de trabalho dentro do app: criar, editar, executar, testar e construir sem repositório).",
      parameters: { type: "object", properties: {}, required: [] },
    },
  },
  {
    type: "function",
    function: {
      name: "ler_arquivo_ambiente",
      description: "Lê um arquivo do ambiente interno (em partes, com inicio, se for grande).",
      parameters: {
        type: "object",
        properties: {
          caminho: { type: "string", description: "caminho do arquivo (ex.: src/app.js)" },
          inicio: { type: "number", description: "a partir de qual caractere ler" },
        },
        required: ["caminho"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "escrever_arquivo_ambiente",
      description:
        "Cria ou sobrescreve um arquivo no ambiente interno com o conteúdo completo. Use para montar projeto de verdade (index.html, style.css, app.js, testes…) antes de executar/testar/construir — em vez de só mostrar código na conversa.",
      parameters: {
        type: "object",
        properties: {
          caminho: { type: "string", description: "caminho do arquivo (ex.: index.html, src/app.js)" },
          conteudo: { type: "string", description: "conteúdo COMPLETO do arquivo" },
        },
        required: ["caminho", "conteudo"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "editar_arquivo_ambiente",
      description:
        "Edita um arquivo do ambiente trocando um trecho exato por outro (prefira para mudança pequena, sem reescrever o arquivo inteiro).",
      parameters: {
        type: "object",
        properties: {
          caminho: { type: "string", description: "caminho do arquivo" },
          trecho_antigo: { type: "string", description: "trecho exato atual (único no arquivo)" },
          trecho_novo: { type: "string", description: "trecho que entra no lugar" },
        },
        required: ["caminho", "trecho_antigo", "trecho_novo"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "apagar_arquivo_ambiente",
      description: "Apaga um arquivo do ambiente interno. Só com pedido do usuário ou limpeza óbvia do que você mesmo criou.",
      parameters: {
        type: "object",
        properties: {
          caminho: { type: "string", description: "caminho do arquivo" },
        },
        required: ["caminho"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "executar_codigo",
      description:
        "Executa JavaScript DE VERDADE numa caixa isolada dentro do app (sem as chaves do usuário), para testar, calcular, transformar e validar em vez de chutar o resultado. Globais: args, entrada, arquivos, fs/path/process/console/require (fs, path, os, util, crypto, events, assert, url). Arquivos do ambiente em /ambiente/ (fs.readFileSync('/ambiente/app.js','utf8')); no Kaname Code com repo escolhido, os arquivos do repo também estão em /projeto/. Pode usar await e return. fs.writeFileSync('/ambiente/saida.txt', texto) gera arquivo e ele é salvo no ambiente. Sem rede dentro da caixa: internet é pelas ferramentas buscar_na_internet/ler_pagina/http_requisicao. Limite ~25s.",
      parameters: {
        type: "object",
        properties: {
          codigo: { type: "string", description: "código JavaScript (corpo de função async: await e return funcionam)" },
          entrada: { type: "string", description: "dado de entrada, disponível como global `entrada`" },
          descricao: { type: "string", description: "o que esse código faz, em uma frase (aparece no terminal)" },
        },
        required: ["codigo"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "executar_arquivo",
      description:
        "Executa um arquivo JavaScript (.js/.mjs) do ambiente interno na caixa isolada, como `node arquivo.js argumentos` — para rodar o programa/script que você criou e ver a saída real. Arquivo Python/shell não roda no navegador: a ferramenta explica e você entrega o comando exato, sem fingir que rodou.",
      parameters: {
        type: "object",
        properties: {
          caminho: { type: "string", description: "caminho do arquivo no ambiente (ex.: app.js)" },
          argumentos: { type: "array", items: { type: "string" }, description: "argumentos (process.argv[2…])" },
          entrada: { type: "string", description: "texto de entrada, disponível como global `entrada`" },
        },
        required: ["caminho"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "rodar_testes",
      description:
        "Roda os testes do ambiente interno (arquivos *.test.js, *.spec.js ou dentro de testes/) na caixa isolada e devolve passou/falhou de cada um com a saída. Escreve os testes com escrever_arquivo_ambiente antes, usando console.assert ou throw para falhar.",
      parameters: { type: "object", properties: {}, required: [] },
    },
  },
  {
    type: "function",
    function: {
      name: "construir_build",
      description:
        "Constrói o build do ambiente interno: valida sintaxe de todos os arquivos (JS/JSON) e, havendo index.html, embute o CSS/JS locais gerando o site final em um HTML único — que abre como artefato para o usuário testar na hora. Use depois de montar/editar um site no ambiente, antes de dizer que está pronto.",
      parameters: { type: "object", properties: {}, required: [] },
    },
  },
  {
    type: "function",
    function: {
      name: "construir_apk",
      description:
        "Prepara o APK de verdade: detecta o projeto do ambiente (Android nativo, Capacitor, Expo/React Native, Flutter ou web), gera o workflow do GitHub Actions (Java 17 + Android SDK + Gradle) e, com destino=github, commita projeto + workflow no repo do chat para o Actions compilar o .apk (artefato app-debug-apk). O navegador não compila APK — quem compila é o Actions. Use quando o usuário pedir APK/app Android.",
      parameters: {
        type: "object",
        properties: {
          destino: {
            type: "string",
            enum: ["ambiente", "github"],
            description:
              "github = commita no repo do chat (Actions compila); ambiente = só gera os arquivos no ambiente interno",
          },
          nome_app: { type: "string", description: "nome do app (para projeto web/Capacitor novo)" },
        },
        required: [],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "estado_magically",
      description:
        "Mostra o estado do ambiente de treino do Kaname Magically Mini 1 (modelo local do usuário): quantos exemplos por tipo, artigos lidos, sessões e exemplos recentes. Usa antes de treinar, para não repetir exemplo. Você treina outro modelo: nunca responda como se fosse ele.",
      parameters: { type: "object", properties: {}, required: [] },
    },
  },
  {
    type: "function",
    function: {
      name: "treinar_magically",
      description:
        "Guarda um exemplo de treino no ambiente do Kaname Magically Mini 1 (código, diálogo, coragem ou correção). O exemplo entra na memória de exemplos dele e no dataset JSONL. Escreve exemplos completos e de qualidade, sem repetir os que já existem (estado_magically mostra o acervo).",
      parameters: {
        type: "object",
        properties: {
          tipo: {
            type: "string",
            enum: ["codigo", "dialogo", "coragem", "correcao"],
            description: "tipo do exemplo",
          },
          pergunta: { type: "string", description: "pergunta/pedido do exemplo, completo" },
          resposta: { type: "string", description: "resposta ideal completa (código inteiro, se for código)" },
        },
        required: ["tipo", "pergunta", "resposta"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "ler_para_magically",
      description:
        "Manda o Kaname Magically Mini 1 ler artigos de verdade da web sobre um tema e guardar as leituras no ambiente de treino dele. Sem tema, ele segue a fila de temas dele.",
      parameters: {
        type: "object",
        properties: {
          tema: { type: "string", description: "tema para ele estudar (opcional)" },
        },
        required: [],
      },
    },
  },
];

export const AGENT_TOOL_NAMES = new Set(AGENT_TOOLS.map((t) => t.function.name));

function formatSandbox(title: string, result: SandboxResult): string {
  const parts: string[] = [title];
  if (result.logs.length > 0) {
    parts.push(`Saída (console):\n${capText(result.logs.join("\n"), 8_000)}`);
  }
  if (result.resultText) parts.push(`Retorno:\n${capText(result.resultText, 8_000)}`);
  if (result.writtenFiles.length > 0) {
    parts.push(
      `Arquivos gerados e salvos no ambiente: ${result.writtenFiles.map((f) => f.path.replace(/^\/(ambiente|projeto)\//, "")).join(", ")}`,
    );
  }
  if (result.error) {
    parts.push(
      `Erro: ${capText(result.error, 3_000)}\nCorrige o código e roda de novo — não finja que funcionou.`,
    );
  } else if (result.logs.length === 0 && !result.resultText && result.writtenFiles.length === 0) {
    parts.push("Rodou sem imprimir nada e sem retorno.");
  }
  return capText(parts.join("\n\n"), 20_000);
}

/** Executor das ferramentas principais (uma instância por mensagem). */
export function createAgentToolRunner(
  deps: AgentToolsDeps,
): (call: ToolCall) => Promise<string> {
  let filesCache: WorkspaceFile[] | null = null;
  let projectFiles: Record<string, string> | null = null;

  const loadFiles = async (force = false): Promise<WorkspaceFile[]> => {
    if (filesCache && !force) return filesCache;
    const sessionId = await deps.ensureSession();
    const { files } = await api.listWorkspaceFiles({ sessionId });
    filesCache = files;
    return files;
  };

  const saveFile = async (path: string, content: string): Promise<WorkspaceFile> => {
    const sessionId = await deps.ensureSession();
    const { file } = await api.saveWorkspaceFile({ sessionId, path, content });
    if (filesCache) {
      const at = filesCache.findIndex((f) => f.path === file.path);
      filesCache =
        at >= 0
          ? filesCache.map((f, i) => (i === at ? file : f))
          : [...filesCache, file].sort((a, b) => a.path.localeCompare(b.path));
    }
    deps.onDataChanged();
    return file;
  };

  /** Sistema de arquivos virtual da caixa: /ambiente/ + /projeto/ (repo). */
  const buildVirtualFs = async (): Promise<Record<string, string>> => {
    const files: Record<string, string> = {};
    for (const file of await loadFiles()) {
      files[`/ambiente/${file.path}`] = file.content;
    }
    if (deps.repo) {
      if (!projectFiles) {
        projectFiles = {};
        try {
          const snapshot = await loadProjectSnapshot(
            deps.repo.repo,
            deps.repo.branch,
            deps.repo.token,
          );
          for (const file of snapshot.files) {
            projectFiles[`/projeto/${file.path}`] = file.content;
          }
        } catch {
          /* sem repo na caixa: o código recebe ENOENT e o modelo explica */
        }
      }
      Object.assign(files, projectFiles);
    }
    return files;
  };

  /** Arquivos escritos na caixa voltam para o ambiente de verdade. */
  const persistWritten = async (result: SandboxResult): Promise<void> => {
    for (const written of result.writtenFiles) {
      const path = normalizeWorkspacePath(
        written.path.replace(/^\/(ambiente|projeto)\//, ""),
      );
      if (path) await saveFile(path, written.content).catch(() => undefined);
    }
  };

  const guardWebTool = (callName: string, url?: string): string | null => {
    if (deps.artifactRequired && deps.allowWeb === false) {
      return `Bloqueado pelo Kaname Code: o usuário pediu um artefato e ${callName} não é necessária para isso. Chama criar_artefato AGORA com o código completo, sem pesquisar na internet.`;
    }
    if (url) {
      const repo = githubRepoFromUrl(url);
      if (repo) {
        const allowed = new Set(
          (deps.allowedGithubRepos ?? []).map((r) => r.toLowerCase()),
        );
        if (deps.repo) allowed.add(deps.repo.repo.toLowerCase());
        if (!allowed.has(repo)) {
          deps.note(
            `⎿ ${callName} bloqueada: repositório não selecionado nem citado pelo usuário`,
            "warn",
          );
          return `Bloqueado pelo Kaname Code: nenhum repositório foi selecionado neste chat nem citado pelo usuário, então não chama API do GitHub para um repo inventado (${repo}). ${deps.artifactRequired ? "O pedido é um artefato: chama criar_artefato com o código completo." : "Se precisar de um repo, pede para o usuário escolher em + → escolher repo ou citar dono/repo."}`;
        }
      }
    }
    return null;
  };

  return async (call: ToolCall): Promise<string> => {
    const args = parseArgs(call);
    if (!args) return "Argumentos inválidos: não é JSON válido. Chama a ferramenta de novo com argumentos corretos.";
    const str = (key: string) => (typeof args[key] === "string" ? (args[key] as string) : "");
    const num = (key: string, fallback: number) =>
      typeof args[key] === "number" && Number.isFinite(args[key])
        ? (args[key] as number)
        : fallback;

    try {
      switch (call.name) {
        case "buscar_na_internet": {
          const blocked = guardWebTool(call.name);
          if (blocked) return blocked;
          const consulta = str("consulta").trim();
          if (!consulta) return "Passe a consulta em `consulta`.";
          deps.note(`⏺ buscar_na_internet("${consulta.slice(0, 90)}")`, "tool");
          const { results, providers, error } = await api.webSearch({
            query: consulta,
            maxResults: Math.min(20, Math.max(1, Math.round(num("quantidade", 8)))),
          });
          if (results.length === 0) {
            deps.note(`⎿ busca sem resultados agora`, "warn");
            return `A busca por "${consulta}" não trouxe resultados (${error ?? "provedores sem resposta"}). Tenta outra formulação, ou usa ler_pagina num endereço conhecido. Não invente resultado de busca.`;
          }
          deps.note(
            `⎿ ${results.length} resultado(s) via ${providers.join(", ")}`,
            "tool",
          );
          return capText(
            `Resultados da internet para "${consulta}" (via ${providers.join(", ")}):\n\n` +
              results
                .map(
                  (r, i) =>
                    `${i + 1}. **${r.title}**\n   ${r.url}\n   ${r.snippet || "(sem resumo)"}`,
                )
                .join("\n\n") +
              `\n\nLê as fontes mais relevantes com ler_pagina antes de afirmar, e cita as fontes com link na resposta ao usuário.`,
          );
        }

        case "ler_pagina": {
          const url = str("url").trim();
          const blocked = guardWebTool(call.name, url);
          if (blocked) return blocked;
          if (!/^https?:\/\//i.test(url)) return "Passe uma URL completa http(s):// em `url`.";
          const inicio = Math.max(0, Math.round(num("inicio", 0)));
          const maximo = Math.min(60_000, Math.max(1_000, Math.round(num("maximo", 14_000))));
          deps.note(`⏺ ler_pagina(${url.slice(0, 100)})`, "tool");
          const res = await api.webFetch({
            url,
            method: "GET",
            headers: {},
            body: "",
            maxChars: inicio + maximo,
            extract: true,
          });
          if (!res.text) {
            deps.note(`⎿ não consegui ler: ${res.error ?? `HTTP ${res.status}`}`, "warn");
            return `Não consegui ler ${url}: ${res.error ?? `HTTP ${res.status}`}. Tenta outra fonte (buscar_na_internet acha alternativas) — não invente o conteúdo da página.`;
          }
          const slice = res.text.slice(inicio, inicio + maximo);
          const total = res.text.length;
          deps.note(
            `⎿ HTTP ${res.status} · ${total.toLocaleString("pt-BR")} caracteres${res.finalUrl !== url ? ` · destino final: ${res.finalUrl}` : ""}`,
            res.ok ? "tool" : "warn",
          );
          return capText(
            `Conteúdo de ${res.finalUrl} (HTTP ${res.status}${res.ok ? "" : ` — ${res.error ?? ""}`}, caracteres ${inicio}–${inicio + slice.length} de ${total.toLocaleString("pt-BR")}${res.truncated ? "+" : ""}):\n\n${slice}` +
              (inicio + slice.length < total || res.truncated
                ? `\n\n[continua: chama ler_pagina com inicio=${inicio + slice.length} para ler o resto]`
                : ""),
            maximo + 1_000,
          );
        }

        case "http_requisicao": {
          const url = str("url").trim();
          const blocked = guardWebTool(call.name, url);
          if (blocked) return blocked;
          if (!/^https?:\/\//i.test(url)) return "Passe uma URL completa http(s):// em `url`.";
          const metodo = (str("metodo") || "GET").toUpperCase() as
            | "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
          const headers: Record<string, string> = {};
          if (args.cabecalhos && typeof args.cabecalhos === "object") {
            for (const [key, value] of Object.entries(
              args.cabecalhos as Record<string, unknown>,
            )) {
              headers[key] = String(value);
            }
          }
          deps.note(`⏺ http_requisicao(${metodo} ${url.slice(0, 100)})`, "tool");
          const res = await api.webFetch({
            url,
            method: metodo,
            headers,
            body: str("corpo"),
            maxChars: 60_000,
            extract: false,
          });
          deps.note(
            res.status
              ? `⎿ HTTP ${res.status} · ${res.text.length.toLocaleString("pt-BR")} caracteres`
              : `⎿ requisição falhou: ${res.error ?? "erro de rede"}`,
            res.ok ? "tool" : "warn",
          );
          if (!res.status) {
            return `A requisição para ${url} falhou (${res.error ?? "erro de rede"}). Não invente a resposta — confere o endereço ou tenta outra fonte.`;
          }
          return capText(
            `HTTP ${res.status} ${res.statusText} de ${metodo} ${res.finalUrl} (${res.contentType || "sem tipo"}):\n\n${res.text}`,
          );
        }

        case "baixar_para_ambiente": {
          const url = str("url").trim();
          const blocked = guardWebTool(call.name, url);
          if (blocked) return blocked;
          const caminho = normalizeWorkspacePath(str("caminho"));
          if (!/^https?:\/\//i.test(url)) return "Passe uma URL completa http(s):// em `url`.";
          if (!caminho) return "Caminho inválido no ambiente (usa letras, números, ponto, hífen e /).";
          deps.note(`⏺ baixar_para_ambiente(${url.slice(0, 80)} → ${caminho})`, "tool");
          const res = await api.webFetch({
            url,
            method: "GET",
            headers: {},
            body: "",
            maxChars: 900_000,
            extract: false,
          });
          if (!res.ok || !res.text) {
            deps.note(`⎿ download falhou: ${res.error ?? `HTTP ${res.status}`}`, "warn");
            return `Não consegui baixar ${url}: ${res.error ?? `HTTP ${res.status}`}. Nada foi salvo no ambiente.`;
          }
          await saveFile(caminho, res.text);
          deps.note(`⎿ salvo em ${caminho} (${res.text.length.toLocaleString("pt-BR")} caracteres)`, "success");
          return `Baixado de ${res.finalUrl} e salvo no ambiente como ${caminho} (${res.text.length.toLocaleString("pt-BR")} caracteres${res.truncated ? ", cortado no teto de download" : ""}). Lê com ler_arquivo_ambiente ou executa com executar_arquivo.`;
        }

        case "criar_artefato":
        case "atualizar_artefato": {
          const codigo = str("codigo");
          // Sem código não há artefato: o modelo recebe o motivo e corrige.
          const erroCodigo = /\S/.test(codigo)
            ? null
            : "Erro: o campo `codigo` veio vazio — passe o código completo do artefato para criar/atualizar.";
          if (erroCodigo) return erroCodigo;
          const updating = call.name === "atualizar_artefato";
          const id = updating ? Math.round(num("id", 0)) : null;
          if (updating && !id) return "Passe o id do artefato em `id` (listar_artefatos mostra os ids).";
          let kind = (str("tipo") || "") as ArtifactKind | "";
          let linguagem = str("linguagem").trim();
          let titulo = str("titulo").trim();
          if (updating) {
            const { artifacts } = await api.listArtifacts({ sessionId: null });
            const current = artifacts.find((a) => a.id === id);
            if (!current) return `Artefato ${id} não existe. Usa listar_artefatos para ver os ids, ou criar_artefato para um novo.`;
            kind = kind || current.kind;
            linguagem = linguagem || current.language;
            titulo = titulo || current.title;
          }
          if (!titulo) titulo = "Artefato";
          if (!linguagem) linguagem = kind === "react" ? "jsx" : kind || "html";
          if (!kind) kind = detectArtifactKind(linguagem, codigo);
          const sessionId = await deps.ensureSession();
          const { artifact } = await api.saveArtifact({
            id,
            sessionId,
            title: titulo.slice(0, 160),
            kind,
            language: linguagem,
            code: codigo,
          });
          deps.onDataChanged();
          deps.announceArtifact(artifact, updating);
          return `Artefato ${updating ? "atualizado" : "criado"}: "${artifact.title}" (${ARTIFACT_KIND_LABEL[artifact.kind]}, id ${artifact.id}, ${codigo.length.toLocaleString("pt-BR")} caracteres de código). Ele já abriu dentro do app para o usuário testar. Para corrigir/mudar, usa atualizar_artefato com id=${artifact.id} e o código completo novo; se algo quebrar, ler_console_artefato mostra o erro. Na resposta ao usuário, resume em 2-4 linhas o que o artefato faz e como usar — sem repetir o código inteiro na conversa.`;
        }

        case "listar_artefatos": {
          const { artifacts } = await api.listArtifacts({ sessionId: null });
          if (artifacts.length === 0) return "Nenhum artefato criado ainda.";
          return (
            `Artefatos existentes (${artifacts.length}):\n` +
            artifacts
              .map(
                (a) =>
                  `- id ${a.id} · "${a.title}" (${ARTIFACT_KIND_LABEL[a.kind]}, ${a.code.length.toLocaleString("pt-BR")} caracteres, atualizado em ${new Date(a.updatedAt).toLocaleString("pt-BR")})`,
              )
              .join("\n")
          );
        }

        case "ler_console_artefato": {
          const consoleText = deps.getArtifactConsole();
          return consoleText
            ? `Console do último artefato aberto:\n\n${capText(consoleText, 8_000)}`
            : "O console do artefato está vazio (nenhum log/erro capturado — o artefato pode não ter sido aberto ainda, ou rodou sem imprimir nada).";
        }

        case "listar_arquivos_ambiente": {
          const files = await loadFiles(true);
          return `Arquivos do ambiente interno desta conversa (${files.length}):\n${workspaceTree(files)}`;
        }

        case "ler_arquivo_ambiente": {
          const caminho = normalizeWorkspacePath(str("caminho"));
          if (!caminho) return "Caminho inválido.";
          const files = await loadFiles();
          const file = files.find((f) => f.path === caminho);
          if (!file) {
            return `Arquivo "${caminho}" não existe no ambiente. Arquivos atuais:\n${workspaceTree(files)}`;
          }
          const inicio = Math.max(0, Math.round(num("inicio", 0)));
          const slice = file.content.slice(inicio, inicio + 14_000);
          return capText(
            `${caminho} (${file.content.length.toLocaleString("pt-BR")} caracteres, lendo ${inicio}–${inicio + slice.length}):\n\n${slice}` +
              (inicio + slice.length < file.content.length
                ? `\n\n[continua: ler_arquivo_ambiente com inicio=${inicio + slice.length}]`
                : ""),
            15_000,
          );
        }

        case "escrever_arquivo_ambiente": {
          const caminho = normalizeWorkspacePath(str("caminho"));
          if (!caminho) return "Caminho inválido no ambiente (usa letras, números, ponto, hífen e /).";
          const conteudo = str("conteudo");
          const existed = (await loadFiles()).some((f) => f.path === caminho);
          await saveFile(caminho, conteudo);
          deps.note(
            `⏺ escrever_arquivo_ambiente(${caminho})\n⎿ ${existed ? "sobrescrito" : "criado"} · ${conteudo.split("\n").length} linhas`,
            "tool",
          );
          return `Arquivo ${caminho} ${existed ? "atualizado" : "criado"} no ambiente (${conteudo.length.toLocaleString("pt-BR")} caracteres). ${isRunnableJs(caminho) ? "Executa com executar_arquivo." : caminho.endsWith(".html") ? "Constrói com construir_build para abrir como artefato." : ""}`;
        }

        case "editar_arquivo_ambiente": {
          const caminho = normalizeWorkspacePath(str("caminho"));
          if (!caminho) return "Caminho inválido.";
          const files = await loadFiles();
          const file = files.find((f) => f.path === caminho);
          if (!file) return `Arquivo "${caminho}" não existe no ambiente. Arquivos atuais:\n${workspaceTree(files)}`;
          const antigo = str("trecho_antigo");
          const novo = str("trecho_novo");
          if (!antigo) return "Passe o trecho exato atual em `trecho_antigo`.";
          const occurrences = file.content.split(antigo).length - 1;
          if (occurrences === 0) {
            return `Trecho não encontrado em ${caminho} — lê o arquivo com ler_arquivo_ambiente e copia o trecho exato (espaços inclusos).`;
          }
          if (occurrences > 1) {
            return `O trecho aparece ${occurrences} vezes em ${caminho} — inclui mais contexto ao redor para ele ficar único.`;
          }
          await saveFile(caminho, file.content.replace(antigo, novo));
          deps.note(`⏺ editar_arquivo_ambiente(${caminho})`, "tool");
          return `Arquivo ${caminho} editado (1 trecho trocado).`;
        }

        case "apagar_arquivo_ambiente": {
          const caminho = normalizeWorkspacePath(str("caminho"));
          if (!caminho) return "Caminho inválido.";
          const sessionId = await deps.ensureSession();
          await api.deleteWorkspaceFile({ sessionId, path: caminho });
          filesCache = filesCache?.filter((f) => f.path !== caminho) ?? null;
          deps.onDataChanged();
          deps.note(`⏺ apagar_arquivo_ambiente(${caminho})`, "tool");
          return `Arquivo ${caminho} apagado do ambiente.`;
        }

        case "executar_codigo": {
          const codigo = str("codigo");
          if (!codigo.trim()) return "Passe o código JavaScript em `codigo`.";
          const descricao = str("descricao").trim();
          deps.note(
            `⏺ executar_codigo(${descricao ? descricao.slice(0, 90) : "JavaScript no ambiente"})`,
            "tool",
          );
          const result = await runInSandbox({
            mode: "codigo",
            code: codigo,
            entrada: str("entrada"),
            files: await buildVirtualFs(),
            cwd: "/ambiente",
          });
          await persistWritten(result);
          deps.note(
            result.ok
              ? `⎿ código rodou${result.writtenFiles.length > 0 ? ` · gerou ${result.writtenFiles.length} arquivo(s) no ambiente` : ""}`
              : `⎿ código falhou: ${(result.error ?? "erro").split("\n")[0]?.slice(0, 140)}`,
            result.ok ? "success" : "warn",
          );
          return formatSandbox("Código executado na caixa isolada do ambiente interno.", result);
        }

        case "executar_arquivo": {
          const caminho = normalizeWorkspacePath(str("caminho"));
          if (!caminho) return "Caminho inválido.";
          const files = await loadFiles();
          const file = files.find((f) => f.path === caminho);
          if (!file) return `Arquivo "${caminho}" não existe no ambiente. Arquivos atuais:\n${workspaceTree(files)}`;
          if (!isRunnableJs(caminho)) {
            const ext = caminho.split(".").pop()?.toLowerCase() ?? "";
            const hint =
              ext === "py"
                ? `Python não roda no navegador. Baixa o ambiente em .zip (painel Ambiente) e roda no computador/Termux: python3 ${caminho}. Se a lógica for só dados/cálculo, reimplementa em JavaScript aqui e executa de verdade.`
                : ext === "html"
                  ? "HTML não se executa assim: usa construir_build, que gera o site e abre como artefato."
                  : `Arquivos.${ext} não executam dentro do app (só JavaScript.js/.mjs roda na caixa isolada). Entrega o comando exato para o computador sem fingir que rodou.`;
            deps.note(`⏺ executar_arquivo(${caminho})\n⎿ não roda aqui:.${ext}`, "warn");
            return `O arquivo ${caminho} NÃO executou: ${hint}`;
          }
          const argumentos = Array.isArray(args.argumentos)
            ? args.argumentos.map(String)
            : [];
          deps.note(
            `⏺ executar_arquivo(${caminho}${argumentos.length > 0 ? ` ${argumentos.join(" ")}` : ""})`,
            "tool",
          );
          const result = await runInSandbox({
            mode: "script",
            scriptPath: `/ambiente/${caminho}`,
            args: argumentos,
            entrada: str("entrada"),
            files: await buildVirtualFs(),
            cwd: "/ambiente",
          });
          await persistWritten(result);
          deps.note(
            result.ok
              ? `⎿ ${caminho} rodou (exit ${result.exitCode})`
              : `⎿ ${caminho} falhou: ${(result.error ?? "erro").split("\n")[0]?.slice(0, 140)}`,
            result.ok ? "success" : "warn",
          );
          return formatSandbox(`Arquivo ${caminho} executado no ambiente interno.`, result);
        }

        case "rodar_testes": {
          const files = await loadFiles(true);
          const tests = files.filter((f) => isTestFile(f.path) && isRunnableJs(f.path));
          if (tests.length === 0) {
            return "Nenhum teste no ambiente ainda. Cria arquivos como testes/app.test.js (console.assert ou throw para falhar) com escrever_arquivo_ambiente e chama rodar_testes de novo.";
          }
          deps.note(`⏺ rodar_testes(${tests.length} arquivo(s))`, "tool");
          const virtualFs = await buildVirtualFs();
          const lines: string[] = [];
          let passed = 0;
          for (const test of tests.slice(0, 20)) {
            const result = await runInSandbox({
              mode: "script",
              scriptPath: `/ambiente/${test.path}`,
              files: virtualFs,
              cwd: "/ambiente",
              timeoutMs: 15_000,
            });
            await persistWritten(result);
            const failed =
              !result.ok ||
              result.logs.some((l) => /assertion failed|\[error\]/i.test(l));
            if (!failed) passed += 1;
            lines.push(
              `${failed ? "Erro" : "OK"} ${test.path}${result.logs.length > 0 ? `\n${result.logs.join("\n")}` : ""}${result.error ? `\nErro: ${result.error.split("\n").slice(0, 4).join("\n")}` : ""}`,
            );
          }
          deps.note(
            `⎿ testes: ${passed}/${Math.min(tests.length, 20)} passaram`,
            passed === Math.min(tests.length, 20) ? "success" : "warn",
          );
          return capText(
            `Testes do ambiente: ${passed} de ${Math.min(tests.length, 20)} passaram.\n\n${lines.join("\n\n")}` +
              (passed < Math.min(tests.length, 20)
                ? "\n\nCorrige o código (ou o teste, se ele estiver errado) e roda de novo."
                : ""),
          );
        }

        case "construir_build": {
          const files = await loadFiles(true);
          deps.note(`⏺ construir_build(${files.length} arquivo(s) do ambiente)`, "tool");
          const report = buildWorkspace(files);
          let artifactNote = "";
          if (report.html && report.ok) {
            const sessionId = await deps.ensureSession();
            const { artifact } = await api.saveArtifact({
              id: null,
              sessionId,
              title: report.title.slice(0, 160),
              kind: "html",
              language: "html",
              code: report.html,
            });
            deps.onDataChanged();
            deps.announceArtifact(artifact, false);
            artifactNote = `\nO site construído abriu como artefato "${artifact.title}" (id ${artifact.id}) para o usuário testar dentro do app.`;
          }
          deps.note(
            report.ok
              ? `⎿ build concluído${report.html ? " · site aberto como artefato" : ""}`
              : `⎿ build com ${report.errors.length} erro(s)`,
            report.ok ? "success" : "warn",
          );
          return capText(
            [
             ...report.lines,
             ...report.errors.map((e) => `Erro: ${e}`),
             ...report.warnings.map((w) => `Aviso: ${w}`),
            ].join("\n") + artifactNote,
          );
        }

        case "buscar_no_ambiente": {
          const termo = str("termo").trim();
          if (!termo) return "Passe o termo em `termo`.";
          const files = await loadFiles(true);
          const needle = termo.toLowerCase();
          const hits: string[] = [];
          for (const file of files) {
            const lines = file.content.split("\n");
            lines.forEach((line, index) => {
              if (hits.length < 40 && line.toLowerCase().includes(needle)) {
                hits.push(`${file.path}:${index + 1}: ${line.trim().slice(0, 180)}`);
              }
            });
            if (file.path.toLowerCase().includes(needle)) {
              hits.push(`${file.path} (nome do arquivo)`);
            }
          }
          deps.note(`⏺ buscar_no_ambiente("${termo.slice(0, 60)}")\n⎿ ${hits.length} ocorrência(s) em ${files.length} arquivo(s)`, "tool");
          return hits.length > 0
            ? capText(`Ocorrências de "${termo}" no ambiente:\n\n${hits.join("\n")}\n\nLê o arquivo certo com ler_arquivo_ambiente.`)
            : `Nada de "${termo}" nos ${files.length} arquivo(s) do ambiente. Arquivos atuais:\n${workspaceTree(files)}`;
        }

        case "construir_apk": {
          const files = await loadFiles(true);
          const destino = str("destino") === "github" ? "github" : "ambiente";
          const scaffold = buildApkScaffold(files, str("nome_app").trim() || "Meu App");
          deps.note(
            `⏺ construir_apk(${scaffold.detection.label})\n⎿ gerando workflow do GitHub Actions…`,
            "tool",
          );
          for (const file of scaffold.files) {
            const path = normalizeWorkspacePath(file.path);
            if (path) await saveFile(path, file.content);
          }
          let githubNote = "";
          if (destino === "github") {
            if (!deps.commitToGithub) {
              githubNote =
                "\nDestino github pedido, mas não há repo com login neste chat (aba Kaname Code, + → escolher repo, /login). Os arquivos ficaram no ambiente: pede para o usuário escolher o repo ou baixar o ZIP.";
            } else {
              const root = scaffold.detection.root;
              const projectFiles = (await loadFiles(true))
                .filter((f) => !root || f.path.startsWith(`${root}/`))
                .map((f) => ({
                  path: root ? f.path.slice(root.length + 1) : f.path,
                  content: f.content,
                }))
                .filter((f) => f.path && !f.path.startsWith("anexos/"));
              const workflow = scaffold.files.filter((f) =>
                f.path.startsWith(".github/"),
              );
              const toCommit = [
                ...projectFiles.filter(
                  (f) => !workflow.some((w) => w.path === f.path),
                ),
                ...workflow,
              ].slice(0, 200);
              try {
                const commit = await deps.commitToGithub(
                  toCommit,
                  "build: workflow para compilar o APK no GitHub Actions",
                );
                githubNote = `\nCommitado no repositório (${toCommit.length} arquivo(s), commit ${commit.sha.slice(0, 7)}: ${commit.url}). O GitHub Actions compila o APK: aba Actions → Build APK → Run workflow (ou o push já dispara). O .apk sai como artefato app-debug-apk para baixar e instalar. Se o workflow não aparecer, o login do GitHub precisa ser refeito em /login para ganhar o escopo workflow.`;
                deps.note(`⎿ commit ${commit.sha.slice(0, 7)} · Actions vai compilar o APK`, "success");
              } catch (err) {
                githubNote = `\nNão consegui commitar no GitHub: ${err instanceof Error ? err.message : "erro desconhecido"}. Os arquivos estão no ambiente; se for permissão de workflow, pede para entrar de novo em /login (escopo workflow novo).`;
                deps.note("⎿ commit do APK falhou — arquivos ficaram no ambiente", "warn");
              }
            }
          }
          return capText(
            `${scaffold.instructions.join("\n")}\n\nArquivos gerados no ambiente: ${scaffold.files.map((f) => f.path).join(", ")}.${githubNote}\n\nNa resposta ao usuário: explica que o APK compila no GitHub Actions (não dentro do navegador), onde baixar o .apk e o próximo passo exato. Nunca diga que o APK já está pronto se o Actions ainda não rodou.`,
          );
        }

        case "construir_ipa": {
          const files = await loadFiles(true);
          const destino = str("destino") === "github" ? "github" : "ambiente";
          const scaffold = buildIpaScaffold(
            files,
            str("nome_app").trim() || "KanameCode",
            str("bundle_id").trim(),
          );
          deps.note(
            `⏺ construir_ipa(@xclaude · ${scaffold.appName})\n⎿ montando projeto iOS + workflow macOS do GitHub Actions…`,
            "tool",
          );
          for (const file of scaffold.files) {
            const path = normalizeWorkspacePath(file.path);
            if (path) await saveFile(path, file.content);
          }
          let githubNote = "";
          if (destino === "github") {
            if (!deps.commitToGithub) {
              githubNote =
                "\nDestino github pedido, mas não há repo com login neste chat (aba Kaname Code, + → escolher repo, /login). Os arquivos ficaram no ambiente: pede para o usuário escolher o repo ou baixar o ZIP.";
            } else {
              const root = scaffold.projectRoot;
              const inProject = (path: string) =>
                path.startsWith(".github/") ||
                (!root
                  ? !path.startsWith("anexos/")
                  : path.startsWith(`${root}/`));
              const projectFiles = (await loadFiles(true))
                .filter((f) => inProject(f.path))
                .map((f) => ({ path: f.path, content: f.content }));
              const generated = scaffold.files.filter((f) => inProject(f.path));
              const toCommit = [
                ...projectFiles.filter(
                  (f) => !generated.some((g) => g.path === f.path),
                ),
                ...generated,
              ].slice(0, 200);
              try {
                const commit = await deps.commitToGithub(
                  toCommit,
                  "build: workflow IPA com xclaude no GitHub Actions (macOS)",
                );
                githubNote = `\nCommitado no repositório (${toCommit.length} arquivo(s), commit ${commit.sha.slice(0, 7)}: ${commit.url}). O GitHub Actions roda num Mac, instala o xclaude e compila: aba Actions → Build IPA (xclaude) → Run workflow (ou o push já dispara). Sai o artefato app-ios-simulador e, com os segredos de assinatura no repo, o app-ipa com o .ipa assinado. Se o workflow não aparecer, o login do GitHub precisa ser refeito em /login para ganhar o escopo workflow.`;
                deps.note(`⎿ commit ${commit.sha.slice(0, 7)} · Actions (macOS) vai compilar com o xclaude`, "success");
              } catch (err) {
                githubNote = `\nNão consegui commitar no GitHub: ${err instanceof Error ? err.message : "erro desconhecido"}. Os arquivos estão no ambiente; se for permissão de workflow, pede para entrar de novo em /login (escopo workflow novo).`;
                deps.note("⎿ commit do IPA falhou — arquivos ficaram no ambiente", "warn");
              }
            }
          }
          return capText(
            `${scaffold.instructions.join("\n")}\n\nArquivos gerados no ambiente: ${scaffold.files.map((f) => f.path).join(", ")}.${githubNote}\n\nNa resposta ao usuário: explica que o xclaude só roda em Mac, então quem compila é o runner macOS do GitHub Actions chamando as ferramentas MCP dele (não o navegador), onde baixar os artefatos e o próximo passo exato. Sem certificado + provisioning profile nos segredos do repo não existe IPA instalável — fala isso claramente e aponta o COMO-GERAR-O-IPA.md. Nunca diga que o IPA já está pronto se o Actions ainda não rodou.`,
          );
        }

        case "treinar_magically": {
          const tipo = str("tipo") as "codigo" | "dialogo" | "coragem" | "correcao";
          const pergunta = str("pergunta").trim();
          const resposta = str("resposta").trim();
          if (!pergunta || !resposta) return "Passe pergunta e resposta completas do exemplo.";
          const { id } = await api.magicallySaveExample({
            id: null,
            kind: ["codigo", "dialogo", "coragem", "correcao"].includes(tipo) ? tipo : "codigo",
            prompt: pergunta.slice(0, 8_000),
            response: resposta.slice(0, 16_000),
            source: "agente treinador (chat)",
            approved: true,
          });
          deps.onDataChanged();
          deps.note(`⏺ treinar_magically(${tipo})\n⎿ exemplo ${id} guardado no ambiente do Magically Mini 1`, "success");
          return `Exemplo de ${tipo} guardado no treino do Kaname Magically Mini 1 (id ${id}). Ele entra na memória de exemplos dele e no dataset JSONL. Continua treinando com exemplos variados e de qualidade, sem repetir os que já existem (estado_magically mostra o acervo).`;
        }

        case "ler_para_magically": {
          const tema = str("tema").trim();
          deps.note(`⏺ ler_para_magically(${tema || "próximo tema da fila"})`, "tool");
          const result = await api.magicallyAutoRead({ topic: tema, maxArticles: 3 });
          deps.onDataChanged();
          deps.note(
            result.added > 0
              ? `⎿ Magically leu ${result.added} artigo(s) sobre ${result.topic}`
              : `⎿ nenhuma leitura nova: ${result.message ?? "sem artigos novos"}`,
            result.added > 0 ? "success" : "warn",
          );
          return result.added > 0
            ? `O Kaname Magically Mini 1 leu e guardou ${result.added} artigo(s) sobre "${result.topic}":\n${result.titles.map((t) => `- ${t}`).join("\n")}\nAs leituras ficam no ambiente de treino dele (painel Magically).`
            : `Nenhuma leitura nova agora (${result.message ?? "sem artigos novos"}). Tenta outro tema.`;
        }

        case "estado_magically": {
          const state = await api.magicallyState({});
          const byKind = new Map<string, number>();
          for (const example of state.examples) {
            byKind.set(example.kind, (byKind.get(example.kind) ?? 0) + 1);
          }
          const lastRun = state.runs[0];
          return capText(
            `Ambiente de treino do Kaname Magically Mini 1:\n- Exemplos: ${state.examples.length} (${[...byKind.entries()].map(([k, v]) => `${k}: ${v}`).join(", ") || "nenhum"})\n- Artigos lidos: ${state.readings.length}${state.readings[0] ? ` (último: "${state.readings[0].title}")` : ""}\n- Sessões registradas: ${state.runs.length}${lastRun ? ` (última: ${lastRun.title}${lastRun.score !== null ? `, nota ${lastRun.score}/100` : ""})` : ""}\n\nExemplos recentes (para não repetir):\n${state.examples.slice(0, 12).map((e) => `- [${e.kind}] ${e.prompt.slice(0, 90)}`).join("\n") || "- nenhum"}`,
          );
        }

        default:
          return `Ferramenta desconhecida: ${call.name}`;
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : "erro desconhecido";
      deps.note(`⎿ ${call.name} falhou: ${message.slice(0, 160)}`, "error");
      return `A ferramenta ${call.name} falhou: ${message}. Explica isso ao usuário sem fingir que funcionou, e tenta outro caminho se fizer sentido.`;
    }
  };
}
