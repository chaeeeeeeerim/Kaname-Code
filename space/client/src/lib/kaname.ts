// Modelo extra Kaname  — monta o pedido de um turno dela a partir da
// mesma conversa (ChatMessage[]) que iria para um modelo de provedor:
// prompt de sistema separado, histórico como transcrição rotulada,
// imagens anexadas como imagens de verdade e as ferramentas (GitHub,
// plugins, connectors) descritas para ela chamar pelo protocolo da
// action `kanameChat`. Nada aqui usa chave de provedor.

import type { ChatMessage, ToolDef } from "./openrouter";

export interface KanameChatRequest {
  system: string;
  transcript: string;
  toolsText: string;
  images: { dataBase64: string; mimeType: "image/jpeg" | "image/png" }[];
}

// Tetos de segurança do turno: plugin muito pesado / conversa longa são
// cortados no meio (começo e fim ficam), igual à adaptação dos modelos
// do OpenRouter — o resto continua acessível pelas ferramentas
// buscar_no_plugin/ler_arquivo_plugin.
const MAX_SYSTEM_CHARS = 240_000;
const MAX_TRANSCRIPT_CHARS = 180_000;
const MAX_TOOLS_CHARS = 120_000;
const MAX_IMAGES = 8;

function capMiddle(text: string, maxChars: number, label: string): string {
  if (text.length <= maxChars) return text;
  const head = Math.floor(maxChars * 0.55);
  const tail = Math.max(0, maxChars - head - 220);
  return `${text.slice(0, head)}\n\n[…${label} cortado no meio pelo Kaname Code para caber no turno da Kaname — o conteúdo continua instalado e pode ser lido com buscar_no_plugin/ler_arquivo_plugin…]\n\n${tail > 0 ? text.slice(-tail) : ""}`;
}

function capTail(text: string, maxChars: number, label: string): string {
  if (text.length <= maxChars) return text;
  return `[…${label} antigo cortado pelo Kaname Code para caber no turno da Kaname; o context.md no prompt de sistema guarda o resumo da tarefa…]\n\n${text.slice(-maxChars)}`;
}

const DATA_URL_RE = /^data:(image\/(?:jpeg|png));base64,(.+)$/;

export function buildKanameRequest(
  messages: ChatMessage[],
  tools: ToolDef[],
  options: { hasOpenRouterKey: boolean },
): KanameChatRequest {
  const system = messages
    .filter((m) => m.role === "system")
    .map((m) => (typeof m.content === "string" ? m.content : ""))
    .filter(Boolean)
    .join("\n\n---\n\n");

  const images: KanameChatRequest["images"] = [];
  const parts: string[] = [];

  for (const m of messages) {
    if (m.role === "system") continue;
    let text: string;
    if (typeof m.content === "string") {
      text = m.content;
    } else {
      const chunks: string[] = [];
      for (const part of m.content) {
        if (part.type === "text") {
          chunks.push(part.text);
        } else {
          const match = DATA_URL_RE.exec(part.image_url.url);
          if (match && images.length < MAX_IMAGES) {
            images.push({
              mimeType: match[1] === "image/png" ? "image/png" : "image/jpeg",
              dataBase64: match[2] ?? "",
            });
            chunks.push(`[imagem anexada nº ${images.length} — você enxerga ela de verdade neste turno]`);
          } else {
            chunks.push(
              "[imagem anexada em formato que não consegui te mostrar direto — se precisar dela, pede para o usuário reanexar como JPG/PNG ou usa o @olhos se houver chave do OpenRouter]",
            );
          }
        }
      }
      text = chunks.join("\n");
    }

    if (m.role === "user") {
      parts.push(`## Usuário\n\n${text}`);
    } else if (m.role === "assistant") {
      const calls = (m.tool_calls ?? [])
        .map(
          (c) =>
            `[chamou a ferramenta \`${c.function.name}\` com os argumentos: ${c.function.arguments}]`,
        )
        .join("\n");
      parts.push(
        `## Assistente (resposta anterior no Kaname Code)\n\n${[text, calls].filter(Boolean).join("\n\n")}`,
      );
    } else {
      parts.push(`## Resultado da ferramenta \`${m.name ?? "ferramenta"}\`\n\n${text}`);
    }
  }

  let toolsText = "";
  if (tools.length > 0) {
    toolsText = JSON.stringify(
      tools.map((t) => t.function),
      null,
      1,
    );
    if (toolsText.length > MAX_TOOLS_CHARS) {
      toolsText = `${toolsText.slice(0, MAX_TOOLS_CHARS)}\n[…lista de ferramentas cortada pelo Kaname Code…]`;
    }
    if (!options.hasOpenRouterKey) {
      toolsText +=
        "\n\nNota do Kaname Code: a chave do OpenRouter NÃO está conectada neste aparelho. As ferramentas gerar_imagem, texto_para_audio e olhar_anexo dependem dela e vão falhar se chamadas — não as chame; se o usuário pedir imagem/áudio gerado, explique que precisa conectar a chave em /chaves. Você já enxerga as imagens anexadas direto, sem precisar do olhar_anexo. As outras ferramentas (GitHub, recorta-e-cola, código para vídeo, plugins, connectors) funcionam normalmente.";
    }
  }

  return {
    system: capMiddle(system, MAX_SYSTEM_CHARS, "prompt de sistema"),
    transcript: capTail(parts.join("\n\n---\n\n"), MAX_TRANSCRIPT_CHARS, "histórico"),
    toolsText,
    images,
  };
}
