// Ícone da Kaname: o mesmo símbolo do Claude (o asterisco da marca
// Anthropic, em vetor em providerIcons.ts), na cor de destaque do app
// (rosa por padrão; App Preferences pode trocar). O nome do componente
// ficou Marshmallow por compatibilidade com o resto do app.

import { PROVIDER_BRANDS } from "./providerIcons";

export function Marshmallow({ size = 34, className = "" }: { size?: number; className?: string }) {
  const paths = PROVIDER_BRANDS["anthropic"]?.paths ?? [];
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      role="img"
      aria-label="Ícone da Kaname"
      className={className}
      style={{ fill: "var(--accent)" }}
      fillRule="evenodd"
    >
      {paths.map((d, i) => (
        <path key={i} d={d} />
      ))}
    </svg>
  );
}
