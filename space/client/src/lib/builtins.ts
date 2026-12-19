// Plugins pré-instalados do Kaname Code 
//
// Vêm instalados de fábrica (o usuário pode desligar/apagar no painel
// de extensões) e dão aos modelos ferramentas DE VERDADE, mesmo quando
// o modelo não nasceu com elas:
//
// - @recorta-e-cola: copiar itens e imagens de jeito idêntico — recorta
//   um pedaço da imagem pixel a pixel e cola em outro lugar (canvas,
//   na linha de ferramentas de edição como Fabric.js/Konva/sharp do
//   GitHub, mas rodando no aparelho, sem enviar a imagem pra ninguém).
// - @olhos: visão para modelo sem visão — um modelo de imagem do
//   OpenRouter analisa o anexo e descreve em texto para o modelo cego.
// - @gerar-imagem: gera imagem com modelo de imagem do OpenRouter.
// - @codigo-para-midia: transforma código em vídeo (terminal digitando,
//   gravado no aparelho) e em áudio narrado (modelo de áudio).
// - @xclaude: o repositório bmdragos/xclaude instalado como
//   ferramenta — servidor MCP em Swift que cria/compila/assina apps
//   iOS/macOS sem projeto do Xcode. Ele só roda em Mac, então aqui a
//   ferramenta construir_ipa monta o projeto no formato dele e gera
//   o workflow macOS do GitHub Actions que instala o xclaude de
//   verdade e chama as ferramentas MCP dele (build/archive).

import type { ExtensionDraft } from "./extensions";
import type { ToolDef } from "./openrouter";

export const BUILTIN_SLUGS = [
  "recorta-e-cola",
  "olhos",
  "gerar-imagem",
  "codigo-para-midia",
  "xclaude",
];

