// xclaude (bmdragos/xclaude) instalado como ferramenta do Kaname Code
//
// O xclaude é um servidor MCP em Swift que cria, compila, assina e
// distribui apps iOS/macOS sem arquivos de projeto do Xcode — mas ele
// só roda em Mac (macOS 13+ com Xcode Command Line Tools). Ele NÃO
// roda no navegador do celular, e o app não finge que roda.
//
// O caminho de verdade, igual ao do APK: o agente monta o projeto
// iOS no ambiente interno (xclaude.toml + Package.swift + SwiftUI,
// no formato que o próprio xclaude gera) e a ferramenta
// `construir_ipa` gera um workflow do GitHub Actions que roda num
// runner macOS, instala o xclaude do repositório oficial e chama as
// ferramentas MCP dele de verdade (JSON-RPC por stdio):
// get_version, tools/list, get_config, diagnose, build_start
// (iOSSimulator) e — com certificado + provisioning profile nos
// segredos do repo — archive, que gera o .ipa assinado.
//
// Sem certificado da Apple não existe .ipa instalável em iPhone de
// verdade (build de aparelho exige assinatura, no xclaude e em
// qualquer ferramenta). Nesse caso o workflow compila o app de
// simulador (prova que o código compila) e avisa o que falta —
// nunca entrega um .ipa fingido.

import type { WorkspaceFile } from "./workspace";

/** Repositório oficial do xclaude (pedido do usuário). */
export const XCLAUDE_REPO = "bmdragos/xclaude";
export const XCLAUDE_URL = "https://github.com/bmdragos/xclaude";
/**
 * Commit conferido ao instalar (2026-12-16): o workflow compila
 * exatamente esta versão, cujas ferramentas MCP (build_start,
 * build_status, build_logs, archive, diagnose…) foram lidas no
 * código-fonte. Atualizar = trocar o commit aqui e rodar /ipa.
 */
export const XCLAUDE_REF = "f5080718af7a8b60e07993a2e7ac69b8493749d9";

export interface IpaScaffold {
  /** Arquivos para gravar no ambiente (caminho → conteúdo). */
  files: { path: string; content: string }[];
  /** Pasta do projeto iOS dentro do ambiente/repo ("" = raiz). */
  projectRoot: string;
  appName: string;
  bundleId: string;
  /** true quando o projeto SwiftUI foi criado agora (não existia). */
  createdProject: boolean;
  instructions: string[];
}

/** Nome de app válido para o xclaude/SwiftPM: só letras, PascalCase. */
export function sanitizeIosAppName(raw: string): string {
  const parts = raw
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .split(/[^A-Za-z]+/)
    .filter(Boolean)
    .map((p) => p.charAt(0).toUpperCase() + p.slice(1));
  const name = parts.join("");
  return name || "KanameCode";
}

function parseTomlValue(content: string, key: string): string | null {
  const match = new RegExp(`^\\s*${key}\\s*=\\s*"([^"]+)"`, "m").exec(content);
  return match?.[1] ?? null;
}

