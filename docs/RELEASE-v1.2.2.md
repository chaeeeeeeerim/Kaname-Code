# Kaname Code v1.2.2

Source completo e atualizado publicado neste repositório, com os
executáveis recompilados a partir dele e o ZIP do código-fonte.

## O que entrou desde a versão antiga do repo

- **Núcleo Rust compilado para WebAssembly**: busca em pacotes de
  extensões com índice residente, relevância de arquivos, CRC32 do ZIP,
  base64 do GitHub e busca fuzzy, com fallback em JS idêntico.
- **App Preferences**: tema claro/escuro, Liquid Glass
  ligável/desligável (desligado remove o desfoque de verdade) e cor de
  destaque personalizada além do rosa, salvo entre aberturas.
- **Ícone do APK que muda com a cor**: 8 cores prontas do App
  Preferences viram o ícone na tela inicial sem fechar o app; cor
  personalizada fora das prontas usa a mais próxima, com aviso no app.
  Alguns launchers tiram o atalho da tela inicial quando o ícone troca;
  o ícone novo fica na gaveta de apps para arrastar de volta.
- **Pré-voo da cadeia de fallback**: antes de começar, o app pula
  modelos fora do catálogo, sem chave, sem ferramentas, batch, roteador
  free e duplicados, com um resumo único; cooldown de modelo que
  falhou, orçamento de tentativas/tempo, erro classificado com nome
  certo, adaptação silenciosa de parâmetros e botão **Continuar a
  tarefa**. A cadeia salva não é apagada nem reordenada sem confirmação.
- **Símbolo da Kaname desenhado** no lugar do marcador antigo do agente,
  na cor do App Preferences, inclusive nas mensagens antigas.
- Duas abas (Kaname / Kaname Code), biblioteca de provedores com chave
  por provedor, extensões com ferramentas reais e carregamento sob
  demanda, ambiente interno por conversa, artefatos no app, Kaname
  Magically Mini 1 local, balões de chat levemente arredondados e
  otimizações anti-travamento (streaming agrupado, cache de markdown,
  janela de mensagens).
- CLI/Termux preservados e atualizados para a 1.2.2 (`kaname token`,
  `kaname doctor`, `kaname update`, `kaname web` servindo o bundle novo
  quando compilado, com a web legada como fallback). `agents.md`
  preservado como estava.

## Arquivos desta release

| Arquivo | Tamanho | SHA-256 |
|---|---:|---|
| `kaname-code-space-debug.apk` | 2.607.908 bytes | `ae10088596a6033acd6b54b028e202c7f63f20fcbbbdb718c3ec915188223e74` |
| `kaname-code-windows.exe` | 13.501.440 bytes | `4e03a3b2ac7549366ea7d2c5cae59daa72175f1ab7466ccdcdf3982cb4585f15` |
| `kaname-code-source-v1.2.2.zip` | ver página da release | ver página da release |

O ZIP do source é exatamente a árvore publicada na `main` nesta versão,
com `MANIFEST.sha256` dentro para conferir cada arquivo. Sem chaves,
tokens, conversas, banco de dados ou dados pessoais — varredura de
segredos feita antes de publicar.

## Instalação

- **Android**: instale o APK por cima da versão anterior (mesma
  assinatura, `com.kaname.code`, versionName 1.2.2 / versionCode 5),
  sem desinstalar. Depois troque a cor em Configurações → App
  Preferences e confira o ícone mudando na gaveta/tela inicial.
- **Windows**: abra o EXE. Ele começa vazio, com ícone rosa fixo.

## Limites honestos

- O EXE **não tem assinatura digital**: o SmartScreen pode alertar na
  primeira abertura.
- A **Kaname como modelo selecionável está indisponível** no APK, no
  EXE e na CLI: ela depende do servidor da versão hospedada (Space) e
  aparece marcada como indisponível. Ninguém se passa por ela.
- Cor personalizada do ícone do APK usa a cor pronta mais próxima das 8
  pré-geradas (limite do Android para ícones de launcher).
- Sem IPA nesta release: iOS instalável exige Mac/Xcode e certificado
  Apple; o `@xclaude` no app gera o projeto e o workflow.
- Leitura web e login do GitHub por código no APK/EXE podem esbarrar em
  CORS; token pessoal do GitHub funciona e fica só no aparelho.
