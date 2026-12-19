// Renderizador Markdown do terminal: títulos, listas, tabelas, citações e
// blocos de código com destaque de sintaxe leve, diff colorido e botões
// (copiar / baixar / aplicar no GitHub). Sem HTML cru — só nós React.

import { Fragment, memo, useState, type ReactNode } from "react";
import { Check, Copy, Download, GitCommitHorizontal, LayoutGrid } from "lucide-react";
import { codeBlockArtifactKind, type ArtifactKind } from "./artifacts";

export interface CodeBlockInfo {
  lang: string;
  path: string | null;
  code: string;
}

interface MarkdownProps {
  text: string;
  onApplyCode?: (block: CodeBlockInfo) => void;
  canApply?: boolean;
  /** Abre este bloco como artefato dentro do app (site/React/SVG…). */
  onOpenArtifact?: (block: CodeBlockInfo, kind: ArtifactKind) => void;
}

// ---------- inline ----------

function renderInline(text: string, keyPrefix: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  const pattern =
    /(\*\*[^*]+\*\*|__[^_]+__|\*[^*\n]+\*|`[^`\n]+`|\[[^\]]+\]\([^)\s]+\)|~~[^~]+~~)/g;
  let last = 0;
  let match: RegExpExecArray | null;
  let i = 0;
  while ((match = pattern.exec(text)) !== null) {
    if (match.index > last) nodes.push(text.slice(last, match.index));
    const tok = match[0];
    const key = `${keyPrefix}-${i++}`;
    if (tok.startsWith("**") || tok.startsWith("__")) {
      nodes.push(
        <strong key={key} className="font-bold text-[var(--text)]">
          {renderInline(tok.slice(2, -2), key)}
        </strong>,
      );
    } else if (tok.startsWith("~~")) {
      nodes.push(<s key={key}>{tok.slice(2, -2)}</s>);
    } else if (tok.startsWith("*")) {
      nodes.push(<em key={key}>{tok.slice(1, -1)}</em>);
    } else if (tok.startsWith("`")) {
      nodes.push(
        <code
          key={key}
          className="rounded bg-[var(--surface-2)] px-1 py-px text-[0.92em] text-[var(--accent-soft)]"
        >
          {tok.slice(1, -1)}
        </code>,
      );
    } else if (tok.startsWith("[")) {
      const close = tok.indexOf("](");
      const label = tok.slice(1, close);
      const url = tok.slice(close + 2, -1);
      if (/^https?:\/\//.test(url)) {
        nodes.push(
          <a
            key={key}
            href={url}
            target="_blank"
            rel="noreferrer"
            className="text-[var(--cyan)] underline decoration-dotted underline-offset-2"
          >
            {label}
          </a>,
        );
      } else {
        nodes.push(label);
      }
    }
    last = match.index + tok.length;
  }
  if (last < text.length) nodes.push(text.slice(last));
  return nodes;
}

// ---------- destaque de sintaxe leve ----------

const KEYWORDS =
  /\b(const|let|var|function|return|if|else|for|while|do|switch|case|break|continue|new|class|extends|import|from|export|default|async|await|try|catch|finally|throw|typeof|instanceof|in|of|this|null|undefined|true|false|nil|local|end|then|repeat|until|def|print|None|True|False|lambda|with|as|pass|raise|yield|fn|mut|impl|struct|enum|match|pub|use|package|func|go|defer|chan|select|type|interface|void|int|string|bool|public|private|protected|static|final|void|namespace|using|foreach|echo|require|include)\b/g;

