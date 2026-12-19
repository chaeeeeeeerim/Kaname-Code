// App Preferences do Kaname Code: tema claro/escuro, Liquid Glass
// ligado/desligado e cor de destaque personalizada no lugar do rosa.
//
// As preferências moram nas Settings do app (localStorage + servidor,
// então sobrevivem entre aberturas e aparelhos) e são aplicadas como
// variáveis CSS + atributos no <html>:
//   data-kc-theme="escuro|claro"  -> tokens de cor no theme.css
//   data-kc-glass="on|off"        -> off remove blur/backdrop-filter
//   --accent / --accent-soft / --accent-deep / --accent-rgb /
//   --on-accent                    -> derivados da cor escolhida
//
// A cor escolhida vira o preenchimento (botões, destaques); os tons
// de texto (--accent-soft) são ajustados até ter contraste legível
// sobre o fundo do tema, para cor clara no tema claro (ou escura no
// escuro) não sumir.

import type { Settings } from "./types";

export type AppTheme = "escuro" | "claro";

export const DEFAULT_ACCENT = "#f27dab";

// Cada cor pronta tem um slug estável: no APK, cada slug é uma
// variante pré-gerada do ícone do app (activity-alias no manifesto
// Android), então trocar a cor aqui troca o ícone lá fora junto.
export const ACCENT_PRESETS: { name: string; hex: string; slug: string }[] = [
  { name: "Rosa Kaname", hex: "#f27dab", slug: "rosa" },
  { name: "Violeta", hex: "#a78bfa", slug: "violeta" },
  { name: "Azul", hex: "#60a5fa", slug: "azul" },
  { name: "Ciano", hex: "#22d3ee", slug: "ciano" },
  { name: "Verde menta", hex: "#34d399", slug: "verde" },
  { name: "Amarelo", hex: "#fbbf24", slug: "amarelo" },
  { name: "Laranja", hex: "#fb923c", slug: "laranja" },
  { name: "Vermelho", hex: "#f87171", slug: "vermelho" },
];

interface Rgb {
  r: number;
  g: number;
  b: number;
}

export function parseHexColor(hex: string): Rgb | null {
  const match = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!match?.[1]) return null;
  const value = parseInt(match[1], 16);
  return { r: (value >> 16) & 0xff, g: (value >> 8) & 0xff, b: value & 0xff };
}

function toHex({ r, g, b }: Rgb): string {
  const part = (n: number) =>
    Math.max(0, Math.min(255, Math.round(n)))
      .toString(16)
      .padStart(2, "0");
  return `#${part(r)}${part(g)}${part(b)}`;
}

function mix(color: Rgb, target: Rgb, amount: number): Rgb {
  return {
    r: color.r + (target.r - color.r) * amount,
    g: color.g + (target.g - color.g) * amount,
    b: color.b + (target.b - color.b) * amount,
  };
}

const WHITE: Rgb = { r: 255, g: 255, b: 255 };
const BLACK: Rgb = { r: 0, g: 0, b: 0 };

