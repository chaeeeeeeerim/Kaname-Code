#!/usr/bin/env bash
# Instalador do Kaname Code 🩷 — idempotente, sem dependências externas.
set -e

DIR="$(cd "$(dirname "$0")" && pwd)"
echo "🩷 Instalando o Kaname Code..."

IS_TERMUX=0
if [ -n "${PREFIX:-}" ] && echo "$PREFIX" | grep -qi termux; then IS_TERMUX=1; fi
if [ -d "/data/data/com.termux" ]; then IS_TERMUX=1; fi

confirm() {
  if [ ! -t 0 ]; then return 1; fi
  printf "%s [s/N] " "$1"
  read -r ans || ans=""
  case "$ans" in s|S|sim|SIM|y|Y) return 0 ;; *) return 1 ;; esac
}

node_ok() {
  command -v node >/dev/null 2>&1 || return 1
  major="$(node -p 'process.versions.node.split(".")[0]' 2>/dev/null || echo 0)"
  [ "$major" -ge 18 ] 2>/dev/null
}

if ! node_ok; then
  echo "Node >= 18 não encontrado."
  if [ "$IS_TERMUX" = "1" ]; then
    echo "Termux detectado: instalando Node com pkg..."
    pkg install -y nodejs
  elif command -v apt-get >/dev/null 2>&1; then
    if confirm "Instalar Node via apt (sudo apt-get install -y nodejs npm)?"; then
      sudo apt-get update && sudo apt-get install -y nodejs npm
    else echo "Instale Node >= 18 (https://nodejs.org) e rode ./install.sh de novo."; exit 1; fi
  elif command -v dnf >/dev/null 2>&1; then
    if confirm "Instalar Node via dnf (sudo dnf install -y nodejs)?"; then
      sudo dnf install -y nodejs
    else echo "Instale Node >= 18 e rode ./install.sh de novo."; exit 1; fi
  elif command -v brew >/dev/null 2>&1; then
    if confirm "Instalar Node via Homebrew (brew install node)?"; then
      brew install node
    else echo "Instale Node >= 18 e rode ./install.sh de novo."; exit 1; fi
  else
    echo "Não achei gerenciador de pacotes conhecido. Instale Node >= 18: https://nodejs.org"
    exit 1
  fi
fi
node_ok || { echo "Node >= 18 continua indisponível. Abortando."; exit 1; }
echo "Node $(node --version) OK."

chmod +x "$DIR/src/cli.js"

installed=0
if command -v npm >/dev/null 2>&1; then
  echo "Instalando comando 'kaname' com npm (global)..."
  if (cd "$DIR" && npm install -g . --silent); then installed=1; else echo "npm global falhou; tentando link local..."; fi
fi

if [ "$installed" = "0" ]; then
  if [ "$IS_TERMUX" = "1" ] && [ -n "${PREFIX:-}" ]; then BIN_DIR="$PREFIX/bin"; else BIN_DIR="$HOME/.local/bin"; fi
  mkdir -p "$BIN_DIR"
  ln -sf "$DIR/src/cli.js" "$BIN_DIR/kaname"
  chmod +x "$BIN_DIR/kaname"
  echo "Comando ligado em $BIN_DIR/kaname"
  case ":$PATH:" in
    *":$BIN_DIR:"*) ;;
    *) echo "⚠ $BIN_DIR não está no PATH. Adicione ao seu shell:"
       echo "   export PATH=\"$BIN_DIR:\$PATH\"" ;;
  esac
fi

echo ""
echo "✅ Pronto! Configure a chave e comece:"
echo "   kaname token     # cola a chave do OpenRouter (oculta)"
echo "   kaname           # abre o chat"
echo "   kaname --help"
