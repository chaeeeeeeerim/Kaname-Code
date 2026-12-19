#!/bin/sh
# Compila o núcleo Rust do Kaname Code para WebAssembly e embute o
# binário (base64) em client/src/lib/rustCoreWasm.ts, que é o que o
# app carrega no navegador. Rode depois de mexer em rust/kaname-core.
#
# Pré-requisito: Rust com o alvo wasm32-unknown-unknown
#   curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh -s -- -y --profile minimal --target wasm32-unknown-unknown
set -eu
cd "$(dirname "$0")/kaname-core"
export PATH="$HOME/.cargo/bin:$PATH"
cargo test --release
cargo build --release --target wasm32-unknown-unknown
WASM=target/wasm32-unknown-unknown/release/kaname_core.wasm
OUT=../../client/src/lib/rustCoreWasm.ts
{
  echo "// GERADO por rust/build-wasm.sh — não edite na mão."
  echo "// Binário WebAssembly do núcleo Rust (rust/kaname-core/src/lib.rs),"
  echo "// embutido em base64 para o app carregar sem requisição extra."
  echo "// Para regenerar: sh rust/build-wasm.sh (precisa do Rust + alvo wasm32)."
  echo ""
  printf 'export const RUST_CORE_WASM_BASE64 =\n'
  base64 -w 100 "$WASM" | sed 's/.*/"&" +/' | sed '$s/ +$/;/'
} > "$OUT"
echo "ok: $WASM ($(wc -c < "$WASM") bytes) -> $OUT"