function luminance({ r, g, b }: Rgb): number {
  const channel = (n: number) => {
    const s = n / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

function contrast(a: Rgb, b: Rgb): number {
  const la = luminance(a);
  const lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/** Ajusta a cor até contrastar com o fundo (texto legível). */
function readableOn(color: Rgb, background: Rgb, minRatio = 4.5): Rgb {
  let adjusted = color;
  const target = luminance(background) > 0.35 ? BLACK : WHITE;
  for (let i = 0; i < 24 && contrast(adjusted, background) < minRatio; i++) {
    adjusted = mix(adjusted, target, 0.12);
  }
  return adjusted;
}

export interface AccentPalette {
  accent: string;
  accentSoft: string;
  accentDeep: string;
  accentRgb: string;
  onAccent: string;
}

export function accentPalette(hex: string, theme: AppTheme): AccentPalette {
  const base = parseHexColor(hex) ?? parseHexColor(DEFAULT_ACCENT) ?? { r: 242, g: 125, b: 171 };
  const background: Rgb =
    theme === "claro" ? { r: 250, g: 249, b: 245 } : { r: 26, g: 26, b: 25 };
  // texto de destaque: clareia no escuro, escurece no claro, até ler bem
  const softStart = mix(base, theme === "claro" ? BLACK : WHITE, 0.28);
  const soft = readableOn(softStart, background);
  const deep = mix(base, theme === "claro" ? BLACK : WHITE, theme === "claro" ? 0.18 : 0.08);
  // texto sobre o botão de destaque: o que contrastar mais
  const onAccent =
    contrast(base, { r: 26, g: 14, b: 20 }) >= contrast(base, WHITE)
      ? "#1a0e14"
      : "#ffffff";
  return {
    accent: toHex(base),
    accentSoft: toHex(soft),
    accentDeep: toHex(deep),
    accentRgb: `${base.r} ${base.g} ${base.b}`,
    onAccent,
  };
}

/**
 * Cor pronta mais próxima da escolhida. O Android não deixa gerar
 * ícone de launcher em tempo de execução, então cor personalizada
 * fora das prontas usa a variante pronta mais parecida no ícone.
 */
function hueAndSaturation({ r, g, b }: Rgb): { hue: number; saturation: number } {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const delta = max - min;
  if (delta === 0) return { hue: 0, saturation: 0 };
  let hue: number;
  if (max === rn) hue = 60 * (((gn - bn) / delta) % 6);
  else if (max === gn) hue = 60 * ((bn - rn) / delta + 2);
  else hue = 60 * ((rn - gn) / delta + 4);
  const lightness = (max + min) / 2;
  const saturation = delta / (1 - Math.abs(2 * lightness - 1) || 1);
  return { hue: (hue + 360) % 360, saturation };
}

export function nearestAccentPreset(hex: string): (typeof ACCENT_PRESETS)[number] {
  const fallback = ACCENT_PRESETS[0] ?? { name: "Rosa Kaname", hex: DEFAULT_ACCENT, slug: "rosa" };
  const color = parseHexColor(hex);
  if (!color) return fallback;
  const { hue, saturation } = hueAndSaturation(color);
  // cor quase cinza/preta/branca não tem família: fica o rosa da casa
  if (saturation < 0.12) return fallback;
  let best = fallback;
  let bestDistance = Number.POSITIVE_INFINITY;
  for (const preset of ACCENT_PRESETS) {
    const candidate = parseHexColor(preset.hex);
    if (!candidate) continue;
    // família da cor (matiz): vermelho puro cai no vermelho, magenta
    // no rosa, dourado no amarelo — é o que o olho espera do ícone
    const diff = Math.abs(hue - hueAndSaturation(candidate).hue);
    const distance = Math.min(diff, 360 - diff);
    if (distance < bestDistance) {
      bestDistance = distance;
      best = preset;
    }
  }
  return best;
}

interface KanameAndroidBridge {
  setLauncherIcon?: (slug: string) => void;
}

function androidBridge(): KanameAndroidBridge | null {
  if (typeof window === "undefined") return null;
  const bridge = (window as unknown as { KanameAndroid?: KanameAndroidBridge })
    .KanameAndroid;
  return bridge && typeof bridge.setLauncherIcon === "function" ? bridge : null;
}

/** True dentro do APK (onde o ícone lá fora acompanha a cor). */
export function hasAndroidLauncherIconBridge(): boolean {
  return androidBridge() !== null;
}

let lastLauncherIconSlug: string | null = null;

/**
 * Sincroniza o ícone do app no Android (APK) com a cor de destaque:
 * ativa a variante da cor pronta mais próxima e desativa as outras,
 * sem fechar o app. Fora do APK (Space, Windows) não faz nada.
 */
export function syncAndroidLauncherIcon(accentColor: string): void {
  const bridge = androidBridge();
  if (!bridge?.setLauncherIcon) return;
  const slug = nearestAccentPreset(accentColor).slug;
  if (slug === lastLauncherIconSlug) return;
  try {
    bridge.setLauncherIcon(slug);
    lastLauncherIconSlug = slug;
  } catch {
    // ponte indisponível: o app continua, só o ícone não troca
  }
}

/**
 * Aplica as preferências no documento inteiro. Por padrão também
 * sincroniza o ícone do APK com a cor salva (abertura e troca de
 * cor); a prévia ao vivo do seletor de cor passa
 * `syncLauncherIcon: false` para o ícone só trocar quando salvar.
 */
export function applyAppPreferences(
  settings: Settings,
  options?: { syncLauncherIcon?: boolean },
): void {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  const theme: AppTheme = settings.appTheme === "claro" ? "claro" : "escuro";
  root.dataset.kcTheme = theme;
  root.dataset.kcGlass = settings.liquidGlass ? "on" : "off";
  root.style.colorScheme = theme === "claro" ? "light" : "dark";
  const palette = accentPalette(settings.accentColor, theme);
  root.style.setProperty("--accent", palette.accent);
  root.style.setProperty("--accent-soft", palette.accentSoft);
  root.style.setProperty("--accent-deep", palette.accentDeep);
  root.style.setProperty("--accent-rgb", palette.accentRgb);
  root.style.setProperty("--on-accent", palette.onAccent);
  if (options?.syncLauncherIcon !== false) {
    syncAndroidLauncherIcon(settings.accentColor);
  }
}

/** Cor de destaque atual (para canvas/vídeo gerado, que não lê var()). */
export function currentAccentColor(): string {
  if (typeof document === "undefined") return DEFAULT_ACCENT;
  const value = getComputedStyle(document.documentElement)
    .getPropertyValue("--accent")
    .trim();
  return value || DEFAULT_ACCENT;
}