/** Script que conversa com o xclaude pelo MCP (JSON-RPC no stdio). */
function mcpDriverScript(): string {
  return `#!/usr/bin/env python3
"""Chama as ferramentas MCP do xclaude de verdade (JSON-RPC 2.0 por stdio).

Gerado pelo Kaname Code (@xclaude). Modos:
  info            initialize + tools/list + get_version + get_config + diagnose
  build-simulator build_start (iOSSimulator) + build_status/build_logs ate terminar
  archive         archive -> .ipa assinado (precisa de certificado + profile)
"""
import argparse
import glob
import json
import os
import shutil
import subprocess
import sys
import time


class Mcp:
    def __init__(self, binary):
        self.proc = subprocess.Popen(
            [binary],
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
            text=True,
            bufsize=1,
        )
        self.next_id = 0

    def _send(self, payload):
        self.proc.stdin.write(json.dumps(payload) + "\\n")
        self.proc.stdin.flush()

    def request(self, method, params=None):
        self.next_id += 1
        rid = self.next_id
        self._send({"jsonrpc": "2.0", "id": rid, "method": method, "params": params or {}})
        while True:
            line = self.proc.stdout.readline()
            if not line:
                raise RuntimeError("xclaude fechou a saida sem responder " + method)
            line = line.strip()
            if not line:
                continue
            try:
                msg = json.loads(line)
            except json.JSONDecodeError:
                print("[xclaude stdout] " + line, flush=True)
                continue
            if msg.get("id") != rid:
                continue
            if "error" in msg:
                raise RuntimeError(method + " falhou: " + json.dumps(msg["error"], ensure_ascii=False))
            return msg.get("result") or {}

    def notify(self, method):
        self._send({"jsonrpc": "2.0", "method": method})

    def call(self, name, arguments=None):
        result = self.request("tools/call", {"name": name, "arguments": arguments or {}})
        parts = []
        for item in result.get("content") or []:
            if isinstance(item, dict) and item.get("type") == "text":
                parts.append(item.get("text") or "")
        text = "\\n".join(parts).strip()
        try:
            return json.loads(text)
        except (json.JSONDecodeError, ValueError):
            return text

    def close(self):
        try:
            self.proc.stdin.close()
            self.proc.wait(timeout=10)
        except Exception:
            self.proc.kill()


def show(title, value, limit=4000):
    text = value if isinstance(value, str) else json.dumps(value, ensure_ascii=False, indent=2)
    if len(text) > limit:
        text = text[:limit] + "\\n[... cortado]"
    print("\\n== " + title + " ==\\n" + text, flush=True)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("mode", choices=["info", "build-simulator", "archive"])
    parser.add_argument("--bin", required=True, help="caminho do binario xclaude")
    parser.add_argument("--project", required=True, help="pasta do projeto (xclaude.toml)")
    parser.add_argument("--out", default="artifacts", help="pasta de saida dos artefatos")
    parser.add_argument("--export-method", default="development")
    args = parser.parse_args()

    project = os.path.abspath(args.project)
    mcp = Mcp(args.bin)
    try:
        init = mcp.request("initialize", {
            "protocolVersion": "2024-11-05",
            "capabilities": {},
            "clientInfo": {"name": "kaname-code", "version": "1.0.0"},
        })
        mcp.notify("notifications/initialized")
        show("xclaude conectado (MCP)", init)

        if args.mode == "info":
            tools = mcp.request("tools/list").get("tools") or []
            names = [t.get("name") for t in tools]
            print("\\nFerramentas MCP do xclaude: " + str(len(names)))
            print(", ".join(n for n in names if n), flush=True)
            show("get_version", mcp.call("get_version"))
            show("get_config", mcp.call("get_config", {"path": project}))
            # diagnose aponta o que falta (assinatura etc.); nao derruba o job
            show("diagnose", mcp.call("diagnose", {"path": project}))
            return 0

        if args.mode == "build-simulator":
            started = mcp.call("build_start", {
                "platform": "iOSSimulator",
                "configuration": "release",
                "path": project,
            })
            show("build_start (iOSSimulator, release)", started)
            if isinstance(started, dict) and started.get("success") is False:
                print("build_start recusou: " + str(started.get("error")), file=sys.stderr)
                return 1
            job_id = started.get("job_id") if isinstance(started, dict) else None
            if not job_id:
                print("build_start nao devolveu job_id", file=sys.stderr)
                return 1
            deadline = time.time() + 30 * 60
            status = "running"
            while time.time() < deadline:
                info = mcp.call("build_status", {"job_id": job_id})
                status = info.get("status") if isinstance(info, dict) else None
                print("build_status: " + str(status), flush=True)
                if status in ("success", "failed"):
                    break
                time.sleep(5)
            logs = mcp.call("build_logs", {"job_id": job_id, "lines": 200})
            if isinstance(logs, dict):
                for line in logs.get("lines") or []:
                    print(line, flush=True)
            if status != "success":
                print("Build de simulador falhou (status=" + str(status) + ")", file=sys.stderr)
                return 1
            apps = sorted(glob.glob(os.path.join(project, ".build", "bundler", "*.app")))
            if not apps:
                print("Build ok, mas nao achei .app em .build/bundler/", file=sys.stderr)
                return 1
            os.makedirs(args.out, exist_ok=True)
            dest = os.path.join(args.out, os.path.basename(apps[0]))
            if os.path.exists(dest):
                shutil.rmtree(dest)
            shutil.copytree(apps[0], dest)
            print("App de simulador copiado para " + dest, flush=True)
            return 0

        if args.mode == "archive":
            result = mcp.call("archive", {
                "path": project,
                "export_method": args.export_method,
                "output": os.path.abspath(args.out),
            })
            show("archive (" + args.export_method + ")", result)
            if not isinstance(result, dict) or result.get("success") is not True:
                msg = result.get("message") if isinstance(result, dict) else result
                print("archive nao gerou o IPA: " + str(msg), file=sys.stderr)
                return 1
            ipa = result.get("ipaPath") or result.get("ipa_path")
            os.makedirs(args.out, exist_ok=True)
            if ipa and os.path.isfile(ipa):
                dest = os.path.join(args.out, os.path.basename(ipa))
                if os.path.abspath(ipa) != os.path.abspath(dest):
                    shutil.copy2(ipa, dest)
                print("IPA assinado em " + dest, flush=True)
            else:
                found = sorted(glob.glob(os.path.join(args.out, "*.ipa")))
                if not found:
                    print("archive disse success, mas nao achei o .ipa", file=sys.stderr)
                    return 1
                print("IPA assinado em " + found[0], flush=True)
            return 0
    finally:
        mcp.close()
    return 0


if __name__ == "__main__":
    sys.exit(main())
`;
}

