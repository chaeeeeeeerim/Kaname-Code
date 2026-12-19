#!/bin/sh
# Compila o APK do Kaname Code a partir do source deste repo:
# sync standalone -> bundle web (bun) -> icones -> Gradle assembleDebug.
# Requer: bun, python3 (+Pillow p/ icones), JDK 17 e Android SDK
# (ANDROID_HOME). O APK sai em android/app/build/outputs/apk/debug/.
# Nota de assinatura: build local usa a chave debug da SUA maquina;
# o APK da release oficial e assinado com a chave debug do autor,
# entao um build local pode exigir desinstalar o da release antes
# (e vice-versa). Dados locais do app sao apagados ao desinstalar.
set -eu
cd "$(dirname "$0")/.."
python3 standalone/sync-standalone.py
python3 standalone/make-icons.py
(cd standalone/app && bun install && bun ./build.mjs)
rm -rf android/app/src/main/assets/web
mkdir -p android/app/src/main/assets/web
cp -r standalone/app/dist/. android/app/src/main/assets/web/
if command -v gradle >/dev/null 2>&1; then
  gradle -p android assembleDebug
else
  echo "Instale o Gradle 8.7+ (ou abra android/ no Android Studio) e rode: gradle -p android assembleDebug" >&2
  exit 1
fi
echo "APK pronto: android/app/build/outputs/apk/debug/app-debug.apk"
