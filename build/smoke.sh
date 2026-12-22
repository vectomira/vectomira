#!/usr/bin/env bash
# Verifica minima della toolchain: emcc compila un programma C e Node lo esegue.
set -euo pipefail
source "$(dirname "$0")/env.sh"
mkdir -p "$WORK/smoke"
cd "$WORK/smoke"
cat > h.c <<'EOF'
#include <stdio.h>
int main(void) { puts("ciao wasm"); return 0; }
EOF
emcc h.c -o h.js
node h.js
echo "emcc:   $(emcc --version | head -n1)"
echo "meson:  $(meson --version)"
echo "ninja:  $(ninja --version)"
echo "node:   $(node --version) ($(which node))"
echo "python: $(python --version 2>&1) ($(which python))"
echo "glib host: $(pkg-config --version >/dev/null 2>&1; glib-compile-resources --version)"