function highlightLine(line: string, key: string): ReactNode {
  // comentários de linha inteira ou no fim (aproximação segura)
  const commentMatch = line.match(/(^|\s)(\/\/.*$|#.*$|--.*$)/);
  let codePart = line;
  let commentPart = "";
  if (commentMatch && commentMatch.index !== undefined) {
    const cut = commentMatch.index + (commentMatch[1]?.length ?? 0);
    // evita cortar URLs e cores hex dentro de strings simples
    if (!line.slice(0, cut).includes("://")) {
      codePart = line.slice(0, cut);
      commentPart = line.slice(cut);
    }
  }
  const nodes: ReactNode[] = [];
  const tokenPattern =
    /("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|`(?:[^`\\]|\\.)*`|\b\d+(?:\.\d+)?\b)/g;
  let last = 0;
  let m: RegExpExecArray | null;
  let i = 0;
  const pushKeywords = (segment: string) => {
    let l = 0;
    let km: RegExpExecArray | null;
    KEYWORDS.lastIndex = 0;
    while ((km = KEYWORDS.exec(segment)) !== null) {
      if (km.index > l) nodes.push(segment.slice(l, km.index));
      nodes.push(
        <span key={`${key}-k${i++}`} className="text-[var(--violet)]">
          {km[0]}
        </span>,
      );
      l = km.index + km[0].length;
    }
    if (l < segment.length) nodes.push(segment.slice(l));
  };
  while ((m = tokenPattern.exec(codePart)) !== null) {
    if (m.index > last) pushKeywords(codePart.slice(last, m.index));
    const isNumber = /^\d/.test(m[0]);
    nodes.push(
      <span
        key={`${key}-s${i++}`}
        className={isNumber ? "text-[var(--amber)]" : "text-[var(--green)]"}
      >
        {m[0]}
      </span>,
    );
    last = m.index + m[0].length;
  }
  if (last < codePart.length) pushKeywords(codePart.slice(last));
  if (commentPart) {
    nodes.push(
      <span key={`${key}-c`} className="italic text-[var(--faint)]">
        {commentPart}
      </span>,
    );
  }
  return nodes.length > 0 ? nodes : line || " ";
}

// ---------- bloco de código ----------

function CodeBlock({
  info,
  onApplyCode,
  canApply,
  onOpenArtifact,
}: {
  info: CodeBlockInfo;
  onApplyCode?: (block: CodeBlockInfo) => void;
  canApply?: boolean;
  onOpenArtifact?: (block: CodeBlockInfo, kind: ArtifactKind) => void;
}) {
  const artifactKind = codeBlockArtifactKind(info.lang, info.code);
  const [copied, setCopied] = useState(false);
  const isDiff = info.lang === "diff";
  const lines = info.code.replace(/\n$/, "").split("\n");

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(info.code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      /* clipboard indisponível */
    }
  };

  const download = () => {
    const name = info.path?.split("/").pop() ?? `codigo.${info.lang || "txt"}`;
    const blob = new Blob([info.code], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = name;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="my-2.5 overflow-hidden rounded-[24px] border border-[var(--border)] bg-[var(--code-bg)] shadow-[0_2px_14px_rgba(0,0,0,0.35)]">
      <div className="flex items-center gap-1 border-b border-[var(--border)] bg-[var(--surface)] py-1.5 pl-3.5 pr-2">
        {/* pontinhos de janela estilo terminal Linux — só visual */}
        <span aria-hidden="true" className="mr-1.5 flex shrink-0 items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full bg-[#f08a4b]" />
          <span className="h-2.5 w-2.5 rounded-full bg-[#86cfa3]" />
          <span className="h-2.5 w-2.5 rounded-full bg-[#e8c47c]" />
        </span>
        <span className="min-w-0 flex-1 truncate text-[11px] text-[var(--dim)]">
          {info.path ? (
            <>
              <span className="text-[var(--accent-soft)]">{info.path}</span>
              <span className="text-[var(--faint)]"> · {info.lang}</span>
            </>
          ) : (
            info.lang || "texto"
          )}
        </span>
        <button
          type="button"
          onClick={copy}
          aria-label="Copiar código"
          className="flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] text-[var(--dim)] active:bg-[var(--surface-2)]"
        >
          {copied ? <Check size={13} className="text-[var(--green)]" /> : <Copy size={13} />}
          {copied ? "Copiado" : "Copiar"}
        </button>
        <button
          type="button"
          onClick={download}
          aria-label="Baixar código como arquivo"
          className="flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] text-[var(--dim)] active:bg-[var(--surface-2)]"
        >
          <Download size={13} />
          Baixar
        </button>
        {artifactKind && onOpenArtifact && !isDiff && (
          <button
            type="button"
            onClick={() => onOpenArtifact(info, artifactKind)}
            aria-label="Abrir este código como artefato dentro do app"
            className="flex items-center gap-1 rounded-full bg-[rgb(var(--accent-rgb)/0.16)] px-2.5 py-1 text-[11px] font-bold text-[var(--accent-soft)] active:bg-[rgb(var(--accent-rgb)/0.28)]"
          >
            <LayoutGrid size={13} />
            Artefato
          </button>
        )}
        {canApply && onApplyCode && !isDiff && (
          <button
            type="button"
            onClick={() => onApplyCode(info)}
            aria-label="Aplicar este código no GitHub"
            className="flex items-center gap-1 rounded-full bg-[var(--accent)] px-2.5 py-1 text-[11px] font-bold text-[var(--on-accent)] active:bg-[var(--accent-deep)]"
          >
            <GitCommitHorizontal size={13} />
            Aplicar
          </button>
        )}
      </div>
      <pre className="overflow-x-auto px-4 py-3.5 text-[12.5px] leading-relaxed">
        <code>
          {lines.map((line, idx) => {
            if (isDiff) {
              const cls = line.startsWith("+")
                ? "bg-[rgba(126,226,168,0.12)] text-[var(--green)]"
                : line.startsWith("-")
                  ? "bg-[rgba(255,122,122,0.12)] text-[var(--red)]"
                  : line.startsWith("@@")
                    ? "text-[var(--cyan)]"
                    : "text-[var(--dim)]";
              return (
                <div key={idx} className={`-mx-4 px-4 ${cls}`}>
                  {line || " "}
                </div>
              );
            }
            return (
              <div key={idx} className="text-[var(--text)]">
                {highlightLine(line, `l${idx}`)}
              </div>
            );
          })}
        </code>
      </pre>
    </div>
  );
}

// ---------- blocos ----------

/**
 * Divide o texto em blocos crus (cerca de código, título, lista,
 * tabela, citação, parágrafo). Bloco fechado não muda mais durante o
 * streaming — só o último cresce — então cada bloco renderizado fica
 * em cache e a resposta que está chegando só reparseia o rabo dela,
 * não o texto inteiro a cada atualização. Era um dos motivos de
 * travar em resposta longa.
 */
function splitMarkdownBlocks(text: string): string[] {
  const lines = text.split("\n");
  const blocks: string[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i] ?? "";
    if (!line.trim()) {
      i++;
      continue;
    }
    const start = i;
    if (/^```\s*([^\s`]*)\s*$/.test(line)) {
      i++;
      while (i < lines.length && !(lines[i] ?? "").startsWith("```")) i++;
      if (i < lines.length) i++; // fecha a cerca
    } else if (/^#{1,4}\s+/.test(line) || /^\s*(-{3,}|\*{3,}|_{3,})\s*$/.test(line)) {
      i++;
    } else if (line.trim().startsWith("|") && (lines[i + 1] ?? "").includes("---")) {
      while (i < lines.length && (lines[i] ?? "").trim().startsWith("|")) i++;
    } else if (line.trim().startsWith(">")) {
      while (i < lines.length && (lines[i] ?? "").trim().startsWith(">")) i++;
    } else if (/^\s*([-*+]|\d+[.)])\s+/.test(line)) {
      while (i < lines.length && /^\s*([-*+]|\d+[.)])\s+/.test(lines[i] ?? "")) i++;
    } else {
      i++;
      while (i < lines.length) {
        const next = lines[i] ?? "";
        if (
          !next.trim() ||
          next.startsWith("```") ||
          /^#{1,4}\s/.test(next) ||
          /^\s*([-*+]|\d+[.)])\s+/.test(next) ||
          next.trim().startsWith(">") ||
          next.trim().startsWith("|")
        ) {
          break;
        }
        i++;
      }
    }
    blocks.push(lines.slice(start, i).join("\n"));
  }
  return blocks;
}

