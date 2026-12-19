#!/usr/bin/env python3
"""Sincroniza o bundle standalone (APK + EXE) com a versão atual do
Space e aplica as adaptações honestas de app sem servidor:

- api.ts local (IndexedDB) no lugar das actions do servidor;
  Kaname selecionável indisponível e marcada (depende do servidor
  da Muse, ninguém se passa por ela).
- main.tsx com QueryClient próprio (sem SDK da plataforma).
- serverSource vazio (o código do servidor vai no embeddedSource).
- download pelo ponte KanameAndroid no WebView do APK.
- wllama (Magically) embutido local, sem CDN.
- bytesToBase64 da api local; limites de input (actionFields) com os
  mesmos tetos dos schemas do servidor.
- embeddedSource regenerado com o código-fonte completo do Space
  (lista de server/src/sourceCode.ts + arquivos do servidor), para
  o ZIP de código-fonte continuar inteiro sem servidor.
"""
import json
import os
import re
import shutil

REPO = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SPACE = f"{REPO}/space"
APP = f"{REPO}/standalone/app"
SRC = f"{APP}/client/src"


def patch(path, pairs, required=True):
    text = open(path).read()
    for old, new in pairs:
        if old not in text:
            if required:
                raise SystemExit(f"patch não achou em {path}: {old[:90]!r}")
            continue
        text = text.replace(old, new)
    open(path, "w").write(text)


def decode_b64_assets():
    """Os .webp do Space viajam como .b64 no repo (publicacao so de
    texto); decodifica de volta se o binario ainda nao existir."""
    import base64
    for rel in ["client/src/assets/marshmallow.webp", "icon.webp"]:
        dst = f"{SPACE}/{rel}"
        src = dst + ".b64"
        if not os.path.exists(dst) and os.path.exists(src):
            with open(src, "rb") as fh:
                data = base64.b64decode(fh.read())
            with open(dst, "wb") as fh:
                fh.write(data)
            print(f"decodificado {rel} ({len(data)} bytes)")


