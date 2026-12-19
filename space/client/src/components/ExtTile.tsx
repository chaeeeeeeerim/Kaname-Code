// Azulejo de uma extensão (ícone do tipo + cor derivada do slug).
// Arquivo próprio e leve: a tela principal usa o azulejo nos chips de
// menção sem precisar carregar o painel de extensões inteiro.

import { Ampersand, AtSign, Hash, PlugZap, Puzzle, Sparkles } from "lucide-react";
import type { ExtKind } from "../lib/extensions";

export const KIND_ICON: Record<ExtKind, typeof Puzzle> = {
  plugin: Puzzle,
  skill: Sparkles,
  connector: PlugZap,
};

export const KIND_SIGIL_ICON: Record<ExtKind, typeof AtSign> = {
  plugin: AtSign,
  skill: Ampersand,
  connector: Hash,
};

const TILE_COLORS = [
  "#f27dab", "#c9a7eb", "#8fd8e8", "#7ee2a8", "#ffd479",
  "#ff9e7a", "#7ab8ff", "#e87ab8", "#a8e87a", "#ffb3d1",
];

function tileColor(slug: string): string {
  let hash = 0;
  for (let i = 0; i < slug.length; i++) hash = (hash * 31 + slug.charCodeAt(i)) >>> 0;
  return TILE_COLORS[hash % TILE_COLORS.length] ?? "#f27dab";
}

export function ExtTile({ ext, size = 40 }: { ext: { kind: ExtKind; slug: string }; size?: number }) {
  const Icon = KIND_ICON[ext.kind];
  const color = tileColor(ext.slug);
  return (
    <span
      aria-hidden
      className="flex shrink-0 items-center justify-center rounded-xl border"
      style={{
        width: size,
        height: size,
        color,
        borderColor: `${color}66`,
        background: `${color}14`,
      }}
    >
      <Icon size={Math.round(size * 0.52)} />
    </span>
  );
}