export const BUILTIN_PLUGINS: ExtensionDraft[] = [
  {
    id: null,
    kind: "plugin",
    slug: "recorta-e-cola",
    name: "Recorta e Cola",
    description:
      "Copiar itens e imagens de jeito idêntico: recorta um pedaço da imagem pixel a pixel e cola em outro lugar, mesmo se o modelo não tiver essa função",
    source: "pré-instalado no Kaname Code",
    content: {
      instructions: `# Recorta e Cola — cópia idêntica de itens e imagens

Você tem ferramentas reais de edição de imagem rodando no aparelho do usuário (canvas pixel a pixel, no espírito de Fabric.js/Konva/sharp). Use-as quando o usuário pedir para copiar, recortar, tirar um item/personagem/logo de uma imagem, ou colar algo em outro lugar:

- \`recortar_imagem\`: corta um retângulo da imagem anexada EXATAMENTE como ele é (sem redesenhar, sem gerar de novo). Informe x, y, largura e altura em porcentagem (0–100) da imagem. Se não souber onde o item está, peça a descrição do @olhos ou estime pela análise visual e avise a estimativa.
- \`colar_imagem\`: cola uma imagem (ex.: o recorte que você acabou de fazer, ou outro anexo) sobre a imagem base, na posição (x/y em % do centro) e largura (% da base) pedidas, sem deformar.
- \`copiar_imagem\`: duplica um anexo idêntico, para o usuário baixar ou reutilizar.

Regras: nunca finja que recortou — chame a ferramenta. O resultado aparece para o usuário baixar e também vira anexo utilizável nas próximas ferramentas (use o nome que a ferramenta devolver). Para recorte preciso, prefira coordenadas em % com uma casa decimal.`,
      files: [],
    },
    enabled: true,
    pinned: false,
  },
  {
    id: null,
    kind: "plugin",
    slug: "olhos",
    name: "Olhos",
    description:
      "Dá olhos para modelos sem visão: um modelo de imagem analisa fotos e vídeos anexados e descreve tudo em texto para o modelo trabalhar",
    source: "pré-instalado no Kaname Code",
    content: {
      instructions: `# Olhos — visão para qualquer modelo

Quando o usuário anexar imagem ou vídeo e o modelo da vez não tiver visão, o Kaname Code chama automaticamente um modelo de visão do OpenRouter, que analisa o anexo e entrega a descrição detalhada no contexto (marcada como "análise do @olhos"). Trabalhe com essa descrição como se você tivesse enxergado: textos transcritos, cores, layout, posições e problemas visíveis estão nela.

Você também pode chamar a ferramenta \`olhar_anexo\` para pedir uma nova análise focada (ex.: "qual é o texto do botão?", "onde está o personagem, em % da imagem?") — útil antes de recortar com o @recorta-e-cola.

Nunca diga "não consigo ver imagens": com o @olhos, você consegue. Se a descrição não tiver um detalhe que você precisa, chame \`olhar_anexo\` perguntando exatamente esse detalhe.`,
      files: [],
    },
    enabled: true,
    pinned: false,
  },
  {
    id: null,
    kind: "plugin",
    slug: "gerar-imagem",
    name: "Gerar Imagem",
    description:
      "Gera imagens de verdade com um modelo de imagem do OpenRouter, direto da conversa",
    source: "pré-instalado no Kaname Code",
    content: {
      instructions: `# Gerar Imagem

Você pode gerar imagens de verdade com a ferramenta \`gerar_imagem\` (modelo de imagem do OpenRouter). Use quando o usuário pedir uma imagem, ilustração, logo, sprite, fundo ou arte.

Escreva o prompt da ferramenta em inglês, detalhado: assunto, estilo (ex.: "flat 2D minimalist illustration"), cores, composição e o que NÃO deve aparecer (texto borrado, marca d'água). Se o usuário pediu algo específico (personagem, cor, estilo), respeite à risca. Depois de gerar, conte em uma linha o que foi gerado; a imagem aparece para o usuário baixar e pode ser recortada/colada com o @recorta-e-cola.

Aviso honesto: gerar imagem consome créditos do OpenRouter (não é grátis). Se a ferramenta falhar por crédito, explique isso em vez de fingir que gerou.`,
      files: [],
    },
    enabled: true,
    pinned: false,
  },
  {
    id: null,
    kind: "plugin",
    slug: "codigo-para-midia",
    name: "Código para Vídeo e Áudio",
    description:
      "Transforma código em vídeo (terminal digitando o código) e em áudio narrado, direto da conversa",
    source: "pré-instalado no Kaname Code",
    content: {
      instructions: `# Código para Vídeo e Áudio

Você pode transformar código/texto em mídia de verdade:

- \`codigo_para_video\`: gera um vídeo (WebM) do terminal rosa digitando o código linha a linha, gravado no aparelho do usuário. Passe o código completo e um título curto. Ideal para mostrar um script, tutorial rápido ou apresentação.
- \`texto_para_audio\`: narra um texto (explicação, roteiro, leitura do código comentado) com modelo de áudio do OpenRouter e devolve o áudio para ouvir/baixar. Escreva o texto como fala natural em português, sem símbolos de código difíceis de ler em voz alta — explique o código em palavras.

Use quando o usuário pedir vídeo/áudio do código ou uma explicação narrada. O resultado aparece na conversa para tocar e baixar. Nunca finja que gerou: chame a ferramenta e só então confirme.`,
      files: [],
    },
    enabled: true,
    pinned: false,
  },
  {
    id: null,
    kind: "plugin",
    slug: "xclaude",
    name: "xclaude — apps iOS/macOS e IPA",
    description:
      "Repositório bmdragos/xclaude instalado como ferramenta: cria, compila e assina apps iOS/macOS sem projeto do Xcode, gerando IPA pelo GitHub Actions (runner macOS) ou num Mac",
    source: "pré-instalado no Kaname Code · github.com/bmdragos/xclaude",
    content: {
      instructions: `# xclaude — apps iOS/macOS sem Xcode, com IPA de verdade

O **xclaude** (github.com/bmdragos/xclaude, Apache-2.0) é um servidor MCP em Swift que dá a um agente a capacidade de criar, compilar, assinar e distribuir apps iOS/macOS/visionOS **sem arquivos de projeto do Xcode**: a configuração é só um \`xclaude.toml\`, o código é um pacote Swift (\`Package.swift\` + \`Sources/<App>/\` em SwiftUI) e ele descobre assinatura, simuladores e aparelhos sozinho. São ~60 ferramentas MCP: \`create_project\`, \`init_project\`, \`build_start/build_status/build_logs\`, \`deploy\`, \`run\`, \`test\`, \`screenshot\`, \`get_logs\`, \`diagnose\`, \`add_capability\` (61 capabilities), \`archive\` (gera o .ipa), \`validate\`, \`upload\` e a família \`asc_*\` do App Store Connect (dispositivos, profiles, certificados, TestFlight).

## A verdade sobre onde ele roda

O xclaude **só roda em Mac** (macOS 13+ com Xcode Command Line Tools). Ele não roda no navegador do celular, e você nunca deve fingir que compilou iOS aqui dentro. Neste app, o caminho de verdade é a ferramenta \`construir_ipa\`:

1. Ela monta o projeto iOS no ambiente interno no formato do xclaude (se já houver \`xclaude.toml\` ou pacote Swift, usa o existente; senão cria \`ios/\` com SwiftUI inicial para você editar com \`escrever_arquivo_ambiente\`).
2. Gera \`.github/workflows/build-ipa.yml\` + \`.github/scripts/xclaude_mcp.py\`: num runner **macOS** do GitHub Actions, o workflow instala o xclaude do repositório oficial e chama as ferramentas MCP dele de verdade (JSON-RPC por stdio): \`get_version\`, \`tools/list\`, \`get_config\`, \`diagnose\`, \`build_start\` de simulador e, com assinatura configurada, \`archive\`.
3. Com destino \`github\` (repo do chat + login), ela commita projeto + workflow e o Actions compila: artefato **app-ios-simulador** sempre; artefato **app-ipa** quando os segredos de assinatura existem no repo.

## Assinatura e IPA (sem ilusão)

Build de aparelho exige assinatura da Apple — no xclaude e em qualquer ferramenta. **Sem certificado + provisioning profile, não existe .ipa instalável** em iPhone de verdade; o workflow então entrega o app de simulador (prova de compilação) e o \`COMO-GERAR-O-IPA.md\` com o passo a passo dos segredos (\`IOS_CERTIFICATE_P12_BASE64\`, \`IOS_CERTIFICATE_PASSWORD\`, \`IOS_PROVISIONING_PROFILE_BASE64\`) e dos métodos (development, ad-hoc, app-store, enterprise). Nunca diga que o IPA está pronto antes de o Actions rodar verde, e nunca invente certificado, profile ou conta de desenvolvedor do usuário.

## Como trabalhar com ele

- Pediu app iOS, IPA, TestFlight ou "compila pra iPhone" → escreve o SwiftUI de verdade no ambiente (\`ios/Sources/<App>/\`, telas completas, não placeholder), depois chama \`construir_ipa\` com destino \`github\` quando houver repo com login.
- Estrutura do projeto: \`xclaude.toml\` (\`[app] name/bundle_id\`, \`[signing]\` opcional, \`[capabilities]\`, \`[info_plist]\`), \`Package.swift\` (swift-tools 5.9, plataformas iOS 17/macOS 14), \`Sources/<App>/<App>App.swift\` (@main) e \`ContentView.swift\`. Nome do app: só letras.
- Capability (câmera, push, HealthKit…) entra no \`xclaude.toml\` em \`[capabilities]\` com a descrição de uso em \`[info_plist]\` — o xclaude gera entitlements a cada build.
- Num Mac do usuário, a instalação é \`mint install bmdragos/xclaude\` (binários em \`~/.mint/bin/\`) e a config MCP é \`{"mcpServers": {"xclaude": {"command": "~/.mint/bin/xclaude"}}}\`. Lá, as ~60 ferramentas rodam direto, inclusive deploy em aparelho e screenshot de simulador.
- O comando \`/ipa\` prepara tudo sem modelo no meio; o botão "Gerar IPA" fica no painel Ambiente, do lado do "Gerar APK".`,
      files: [
        {
          path: "ferramentas-do-xclaude.md",
          content: `# Ferramentas MCP do xclaude (bmdragos/xclaude)

Servidor MCP em Swift, JSON-RPC 2.0 por stdio. Requer macOS 13+ e
Xcode Command Line Tools. No Kaname Code ele roda no runner macOS
do GitHub Actions (workflow gerado pela ferramenta construir_ipa)
ou num Mac do usuário via Mint.

## Projeto
- create_project(name, path?, bundle_id?) — cria app SwiftUI novo
- init_project(path?, name?) — gera o xclaude.toml de um pacote Swift
- get_config(path?) — configuração resolvida do projeto
- update_config(key, value, path?) — muda valor do xclaude.toml

## Build e deploy
- build_start(platform?, configuration?, path?, clean?) — build em
  segundo plano (iOS, iOSSimulator, macOS, tvOS, visionOS…)
- build_status(job_id?) / build_logs(job_id, lines?, clear?) /
  build_cancel(job_id)
- deploy / run / watch / stop_watch — instala e abre no simulador,
  aparelho ou macOS
- list_simulators(platform?, booted_only?) / list_devices /
  reset_simulator

## Assinatura
- discover_signing(force_refresh?) — identidades e profiles do Mac
- get_signing_status
- configure_signing(team?, apply?, path?) — descobre e aplica a
  melhor configuração de assinatura

## Debug e testes
- screenshot / get_logs / get_crash_logs / diagnose(path?) / test

## Capabilities e scaffolding
- add_capability(capability, path?, value?, platform?) /
  remove_capability / list_capabilities — 61 capabilities
  (push-notifications, app-groups, icloud, healthkit, camera,
  sign-in-with-apple, associated-domains…)
- add_dependency / generate_icon / add_model (SwiftData) /
  add_extension (widget etc.) / generate_api_client

## Distribuição
- archive(path?, export_method?, output?) — build release + .ipa
  assinado (development, ad-hoc, app-store, enterprise)
- validate(path?, strict?) — valida .app/.ipa para a App Store
- upload(path, ...) — envia para o App Store Connect/TestFlight

## App Store Connect (asc_*)
asc_configure, asc_status, asc_list_devices, asc_register_device,
asc_list_profiles, asc_create_profile, asc_delete_profile,
asc_download_profile, asc_regenerate_profile, asc_list_certificates,
asc_create_certificate, asc_revoke_certificate, asc_list_apps,
asc_list_bundle_ids, asc_create_bundle_id, asc_create_app,
asc_list_builds, asc_list_groups, asc_create_group,
asc_add_build_to_group, asc_list_testers, asc_add_tester,
asc_remove_tester, asc_set_whats_new

## Info
- get_version — versão do binário xclaude em execução
`,
        },
        {
          path: "instalacao-no-mac.md",
          content: `# Instalar o xclaude num Mac

Requisitos: macOS 13+ e Xcode Command Line Tools. Para aparelho
físico, conta de desenvolvedor Apple com provisioning profiles.

## Via Mint (recomendado)

\`\`\`bash
brew install mint
mint install bmdragos/xclaude
\`\`\`\`

Instala \`xclaude\` e \`swift-bundler\` em \`~/.mint/bin/\`
(a primeira vez compila as dependências: 3–5 minutos).

## Do código-fonte

\`\`\`bash
git clone https://github.com/bmdragos/xclaude.git
cd xclaude
swift build -c release
# binários em .build/release/xclaude e .build/release/swift-bundler
\`\`\`\`

## Ligar no Claude Code

Em \`~/.claude/settings.json\` (ou \`.claude/settings.json\` do projeto):

\`\`\`json
{
  "mcpServers": {
    "xclaude": {
      "command": "~/.mint/bin/xclaude"
    }
  }
}
\`\`\`\`

Reinicia o Claude Code e pede, por exemplo: "cria um app iOS
chamado TaskMaster e roda no meu iPhone". O xclaude cria a
estrutura, gera Package.swift e xclaude.toml, descobre a
assinatura, compila e instala — sem abrir o Xcode.

## Sem Mac

No Kaname Code, a ferramenta construir_ipa (plugin @xclaude,
comando /ipa) gera o workflow que faz o mesmo num runner macOS do
GitHub Actions. O IPA assinado exige certificado + provisioning
profile nos segredos do repositório — o COMO-GERAR-O-IPA.md
gerado junto explica o passo a passo.
`,
        },
      ],
    },
    enabled: true,
    pinned: false,
  },
];

