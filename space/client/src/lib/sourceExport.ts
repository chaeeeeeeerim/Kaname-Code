// Exportação do código-fonte do Kaname Code em .zip (open source).
// O zip leva LITERALMENTE o app inteiro: cada função, design, UI,
// cliente, servidor, migrações, documentação e imagens — nada
// limitado, nada escondido. Os arquivos de texto vêm da action
// `exportSourceCode` mais os do servidor embutidos no cliente
// (lib/serverSource.ts); as imagens binárias entram como bytes.
// Junto vai um MANIFESTO.txt com caminho, tamanho e SHA-256 de cada
// arquivo, para conferir que está tudo aí.
//
// O que NÃO é código e por isso não vai: suas chaves e tokens
// (provedores, GitHub, connectors — vivem só no aparelho e nunca
// fizeram parte do código), suas conversas, artefatos, arquivos do
// ambiente, configurações e o banco de dados. O bundle compilado
// também não vai: ele é gerado a partir deste código pelo build.

import { downloadUrl } from "./media";
import { createZip, type ZipFile } from "./zip";
// imagens do app (binário): entram no zip como bytes, do jeitinho que são
import marshmallowUrl from "../assets/marshmallow.webp";
import iconUrl from "../../../icon.webp";

export interface SourceFile {
  path: string;
  content: string;
}

async function sha256Hex(bytes: Uint8Array): Promise<string> {
  try {
    const digest = await crypto.subtle.digest("SHA-256", bytes as BufferSource);
    return [...new Uint8Array(digest)]
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
  } catch {
    return "(sha256 indisponível neste navegador)";
  }
}

