# Kaname Code

Assistente de programação em estilo terminal, em português: visual estilo
Claude Code, acento rosa por padrão (personalizável), Liquid Glass,
modelos de vários provedores com fallback na ordem que **você** escolher —
nenhum modelo entra na cadeia sozinho.

**Versão atual: 1.2.2** — source completo e atualizado, com APK Android e
EXE Windows na [release v1.2.2](https://github.com/chaeeeeeeerim/Kaname-Code/releases/tag/v1.2.2)
junto do ZIP do código-fonte. Notas: [`docs/RELEASE-v1.2.2.md`](docs/RELEASE-v1.2.2.md).

## Formas do app

| Forma | Onde | Para quê |
|---|---|---|
| **APK Android** | release + `android/` + `standalone/` | App instalável, ícone que muda com a cor do App Preferences |
| **EXE Windows** | release + `windows/` + `standalone/` | App de janela única (Edge app mode), ícone rosa |
| **CLI / Termux** | `src/` + `install.sh` | Comando `kaname` no terminal, `kaname web` abre a interface local |
| **Source do Space** | `space/` | Cliente, servidor, migrações e núcleo Rust/WASM da versão hospedada |
| **Web legada** | `web/` | Interface web antiga, mantida como fallback do `kaname web` |

## O que tem na 1.2.2

- **Núcleo Rust compilado para WebAssembly** (`space/rust/`): busca dentro
  dos pacotes de extensões com índice residente, relevância de arquivos,
  CRC32 do ZIP, base64 do GitHub e busca fuzzy. A casca visual continua
  web; se o WASM falhar, um fallback em JS idêntico assume.
- **App Preferences** (Configurações): tema claro/escuro, Liquid Glass
  ligável/desligável (desligado remove o desfoque de verdade) e cor de
  destaque personalizada além do rosa, salvo entre aberturas. No APK, a
  cor também muda o ícone na tela inicial (8 cores prontas; cor
  personalizada usa a pronta mais próxima, com aviso no app).
- **Fallback sem cascata**: pré-voo da cadeia antes de começar (pula
  modelo fora do catálogo, sem chave, sem ferramentas, batch, roteador
  free e duplicados, com um resumo único), cooldown de modelo que
  falhou, orçamento de tentativas/tempo, classificação certa de cada
  erro, adaptação silenciosa de parâmetros e botão **Continuar a
  tarefa** quando algo não termina. A cadeia salva nunca é apagada nem
  reordenada sem você confirmar.
- **Símbolo da Kaname desenhado** (SVG, na cor do App Preferences) como
  marcador do agente nas linhas de ferramenta/skill/artefato, no perfil
  das respostas e durante o streaming — inclusive nas mensagens antigas.
- Duas abas (Kaname limitada e Kaname Code completa), biblioteca de
  provedores (OpenRouter, Groq, Hugging Face, OpenAI, Anthropic, Google
  AI Studio e provedor personalizado, cada um com sua chave), plugins
  `@`, skills `&` e connectors MCP `#` com ferramentas reais chamáveis,
  GitHub com ferramentas `github_*`, ambiente interno por conversa,
  artefatos dentro do app, Kaname Magically Mini 1 (modelo local) e
  exportação do código-fonte completo em ZIP pelas Configurações.

## Baixar e instalar (release)

- **Android**: baixe `kaname-code-space-debug.apk` da release e instale
  (pode precisar permitir fontes desconhecidas). Ele instala por cima
  das versões anteriores da mesma linha, sem desinstalar.
- **Windows**: baixe `kaname-code-windows.exe` e abra. Ele não tem
  assinatura digital, então o SmartScreen pode alertar na primeira vez
  ("Mais informações" → "Executar assim mesmo").
- **Source**: `kaname-code-source-v1.2.2.zip` é exatamente esta árvore,
  com `MANIFEST.sha256` para conferir arquivo por arquivo.

Os dois executáveis começam vazios: nenhuma chave, conversa ou dado vai
dentro deles. Suas chaves ficam só no aparelho.

## CLI no Termux / Linux / macOS

```bash
git clone https://github.com/chaeeeeeeerim/Kaname-Code.git
cd Kaname-Code
bash install.sh
kaname token     # cola a chave do OpenRouter (oculta)
kaname doctor    # testa se a chave funciona, sem mostrar a chave
kaname           # abre o chat no terminal
kaname web       # interface web local em http://127.0.0.1:8765
kaname update    # baixa a versão mais nova da main e reinstala
```

Sem git, baixe o ZIP do repositório (ou o ZIP da release), extraia e rode
`bash install.sh` dentro da pasta — usar `bash` explicitamente porque a
extração do ZIP pode perder o bit executável. A CLI não tem dependências
externas: só Node.js 18+. A chave fica em
`~/.config/kaname-code/config.json` (permissão `600`) ou na variável
`OPENROUTER_API_KEY`. **Nunca** commite sua chave.

Comandos dentro do chat: `/ajuda`, `/modelos`, `/modelo <id>`,
`/fallback`, `/modo`, `/sistema`, `/login`, `/repo`, `/arquivos`,
`/branches`, `/commits`, `/plugins`, `/skills`, `/connectors`,
`/anexar <caminho>`, `/contexto`, `/compactar`, `/sair`.

O `kaname web` serve o bundle standalone compilado
(`standalone/app/dist/`) se ele existir; sem ele, serve a interface
legada de `web/`. Só escuta em `127.0.0.1`; Ctrl+C para.

## Compilar o APK / EXE a partir do source

Requer bun, Python 3 com Pillow e, para o APK, JDK 17 + Android SDK +
Gradle 8.7; para o EXE, Go 1.23+.

```bash
sh standalone/build-apk.sh   # -> android/app/build/outputs/apk/debug/app-debug.apk
sh standalone/build-exe.sh   # -> kaname-code-windows.exe
```

O `standalone/sync-standalone.py` gera o app sem servidor a partir de
`space/` (storage local IndexedDB no lugar das actions do servidor) e o
`standalone/make-icons.py` gera os ícones (PNGs legados, ICO) a partir do
mesmo símbolo que o app usa por dentro — por isso esses binários não são
commitados. As duas imagens `.webp` do Space viajam como `.b64`
(`space/icon.webp.b64`, `space/client/src/assets/marshmallow.webp.b64`)
e o sync decodifica de volta antes de compilar.

**Assinatura do APK**: a release oficial é assinada com a chave debug do
autor (é o que permite instalar por cima). Um build local usa a chave
debug da sua máquina e pode exigir desinstalar antes — desinstalar apaga
os dados locais do app.

O workflow `.github/workflows/build-apk.yml` que já estava no repo
continua gerando um APK debug no GitHub Actions (aba Actions →
**Build APK** → Run workflow, ou push na `main`), mas ele ainda empacota
a interface legada de `web/` dentro do app Android novo: a integração
que publica este repo não tem permissão para alterar arquivos de
workflow (403), então o workflow atualizado — que compila o bundle
standalone a partir de `space/` — está em
[`workflow/build-apk.yml`](workflow/build-apk.yml) para ser movido para
`.github/workflows/` por quem tiver acesso de escrita a workflows. O
APK oficial da release é o compilado do bundle atual, não o do workflow
antigo.

## Estrutura

```
src/          CLI em Node.js (zero dependências) — Termux/terminal
web/          interface web legada (fallback do kaname web)
space/        source completo da versão hospedada (cliente, servidor,
              migrações drizzle/, núcleo Rust em rust/)
standalone/   build do app sem servidor (sync, ícones, scripts APK/EXE)
android/      app Android (WebView + ponte nativa, ícone por cor)
windows/      app Windows em Go (embute o bundle standalone)
docs/         notas de release
agents.md     instruções do projeto (preservado)
install.sh    instalador para Termux, Linux e macOS
```

## Limites honestos

- **A Kaname como modelo selecionável só existe na versão hospedada**
  (Space), porque depende do servidor dela. No APK, no EXE, na CLI e
  neste repo ela aparece marcada como **indisponível** — ninguém se
  passa por ela e nenhum outro modelo responde no lugar dela em
  silêncio; se ela estiver na cadeia, o fallback passa para o próximo.
- O EXE não tem assinatura digital: SmartScreen pode alertar. Uma conta
  de desenvolvedor da Microsoft Store, sozinha, não assina um `.exe`
  solto; o caminho sem alerta é pacote MSIX publicado na Store.
- Não há IPA nesta release: binário iOS instalável exige Mac/Xcode e
  certificado Apple. O plugin `@xclaude` dentro do app gera o projeto
  iOS e o workflow de build, sem fingir um IPA pronto.
- No APK/EXE, leitura web e login do GitHub por código podem esbarrar em
  CORS dependendo do serviço; token pessoal do GitHub funciona e fica só
  no aparelho.
- O Kaname Magically Mini 1 é um modelo local sobre base aberta
  quantizada (Qwen2.5-Coder-0.5B / SmolLM2-360M na variante Mini), não
  pesos treinados do zero; exemplos de treino viram memória de exemplos
  e dataset, e as respostas dele vêm do próprio modelo local.
- Fora desta publicação, de propósito: chaves/tokens, conversas, banco
  de dados, notas pessoais de desenvolvimento e metadados de mídia.
  Nada disso está no repo nem no ZIP da release.

## Licença

[MIT](LICENSE)