/** Ferramentas reais dos plugins pré-instalados, expostas ao modelo. */
export const BUILTIN_TOOLS: ToolDef[] = [
  {
    type: "function",
    function: {
      name: "recortar_imagem",
      description:
        "[plugin @recorta-e-cola] Recorta um retângulo de uma imagem anexada/gerada, pixel a pixel, idêntico ao original. Coordenadas em % da imagem (x,y = canto superior esquerdo). Devolve o nome do recorte para usar em colar_imagem.",
      parameters: {
        type: "object",
        properties: {
          imagem: { type: "string", description: "nome do anexo/imagem (ou 'ultima' para a mais recente)" },
          x: { type: "number", description: "x do canto superior esquerdo, em % (0-100)" },
          y: { type: "number", description: "y do canto superior esquerdo, em % (0-100)" },
          largura: { type: "number", description: "largura do recorte, em % da imagem" },
          altura: { type: "number", description: "altura do recorte, em % da imagem" },
          nome: { type: "string", description: "nome do recorte gerado (ex.: personagem.png)" },
        },
        required: ["x", "y", "largura", "altura"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "colar_imagem",
      description:
        "[plugin @recorta-e-cola] Cola uma imagem (recorte, anexo ou gerada) sobre outra imagem base, sem deformar, na posição pedida (x/y em % = centro do item colado).",
      parameters: {
        type: "object",
        properties: {
          base: { type: "string", description: "nome da imagem base (ou 'ultima')" },
          item: { type: "string", description: "nome da imagem a colar (recorte/anexo/gerada)" },
          x: { type: "number", description: "x do centro do item, em % da base (0-100)" },
          y: { type: "number", description: "y do centro do item, em % da base (0-100)" },
          largura: { type: "number", description: "largura do item, em % da largura da base" },
          opacidade: { type: "number", description: "opacidade 0-1 (padrão 1)" },
          nome: { type: "string", description: "nome do resultado (ex.: montagem.png)" },
        },
        required: ["item", "x", "y"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "copiar_imagem",
      description:
        "[plugin @recorta-e-cola] Duplica uma imagem anexada/gerada de jeito idêntico, para baixar ou reutilizar.",
      parameters: {
        type: "object",
        properties: {
          imagem: { type: "string", description: "nome da imagem (ou 'ultima')" },
          nome: { type: "string", description: "nome da cópia" },
        },
        required: [],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "olhar_anexo",
      description:
        "[plugin @olhos] Pede a um modelo de visão para analisar as imagens/vídeos anexados e responder uma pergunta específica sobre eles (texto, cores, posição de um item em % etc.).",
      parameters: {
        type: "object",
        properties: {
          pergunta: { type: "string", description: "o que você precisa saber do anexo" },
        },
        required: ["pergunta"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "gerar_imagem",
      description:
        "[plugin @gerar-imagem] Gera uma imagem de verdade com modelo de imagem do OpenRouter a partir de um prompt detalhado (em inglês funciona melhor).",
      parameters: {
        type: "object",
        properties: {
          prompt: { type: "string", description: "descrição detalhada da imagem a gerar" },
          nome: { type: "string", description: "nome do arquivo gerado (ex.: logo.png)" },
        },
        required: ["prompt"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "codigo_para_video",
      description:
        "[plugin @codigo-para-midia] Transforma código em vídeo: terminal rosa digitando o código linha a linha (WebM para tocar/baixar).",
      parameters: {
        type: "object",
        properties: {
          codigo: { type: "string", description: "o código completo a mostrar no vídeo" },
          titulo: { type: "string", description: "título curto do vídeo" },
        },
        required: ["codigo"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "texto_para_audio",
      description:
        "[plugin @codigo-para-midia] Narra um texto em português com modelo de áudio do OpenRouter (explicação do código, roteiro etc.).",
      parameters: {
        type: "object",
        properties: {
          texto: { type: "string", description: "texto a narrar, como fala natural" },
          nome: { type: "string", description: "nome do áudio (ex.: explicacao.mp3)" },
        },
        required: ["texto"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "construir_ipa",
      description:
        "[plugin @xclaude] Prepara o build iOS de verdade com o xclaude (bmdragos/xclaude): monta o projeto no formato dele no ambiente (xclaude.toml + Package.swift + SwiftUI, usando o existente se houver), gera o workflow macOS do GitHub Actions que instala o xclaude do repositório oficial e chama as ferramentas MCP dele (diagnose, build de simulador e archive gerando o .ipa assinado quando há certificado nos segredos do repo) e, com destino=github, commita tudo no repo do chat para o Actions compilar. O xclaude só roda em Mac — quem compila é o Actions, não o navegador. Sem certificado da Apple não existe IPA instalável: o workflow entrega o app de simulador e o passo a passo, sem fingir.",
      parameters: {
        type: "object",
        properties: {
          destino: {
            type: "string",
            enum: ["ambiente", "github"],
            description:
              "github = commita projeto + workflow no repo do chat (Actions compila); ambiente = só gera os arquivos no ambiente interno",
          },
          nome_app: {
            type: "string",
            description: "nome do app iOS (só letras, ex.: KanameCode) — usado se o projeto for criado agora",
          },
          bundle_id: {
            type: "string",
            description: "bundle id (ex.: com.exemplo.meuapp) — opcional, derivado do nome se vazio",
          },
        },
        required: [],
      },
    },
  },
];

export const BUILTIN_TOOL_NAMES = new Set(BUILTIN_TOOLS.map((t) => t.function.name));