function sourceReadme(fileCount: number, date: Date): string {
  const day = date.toLocaleDateString("pt-BR");
  return `# Kaname Code  — código-fonte completo

Exportado de dentro do app em ${day} (Configurações → exportar
código-fonte). São ${fileCount} arquivos: o app INTEIRO, cada função,
design e UI, do jeitinho que está rodando — nada limitado, nada
escondido. O \`MANIFESTO.txt\` lista cada arquivo com tamanho e
SHA-256 para você conferir.

O Kaname Code é open source: um agente de programação em estilo
terminal (preto com rosa) que roda nos modelos do provedor conectado
— OpenRouter, Groq, Hugging Face, OpenAI, Anthropic, Google AI Studio
ou um personalizado com Base URL — com a própria Kaname como modelo
extra, principal ou reserva conforme a escolha do usuário.

## As duas abas do app

- **Kaname** (aba padrão, abre primeiro): a mesma conversa, modelos,
  internet, artefatos e ambiente interno — sem GitHub, sem extensões,
  mais limitada e direta.
- **Kaname Code** (menu, aba Kaname Code): tudo,
  incluindo GitHub (login por código, repo por chat, ferramentas que
  leem/escrevem/commitam), plugins (@), skills (&) e connectors MCP (#).

## O que o app faz (tudo neste código)

- **Internet real e sem limite para os agentes**: buscar, ler página,
  chamar API e baixar arquivo pelo servidor do app
  (\`server/src/web.ts\` + ferramentas em \`client/src/lib/agentTools.ts\`),
  sem o bloqueio de CORS do navegador.
- **Ambiente interno**: arquivos por conversa para criar, editar,
  executar JavaScript em teste (caixa isolada), rodar testes e
  construir build de site que abre como artefato
  (\`client/src/lib/workspace.ts\`, \`client/src/components/WorkspacePanel.tsx\`,
  caixa isolada em \`client/src/lib/extRuntime.ts\`).
- **Artefatos igual ao Claude**: site/app React/SVG/documento criado
  pelo agente abre dentro do app, com prévia, código e console
  (\`client/src/lib/artifacts.ts\`, \`client/src/components/ArtifactViewer.tsx\`).
- **Modelos do OpenRouter com fallback adaptativo**: catálogo completo,
  cadeia editável, troca só quando um modelo esgota; a Kaname (modelo
  extra) pode ser a principal ou ficar de reserva — só entra na cadeia
  se o usuário escolher, e só vira reserva se ele escolher a reserva
  (\`client/src/lib/openrouter.ts\`, \`client/src/lib/kaname.ts\`).
- **Prompt de sistema completo** com referências de programação,
  design e codagem (\`client/src/lib/prompt.ts\`) e \`context.md\` por
  conversa para a tarefa nunca parar no meio.
- **GitHub de verdade** (aba Kaname Code): login por código (device
  flow), repo/branch por chat, ferramentas \`github_*\` para o modelo
  ler, escrever, commitar, mexer em branches, PRs e issues
  (\`client/src/lib/github.ts\`, \`client/src/lib/githubTools.ts\`).
- **Extensões com função de verdade**: plugin/skill instala o pacote
  inteiro (skills internas, comandos, scripts, referências, MCP
  embutido) e destrava ferramentas de execução; connector MCP chama
  o servidor de verdade (\`client/src/lib/extensions.ts\`,
  \`client/src/lib/extRuntime.ts\`, \`client/src/lib/mcp.ts\`).
- **Mídia**: anexos de arquivo/imagem/vídeo, visão (@olhos), gerar
  imagem, recortar/colar idêntico, código para vídeo/áudio
  (\`client/src/lib/media.ts\`, \`client/src/lib/builtins.ts\`).
- **APK e IPA de verdade**: ambiente detecta o projeto e gera o
  workflow do GitHub Actions que compila (Android no runner Linux;
  iOS com o @xclaude — bmdragos/xclaude instalado como ferramenta —
  no runner macOS, chamando o MCP dele; IPA assinado pede
  certificado nos segredos do repo)
  (\`client/src/lib/workspace.ts\`, \`client/src/lib/xclaude.ts\`).
- **Design/UI inteiros**: tela principal, menu, painéis, modelos,
  extensões, artefatos, ambiente, tema preto/rosa e o marshmallow
  (\`client/src/App.tsx\`, \`client/src/components/\`, \`client/src/theme.css\`,
  \`client/src/assets/marshmallow.webp\`, \`icon.webp\`).
- **Núcleo Rust (WebAssembly)**: as rotinas pesadas — busca em pacotes
  de extensões com índice residente, relevância de arquivos, CRC32 do
  ZIP, base64 do GitHub e busca fuzzy — são Rust compilado
  (\`rust/kaname-core/src/lib.rs\`, ponte em \`client/src/lib/rustCore.ts\`,
  binário embutido em \`client/src/lib/rustCoreWasm.ts\`; recompila com
  \`sh rust/build-wasm.sh\`). Sem WebAssembly, o JavaScript equivalente
  assume sem tirar função.
- **App Preferences** (Configurações): tema claro/escuro, Liquid Glass
  ligável/desligável (desligado remove o desfoque) e cor de destaque
  personalizada no lugar do rosa, salvo entre aberturas
  (\`client/src/lib/appPreferences.ts\`).

## Estrutura

- \`client/\` — interface (React + TypeScript): \`client/src/App.tsx\`
  é a tela principal, \`client/src/components/\` tem os painéis e
  visualizadores, \`client/src/lib/\` a lógica inteira.
- \`server/\` — ações do servidor (\`server/src/actions.ts\`), esquema
  do banco (\`server/src/schema.ts\`), internet (\`server/src/web.ts\`)
  e a lista de arquivos desta exportação (\`server/src/sourceCode.ts\`).
- \`rust/\` — núcleo Rust do app (\`rust/kaname-core/\` + \`build-wasm.sh\`
  + \`README.md\` com o passo a passo para recompilar o WebAssembly).
- \`drizzle/\` — migrações SQL do banco, na ordem.
- \`space.json\`, \`package.json\`, \`bun.lock\`, \`tsconfig*.json\`,
  \`bunfig.toml\` — configuração do projeto. O \`package.json\`
  referencia o SDK da plataforma onde o app roda (\`@hatch/space-sdk\`):
  é ele que fornece banco, ações tipadas e a inferência da Kaname.
- \`DATA-PLAN.md\` — o plano de dados e o histórico de decisões do app.
- \`AGENTS.md\` — instruções de construção do projeto.

## O que NÃO vai neste zip (e por quê)

Suas chaves e tokens (provedores, GitHub, connectors), suas
conversas, artefatos, arquivos do ambiente, suas configurações e o
banco de dados: isso é dado seu, não código — e as chaves vivem só
no aparelho de quem usa, nunca fizeram parte do código. O bundle
compilado (JavaScript minificado do build) também não vai porque ele
é gerado a partir deste código; com o código inteiro na mão, nada
fica escondido.

## Como o app funciona (resumo)

- O cliente fala direto com cada provedor de modelos (streaming),
  com o GitHub e com os servidores MCP; as chaves nunca passam pelo
  servidor do app.
- Pelo servidor passam: persistência (sessões das duas abas,
  mensagens, artefatos, ambiente, extensões, configurações
  não-secretas), a internet dos agentes (busca/leitura/API), a troca
  do código de login do GitHub, a conversa quando a Kaname responde
  como modelo (principal ou reserva, conforme a escolha) e esta exportação do código-fonte.
- O fallback anda pela cadeia um modelo por vez e troca na hora
  quando o modelo da vez falha, esgota ou demora para começar.
`;
}