function renderBlock(raw: string, props: MarkdownProps): ReactNode {
  const { onApplyCode, canApply, onOpenArtifact } = props;
  const lines = raw.split("\n");
  const line = lines[0] ?? "";

  // cerca de código
  const fence = line.match(/^```\s*([^\s`]*)\s*$/);
  if (fence) {
    const info = fence[1] ?? "";
    const colon = info.indexOf(":");
    const lang = colon >= 0 ? info.slice(0, colon) : info;
    const path = colon >= 0 ? info.slice(colon + 1) : null;
    const codeLines: string[] = [];
    for (let i = 1; i < lines.length && !(lines[i] ?? "").startsWith("```"); i++) {
      codeLines.push(lines[i] ?? "");
    }
    return (
      <CodeBlock
        info={{ lang: lang || "texto", path, code: codeLines.join("\n") }}
        onApplyCode={onApplyCode}
        canApply={canApply}
        onOpenArtifact={onOpenArtifact}
      />
    );
  }

  // título
  const heading = line.match(/^(#{1,4})\s+(.*)$/);
  if (heading) {
    const level = (heading[1] ?? "#").length;
    return (
      <div
        className={`mb-1 mt-3 font-bold text-[var(--accent-soft)] ${
          level === 1 ? "text-[17px]" : level === 2 ? "text-[15px]" : "text-[13.5px]"
        }`}
      >
        {renderInline(heading[2] ?? "", "h")}
      </div>
    );
  }

  // linha horizontal
  if (/^\s*(-{3,}|\*{3,}|_{3,})\s*$/.test(line)) {
    return <hr className="my-3 border-[var(--border)]" />;
  }

  // tabela simples
  if (line.trim().startsWith("|") && (lines[1] ?? "").includes("---")) {
    const rows: string[][] = [];
    for (const rowLine of lines) {
      const cells = rowLine
        .trim()
        .replace(/^\||\|$/g, "")
        .split("|")
        .map((c) => c.trim());
      if (!cells.every((c) => /^:?-{2,}:?$/.test(c))) rows.push(cells);
    }
    return (
      <div className="my-2 overflow-x-auto">
        <table className="w-full border-collapse text-[12.5px]">
          <tbody>
            {rows.map((row, r) => (
              <tr key={r} className={r === 0 ? "text-[var(--accent-soft)]" : ""}>
                {row.map((cell, c) => (
                  <td
                    key={c}
                    className="border border-[var(--border)] px-2 py-1 align-top"
                  >
                    {renderInline(cell, `t-${r}-${c}`)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }

  // citação
  if (line.trim().startsWith(">")) {
    const quote = lines.map((q) => q.replace(/^\s*>\s?/, ""));
    return (
      <blockquote className="my-2 border-l-2 border-[var(--accent)] pl-3 text-[var(--dim)]">
        {quote.map((q, qi) => (
          <div key={qi}>{renderInline(q, `q-${qi}`)}</div>
        ))}
      </blockquote>
    );
  }

  // lista
  if (/^\s*([-*+]|\d+[.)])\s+/.test(line)) {
    const items: { text: string; ordered: boolean; indent: number }[] = [];
    for (const itemLine of lines) {
      const m = itemLine.match(/^(\s*)([-*+]|\d+[.)])\s+(.*)$/);
      if (m) {
        items.push({
          text: m[3] ?? "",
          ordered: /\d/.test(m[2] ?? ""),
          indent: Math.min(3, Math.floor((m[1] ?? "").length / 2)),
        });
      }
    }
    let counter = 0;
    return (
      <div className="my-1.5 space-y-1">
        {items.map((item, idx) => {
          if (item.ordered) counter++;
          return (
            <div
              key={idx}
              className="flex gap-2"
              style={{ paddingLeft: `${item.indent * 14}px` }}
            >
              <span className="shrink-0 text-[var(--accent)]">
                {item.ordered ? `${counter}.` : "•"}
              </span>
              <span className="min-w-0">{renderInline(item.text, `li-${idx}`)}</span>
            </div>
          );
        })}
      </div>
    );
  }

  // parágrafo
  return (
    <p className="my-1.5 whitespace-pre-wrap break-words">
      {lines.map((p, pi) => (
        <span key={pi}>
          {pi > 0 && "\n"}
          {renderInline(p, `p-${pi}`)}
        </span>
      ))}
    </p>
  );
}

// Cache de blocos renderizados (texto do bloco -> nó). Teto simples:
// passou de 500 blocos, limpa — conversa nova não carrega lixo velho.
const blockCache = new Map<string, ReactNode>();

export const Markdown = memo(function Markdown(props: MarkdownProps) {
  const blocks = splitMarkdownBlocks(props.text);
  return (
    <div className="text-[13.5px] leading-relaxed text-[var(--text)]">
      {blocks.map((raw, i) => {
        const cacheKey = `${props.canApply ? 1 : 0}\n${raw}`;
        let node = blockCache.get(cacheKey);
        if (!node) {
          node = renderBlock(raw, props);
          if (blockCache.size > 500) blockCache.clear();
          blockCache.set(cacheKey, node);
        }
        return <Fragment key={i}>{node}</Fragment>;
      })}
    </div>
  );
});