/** Workflow do GitHub Actions: runner macOS + xclaude de verdade. */
function ipaWorkflow(projectRoot: string, appName: string): string {
  const projectDir = projectRoot || ".";
  const paths = projectRoot
    ? `    paths:\n      - "${projectRoot}/**"\n      - ".github/workflows/build-ipa.yml"\n      - ".github/scripts/xclaude_mcp.py"\n`
    : `    paths:\n      - "**/*.swift"\n      - "Package.swift"\n      - "xclaude.toml"\n      - ".github/workflows/build-ipa.yml"\n      - ".github/scripts/xclaude_mcp.py"\n`;
  return `# Build IPA com o xclaude (bmdragos/xclaude), gerado pelo Kaname Code.
# O xclaude e um servidor MCP em Swift que so roda em Mac: este
# workflow roda num runner macOS, instala o xclaude do repositorio
# oficial e chama as ferramentas MCP dele (diagnose, build de
# simulador e, com certificado nos segredos, archive -> .ipa).
name: Build IPA (xclaude)

on:
  workflow_dispatch:
    inputs:
      export_method:
        description: "Metodo de exportacao do IPA (archive)"
        type: choice
        options: [development, ad-hoc, app-store, enterprise]
        default: development
  push:
    branches: [main, master]
${paths}
env:
  XCLAUDE_REPO: https://github.com/bmdragos/xclaude.git
  XCLAUDE_REF: ${XCLAUDE_REF}
  PROJECT_DIR: ${projectDir}
  APP_NAME: ${appName}
  EXPORT_METHOD: \${{ inputs.export_method || 'development' }}

jobs:
  build-ipa:
    # Runner macOS: minutos de macOS custam mais que os de Linux.
    runs-on: macos-15
    timeout-minutes: 60
    steps:
      - name: Baixar o codigo
        uses: actions/checkout@v4

      - name: Versoes do Xcode e do Swift
        run: |
          xcodebuild -version
          swift --version

      - name: Cache dos binarios do xclaude
        id: xclaude-cache
        uses: actions/cache@v4
        with:
          path: ~/.cache/xclaude-bin
          key: xclaude-\${{ env.XCLAUDE_REF }}-\${{ runner.os }}-\${{ runner.arch }}

      - name: Instalar o xclaude do repositorio oficial
        if: steps.xclaude-cache.outputs.cache-hit != 'true'
        run: |
          git clone "$XCLAUDE_REPO" /tmp/xclaude-src
          cd /tmp/xclaude-src
          git checkout "$XCLAUDE_REF"
          swift build -c release --product xclaude
          swift build -c release --product swift-bundler
          mkdir -p "$HOME/.cache/xclaude-bin"
          cp .build/release/xclaude .build/release/swift-bundler "$HOME/.cache/xclaude-bin/"

      - name: xclaude no PATH
        run: echo "$HOME/.cache/xclaude-bin" >> "$GITHUB_PATH"

      - name: xclaude MCP - versao, ferramentas, config e diagnose
        run: |
          python3 .github/scripts/xclaude_mcp.py info \\
            --bin "$HOME/.cache/xclaude-bin/xclaude" \\
            --project "$PROJECT_DIR"

      - name: xclaude MCP - compilar o app (simulador, release)
        run: |
          python3 .github/scripts/xclaude_mcp.py build-simulator \\
            --bin "$HOME/.cache/xclaude-bin/xclaude" \\
            --project "$PROJECT_DIR" \\
            --out artifacts/simulador

      - name: Publicar o app de simulador
        uses: actions/upload-artifact@v4
        with:
          name: app-ios-simulador
          path: artifacts/simulador
          if-no-files-found: warn

      # IPA assinado: so com certificado + provisioning profile nos
      # segredos do repositorio (veja COMO-GERAR-O-IPA.md). Sem eles,
      # build de aparelho nao assina e nao existe .ipa instalavel.
      - name: Importar certificado e provisioning profile
        if: env.IOS_CERTIFICATE_P12_BASE64 != ''
        env:
          IOS_CERTIFICATE_P12_BASE64: \${{ secrets.IOS_CERTIFICATE_P12_BASE64 }}
          IOS_CERTIFICATE_PASSWORD: \${{ secrets.IOS_CERTIFICATE_PASSWORD }}
          IOS_PROVISIONING_PROFILE_BASE64: \${{ secrets.IOS_PROVISIONING_PROFILE_BASE64 }}
        run: |
          CERT_PATH="$RUNNER_TEMP/certificado.p12"
          PROFILE_PATH="$RUNNER_TEMP/perfil.mobileprovision"
          KEYCHAIN_PATH="$RUNNER_TEMP/app-signing.keychain-db"
          KEYCHAIN_PASSWORD="$(uuidgen)"
          echo "$IOS_CERTIFICATE_P12_BASE64" | base64 --decode > "$CERT_PATH"
          echo "$IOS_PROVISIONING_PROFILE_BASE64" | base64 --decode > "$PROFILE_PATH"
          security create-keychain -p "$KEYCHAIN_PASSWORD" "$KEYCHAIN_PATH"
          security set-keychain-settings -lut 21600 "$KEYCHAIN_PATH"
          security unlock-keychain -p "$KEYCHAIN_PASSWORD" "$KEYCHAIN_PATH"
          security import "$CERT_PATH" -P "$IOS_CERTIFICATE_PASSWORD" -A -t cert -f pkcs12 -k "$KEYCHAIN_PATH"
          security set-key-partition-list -S apple-tool:,apple: -k "$KEYCHAIN_PASSWORD" "$KEYCHAIN_PATH"
          security list-keychains -d user -s "$KEYCHAIN_PATH" login.keychain-db
          mkdir -p "$HOME/Library/Developer/Xcode/UserData/Provisioning Profiles"
          mkdir -p "$HOME/Library/MobileDevice/Provisioning Profiles"
          cp "$PROFILE_PATH" "$HOME/Library/Developer/Xcode/UserData/Provisioning Profiles/app.mobileprovision"
          cp "$PROFILE_PATH" "$HOME/Library/MobileDevice/Provisioning Profiles/app.mobileprovision"
          security find-identity -v -p codesigning "$KEYCHAIN_PATH"

      - name: xclaude MCP - archive (gera o IPA assinado)
        if: env.IOS_CERTIFICATE_P12_BASE64 != ''
        env:
          IOS_CERTIFICATE_P12_BASE64: \${{ secrets.IOS_CERTIFICATE_P12_BASE64 }}
        run: |
          python3 .github/scripts/xclaude_mcp.py archive \\
            --bin "$HOME/.cache/xclaude-bin/xclaude" \\
            --project "$PROJECT_DIR" \\
            --out artifacts/ipa \\
            --export-method "$EXPORT_METHOD"

      - name: Publicar o IPA
        if: env.IOS_CERTIFICATE_P12_BASE64 != ''
        env:
          IOS_CERTIFICATE_P12_BASE64: \${{ secrets.IOS_CERTIFICATE_P12_BASE64 }}
        uses: actions/upload-artifact@v4
        with:
          name: app-ipa
          path: artifacts/ipa
          if-no-files-found: error

      - name: Sem certificado - o que falta para o IPA
        if: env.IOS_CERTIFICATE_P12_BASE64 == ''
        env:
          IOS_CERTIFICATE_P12_BASE64: \${{ secrets.IOS_CERTIFICATE_P12_BASE64 }}
        run: |
          echo "::notice::O app compilou no simulador (artefato app-ios-simulador)."
          echo "::notice::Para gerar o .ipa assinado, configure os segredos IOS_CERTIFICATE_P12_BASE64, IOS_CERTIFICATE_PASSWORD e IOS_PROVISIONING_PROFILE_BASE64 no repositorio (passo a passo no COMO-GERAR-O-IPA.md)."
`;
}