def main():
    decode_b64_assets()
    # sourceExport.ts importa ../../../icon.webp a partir de
    # client/src/lib: no app standalone isso e standalone/app/icon.webp
    icon_src = f"{SPACE}/icon.webp"
    if os.path.exists(icon_src):
        shutil.copyfile(icon_src, f"{APP}/icon.webp")
    # guarda a api local antes de sobrescrever o src
    local_api = open(f"{SRC}/api.ts").read()
    assert "IndexedDB" in local_api, "api.ts atual não é a local; abortando"

    shutil.rmtree(SRC)
    shutil.copytree(f"{SPACE}/client/src", SRC)

    # --- api local, com a Kaname marcada indisponível (principal ou reserva)
    local_api = local_api.replace(
        "// Ponte local do APK — substitui as actions do servidor do Space por",
        "// Ponte local do app standalone (APK/EXE) — substitui as actions do\n// servidor do Space por",
    ).replace(
        "  // Kaname reserva: depende do servidor da Muse — indisponível no APK,\n  // sem fingir com outro modelo. O fallback passa para o próximo.",
        "  // Kaname (principal ou reserva): depende do servidor da Muse —\n  // indisponível neste app standalone, sem fingir com outro modelo.\n  // O fallback passa para o próximo da cadeia.",
    ).replace(
        '"A Kaname como modelo reserva só existe no app do Space (depende do servidor da Muse) e está indisponível neste APK. O fallback segue para o próximo modelo da cadeia."',
        '"A Kaname como modelo (principal ou reserva) só existe no app do Space (depende do servidor da Muse) e está indisponível neste app. O fallback segue para o próximo modelo da cadeia."',
    )
    open(f"{SRC}/api.ts", "w").write(local_api)

    # --- main.tsx sem SDK da plataforma
    patch(
        f"{SRC}/main.tsx",
        [
            (
                'import { spaceQueryClient } from "@hatch/space-sdk/client";\nimport { QueryClientProvider } from "@tanstack/react-query";',
                'import { QueryClient, QueryClientProvider } from "@tanstack/react-query";\n\nconst spaceQueryClient = new QueryClient();',
            )
        ],
    )

    # --- serverSource: o servidor vai embutido no embeddedSource
    open(f"{SRC}/lib/serverSource.ts", "w").write(
        """// No app standalone (APK/EXE) não há servidor: a exportação do
// código-fonte usa o código original do Space embutido no bundle
// (lib/embeddedSource.ts, servido pela api local), incluindo os
// arquivos server/src/*.
export const SERVER_SOURCE_FILES: { path: string; content: string }[] = [];
"""
    )

    # --- download pelo ponte do Android (WebView não baixa blob: sozinho)
    patch(
        f"{SRC}/lib/media.ts",
        [
            (
                """export function downloadUrl(url: string, name: string) {
  const a = document.createElement("a");""",
                """export function downloadUrl(url: string, name: string) {
  const bridge = (
    window as unknown as {
      KanameAndroid?: { saveBase64: (name: string, base64: string) => void };
    }
  ).KanameAndroid;
  if (bridge) {
    void (async () => {
      try {
        const res = await fetch(url);
        const bytes = new Uint8Array(await res.arrayBuffer());
        let binary = "";
        const chunk = 0x8000;
        for (let i = 0; i < bytes.length; i += chunk) {
          binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
        }
        bridge.saveBase64(name, btoa(binary));
      } catch {
        const a = document.createElement("a");
        a.href = url;
        a.download = name;
        a.click();
      }
    })();
    return;
  }
  const a = document.createElement("a");""",
            )
        ],
    )

    # --- wllama embutido (offline), sem CDN
    patch(
        f"{SRC}/lib/magically.ts",
        [
            (
                'const WLLAMA_CDN = "https://cdn.jsdelivr.net/npm/@wllama/wllama@2.3.1/esm";',
                "// No app standalone o runtime wllama vai embutido (pasta wllama/\n"
                "// ao lado do index.html): funciona offline e sem depender de CDN.\n"
                'const WLLAMA_CDN = new URL("wllama", document.baseURI).href.replace(/\\/$/, "");',
            )
        ],
    )

    # --- bytesToBase64 local
    patch(
        f"{SRC}/lib/github.ts",
        [
            (
                'import { bytesToBase64 } from "@hatch/space-sdk/client";',
                'import { bytesToBase64 } from "../api";',
            )
        ],
    )

    # --- actionFields (macro do SDK) -> tetos reais dos schemas
    fields_stub = """const FIELDS: any = {
  appendMessage: { content: { maxLength: 200000 } },
  saveExtension: {
    name: { maxLength: 120, required: true },
    description: { maxLength: 1000 },
  },
  saveArtifact: {
    title: { maxLength: 160, required: true },
    code: { maxLength: 2000000 },
  },
  saveWorkspaceFile: { content: { maxLength: 1000000 } },
  magicallySaveExample: {
    prompt: { maxLength: 8000, required: true },
    response: { maxLength: 16000, required: true },
  },
  magicallyAutoRead: { topic: { maxLength: 200 } },
};"""
    for rel in [
        "App.tsx",
        "components/ExtensionsPanel.tsx",
        "components/ArtifactViewer.tsx",
        "components/WorkspacePanel.tsx",
        "components/MagicallyPanel.tsx",
    ]:
        path = f"{SRC}/{rel}"
        text = open(path).read()
        text = re.sub(
            r'import \{ actionFields \} from "@hatch/space-sdk/fields" with \{ type: "macro" \};\n',
            "",
            text,
        )
        text = re.sub(
            r'import type \{ Actions \} from "[^"]*server/src/actions";\n', "", text
        )
        assert "const FIELDS = actionFields<typeof Actions>();" in text, rel
        text = text.replace(
            "const FIELDS = actionFields<typeof Actions>();", fields_stub
        )
        open(path, "w").write(text)

    # --- Kaname marcada indisponível neste app (card + tela inicial)
    patch(
        f"{SRC}/components/Panels.tsx",
        [
            (
                """                  Respondo direto aqui no app, sem chave de provedor. Posso ser a modelo
                  principal ou ficar de reserva — só entro na cadeia se você escolher, e
                  só viro reserva se você tocar em reserva.""",
                """                  Indisponível neste app: eu só respondo no app do Space, porque
                  dependo do servidor da Muse — ninguém se passa por mim aqui. Se
                  eu estiver na cadeia, o fallback passa para o próximo modelo.""",
            )
        ],
    )
    patch(
        f"{SRC}/App.tsx",
        [
            (
                "            Usar a Kaname como principal\n",
                "            Usar a Kaname como principal (indisponível neste app)\n",
            )
        ],
    )

    # --- embeddedSource completo (ZIP de código-fonte sem servidor)
    source_code = open(f"{SPACE}/server/src/sourceCode.ts").read()
    paths = re.findall(r'\{ path: "([^"]+)", content:', source_code)
    for extra in [
        "server/src/actions.ts",
        "server/src/schema.ts",
        "server/src/sourceCode.ts",
        "server/src/web.ts",
    ]:
        if extra not in paths:
            paths.append(extra)
    files = []
    for rel in paths:
        # Arquivos que nao vao para o repo publico (notas pessoais de
        # desenvolvimento, lockfile da plataforma, metadados de midia)
        # ficam fora do embeddedSource desta build; o resto vai inteiro.
        if not os.path.exists(f"{SPACE}/{rel}"):
            print(f"embeddedSource: pulando {rel} (fora do repo publico)")
            continue
        with open(f"{SPACE}/{rel}", encoding="utf-8") as fh:
            files.append({"path": rel, "content": fh.read()})
    with open(f"{SRC}/lib/embeddedSource.ts", "w", encoding="utf-8") as fh:
        fh.write(
            "// Código-fonte original do Space embutido no app standalone\n"
            "// para a exportação em .zip continuar completa sem servidor.\n"
            "export const EMBEDDED_SOURCE_FILES: { path: string; content: string }[] = "
        )
        json.dump(files, fh, ensure_ascii=False)
        fh.write(";\n")
    print(f"embeddedSource: {len(files)} arquivos")
    print("sync standalone pronto")


if __name__ == "__main__":
    main()