/** Busca os bytes de uma imagem do app para entrar no zip. */
async function fetchAssetBytes(url: string, path: string): Promise<Uint8Array> {
  let res: Response;
  try {
    res = await fetch(url);
  } catch {
    throw new Error(`não consegui ler ${path} para o ZIP — exportação cancelada para não gerar arquivo incompleto`);
  }
  if (!res.ok) {
    throw new Error(`não consegui ler ${path} para o ZIP (${res.status}) — exportação cancelada para não gerar arquivo incompleto`);
  }
  return new Uint8Array(await res.arrayBuffer());
}

/** Tamanhos reais das imagens binárias que vão no ZIP. */
export async function sourceBinaryFiles(): Promise<{ path: string; bytes: number }[]> {
  const [marshmallow, icon] = await Promise.all([
    fetchAssetBytes(marshmallowUrl, "client/src/assets/marshmallow.webp"),
    fetchAssetBytes(iconUrl, "icon.webp"),
  ]);
  return [
    { path: "client/src/assets/marshmallow.webp", bytes: marshmallow.length },
    { path: "icon.webp", bytes: icon.length },
  ];
}

/**
 * Monta o .zip com o app inteiro (dentro de uma pasta \`kaname-code/\`,
 * com README e MANIFESTO.txt) e baixa no aparelho.
 */
export async function downloadSourceCodeZip(
  files: SourceFile[],
): Promise<{ fileCount: number; zipBytes: number }> {
  const date = new Date();
  const encoder = new TextEncoder();
  const byPath = new Map<string, Uint8Array>();
  for (const file of files) {
    const bytes = encoder.encode(file.content);
    const existing = byPath.get(file.path);
    if (existing && existing.length !== bytes.length) {
      throw new Error(`arquivo duplicado com conteúdo diferente na exportação: ${file.path}`);
    }
    byPath.set(file.path, bytes);
  }
  const entries: { path: string; bytes: Uint8Array }[] = [...byPath.entries()].map(
    ([path, bytes]) => ({ path, bytes }),
  );

  // imagens binárias do app: marshmallow e ícone, como bytes.
  // Se alguma não ler, a exportação falha em vez de gerar ZIP incompleto.
  const [marshmallow, icon] = await Promise.all([
    fetchAssetBytes(marshmallowUrl, "client/src/assets/marshmallow.webp"),
    fetchAssetBytes(iconUrl, "icon.webp"),
  ]);
  entries.push({ path: "client/src/assets/marshmallow.webp", bytes: marshmallow });
  entries.push({ path: "icon.webp", bytes: icon });

  entries.sort((a, b) => a.path.localeCompare(b.path));

  const manifestLines: string[] = [
    `MANIFESTO do código-fonte do Kaname Code — exportado em ${date.toLocaleString("pt-BR")}`,
    `${entries.length + 2} arquivos no zip (estes ${entries.length} + README.md + este MANIFESTO.txt)`,
    "",
    "sha256                                                            bytes  caminho",
  ];
  for (const entry of entries) {
    const hash = await sha256Hex(entry.bytes);
    manifestLines.push(
      `${hash}  ${String(entry.bytes.length).padStart(8)}  ${entry.path}`,
    );
  }
  const manifest = `${manifestLines.join("\n")}\n`;

  const zipFiles: ZipFile[] = [
    { path: "kaname-code/README.md", content: sourceReadme(entries.length + 2, date) },
    { path: "kaname-code/MANIFESTO.txt", content: manifest },
   ...entries.map((e) => ({ path: `kaname-code/${e.path}`, content: e.bytes })),
  ];
  const blob = await createZip(zipFiles, date);
  const stamp = [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, "0"),
    String(date.getDate()).padStart(2, "0"),
  ].join("-");
  const url = URL.createObjectURL(blob);
  downloadUrl(url, `kaname-code-codigo-fonte-completo-${stamp}.zip`);
  // dá tempo do download começar antes de revogar a URL do blob
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
  return { fileCount: zipFiles.length, zipBytes: blob.size };
}
