# Kaname Code 🩷

Assistente de programação em estilo terminal, em português: fundo preto estilo
Claude Code, detalhes rosa e um marshmallow rosa 2D minimalista de mascote.
Usa os modelos do [OpenRouter](https://openrouter.ai) que **você** escolher —
nenhum modelo entra sozinho, e o fallback só troca quando um modelo esgota
(limite de tokens/rate limit, sem créditos, contexto esgotado, modelo
removido ou provedor sem capacidade), continuando de onde parou com o
`context.md` da sessão.

O Kaname Code existe em três formas, todas neste repositório:

| Forma | Onde | Para quê |
|---|---|---|
| **CLI** | `src/` | Usar no terminal ou no **Termux** com o comando `kaname` |
| **Web** | `web/` | Abrir no navegador, sem instalar nada |
| **APK Android** | `android/` + workflow | App instalável gerado pelo GitHub Actions |

## Instalar no Termux (Android)

```bash
pkg update && pkg install -y git nodejs
git clone https://github.com/chaeeeeeeerim/Kaname-Code.git
cd Kaname-Code
./install.sh
kaname token
kaname
```

O `install.sh` detecta o Termux, instala o Node se faltar e coloca o comando
`kaname` no seu PATH. Sem dependências externas: só Node.js 18 ou mais novo.

## Instalar no Linux / macOS

```bash
git clone https://github.com/chaeeeeeeerim/Kaname-Code.git
cd Kaname-Code
./install.sh
kaname token
kaname
```

Se preferir manualmente: `npm install -g .` dentro da pasta do projeto.

## Configurar o token do OpenRouter

Pegue sua chave em <https://openrouter.ai/keys> e configure pelo terminal:

```bash
kaname token              # interativo, a chave não aparece enquanto digita
kaname token set <chave>  # direto, sem perguntar
kaname token show         # mostra mascarado (sk-or-...1234)
kaname token remove       # apaga a chave salva
kaname config             # mostra a configuração (sem vazar segredo)
kaname doctor             # testa se a chave funciona no OpenRouter
kaname update             # baixa a versão mais nova do GitHub e reinstala
```

A chave fica em `~/.config/kaname-code/config.json` com permissão `600`
(só você lê). Também funciona com a variável de ambiente
`OPENROUTER_API_KEY`, que tem prioridade. **Nunca** commite sua chave.

Na versão web/APK, cole a chave no painel de configurações (⚙ / `/token`);
ela fica só no armazenamento local do aparelho e só é enviada para
`openrouter.ai`.

## Usar

```bash
kaname                    # abre o chat no terminal
kaname "explica esse erro pra mim"   # pergunta única
kaname --help
```

Dentro do chat:

| Comando | O que faz |
|---|---|
| `/ajuda` | Lista os comandos |
| `/modelos` | Catálogo do OpenRouter: buscar e trocar de modelo |
| `/modelo <id>` | Troca direto para um modelo |
| `/fallback` | Ver/adicionar/remover a cadeia de reserva (só modelos seus) |
| `/modo` | padrão · `roblox` (Luau) · `web` · `revisor` · `professor` |
| `/sistema` | Editar o system prompt |
| `/login` | Login do GitHub por código (github.com/login/device) |
| `/repo` | Escolher o repositório da sessão |
| `/arquivos` `/branches` `/commits` | Ler o repositório direto |
| `/plugins` `/skills` `/connectors` | Gerenciar extensões |
| `/anexar <caminho>` | Anexar arquivo, imagem ou vídeo |
| `/contexto` | Ver o `context.md` da sessão |
| `/compactar` | Resumir a conversa |
| `/sair` | Sair |

Com um repositório escolhido, o modelo ganha ferramentas `github_*` de
verdade: listar/ler/buscar arquivos, ver e criar branches, ver commits e
diffs, escrever/editar/mover/apagar arquivos commitando, abrir PR e issue.
Repositório vazio é inicializado pelo primeiro arquivo criado. Ler repo
público funciona sem login; escrever exige `/login`.

## Plugins `@`, Skills `&`, Connectors `#`

- **Plugin** — instale de um repositório do GitHub e use com `@nome`:
  ```
  instala dono/repo como plugin
  @nome faz um sistema de combate
  ```
  Aguenta plugins pesados (até ~7,5 MB / 1000 arquivos) e tem reinstalar
  preservando ligado/desligado e fixado (`/plugins reinstalar @nome`).
- **Skill** — formato `SKILL.md`; instalar um repo importa as skills dele.
  Use com `&nome`. Dá para criar uma local com `/skills criar <nome>`.
- **Connector** — servidor MCP (HTTP): configure URL e token, teste a
  conexão e use com `#nome`; o modelo chama as ferramentas do servidor.

Pré-instalados: `@recorta-e-cola`, `@olhos` (visão para modelo sem olhos),
`@gerar-imagem` e `@codigo-para-midia`. Gerar imagem/áudio consome créditos
do OpenRouter; os limites de cada um são avisados na hora, sem fingir.

## Gerar o APK pelo GitHub Actions

O workflow [`.github/workflows/build-apk.yml`](.github/workflows/build-apk.yml)
compila um **APK debug instalável** (WebView com a interface de `web/`):

1. Abra a aba **Actions** do repositório.
2. Escolha **Build APK** → **Run workflow** (ou só faça push na `main`).
3. Quando terminar, baixe o artifact **`kaname-code-debug-apk`** e instale
   o `app-debug.apk` no celular (pode ser preciso permitir instalar de
   fontes desconhecidas).

É APK de debug: ótimo para uso próprio, não é build de loja.

## Versão web

Quem já instalou o comando abre a interface web direto do Termux/terminal:

```bash
kaname web
```

Isso serve a pasta `web/` só neste aparelho (`127.0.0.1`) e mostra o
endereço para abrir no navegador — sem caçar o `index.html` nos arquivos.
Para parar, aperte Ctrl+C no terminal. Se a porta padrão (8765) estiver
ocupada, escolha outra: `kaname web 8766`.

Sem o comando instalado, abra `web/index.html` no navegador ou sirva a pasta:

```bash
npx serve web   # ou qualquer servidor estático
```

A versão web (a mesma interface que vai dentro do APK) tem paridade com o
app: terminal preto/rosa com marshmallow 2D, **chats separados** salvos no
aparelho (cada um com histórico, repo+branch e `context.md` próprios),
galeria com todos os modelos do OpenRouter e fallback editável, **GitHub**
(login por código quando o navegador permite, ou token pessoal; escolher
repo por chat; ferramentas `github_*` para o modelo ler, escrever e
commitar), plugins `@`, skills `&` e connectors MCP `#` (instalar de
repositório, reinstalar, fixar, autocomplete), anexos de arquivo/imagem/
vídeo analisados por modelo de visão e comandos `/ajuda`, `/modelos`,
`/arquivos`, `/branches`, `/commits`, `/contexto` etc. Chave do OpenRouter
e token do GitHub ficam só no armazenamento local do aparelho.

## Estrutura

```
src/        CLI em Node.js (zero dependências)
web/        interface web (terminal preto/rosa, marshmallow 2D)
android/    app Android mínimo (WebView) que empacota web/
.github/    workflow que gera o APK
install.sh  instalador para Termux, Linux e macOS
agents.md   instruções do projeto (preservado)
```

## Limites honestos

- Streaming, tool calling, login do GitHub e instalação de plugins dependem
  da sua chave/login e da rede; sem chave, o app avisa em vez de fingir.
- Connector MCP: endpoint HTTP funciona; servidor SSE puro não é suportado
  no CLI (erro claro). Na web, CORS do servidor pode bloquear — cole o
  texto da extensão manualmente quando isso acontecer.
- `@recorta-e-cola` recorta texto e PPM sem dependências; PNG/JPEG pede
  conversão. Vídeo usa ffmpeg se existir para extrair um frame.
- O APK é debug e a interface web dentro dele guarda o token só no aparelho.

## Licença

[MIT](LICENSE)
