// Artefatos do Kaname Code  — igual aos artefatos do Claude:
// quando o agente cria um site, app, jogo, visualização ou documento,
// ele vira um artefato que abre DENTRO do app (prévia ao vivo, código,
// console), sem precisar executar por fora nem baixar arquivo.
//
// A prévia roda num iframe isolado (sandbox sem acesso ao app, às
// chaves nem ao banco). HTML roda direto; React roda com React +
// Babel no próprio artefato; SVG e Markdown ganham página própria.
// O console do artefato (logs e erros) volta para o app por
// postMessage e aparece na aba "console" do visualizador — é assim
// que dá para testar e corrigir sem sair da conversa.

import { currentAccentColor } from "./appPreferences";

export type ArtifactKind = "html" | "react" | "svg" | "markdown" | "codigo";

export interface Artifact {
  id: number;
  sessionId: number | null;
  title: string;
  kind: ArtifactKind;
  language: string;
  code: string;
  createdAt: string;
  updatedAt: string;
}

export const ARTIFACT_KIND_LABEL: Record<ArtifactKind, string> = {
  html: "Site HTML",
  react: "App React",
  svg: "Imagem SVG",
  markdown: "Documento",
  codigo: "Código",
};

/** Adivinha o tipo do artefato a partir da linguagem/código. */
export function detectArtifactKind(language: string, code: string): ArtifactKind {
  const lang = language.toLowerCase().trim();
  if (["html", "htm"].includes(lang)) return "html";
  if (["react", "jsx", "tsx"].includes(lang)) return "react";
  if (lang === "svg") return "svg";
  if (["markdown", "md"].includes(lang)) return "markdown";
  const head = code.trimStart().slice(0, 400).toLowerCase();
  if (head.startsWith("<!doctype html") || head.startsWith("<html")) return "html";
  if (head.startsWith("<svg")) return "svg";
  if (
    /from\s+["']react["']/.test(code) ||
    /export\s+default\s+function\s+[A-Z]/.test(code) ||
    (/\buse(State|Effect|Ref|Memo)\b/.test(code) && /<[A-Z][A-Za-z]*[\s/>]/.test(code))
  ) {
    return "react";
  }
  if (/<(div|section|main|button|canvas|h1|p)[\s>]/.test(code) && /<style|style=/.test(code)) {
    return "html";
  }
  return "codigo";
}

/** Um bloco de código da conversa pode virar artefato? */
export function codeBlockArtifactKind(
  language: string,
  code: string,
): ArtifactKind | null {
  const kind = detectArtifactKind(language, code);
  if (kind !== "codigo") return kind;
  // JavaScript que monta tela (canvas/DOM) também abre como site
  if (
    ["js", "javascript"].includes(language.toLowerCase()) &&
    /(document\.|canvas|innerHTML)/.test(code)
  ) {
    return "html";
  }
  return null;
}

const CONSOLE_BRIDGE = `<script>
(function () {
  function send(level, args) {
    try {
      var text = Array.prototype.map.call(args, function (a) {
        if (typeof a === "string") return a;
        try { return JSON.stringify(a); } catch (e) { return String(a); }
      }).join(" ");
      parent.postMessage({ __kanameArtifactConsole: true, level: level, text: text.slice(0, 2000) }, "*");
    } catch (e) {}
  }
  ["log", "info", "warn", "error", "debug"].forEach(function (level) {
    var original = console[level];
    console[level] = function () { send(level, arguments); if (original) original.apply(console, arguments); };
  });
  window.addEventListener("error", function (ev) {
    send("error", [ev.message + (ev.filename ? " (" + ev.filename.split("/").pop() + ":" + ev.lineno + ")" : "")]);
  });
  window.addEventListener("unhandledrejection", function (ev) {
    send("error", ["Promise rejeitada: " + (ev.reason && ev.reason.message ? ev.reason.message : String(ev.reason))]);
  });
})();
</script>`;

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

const BASE_STYLE = `<style>
  * { box-sizing: border-box; }
  body { margin: 0; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; }
</style>`;

/** Prepara o código React do agente para rodar no artefato. */
function prepareReactCode(code: string): string {
  let prepared = code
    // imports somem: React e os hooks já estão globais no artefato
    .replace(/^\s*import[\s\S]*?from\s+["'][^"']+["'];?\s*$/gm, "")
    .replace(/^\s*import\s+["'][^"']+["'];?\s*$/gm, "")
    .replace(/export\s+default\s+function\s+([A-Za-z0-9_$]+)/, "function $1\nconst __ArtefatoPadrao = $1;")
    .replace(/export\s+default\s+class\s+([A-Za-z0-9_$]+)/, "class $1\nconst __ArtefatoPadrao = $1;")
    .replace(/export\s+default\s+/, "const __ArtefatoPadrao = ")
    .replace(/^\s*export\s+(?=(const|let|var|function|class)\s)/gm, "");
  if (!prepared.includes("__ArtefatoPadrao")) {
    prepared += `\nconst __ArtefatoPadrao = typeof App !== "undefined" ? App : null;`;
  }
  return prepared;
}

/**
 * Monta o documento completo da prévia do artefato (srcDoc do iframe).
 * Site HTML do agente roda do jeitinho que ele escreveu; fragmento
 * ganha a estrutura mínima ao redor.
 */
export function buildArtifactHtml(artifact: {
  title: string;
  kind: ArtifactKind;
  language: string;
  code: string;
}): string {
  const { title, kind, code } = artifact;
  if (kind === "html") {
    if (/<!doctype html|<html[\s>]/i.test(code)) {
      // injeta a ponte do console logo depois do <head> (ou no começo)
      if (/<head[^>]*>/i.test(code)) {
        return code.replace(/<head[^>]*>/i, (m) => `${m}\n${CONSOLE_BRIDGE}`);
      }
      return `${CONSOLE_BRIDGE}\n${code}`;
    }
    return `<!doctype html>
<html lang="pt-BR"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>${CONSOLE_BRIDGE}${BASE_STYLE}</head>
<body>${code}</body></html>`;
  }
  if (kind === "react") {
    const prepared = prepareReactCode(code).replace(/<\/script>/gi, "<\\/script>");
    return `<!doctype html>
<html lang="pt-BR"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>${CONSOLE_BRIDGE}
<script crossorigin src="https://unpkg.com/react@18.3.1/umd/react.production.min.js"></script>
<script crossorigin src="https://unpkg.com/react-dom@18.3.1/umd/react-dom.production.min.js"></script>
<script src="https://unpkg.com/@babel/standalone@7.26.4/babel.min.js"></script>
<script src="https://cdn.tailwindcss.com/3.4.17"></script>
${BASE_STYLE}</head>
<body>
<div id="raiz"><p style="padding:16px;color:#888">carregando o artefato React…</p></div>
<script>
  window.React = React;
  var __hooks = ["useState","useEffect","useRef","useMemo","useCallback","useReducer","useContext","useLayoutEffect","useId","useTransition","useDeferredValue","Fragment","StrictMode","createElement","memo","forwardRef"];
  __hooks.forEach(function (name) { if (React[name]) window[name] = React[name]; });
  window.addEventListener("load", function () {
    try {
      if (typeof Babel === "undefined") throw new Error("não consegui baixar o compilador React (Babel) — confere a internet e reabre o artefato");
      var fonte = document.getElementById("codigo-artefato").textContent;
      var compilado = Babel.transform(fonte, { presets: [["react", { runtime: "classic" }]], filename: "artefato.jsx" }).code;
      var script = document.createElement("script");
      script.textContent = compilado + "\\nwindow.__ComponenteArtefato = typeof __ArtefatoPadrao !== 'undefined' ? __ArtefatoPadrao : null;";
      document.body.appendChild(script);
      var Componente = window.__ComponenteArtefato;
      if (!Componente) throw new Error("o artefato não exportou um componente (usa export default function App() {... })");
      ReactDOM.createRoot(document.getElementById("raiz")).render(React.createElement(Componente));
    } catch (erro) {
      console.error(erro && erro.message ? erro.message : String(erro));
      document.getElementById("raiz").innerHTML = '<div style="padding:16px;font-family:sans-serif"><strong>Erro no artefato React</strong><pre style="white-space:pre-wrap;color:#c0392b">' + String(erro && erro.message ? erro.message : erro).replace(/</g, "&lt;") + "</pre><p>Confere o código na aba código, ou pede para o agente corrigir — o erro também está na aba console.</p></div>";
    }
  });
</script>
<script type="text/plain" id="codigo-artefato">
${prepared}
</script>
</body></html>`;
  }
  if (kind === "svg") {
    return `<!doctype html>
<html lang="pt-BR"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>${CONSOLE_BRIDGE}${BASE_STYLE}
<style>body{display:flex;align-items:center;justify-content:center;min-height:100dvh;background:#fff}svg{max-width:100%;height:auto}</style>
</head><body>${code}</body></html>`;
  }
  if (kind === "markdown") {
    return `<!doctype html>
<html lang="pt-BR"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>${CONSOLE_BRIDGE}
<style>
  body{margin:0;padding:20px;font-family:Georgia,serif;line-height:1.65;color:#1c1c1c;background:#fff;max-width:720px;margin-inline:auto}
  h1,h2,h3{font-family:-apple-system,sans-serif;line-height:1.25}
  code{background:#f2f2f2;padding:1px 5px;border-radius:4px;font-size:.92em}
  pre{background:#141414;color:#f4f3ef;padding:14px;border-radius:12px;overflow:auto}
  pre code{background:none;color:inherit;padding:0}
  blockquote{border-left:3px solid ${currentAccentColor()};margin-left:0;padding-left:14px;color:#555}
  a{color:${currentAccentColor()}} table{border-collapse:collapse} td,th{border:1px solid #ddd;padding:6px 10px}
</style></head><body><div id="doc"></div>
<script>
  var md = ${JSON.stringify(code)};
  function esc(s){return s.replace(/&/g,"&amp;").replace(/</g,"&lt;");}
  function inline(s){
    return esc(s)
      .replace(/\\*\\*([^*]+)\\*\\*/g,"<strong>$1</strong>")
      .replace(/\\*([^*]+)\\*/g,"<em>$1</em>")
      .replace(/\`([^\`]+)\`/g,"<code>$1</code>")
      .replace(/\\[([^\\]]+)\\]\\((https?:[^)\\s]+)\\)/g,'<a href="$2" target="_blank" rel="noreferrer">$1</a>');
  }
  var html = "", linhas = md.split("\\n"), emCodigo = false, codigo = [], emLista = false;
  linhas.forEach(function (linha) {
    if (/^\\s*\`\`\`/.test(linha)) {
      if (emCodigo) { html += "<pre><code>" + esc(codigo.join("\\n")) + "</code></pre>"; codigo = []; emCodigo = false; }
      else emCodigo = true;
      return;
    }
    if (emCodigo) { codigo.push(linha); return; }
    var titulo = /^(#{1,6})\\s+(.*)/.exec(linha);
    if (titulo) { if (emLista) { html += "</ul>"; emLista = false; } html += "<h" + titulo[1].length + ">" + inline(titulo[2]) + "</h" + titulo[1].length + ">"; return; }
    if (/^\\s*[-*]\\s+/.test(linha)) { if (!emLista) { html += "<ul>"; emLista = true; } html += "<li>" + inline(linha.replace(/^\\s*[-*]\\s+/, "")) + "</li>"; return; }
    if (emLista) { html += "</ul>"; emLista = false; }
    if (/^>\\s?/.test(linha)) { html += "<blockquote>" + inline(linha.replace(/^>\\s?/, "")) + "</blockquote>"; return; }
    if (/^\\s*(-{3,}|\\*{3,})\\s*$/.test(linha)) { html += "<hr>"; return; }
    if (linha.trim()) html += "<p>" + inline(linha) + "</p>";
  });
  if (emLista) html += "</ul>";
  if (emCodigo) html += "<pre><code>" + esc(codigo.join("\\n")) + "</code></pre>";
  document.getElementById("doc").innerHTML = html;
</script></body></html>`;
  }
  // código genérico: página de leitura com o código formatado
  return `<!doctype html>
<html lang="pt-BR"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>${CONSOLE_BRIDGE}
<style>body{margin:0;background:#131312;color:#f4f3ef;font-family:ui-monospace,Menlo,Consolas,monospace}
pre{margin:0;padding:16px;font-size:13px;line-height:1.6;overflow:auto;white-space:pre}</style>
</head><body><pre>${escapeHtml(code)}</pre></body></html>`;
}

/** Nome de arquivo para baixar o artefato. */
export function artifactFileName(artifact: {
  title: string;
  kind: ArtifactKind;
  language: string;
}): string {
  const base =
    artifact.title
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 48) || "artefato";
  const ext =
    artifact.kind === "html"
      ? "html"
      : artifact.kind === "react"
        ? "jsx"
        : artifact.kind === "svg"
          ? "svg"
          : artifact.kind === "markdown"
            ? "md"
            : artifact.language.replace(/[^a-z0-9]/gi, "") || "txt";
  return `${base}.${ext}`;
}