function ipaDoc(projectRoot: string, appName: string, bundleId: string): string {
  const where = projectRoot ? `\`${projectRoot}/\`` : "raiz do repositório";
  return `# Como gerar o IPA com o xclaude

Projeto iOS: **${appName}** (\`${bundleId}\`), em ${where}, no formato
do [xclaude](https://github.com/bmdragos/xclaude) — servidor MCP em
Swift que cria, compila, assina e distribui apps iOS/macOS sem
arquivos de projeto do Xcode. A configuração é só o \`xclaude.toml\`;
o código é SwiftUI em \`Sources/${appName}/\`.

O xclaude só roda em Mac (macOS 13+ com Xcode). No celular ele não
roda — quem compila é um runner **macOS do GitHub Actions**, com o
xclaude instalado do repositório oficial e chamado pelas ferramentas
MCP dele de verdade (\`.github/scripts/xclaude_mcp.py\` fala JSON-RPC
com o binário: \`diagnose\`, \`build_start\`, \`archive\`…).

## Caminho 1 — GitHub Actions (recomendado)

1. Este projeto precisa estar num repositório do GitHub (aba Kaname
   Code, + → escolher repo, com login feito). O agente commita tudo
   se você pedir "commita e gera o IPA".
2. No GitHub: aba **Actions** → **Build IPA (xclaude)** →
   **Run workflow** (push na main mexendo no projeto também dispara).
3. O workflow instala o xclaude, roda o \`diagnose\`, compila o app
   de simulador e publica o artefato **app-ios-simulador** — isso
   prova que o código Swift compila de verdade.
4. Com os segredos de assinatura configurados (abaixo), ele também
   roda o \`archive\` do xclaude e publica o artefato **app-ipa**
   com o \`.ipa\` assinado.

Aviso de custo: minuto de runner macOS é bem mais caro que o de
Linux nos planos do GitHub. A primeira instalação do xclaude leva
alguns minutos; depois os binários ficam em cache.

## Assinatura: o que o IPA exige

Build de aparelho exige assinatura da Apple — no xclaude e em
qualquer ferramenta. Sem certificado, **não existe .ipa instalável**
em iPhone de verdade, e ninguém deve te entregar um fingido.

Para o workflow gerar o \`.ipa\`, configure em
**Settings → Secrets and variables → Actions** do repositório:

- \`IOS_CERTIFICATE_P12_BASE64\` — certificado (.p12) em base64
- \`IOS_CERTIFICATE_PASSWORD\` — senha do .p12
- \`IOS_PROVISIONING_PROFILE_BASE64\` — provisioning profile
  (.mobileprovision) em base64, para o bundle id \`${bundleId}\`

Num Mac, para gerar os base64:

\`\`\`bash
base64 -i certificado.p12 | pbcopy
base64 -i perfil.mobileprovision | pbcopy
\`\`\`\`

Métodos de exportação (\`export_method\` ao rodar o workflow):

- **development** — certificado Apple Development + profile de
  desenvolvimento; instala nos aparelhos registrados no profile.
- **ad-hoc** — certificado Apple Distribution + profile ad-hoc;
  instala nos aparelhos registrados, fora da App Store.
- **app-store** — Apple Distribution + profile de App Store, para
  TestFlight/App Store (o upload usa as ferramentas \`asc_*\` do
  xclaude ou o Transporter).
- **enterprise** — conta Enterprise da Apple.

Conta gratuita de desenvolvedor gera certificado e profile de
desenvolvimento pelo Xcode num Mac (o app expira em 7 dias). Sem
Mac e sem conta paga, o caminho honesto é o app de simulador do
Actions + este projeto pronto para assinar quando houver Mac/conta.

## Caminho 2 — Num Mac, com o xclaude direto

\`\`\`bash
brew install mint
mint install bmdragos/xclaude
\`\`\`\`

Isso instala \`xclaude\` e \`swift-bundler\` em \`~/.mint/bin/\`.
Para usar no Claude Code, no \`~/.claude/settings.json\`:

\`\`\`json
{
  "mcpServers": {
    "xclaude": {
      "command": "~/.mint/bin/xclaude"
    }
  }
}
\`\`\`\`

Aí é só pedir: "cria um app iOS chamado ${appName} e roda no
simulador" — o xclaude descobre assinatura, compila, instala e
mostra logs/screenshot pelas ferramentas MCP dele.

Se o commit do workflow for recusado por permissão, entra de novo
no GitHub pelo app (/login): o login novo pede o escopo
\`workflow\`, que é o que libera criar arquivo de Actions.
`;
}

