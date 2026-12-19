// Símbolo do Kaname: o mesmo desenho do ícone do app (o símbolo do
// Claude recolorido), como vetor de verdade — nunca emoji de teclado
// nem outro caractere unicode. É o marcador do agente nas linhas de
// ferramenta/skill/artefato e no perfil/avatar das respostas.
//
// A cor vem de currentColor e por padrão acompanha o acento do
// App Preferences (--accent): trocou a cor lá, o símbolo troca junto.

import { PROVIDER_BRANDS } from "./providerIcons";

export function KanameSymbol({
  size = 14,
  className = "",
}: {
  size?: number;
  className?: string;
}) {
  const paths = PROVIDER_BRANDS.claude?.paths ?? [];
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fillRule="evenodd"
      aria-hidden="true"
      className={`inline-block shrink-0 text-[var(--accent)] ${className}`}
      style={{ verticalAlign: "-0.14em" }}
    >
      {paths.map((d, i) => (
        <path key={i} d={d} fill="currentColor" />
      ))}
    </svg>
  );
}
