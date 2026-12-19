// Ambiente interno do Kaname Code  — o "computador" do agente
// dentro do app: cada conversa tem seus arquivos (workspace), onde o
// agente cria, edita, executa em teste, roda testes e constrói build
// sem sair do celular e sem precisar de repositório.
//
// O que roda de verdade aqui dentro:
// - JavaScript (código solto, arquivo.js/.mjs e testes) na caixa
//   isolada do extRuntime (Web Worker sem chaves do usuário);
// - build de site: index.html + CSS/JS locais viram UM HTML final,
//   com checagem de sintaxe de cada arquivo — o resultado abre como
//   artefato e baixa como arquivo único;
// - validação de JSON e checagem de referências quebradas.
//
// O que NÃO roda no navegador (e o app fala isso sem fingir): Python,
// shell, compilador nativo, Gradle/Xcode/EAS e CLI de computador.
// Para esses, o agente entrega o comando exato e os arquivos prontos
// para baixar em .zip e rodar no computador/Termux.

export interface WorkspaceFile {
  id: number;
  path: string;
  content: string;
  updatedAt: string;
}

export function formatWorkspaceSize(chars: number): string {
  if (chars < 1024) return `${chars} B`;
  if (chars < 1024 * 1024) return `${(chars / 1024).toFixed(1).replace(".", ",")} KB`;
  return `${(chars / (1024 * 1024)).toFixed(1).replace(".", ",")} MB`;
}