/**
 * Monta tudo que falta para compilar o app iOS com o xclaude:
 * projeto SwiftUI no formato dele (se ainda não existir), workflow
 * macOS que instala o xclaude e chama o MCP dele, script-ponte e
 * o passo a passo honesto de assinatura/IPA.
 */
export function buildIpaScaffold(
  files: WorkspaceFile[],
  appNameInput = "KanameCode",
  bundleIdInput = "",
): IpaScaffold {
  const paths = files.map((f) => f.path);
  const shallowest = (re: RegExp): string | null => {
    const hits = paths
      .filter((p) => re.test(p))
      .map((p) => p.replace(re, "").replace(/\/$/, ""))
      .sort((a, b) => a.length - b.length);
    return hits[0] ?? null;
  };

  const out: { path: string; content: string }[] = [];
  let projectRoot: string;
  let appName = sanitizeIosAppName(appNameInput);
  let bundleId = bundleIdInput.trim();
  let createdProject = false;

  const tomlRoot = shallowest(/(^|\/)xclaude\.toml$/);
  const pkgRoot = shallowest(/(^|\/)Package\.swift$/);
  const hasSwiftAt = (root: string) =>
    paths.some(
      (p) =>
        p.endsWith(".swift") &&
        !p.endsWith("Package.swift") &&
        (root === "" || p.startsWith(`${root}/`)),
    );

  if (tomlRoot !== null) {
    projectRoot = tomlRoot;
    const toml = files.find(
      (f) => f.path === (tomlRoot ? `${tomlRoot}/xclaude.toml` : "xclaude.toml"),
    );
    const nameInToml = toml ? parseTomlValue(toml.content, "name") : null;
    const bundleInToml = toml ? parseTomlValue(toml.content, "bundle_id") : null;
    if (nameInToml) appName = sanitizeIosAppName(nameInToml);
    if (!bundleId && bundleInToml) bundleId = bundleInToml;
  } else if (pkgRoot !== null && hasSwiftAt(pkgRoot)) {
    projectRoot = pkgRoot;
    const pkg = files.find(
      (f) => f.path === (pkgRoot ? `${pkgRoot}/Package.swift` : "Package.swift"),
    );
    const nameInPkg = pkg ? /name:\s*"([A-Za-z]+)"/.exec(pkg.content)?.[1] : null;
    if (nameInPkg) appName = sanitizeIosAppName(nameInPkg);
    if (!bundleId) bundleId = `com.kanamecode.${appName.toLowerCase()}`;
    out.push({
      path: projectRoot ? `${projectRoot}/xclaude.toml` : "xclaude.toml",
      content: `[app]\nname = "${appName}"\nbundle_id = "${bundleId}"\n`,
    });
  } else {
    // Sem projeto iOS ainda: cria um SwiftUI no formato do xclaude
    // (o mesmo que o create_project dele gera), em ios/ para não
    // misturar com o resto do ambiente.
    createdProject = true;
    projectRoot = "ios";
    if (!bundleId) bundleId = `com.kanamecode.${appName.toLowerCase()}`;
    out.push(
      {
        path: "ios/Package.swift",
        content: `// swift-tools-version: 5.9
import PackageDescription

let package = Package(
  name: "${appName}",
  platforms: [
    .iOS(.v17),
    .macOS(.v14),
    .tvOS(.v17),
    .visionOS(.v1)
  ],
  products: [
    .executable(name: "${appName}", targets: ["${appName}"])
  ],
  targets: [
    .executableTarget(
      name: "${appName}",
      path: "Sources/${appName}"
    )
  ]
)
`,
      },
      {
        path: "ios/xclaude.toml",
        content: `[app]\nname = "${appName}"\nbundle_id = "${bundleId}"\n`,
      },
      {
        path: `ios/Sources/${appName}/${appName}App.swift`,
        content: `import SwiftUI

@main
struct ${appName}App: App {
  var body: some Scene {
    WindowGroup {
      ContentView()
    }
  }
}
`,
      },
      {
        path: `ios/Sources/${appName}/ContentView.swift`,
        content: `import SwiftUI

struct ContentView: View {
  var body: some View {
    VStack(spacing: 16) {
      Image(systemName: "heart.fill")
        .font(.system(size: 56))
        .foregroundStyle(.pink)

      Text("${appName}")
        .font(.largeTitle)
        .fontWeight(.bold)

      Text("App iOS compilado com o xclaude pelo Kaname Code. Peça ao agente para trocar esta tela pelo app de verdade.")
        .font(.subheadline)
        .foregroundStyle(.secondary)
        .multilineTextAlignment(.center)
    }
    .padding(24)
  }
}

#Preview {
  ContentView()
}
`,
      },
      {
        path: "ios/.gitignore",
        content: `.build/
.swiftpm/
*.xcodeproj
*.xcworkspace
.xclaude/
.DS_Store
`,
      },
    );
  }

  if (!bundleId) bundleId = `com.kanamecode.${appName.toLowerCase()}`;

  out.push(
    { path: ".github/workflows/build-ipa.yml", content: ipaWorkflow(projectRoot, appName) },
    { path: ".github/scripts/xclaude_mcp.py", content: mcpDriverScript() },
    {
      path: projectRoot ? `${projectRoot}/COMO-GERAR-O-IPA.md` : "COMO-GERAR-O-IPA.md",
      content: ipaDoc(projectRoot, appName, bundleId),
    },
  );

  return {
    files: out,
    projectRoot,
    appName,
    bundleId,
    createdProject,
    instructions: [
      createdProject
        ? `Projeto iOS criado em ios/ no formato do xclaude (${appName}, ${bundleId}): xclaude.toml + Package.swift + SwiftUI em Sources/${appName}/. É um ponto de partida — edita o ContentView.swift (ou pede ao agente) antes de compilar.`
        : `Projeto iOS detectado${projectRoot ? ` em ${projectRoot}/` : " na raiz"} (${appName}, ${bundleId}).`,
      "Workflow .github/workflows/build-ipa.yml gerado: runner macOS instala o xclaude do repositório oficial (bmdragos/xclaude) e chama as ferramentas MCP dele (diagnose + build de simulador; archive gera o IPA quando houver certificado nos segredos).",
      "Com repo escolhido e login do GitHub, o agente commita tudo e o Actions compila: artefato app-ios-simulador sempre; app-ipa (assinado) só com IOS_CERTIFICATE_P12_BASE64 + IOS_CERTIFICATE_PASSWORD + IOS_PROVISIONING_PROFILE_BASE64 nos segredos do repo.",
      "Sem certificado da Apple não existe IPA instalável em iPhone — o COMO-GERAR-O-IPA.md explica os caminhos (conta de desenvolvedor, Mac com mint install bmdragos/xclaude) sem fingir.",
    ],
  };
}
