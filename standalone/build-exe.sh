#!/bin/sh
# Compila o Kaname Code para Windows (.exe) embutindo o bundle
# standalone atual, com o icone rosa. Sem assinatura: o SmartScreen
# pode alertar na primeira abertura. Requer: bun, python3 (+Pillow),
# Go 1.23+ e goversioninfo (go install github.com/josephspurrier/goversioninfo/cmd/goversioninfo@latest).
set -eu
cd "$(dirname "$0")/.."
python3 standalone/sync-standalone.py
python3 standalone/make-icons.py
(cd standalone/app && bun install && bun ./build.mjs)
rm -rf windows/src/web
mkdir -p windows/src/web
cp -r standalone/app/dist/. windows/src/web/
cd windows/src
if command -v goversioninfo >/dev/null 2>&1; then
  goversioninfo -64 -o resource_windows_amd64.syso versioninfo.json
else
  echo "goversioninfo nao encontrado: o .exe sai sem icone/versao embutidos." >&2
fi
GOOS=windows GOARCH=amd64 CGO_ENABLED=0 go build \
  -ldflags "-H windowsgui -s -w" \
  -o ../../kaname-code-windows.exe .
echo "EXE pronto: kaname-code-windows.exe"