/** Normaliza caminho do ambiente: sem barra inicial, sem "..". */
export function normalizeWorkspacePath(raw: string): string | null {
  const path = raw
    .trim()
    .replace(/\\/g, "/")
    .replace(/^\.?\//, "")
    .replace(/\/{2,}/g, "/")
    .replace(/\/$/, "");
  if (!path || path.split("/").includes("..")) return null;
  if (!/^[A-Za-z0-9._\-/]+$/.test(path)) return null;
  return path;
}

export function isTestFile(path: string): boolean {
  return (
    /\.(test|spec)\.(js|mjs)$/i.test(path) ||
    /(^|\/)(testes?|__tests__)\/[^/]+\.(js|mjs)$/i.test(path)
  );
}

export function isRunnableJs(path: string): boolean {
  return /\.(js|mjs)$/i.test(path);
}

/**
 * Checagem rápida de sintaxe JavaScript sem executar: delimitadores
 * balanceados respeitando strings, template literals e comentários.
 * Erro de gramática mais fino aparece ao executar/testar de verdade
 * (caixa isolada) ou no console do artefato — aqui é o preflight.
 */
export function checkJsSyntax(code: string): string | null {
  const pairs: Record<string, string> = { ")": "(", "]": "[", "}": "{" };
  const stack: { ch: string; line: number }[] = [];
  let state: "code" | "single" | "double" | "template" | "line" | "block" = "code";
  let line = 1;
  for (let i = 0; i < code.length; i++) {
    const ch = code[i] ?? "";
    const next = code[i + 1] ?? "";
    if (ch === "\n") line++;
    if (state === "line") {
      if (ch === "\n") state = "code";
      continue;
    }
    if (state === "block") {
      if (ch === "*" && next === "/") {
        state = "code";
        i++;
      }
      continue;
    }
    if (state === "single" || state === "double" || state === "template") {
      if (ch === "\\") {
        i++;
        continue;
      }
      const closer = state === "single" ? "'" : state === "double" ? '"' : "`";
      if (ch === closer) state = "code";
      else if (ch === "\n" && state !== "template")
        return `string sem fechar na linha ${line - 1}`;
      continue;
    }
    if (ch === "/" && next === "/") state = "line";
    else if (ch === "/" && next === "*") state = "block";
    else if (ch === "'") state = "single";
    else if (ch === '"') state = "double";
    else if (ch === "`") state = "template";
    else if (ch === "(" || ch === "[" || ch === "{") stack.push({ ch, line });
    else if (ch === ")" || ch === "]" || ch === "}") {
      const top = stack.pop();
      if (!top || top.ch !== pairs[ch])
        return `delimitador "${ch}" sem abertura correspondente (linha ${line})`;
    }
  }
  if (state === "single" || state === "double" || state === "template")
    return "string/template sem fechar no fim do arquivo";
  if (state === "block") return "comentário /* sem fechar";
  const open = stack[stack.length - 1];
  if (open) return `delimitador "${open.ch}" aberto na linha ${open.line} nunca fecha`;
  return null;
}

export interface BuildReport {
  ok: boolean;
  /** HTML final de arquivo único, quando o build é de site. */
  html: string | null;
  title: string;
  lines: string[];
  errors: string[];
  warnings: string[];
}

function escapeForInlineScript(code: string): string {
  return code.replace(/<\/script>/gi, "<\\/script>");
}

function resolveRelative(fromPath: string, ref: string): string {
  const clean = ref.split(/[?#]/)[0] ?? ref;
  if (clean.startsWith("/")) return clean.replace(/^\/+/, "");
  const folder = fromPath.includes("/") ? fromPath.slice(0, fromPath.lastIndexOf("/")) : "";
  const parts = (folder ? `${folder}/${clean}` : clean).split("/");
  const out: string[] = [];
  for (const part of parts) {
    if (!part || part === ".") continue;
    if (part === "..") out.pop();
    else out.push(part);
  }
  return out.join("/");
}

/**
 * Constrói o build do ambiente: valida todos os arquivos e, havendo
 * um index.html, embute o CSS/JS locais nele, gerando o site final
 * em um arquivo HTML só (pronto para abrir como artefato ou baixar).
 */
export function buildWorkspace(files: WorkspaceFile[]): BuildReport {
  const lines: string[] = [];
  const errors: string[] = [];
  const warnings: string[] = [];
  const byPath = new Map(files.map((f) => [f.path, f]));

  lines.push(
    `Ambiente: ${files.length} arquivo(s), ${formatWorkspaceSize(files.reduce((s, f) => s + f.content.length, 0))} no total.`,
  );
  const detected = detectProject(files);
  if (detected.kind !== "desconhecido" && detected.kind !== "web") {
    lines.push(
      `Projeto detectado: ${detected.label}${detected.root ? ` em ${detected.root}/` : ""}. Para compilar o APK de verdade, usa a ferramenta construir_apk (gera o workflow do GitHub Actions) — o navegador valida e monta o projeto, o Actions compila.`,
    );
  }

  for (const file of files) {
    if (isRunnableJs(file.path)) {
      const problem = checkJsSyntax(file.content);
      if (problem) errors.push(`${file.path}: erro de sintaxe JavaScript — ${problem}`);
    }
    if (/\.json$/i.test(file.path)) {
      try {
        JSON.parse(file.content);
      } catch (err) {
        errors.push(
          `${file.path}: JSON inválido — ${err instanceof Error ? err.message : "erro de leitura"}`,
        );
      }
    }
    if (/\.py$/i.test(file.path)) {
      warnings.push(
        `${file.path}: Python não executa dentro do app — baixa o ambiente em .zip e roda no computador/Termux (python3 ${file.path}).`,
      );
    }
  }

  const index =
    byPath.get("index.html") ??
    files.find((f) => /(^|\/)index\.html$/i.test(f.path));
  let html: string | null = null;
  let title = "Build do ambiente";

  if (index) {
    title = /<title[^>]*>([^<]+)<\/title>/i.exec(index.content)?.[1]?.trim() || title;
    let built = index.content;
    let inlined = 0;

    // <link rel="stylesheet" href="style.css"> vira <style> embutido
    built = built.replace(
      /<link[^>]+href=["']([^"']+)["'][^>]*>/gi,
      (tag: string, href: string) => {
        if (/^https?:\/\//i.test(href) || href.startsWith("data:")) return tag;
        if (!/stylesheet/i.test(tag) && !/\.css($|[?#])/i.test(href)) return tag;
        const target = byPath.get(resolveRelative(index.path, href));
        if (!target) {
          warnings.push(`index.html referencia "${href}", que não existe no ambiente.`);
          return tag;
        }
        inlined += 1;
        return `<style>\n/* ${target.path} */\n${target.content}\n</style>`;
      },
    );
    // <script src="app.js"></script> vira script embutido
    built = built.replace(
      /<script([^>]*)\ssrc=["']([^"']+)["']([^>]*)>\s*<\/script>/gi,
      (tag: string, _before: string, src: string) => {
        if (/^https?:\/\//i.test(src) || src.startsWith("data:")) return tag;
        const target = byPath.get(resolveRelative(index.path, src));
        if (!target) {
          warnings.push(`index.html referencia "${src}", que não existe no ambiente.`);
          return tag;
        }
        inlined += 1;
        return `<script>\n/* ${target.path} */\n${escapeForInlineScript(target.content)}\n</script>`;
      },
    );

    if (!/<!doctype html|<html[\s>]/i.test(built)) {
      built = `<!doctype html>\n<html lang="pt-BR"><head><meta charset="utf-8">\n<meta name="viewport" content="width=device-width, initial-scale=1">\n<title>${title}</title></head>\n<body>\n${built}\n</body></html>`;
    }
    html = built;
    lines.push(
      `Build de site: ${index.path} + ${inlined} arquivo(s) local(is) embutido(s) = HTML final de ${formatWorkspaceSize(built.length)}, pronto para abrir como artefato ou baixar.`,
    );
  } else {
    const pkg = byPath.get("package.json");
    if (pkg) {
      try {
        const parsed = JSON.parse(pkg.content) as {
          scripts?: Record<string, string>;
          name?: string;
        };
        const scripts = Object.keys(parsed.scripts ?? {});
        lines.push(
          `Projeto Node detectado${parsed.name ? ` (${parsed.name})` : ""}${scripts.length > 0 ? ` com scripts: ${scripts.join(", ")}` : ""}. Scripts de computador (npm/bun) não rodam no navegador: baixa o ambiente em .zip e roda no computador/Termux, ou pede um index.html para o build virar site aqui dentro.`,
        );
      } catch {
        /* JSON inválido já virou erro acima */
      }
    } else if (files.length > 0) {
      lines.push(
        "Sem index.html no ambiente: o build validou os arquivos, mas não gerou site. Cria um index.html (com style.css/app.js do lado) que o próximo build embute tudo num HTML só.",
      );
    } else {
      lines.push("Ambiente vazio: cria arquivos primeiro (o agente escreve com as ferramentas do ambiente).");
    }
  }

  if (errors.length > 0) {
    lines.push(`Build com ${errors.length} erro(s) — corrige antes de publicar:`);
  } else if (html) {
    lines.push("Build concluído sem erros. OK");
  } else {
    lines.push("Validação concluída sem erros de sintaxe.");
  }

  return { ok: errors.length === 0, html, title, lines, errors, warnings };
}

// ---------- build de verdade: APK e afins ----------
//
// O navegador não compila APK (Gradle/Android SDK não rodam aqui) —
// e o app não finge que compila. O ambiente de verdade é: o projeto
// inteiro montado e validado aqui dentro + o workflow do GitHub
// Actions que compila o APK de verdade na nuvem (grátis, com o
// login do usuário), ou o ZIP pronto para Termux/computador.

export type ProjectKind =
  | "android-nativo"
  | "capacitor"
  | "expo"
  | "react-native"
  | "flutter"
  | "web"
  | "desconhecido";

export interface ProjectDetection {
  kind: ProjectKind;
  label: string;
  /** Pasta raiz do projeto dentro do ambiente ("" = raiz). */
  root: string;
  signals: string[];
}

function findRoot(files: WorkspaceFile[], marker: RegExp): string | null {
  const hits = files
    .filter((f) => marker.test(f.path))
    .map((f) => f.path.replace(marker, "").replace(/\/$/, ""))
    .sort((a, b) => a.length - b.length);
  return hits[0] ?? null;
}

/** Detecta o tipo de projeto pelos arquivos do ambiente. */
export function detectProject(files: WorkspaceFile[]): ProjectDetection {
  const paths = files.map((f) => f.path);
  const has = (re: RegExp) => paths.some((p) => re.test(p));
  const pkg = files.find((f) => /(^|\/)package\.json$/.test(f.path));
  const pkgText = pkg?.content ?? "";
  const signals: string[] = [];

  if (has(/(^|\/)pubspec\.yaml$/)) {
    signals.push("pubspec.yaml");
    return { kind: "flutter", label: "Flutter", root: findRoot(files, /(^|\/)pubspec\.yaml$/) ?? "", signals };
  }
  if (has(/(^|\/)android\/app\/build\.gradle/) || has(/(^|\/)settings\.gradle/) && has(/AndroidManifest\.xml$/)) {
    signals.push("projeto Gradle Android");
    if (pkgText.includes("@capacitor")) {
      return { kind: "capacitor", label: "Capacitor (web → APK)", root: findRoot(files, /(^|\/)package\.json$/) ?? "", signals };
    }
    if (pkgText.includes("react-native")) {
      return { kind: "react-native", label: "React Native", root: findRoot(files, /(^|\/)package\.json$/) ?? "", signals };
    }
    return { kind: "android-nativo", label: "Android nativo (Gradle)", root: findRoot(files, /(^|\/)settings\.gradle$/) ?? "", signals };
  }
  if (pkgText.includes('"expo"') || has(/(^|\/)app\.json$/) && pkgText.includes("expo")) {
    signals.push("expo no package.json");
    return { kind: "expo", label: "Expo / React Native", root: findRoot(files, /(^|\/)package\.json$/) ?? "", signals };
  }
  if (pkgText.includes("@capacitor")) {
    signals.push("@capacitor no package.json");
    return { kind: "capacitor", label: "Capacitor (web → APK)", root: findRoot(files, /(^|\/)package\.json$/) ?? "", signals };
  }
  if (pkgText.includes("react-native")) {
    signals.push("react-native no package.json");
    return { kind: "react-native", label: "React Native", root: findRoot(files, /(^|\/)package\.json$/) ?? "", signals };
  }
  if (has(/(^|\/)index\.html$/)) {
    signals.push("index.html");
    return { kind: "web", label: "Site/app web (vira APK com Capacitor)", root: findRoot(files, /(^|\/)index\.html$/) ?? "", signals };
  }
  return { kind: "desconhecido", label: "Projeto não reconhecido", root: "", signals };
}

export interface ApkScaffold {
  /** Arquivos para gravar no ambiente (caminho → conteúdo). */
  files: { path: string; content: string }[];
  detection: ProjectDetection;
  /** Passo a passo honesto de onde o APK é compilado. */
  instructions: string[];
}

/**
 * Monta tudo que falta para compilar o APK de verdade: workflow do
 * GitHub Actions (Java 17 + Android SDK + Gradle/Capacitor/Expo) e,
 * para projeto web, o esqueleto Capacitor. O APK sai como artefato
 * do Actions para baixar no celular.
 */
export function buildApkScaffold(
  files: WorkspaceFile[],
  appName = "Meu App",
): ApkScaffold {
  const detection = detectProject(files);
  const root = detection.root;
  const at = (path: string) => (root ? `${root}/${path}` : path);
  const out: { path: string; content: string }[] = [];
  const safeName = appName.replace(/[^A-Za-z0-9 ]/g, "").trim() || "Meu App";
  const appId = `com.kanamecode.${safeName.toLowerCase().replace(/\s+/g, "") || "app"}`;

  const workflowFor = (steps: string): string => `name: Build APK

on:
  workflow_dispatch:
  push:
    branches: [main, master]

jobs:
  build-apk:
    runs-on: ubuntu-latest
    steps:
      - name: Baixar o código
        uses: actions/checkout@v4

      - name: Java 17
        uses: actions/setup-java@v4
        with:
          distribution: temurin
          java-version: "17"

      - name: Android SDK
        uses: android-actions/setup-android@v3

${steps}
      - name: Publicar o APK
        uses: actions/upload-artifact@v4
        with:
          name: app-debug-apk
          path: "**/*.apk"
          if-no-files-found: error
`;

  const nodeSteps = `      - name: Node 20
        uses: actions/setup-node@v4
        with:
          node-version: "20"
          cache: npm
          cache-dependency-path: ${at("package-lock.json")}

      - name: Instalar dependências
        working-directory: ${root || "."}
        run: npm ci || npm install

`;

  switch (detection.kind) {
    case "android-nativo":
      out.push({
        path: ".github/workflows/build-apk.yml",
        content: workflowFor(`      - name: Compilar APK (Gradle)
        working-directory: ${root || "."}
        run: |
          chmod +x gradlew || true
          ./gradlew assembleDebug --stacktrace

`),
      });
      break;
    case "capacitor":
    case "web": {
      if (detection.kind === "web") {
        out.push(
          {
            path: at("package.json"),
            content: `${JSON.stringify(
              {
                name: safeName.toLowerCase().replace(/\s+/g, "-"),
                version: "1.0.0",
                private: true,
                scripts: {
                  build: "mkdir -p www && cp -r index.html style.css app.js www/ 2>/dev/null || cp index.html www/",
                },
                dependencies: {
                  "@capacitor/android": "^6.2.0",
                  "@capacitor/cli": "^6.2.0",
                  "@capacitor/core": "^6.2.0",
                },
              },
              null,
              2,
            )}\n`,
          },
          {
            path: at("capacitor.config.json"),
            content: `${JSON.stringify(
              { appId, appName: safeName, webDir: "www" },
              null,
              2,
            )}\n`,
          },
        );
      }
      out.push({
        path: ".github/workflows/build-apk.yml",
        content: workflowFor(`${nodeSteps}      - name: Montar a web e sincronizar o Android
        working-directory: ${root || "."}
        run: |
          npm run build --if-present
          npx cap sync android || (npx cap add android && npx cap sync android)

      - name: Compilar APK (Gradle)
        working-directory: ${at("android")}
        run: |
          chmod +x gradlew
          ./gradlew assembleDebug --stacktrace

`),
      });
      break;
    }
    case "expo":
    case "react-native":
      out.push({
        path: ".github/workflows/build-apk.yml",
        content: workflowFor(`${nodeSteps}      - name: Gerar o projeto Android (prebuild)
        working-directory: ${root || "."}
        run: npx expo prebuild --platform android --no-install || true

      - name: Compilar APK (Gradle)
        working-directory: ${at("android")}
        run: |
          chmod +x gradlew
          ./gradlew assembleDebug --stacktrace

`),
      });
      break;
    case "flutter":
      out.push({
        path: ".github/workflows/build-apk.yml",
        content: workflowFor(`      - name: Flutter
        uses: subosito/flutter-action@v2
        with:
          channel: stable

      - name: Compilar APK (Flutter)
        working-directory: ${root || "."}
        run: |
          flutter pub get
          flutter build apk --debug

`),
      });
      break;
    default:
      out.push({
        path: ".github/workflows/build-apk.yml",
        content: workflowFor(`${nodeSteps}      - name: Compilar APK
        working-directory: ${root || "."}
        run: |
          echo "Tipo de projeto não reconhecido automaticamente."
          echo "Ajuste este workflow para a sua stack (Capacitor, Expo, Gradle ou Flutter)."
          exit 1

`),
      });
  }

  out.push({
    path: at("COMO-GERAR-O-APK.md"),
    content: `# Como gerar o APK de verdade

Projeto detectado: **${detection.label}**${root ? ` (pasta \`${root}/\`)` : ""}.

O navegador do celular não compila APK — quem compila é o GitHub
Actions, de graça, com Java 17 e Android SDK de verdade.

## Caminho 1 — GitHub Actions (recomendado)

1. Este projeto precisa estar num repositório do GitHub (aba Kaname
   Code, + → escolher repo, com login feito).
2. O arquivo \`.github/workflows/build-apk.yml\` já foi gerado.
3. Commita ele junto com o projeto (o agente faz isso com as
   ferramentas github_* se você pedir "commita e gera o APK").
4. No GitHub: aba **Actions** → **Build APK** → **Run workflow**
   (ou só dar push na main).
5. Quando terminar verde, baixa o artefato **app-debug-apk** — o
   \`.apk\` instala direto no Android (permite "instalar de fontes
   desconhecidas" se ele pedir).

Se o commit do workflow for recusado por permissão, entra de novo
no GitHub pelo app (/login): o login novo pede o escopo
\`workflow\`, que é o que libera criar arquivo de Actions.

## Caminho 2 — Termux (no próprio celular)

\`\`\`bash
pkg update && pkg install nodejs-lts openjdk-17 unzip
# baixa o .zip do ambiente no painel Ambiente e descompacta
cd projeto && npm install
npx cap sync android   # ou: cd android && ./gradlew assembleDebug
\`\`\`

Compilar no Termux funciona, mas demora e consome muita RAM —
o Actions é bem mais leve para o aparelho.
`,
  });

  return {
    files: out,
    detection,
    instructions: [
      `Projeto detectado: ${detection.label}${root ? ` em ${root}/` : ""}.`,
      "Workflow .github/workflows/build-apk.yml gerado (Java 17 + Android SDK + Gradle).",
      "Com repo escolhido e login do GitHub, o agente commita tudo e o APK compila no GitHub Actions; o .apk sai como artefato app-debug-apk para baixar e instalar.",
      "Sem repo: baixa o .zip do ambiente e segue o COMO-GERAR-O-APK.md (Actions manual ou Termux).",
    ],
  };
}

/** Árvore simples de pastas para mostrar/listar o ambiente. */
export function workspaceTree(files: WorkspaceFile[]): string {
  if (files.length === 0) return "(ambiente vazio)";
  return files
    .map((f) => `- ${f.path} (${formatWorkspaceSize(f.content.length)})`)
    .join("\n");
}
