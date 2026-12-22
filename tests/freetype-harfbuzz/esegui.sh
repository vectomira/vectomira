#!/usr/bin/env bash
# Compila la prova delle librerie grafiche ed esegue il risultato con Node.
source "$(dirname "$0")/../../build/lib.sh"
here="$SPIKE_ROOT/tests/freetype-harfbuzz"
fonts="$SPIKE_ROOT/demo/fonts"
out="$BLD/test-freetype-harfbuzz"
pkgs="fontconfig harfbuzz harfbuzz-subset freetype2 libtiff-4 libjpeg libpng pixman-1 expat epoxy"
rm -rf "$out"; mkdir -p "$out"
embed=(--embed-file "$fonts/fonts.conf@/etc/fonts/fonts.conf")
for f in DejaVuSans DejaVuSans-Bold DejaVuSansMono; do
  embed+=(--embed-file "$fonts/$f.ttf@/usr/share/fonts/$f.ttf")
done
# shellcheck disable=SC2046
emcc $SPIKE_CFLAGS -Wall "$here/main.c" "$here/altre.c" -o "$out/prova.js" \
  $(pkg-config --static --cflags --libs $pkgs) \
  "${embed[@]}" -sALLOW_MEMORY_GROWTH=1 -sSTACK_SIZE=1MB -sENVIRONMENT=node -sEXIT_RUNTIME=1
node "$out/prova.js"
