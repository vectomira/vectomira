#!/usr/bin/env bash
# Controlla che nessuna libreria del sysroot usi setjmp/longjmp in modalita' JS
# (simboli invoke_* o emscripten_longjmp): non si linkano con i cast emulati.
# Uso: bash build/controlla-longjmp.sh          -> esce con 1 se ne trova
set -euo pipefail
source "$(dirname "$0")/env.sh"
NM="$EMSDK_DIR/upstream/bin/llvm-nm"
bad=0
for a in "$PREFIX_FS"/lib/*.a; do
  n="$("$NM" "$a" 2>/dev/null | grep -cE ' U (invoke_|emscripten_longjmp)' || true)"
  if [ "$n" != "0" ]; then
    echo "MODALITA' JS: $(basename "$a") ($n riferimenti)"
    bad=1
  fi
done
[ "$bad" = 0 ] && echo "OK: nessuna libreria con setjmp in modalita' JS"
exit "$bad"
