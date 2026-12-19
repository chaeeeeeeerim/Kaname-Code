// Mídia do Kaname Code: anexos do aparelho (arquivos, imagens e vídeos),
// recorte/colar idêntico de imagens (canvas, pixel a pixel), código
// virando vídeo (canvas + MediaRecorder) e utilidades de download.
// Tudo roda no navegador; nada é enviado para o servidor do app.

import { PROVIDER_BRANDS } from "../components/providerIcons";
import { currentAccentColor } from "./appPreferences";

export type AttachmentKind = "image" | "video" | "text" | "zip" | "file";

export interface PendingAttachment {
  id: string;
  name: string;
  mime: string;
  size: number;
  kind: AttachmentKind;
  /** imagem (ou miniatura do vídeo) em data URL, já reduzida */
  dataUrl?: string;
  /** quadros extraídos do vídeo para o modelo de visão analisar */
  frames?: string[];
  durationSec?: number;
  width?: number;
  height?: number;
  /** conteúdo de arquivo de texto/código */
  text?: string;
  /** ZIP extraído no aparelho: arquivos de texto que entram no
   *  ambiente interno da conversa (o agente lê com as ferramentas) */
  zipFiles?: { path: string; content: string }[];
  /** entradas do ZIP que não entraram (binário, grande demais…) */
  zipSkipped?: string[];
}

export interface GeneratedMedia {
  id: string;
  kind: "image" | "video" | "audio";
  name: string;
  /** data URL ou blob URL para mostrar/baixar */
  url: string;
  mime: string;
  note?: string;
  createdAt: number;
}

let seq = 0;
export function mediaId(prefix: string): string {
  seq += 1;
  return `${prefix}-${Date.now()}-${seq}`;
}

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

const TEXT_EXT =
  /\.(txt|md|markdown|json|jsonc|js|jsx|ts|tsx|mjs|cjs|py|rb|go|rs|java|kt|c|h|cpp|hpp|cs|php|lua|luau|html|htm|css|scss|sass|less|xml|yml|yaml|toml|ini|cfg|env|sh|bash|zsh|sql|csv|tsv|svg|gitignore|dockerfile)$/i;

export function classifyFile(file: File): AttachmentKind {
  if (file.type.startsWith("image/")) return "image";
  if (file.type.startsWith("video/")) return "video";
  if (
    /\.zip$/i.test(file.name) ||
    file.type === "application/zip" ||
    file.type === "application/x-zip-compressed"
  ) {
    return "zip";
  }
  if (file.type.startsWith("text/") || TEXT_EXT.test(file.name) || file.type === "application/json") {
    return "text";
  }
  return "file";
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("não consegui abrir essa imagem"));
    img.src = src;
  });
}

function readAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error(`não consegui ler ${file.name}`));
    reader.readAsDataURL(file);
  });
}

/** Reduz a imagem para caber bem no modelo de visão (lado maior ≤ 1280). */
export async function shrinkImage(dataUrl: string, maxSide = 1280): Promise<{ dataUrl: string; width: number; height: number }> {
  const img = await loadImage(dataUrl);
  const scale = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
  if (scale === 1 && dataUrl.length < 900_000) {
    return { dataUrl, width: img.naturalWidth, height: img.naturalHeight };
  }
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
  canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
  const ctx = canvas.getContext("2d");
  if (!ctx) return { dataUrl, width: img.naturalWidth, height: img.naturalHeight };
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  return {
    dataUrl: canvas.toDataURL("image/jpeg", 0.85),
    width: canvas.width,
    height: canvas.height,
  };
}

