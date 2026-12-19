// context.md — o diário da tarefa de cada sessão.
//
// O Kaname Code guarda aqui tudo o que está fazendo: objetivo, pedidos,
// progresso, arquivos de código gerados, anexos, modelos que já
// responderam e onde a tarefa parou. O context.md vai no prompt de
// sistema de toda mensagem; se um modelo esgotar no meio da tarefa, o
// próximo da cadeia lê o diário e continua de onde parou, sem o
// serviço parar e sem o usuário precisar explicar de novo.

import type { Msg } from "./types";

export interface ContextSnapshot {
  sessionTitle: string;
  repo: string | null;
  branch: string | null;
  chain: string[];
  attachedPaths: string[];
  /** Texto parcial de uma resposta em andamento (checkpoint). */
  partial?: string;
  /** Último evento importante (ex.: troca de modelo por esgotamento). */
  lastEvent?: string;
}

function clip(text: string, max: number): string {
  const clean = text.replace(/\s+/g, " ").trim();
  return clean.length > max ? `${clean.slice(0, max)}…` : clean;
}

function codeFilesIn(text: string): string[] {
  const files: string[] = [];
  const re = /```[^\s`:]*:([^\s`]+)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    const path = m[1];
    if (path && !files.includes(path)) files.push(path);
  }
  return files;
}

/** Monta o context.md a partir do estado real da conversa. */
export function buildContextMd(messages: Msg[], snap: ContextSnapshot): string {
  const users = messages.filter((m) => m.role === "user");
  const assistants = messages.filter((m) => m.role === "assistant");
  const notes = messages.filter((m) => m.role === "note");
  const now = new Date().toLocaleString("pt-BR");

  const objetivo = users[0] ? clip(users[0].content, 400) : "(a tarefa ainda não começou)";
  const pedidos = users.slice(-8).map((m) => `- ${clip(m.content, 220)}`);
  const progresso = assistants.slice(-6).map((m, i) => {
    const files = codeFilesIn(m.content);
    const head = clip(m.content.replace(/```[\s\S]*?```/g, " [código] "), 260);
    return `- passo ${assistants.length - Math.min(6, assistants.length) + i + 1}${m.meta?.model ? ` (${m.meta.model})` : ""}: ${head}${files.length ? ` · arquivos: ${files.join(", ")}` : ""}`;
  });
  const allFiles = [...new Set(assistants.flatMap((m) => codeFilesIn(m.content)))];
  const modelsUsed = [...new Set(assistants.map((m) => m.meta?.model).filter(Boolean))];
  const lastAssistant = assistants[assistants.length - 1];
  const lastUser = users[users.length - 1];

  const ondeParou = snap.partial?.trim()
    ? `Resposta cortada no meio (modelo esgotou ou caiu). Último trecho escrito: "…${clip(snap.partial.slice(-600), 600)}" — continue exatamente daí, sem repetir.`
    : lastUser && (!lastAssistant || messages.indexOf(lastUser) > messages.indexOf(lastAssistant))
      ? `Pedido aguardando resposta: "${clip(lastUser.content, 300)}"`
      : lastAssistant
        ? `Última entrega concluída. Resumo dela: "${clip(lastAssistant.content.replace(/```[\s\S]*?```/g, " [código] "), 400)}" Aguardando o próximo pedido ou continuação do usuário.`
        : "Nada feito ainda.";

  const lines: string[] = [
    `# context.md — ${snap.sessionTitle}`,
    "",
    `> Diário automático do Kaname Code · atualizado em ${now}`,
    "> Se um modelo esgotar no meio da tarefa, o próximo lê este arquivo e continua de onde parou.",
    "",
    "## Objetivo",
    objetivo,
    "",
    "## Pedidos do usuário (mais recentes)",
   ...(pedidos.length ? pedidos : ["- (nenhum ainda)"]),
    "",
    "## Progresso (o que já foi feito)",
   ...(progresso.length ? progresso : ["- (nada ainda)"]),
    "",
    "## Onde parou / próximo passo",
    ondeParou,
    "",
    "## Arquivos e contexto",
    `- repositório: ${snap.repo ? `${snap.repo}${snap.branch ? `@${snap.branch}` : ""}` : "nenhum conectado"}`,
    `- arquivos anexados ao contexto: ${snap.attachedPaths.length ? snap.attachedPaths.join(", ") : "nenhum"}`,
    `- arquivos de código já gerados: ${allFiles.length ? allFiles.join(", ") : "nenhum"}`,
    "",
    "## Modelos",
    `- cadeia de fallback: ${snap.chain.length ? snap.chain.join(" → ") : "(não definida)"}`,
    `- já responderam nesta sessão: ${modelsUsed.length ? modelsUsed.join(", ") : "nenhum ainda"}`,
  ];
  if (snap.lastEvent) {
    lines.push("", "## Último evento", `- ${snap.lastEvent}`);
  }
  const recentNotes = notes.slice(-5).map((n) => `- ${clip(n.content, 200)}`);
  if (recentNotes.length) {
    lines.push("", "## Avisos recentes do terminal",...recentNotes);
  }
  return lines.join("\n");
}
