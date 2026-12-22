#!/usr/bin/env bash
# Compila ed esegue con Node la prova di lib2geom. Output anche in prove/inkscape-deps/lib2geom.log
source "$(dirname "$0")/../../build/lib.sh"
here="$SPIKE_ROOT/tests/lib2geom"
out="$BLD/test-lib2geom"
log="$SPIKE_ROOT/prove/inkscape-deps/lib2geom.log"
mkdir -p "$out" "$(dirname "$log")"
{
  echo "lib2geom $(pkg-config --modversion 2geom), Emscripten $EMSCRIPTEN_VERSION"
  # shellcheck disable=SC2046
  (set -x; em++ $SPIKE_CFLAGS -std=c++20 -fwasm-exceptions -Wall "$here/main.cpp" \
    $(pkg-config --cflags 2geom) -I"$PREFIX/include" -L"$PREFIX/lib" -l2geom -ldouble-conversion -lgsl -lgslcblas \
    -sEMULATE_FUNCTION_POINTER_CASTS -sENVIRONMENT=node -sEXIT_RUNTIME -o "$out/prova.js")
  ls -l "$out/prova.wasm" "$PREFIX_FS/lib/lib2geom.a"
  node "$out/prova.js"

  # Intervalli di Boost: stessi estremi dell'arrotondamento hardware x86 (compilatore dell'host)
  em++ $SPIKE_CFLAGS -std=c++20 -fwasm-exceptions "$here/arrotondamento.cpp" -I"$PREFIX/include" \
    -sENVIRONMENT=node -sEXIT_RUNTIME -o "$out/arrotondamento.js"
  g++ -O2 -std=c++20 -frounding-math "$here/arrotondamento.cpp" -idirafter "$PREFIX_FS/include" -o "$out/arrotondamento-host.exe"
  node "$out/arrotondamento.js" | tr -d '\r' > "$out/wasm.txt"
  "$out/arrotondamento-host.exe" | tr -d '\r' > "$out/host.txt"
  echo "arrotondamento: $(wc -l < "$out/wasm.txt") intervalli in wasm, $(wc -l < "$out/host.txt") sull'host"
  if cmp "$out/wasm.txt" "$out/host.txt"; then echo "OK     intervalli identici a x86"
  else diff "$out/wasm.txt" "$out/host.txt" | head -20; exit 1; fi
} 2>&1 | tee "$log"  # pipefail (lib.sh) conserva l'esito
