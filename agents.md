# agents.md

Este arquivo guia agentes de IA (como o Kaname Code) que trabalham neste repositório.

## Contexto do projeto

- Repositório: `chaeeeeeeerim/Kaname-Code`
- Branch padrão: `main`
- Linguagem: não definida ainda (repo vazio)

## Como trabalhar aqui

1. **Leia antes de escrever.** Nunca crie ou edite arquivos sem primeiro verificar o que já existe no repo.
2. **Commit pequeno e descritivo.** Mensagens no formato `tipo: descrição curta` (ex.: `feat: adiciona tela de login`, `fix: corrige erro de validação`).
3. **Não quebre a build.** Se houver testes ou lint, rode antes de commitar.
4. **Se não souber o caminho de um arquivo, liste o repositório primeiro.** Não invente caminhos.

## Padrões de código

- Tipos de verdade: sem `any` preguiçoso.
- Erros tratados, nunca engolidos.
- Nomes que explicam o que o código faz.
- Nada de código morto nem comentário mentindo.
- Segredo só em variável de ambiente.

## Quando pedir ajuda ao usuário

- Se o GitHub estiver com erro de conflito (concurrent modification).
- Se precisar de credenciais, chaves de API ou segredos.
- Se a tarefa exigir decisão de produto (design, fluxo de negócio).


## Build Android / APK (obrigatório)

Estas instruções são especialmente importantes para qualquer agente que altere o app Android, os arquivos web empacotados ou o workflow de APK.

### Configuração que não pode ser removida

- O projeto Android fica em `android/`; o módulo é `:app`.
- O projeto usa Android Gradle Plugin `8.5.2`, Gradle `8.7`, JDK `17`, `compileSdk 34` e Android Build Tools `34.0.0`.
- O workflow oficial é `.github/workflows/main.yml`.
- O APK gerado é `android/app/build/outputs/apk/debug/app-debug.apk`.
- O APK de debug usa a chave de debug automática do Gradle. Não exigir keystore de release, senha ou secrets para esse workflow.

### Regra crítica do Android SDK

**Nunca** configure `android-actions/setup-android@v3` sem o campo `packages`. O valor padrão dessa action inclui o pacote antigo `tools`, que foi removido e causa:

```text
Warning: Failed to find package 'tools'
sdkmanager failed with exit code 1
```

Use explicitamente:

```yaml
- name: Instalar Android SDK
  uses: android-actions/setup-android@v3
  with:
    packages: "platform-tools platforms;android-34 build-tools;34.0.0"
```

Não adicione `tools` à lista. Não substitua essa lista pelo default da action.

### Sequência correta para compilar e validar

Antes de afirmar que o APK está pronto, execute a sequência equivalente a:

```sh
test -d web
test -d android
test -d android/app
test -d "$ANDROID_HOME/platforms/android-34"
test -d "$ANDROID_HOME/build-tools/34.0.0"

mkdir -p android/app/src/main/assets/web
cp -r web/. android/app/src/main/assets/web/
test -n "$(find android/app/src/main/assets/web -type f -print -quit)"

gradle -p android assembleDebug --stacktrace
test -s android/app/build/outputs/apk/debug/app-debug.apk
```

No GitHub Actions, use JDK 17 e Gradle 8.7. Preserve o passo de upload do artefato com o caminho exato acima.

### Regras para agentes que mexem no build

1. Leia `.github/workflows/main.yml`, `android/build.gradle`, `android/settings.gradle` e `android/app/build.gradle` antes de alterar a configuração.
2. Não troque versões de JDK, Gradle, Android Gradle Plugin, SDK ou Build Tools isoladamente. Verifique a compatibilidade entre elas.
3. Não remova o campo `packages` nem introduza o pacote legado `tools`.
4. Não considere o build validado só porque YAML está correto ou porque a instalação do SDK passou. É obrigatório observar o job chegar a **sucesso**, incluindo `Compilar APK de debug`, `Verificar APK gerado` e `Publicar o APK como artefato`.
5. Se o workflow falhar, leia o log do primeiro passo com falha e corrija a causa real. Não repita o mesmo build sem alteração.
6. Antes de encerrar uma tarefa que altere o app ou o workflow, informe o link da execução do Actions e o resultado real. Nunca diga que o APK foi gerado se o arquivo não foi verificado.
7. Ao alterar arquivos web, confirme que continuam dentro de `web/` e que são copiados para `android/app/src/main/assets/web/` antes do Gradle.
8. Preserve alterações recentes de outros agentes. Faça commits pequenos e não reverta mudanças que não fazem parte da correção.