/** Extrai quadros de um vídeo para o modelo de visão analisar a cena. */
async function extractVideoFrames(file: File): Promise<{ frames: string[]; durationSec: number; width: number; height: number }> {
  const url = URL.createObjectURL(file);
  try {
    const video = document.createElement("video");
    video.muted = true;
    video.playsInline = true;
    video.preload = "metadata";
    video.src = url;
    await new Promise<void>((resolve, reject) => {
      video.onloadedmetadata = () => resolve();
      video.onerror = () => reject(new Error("não consegui abrir esse vídeo"));
    });
    const duration = Number.isFinite(video.duration) ? video.duration : 0;
    const width = video.videoWidth || 640;
    const height = video.videoHeight || 360;
    const count = duration > 12 ? 6 : duration > 4 ? 4 : 3;
    const frames: string[] = [];
    const canvas = document.createElement("canvas");
    const scale = Math.min(1, 960 / Math.max(width, height));
    canvas.width = Math.max(1, Math.round(width * scale));
    canvas.height = Math.max(1, Math.round(height * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("canvas indisponível para ler o vídeo");
    for (let i = 0; i < count; i++) {
      const at = duration > 0 ? (duration * (i + 0.5)) / count : 0;
      await new Promise<void>((resolve) => {
        const done = () => resolve();
        video.onseeked = done;
        setTimeout(done, 2500);
        try {
          video.currentTime = at;
        } catch {
          resolve();
        }
      });
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      frames.push(canvas.toDataURL("image/jpeg", 0.82));
    }
    return { frames, durationSec: duration, width, height };
  } finally {
    URL.revokeObjectURL(url);
  }
}

const MAX_TEXT_CHARS = 60_000;

/**
 * Extrai um .zip no próprio aparelho (diretório central + deflate-raw
 * via DecompressionStream, sem biblioteca). Só arquivos de texto/
 * código entram, com tetos de segurança; binário e arquivo gigante
 * são listados como pulados, nunca fingidos. Era o bug principal:
 * ZIP anexado não entrava no ambiente e o agente ficava cego.
 */
export async function extractZip(
  data: ArrayBuffer,
): Promise<{ files: { path: string; content: string }[]; skipped: string[] }> {
  const bytes = new Uint8Array(data);
  const view = new DataView(data);
  // acha o fim do diretório central (assinatura PK\x05\x06)
  let eocd = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65_557); i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error("esse arquivo não parece um .zip válido");
  const totalEntries = view.getUint16(eocd + 10, true);
  let offset = view.getUint32(eocd + 16, true);
  const decoder = new TextDecoder();
  const files: { path: string; content: string }[] = [];
  const skipped: string[] = [];
  let totalChars = 0;
  const MAX_FILES = 400;
  const MAX_FILE_CHARS = 400_000;
  const MAX_TOTAL_CHARS = 3_000_000;

  for (let entry = 0; entry < totalEntries; entry++) {
    if (offset + 46 > bytes.length || view.getUint32(offset, true) !== 0x02014b50) break;
    const method = view.getUint16(offset + 10, true);
    const compressedSize = view.getUint32(offset + 20, true);
    const nameLength = view.getUint16(offset + 28, true);
    const extraLength = view.getUint16(offset + 30, true);
    const commentLength = view.getUint16(offset + 32, true);
    const localOffset = view.getUint32(offset + 42, true);
    const name = decoder.decode(bytes.slice(offset + 46, offset + 46 + nameLength));
    offset += 46 + nameLength + extraLength + commentLength;

    if (!name || name.endsWith("/")) continue;
    if (name.includes("..") || name.startsWith("/") || /^[a-z]:/i.test(name)) {
      skipped.push(`${name} (caminho inseguro)`);
      continue;
    }
    if (/(^|\/)(node_modules|\.git|__MACOSX)\//.test(name) || /(^|\/)\.DS_Store$/.test(name)) {
      skipped.push(`${name} (pasta gerada/ignorada)`);
      continue;
    }
    const isText =
      TEXT_EXT.test(name) ||
      /(^|\/)(README|LICENSE|CHANGELOG|Makefile|Dockerfile|Gemfile|Rakefile|Podfile|\.gitignore|\.env\.example)[^/]*$/i.test(name) ||
      !/\.[a-z0-9]{1,8}$/i.test(name);
    if (!isText) {
      skipped.push(`${name} (binário)`);
      continue;
    }
    if (files.length >= MAX_FILES || totalChars >= MAX_TOTAL_CHARS) {
      skipped.push(`${name} (teto de extração atingido)`);
      continue;
    }
    if (method !== 0 && method !== 8) {
      skipped.push(`${name} (compressão não suportada: método ${method})`);
      continue;
    }
    // cabeçalho local: acha onde os dados começam de verdade
    if (localOffset + 30 > bytes.length || view.getUint32(localOffset, true) !== 0x04034b50) {
      skipped.push(`${name} (cabeçalho local inválido)`);
      continue;
    }
    const localNameLength = view.getUint16(localOffset + 26, true);
    const localExtraLength = view.getUint16(localOffset + 28, true);
    const dataStart = localOffset + 30 + localNameLength + localExtraLength;
    const compressed = bytes.slice(dataStart, dataStart + compressedSize);
    let contentBytes: Uint8Array;
    try {
      if (method === 0) {
        contentBytes = compressed;
      } else {
        if (typeof DecompressionStream === "undefined") {
          skipped.push(`${name} (navegador sem DecompressionStream)`);
          continue;
        }
        const stream = new Blob([compressed as BlobPart])
          .stream()
          .pipeThrough(new DecompressionStream("deflate-raw"));
        contentBytes = new Uint8Array(await new Response(stream).arrayBuffer());
      }
    } catch {
      skipped.push(`${name} (falha ao descompactar)`);
      continue;
    }
    if (contentBytes.includes(0)) {
      skipped.push(`${name} (binário)`);
      continue;
    }
    let content = decoder.decode(contentBytes);
    if (content.length > MAX_FILE_CHARS) {
      content = `${content.slice(0, MAX_FILE_CHARS)}\n\n[…arquivo cortado na extração: ${content.length.toLocaleString("pt-BR")} caracteres no total]`;
    }
    totalChars += content.length;
    files.push({ path: name.replace(/\\/g, "/"), content });
  }
  return { files, skipped };
}

/** Processa um arquivo escolhido no aparelho e vira anexo pronto. */
export async function processAttachment(file: File): Promise<PendingAttachment> {
  const kind = classifyFile(file);
  const base: PendingAttachment = {
    id: mediaId("anexo"),
    name: file.name,
    mime: file.type || "application/octet-stream",
    size: file.size,
    kind,
  };
  if (kind === "image") {
    if (file.size > 25 * 1024 * 1024) throw new Error(`${file.name} é grande demais (máx. 25 MB)`);
    const raw = await readAsDataUrl(file);
    const shrunk = await shrinkImage(raw);
    return {...base, dataUrl: shrunk.dataUrl, width: shrunk.width, height: shrunk.height };
  }
  if (kind === "video") {
    if (file.size > 80 * 1024 * 1024) throw new Error(`${file.name} é grande demais (máx. 80 MB)`);
    const { frames, durationSec, width, height } = await extractVideoFrames(file);
    return {...base, dataUrl: frames[0], frames, durationSec, width, height };
  }
  if (kind === "zip") {
    if (file.size > 40 * 1024 * 1024) {
      throw new Error(`${file.name} é grande demais (máx. 40 MB)`);
    }
    const { files, skipped } = await extractZip(await file.arrayBuffer());
    if (files.length === 0) {
      throw new Error(
        `${file.name} não tinha arquivo de texto/código aproveitável (${skipped.length} entrada(s) pulada(s))`,
      );
    }
    return { ...base, zipFiles: files, zipSkipped: skipped };
  }
  if (kind === "text") {
    const text = await file.text();
    return {
     ...base,
      text:
        text.length > MAX_TEXT_CHARS
          ? `${text.slice(0, MAX_TEXT_CHARS)}\n\n[…arquivo cortado: ${text.length.toLocaleString("pt-BR")} caracteres no total]`
          : text,
    };
  }
  return base;
}

// ---------- @recorta-e-cola: copiar/recortar/colar idêntico ----------

export interface CropRect {
  /** coordenadas em % da imagem (0–100) ou pixels, conforme `unit` */
  x: number;
  y: number;
  width: number;
  height: number;
  unit?: "percent" | "px";
}

/**
 * Recorta um pedaço da imagem pixel a pixel (sem redesenhar nada):
 * o resultado é idêntico ao trecho original, como cortar com tesoura.
 */
export async function cropImageIdentical(
  dataUrl: string,
  rect: CropRect,
): Promise<{ dataUrl: string; width: number; height: number }> {
  const img = await loadImage(dataUrl);
  const W = img.naturalWidth;
  const H = img.naturalHeight;
  const toPx = (v: number, total: number) =>
    rect.unit === "px" ? v : (v / 100) * total;
  let x = Math.round(toPx(rect.x, W));
  let y = Math.round(toPx(rect.y, H));
  let w = Math.round(toPx(rect.width, W));
  let h = Math.round(toPx(rect.height, H));
  x = Math.min(Math.max(0, x), W - 1);
  y = Math.min(Math.max(0, y), H - 1);
  w = Math.min(Math.max(1, w), W - x);
  h = Math.min(Math.max(1, h), H - y);
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("canvas indisponível para recortar");
  ctx.drawImage(img, x, y, w, h, 0, 0, w, h);
  return { dataUrl: canvas.toDataURL("image/png"), width: w, height: h };
}

/**
 * Cola uma imagem (item recortado, logo, sprite…) sobre outra, na
 * posição e escala pedidas, sem deformar: só escala proporcional.
 */
export async function pasteImageIdentical(
  baseDataUrl: string,
  overlayDataUrl: string,
  opts: { xPercent: number; yPercent: number; widthPercent?: number; opacity?: number },
): Promise<{ dataUrl: string; width: number; height: number }> {
  const base = await loadImage(baseDataUrl);
  const overlay = await loadImage(overlayDataUrl);
  const canvas = document.createElement("canvas");
  canvas.width = base.naturalWidth;
  canvas.height = base.naturalHeight;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("canvas indisponível para colar");
  ctx.drawImage(base, 0, 0);
  const targetW = opts.widthPercent
    ? (opts.widthPercent / 100) * canvas.width
    : overlay.naturalWidth;
  const scale = targetW / overlay.naturalWidth;
  const targetH = overlay.naturalHeight * scale;
  const x = (opts.xPercent / 100) * canvas.width - targetW / 2;
  const y = (opts.yPercent / 100) * canvas.height - targetH / 2;
  ctx.globalAlpha = Math.min(1, Math.max(0.05, opts.opacity ?? 1));
  ctx.drawImage(overlay, x, y, targetW, targetH);
  ctx.globalAlpha = 1;
  return { dataUrl: canvas.toDataURL("image/png"), width: canvas.width, height: canvas.height };
}

// ---------- @codigo-para-midia: código → vídeo ----------

function wrapLines(text: string, maxChars: number): string[] {
  const out: string[] = [];
  for (const raw of text.split("\n")) {
    let line = raw;
    while (line.length > maxChars) {
      out.push(line.slice(0, maxChars));
      line = `  ${line.slice(maxChars)}`;
    }
    out.push(line);
  }
  return out;
}

/**
 * Transforma código/texto em vídeo (WebM): terminal rosa digitando o
 * código linha a linha, gravado de verdade com canvas + MediaRecorder.
 */
export async function codeToVideo(
  code: string,
  title = "Kaname Code",
): Promise<{ url: string; mime: string; durationSec: number }> {
  const lines = wrapLines(code.trim() || "// (sem código)", 46).slice(0, 42);
  const W = 720;
  const H = 720;
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("canvas indisponível para gerar o vídeo");
  const stream = canvas.captureStream(30);
  const mime = ["video/webm;codecs=vp9", "video/webm;codecs=vp8", "video/webm", "video/mp4"].find(
    (m) => typeof MediaRecorder !== "undefined" && MediaRecorder.isTypeSupported(m),
  );
  if (!mime) throw new Error("este navegador não grava vídeo (MediaRecorder indisponível)");
  const recorder = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 2_500_000 });
  const chunks: Blob[] = [];
  recorder.ondataavailable = (e) => {
    if (e.data.size > 0) chunks.push(e.data);
  };
  const stopped = new Promise<void>((resolve) => {
    recorder.onstop = () => resolve();
  });

  const lineMs = 420;
  const totalMs = Math.min(30_000, 1400 + lines.length * lineMs + 1600);
  const started = performance.now();

  const draw = (now: number) => {
    const elapsed = now - started;
    const visible = Math.max(0, Math.min(lines.length, Math.floor((elapsed - 900) / lineMs) + 1));
    // fundo terminal
    ctx.fillStyle = "#1a1a19";
    ctx.fillRect(0, 0, W, H);
    // balão de código arredondado
    const bx = 36;
    const by = 92;
    const bw = W - 72;
    const bh = H - 150;
    ctx.beginPath();
    ctx.roundRect(bx, by, bw, bh, 28);
    ctx.fillStyle = "#131312";
    ctx.fill();
    ctx.strokeStyle = "#343432";
    ctx.lineWidth = 2;
    ctx.stroke();
    // pontinhos laranja, verde e amarelo
    const dots: [string, number][] = [["#f08a4b", 0], ["#86cfa3", 1], ["#e8c47c", 2]];
    for (const [color, i] of dots) {
      ctx.beginPath();
      ctx.arc(bx + 30 + i * 26, by + 28, 7, 0, Math.PI * 2);
      ctx.fillStyle = color;
      ctx.fill();
    }
    ctx.fillStyle = "#b7b4ad";
    ctx.font = "600 19px ui-monospace, Menlo, Consolas, monospace";
    ctx.fillText(title.slice(0, 34), bx + 118, by + 35);
    ctx.strokeStyle = "#343432";
    ctx.beginPath();
    ctx.moveTo(bx, by + 54);
    ctx.lineTo(bx + bw, by + 54);
    ctx.stroke();
    // ícone da Kaname no topo: o mesmo símbolo do Claude, na cor do app
    ctx.save();
    ctx.translate(36, 20);
    ctx.scale(2.2, 2.2);
    ctx.fillStyle = currentAccentColor();
    for (const d of PROVIDER_BRANDS["anthropic"]?.paths ?? []) {
      ctx.fill(new Path2D(d), "evenodd");
    }
    ctx.restore();
    ctx.fillStyle = "#f4f3ef";
    ctx.font = "700 26px ui-monospace, Menlo, Consolas, monospace";
    ctx.fillText("Kaname Code", 104, 54);
    // código aparecendo linha a linha
    ctx.font = "19px ui-monospace, Menlo, Consolas, monospace";
    const maxRows = Math.floor((bh - 84) / 27);
    const first = Math.max(0, visible - maxRows);
    for (let i = first; i < visible; i++) {
      const line = lines[i] ?? "";
      const y = by + 92 + (i - first) * 27;
      ctx.fillStyle = "#8f8c85";
      ctx.fillText(String(i + 1).padStart(2, " "), bx + 22, y);
      ctx.fillStyle = line.trimStart().startsWith("//") || line.trimStart().startsWith("--") || line.trimStart().startsWith("#")
        ? "#8f8c85"
        : "#f4f3ef";
      ctx.fillText(line.slice(0, 44), bx + 62, y);
    }
    if (elapsed < totalMs) requestAnimationFrame(draw);
  };

  recorder.start(200);
  requestAnimationFrame(draw);
  await new Promise((resolve) => setTimeout(resolve, totalMs));
  recorder.stop();
  await stopped;
  const blob = new Blob(chunks, { type: mime.split(";")[0] });
  return { url: URL.createObjectURL(blob), mime: blob.type, durationSec: totalMs / 1000 };
}

export function downloadUrl(url: string, name: string) {
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
}
