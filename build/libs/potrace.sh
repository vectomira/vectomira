#!/usr/bin/env bash
# potrace 1.16 (GPL-2.0+), nessuna patch. Solo la libreria libpotrace, senza gli eseguibili.
source "$(dirname "$0")/../lib.sh"
fetch potrace \
  https://potrace.sourceforge.net/download/1.16/potrace-1.16.tar.gz \
  be8248a17dedd6ccbaab2fcc45835bb0502d062e40fbded3bc56028ce5eb7acc
mkdir -p "$BLD/potrace"
cd "$BLD/potrace"
# Il config.sub del 2019 non conosce "emscripten": come sistema si dichiara "none"
if [ ! -f Makefile ]; then
  CC=emcc AR=emar RANLIB=emranlib NM=emnm CFLAGS="$SPIKE_CFLAGS" \
    ../../src/potrace/configure \
    --host=wasm32-unknown-none --prefix="$PREFIX" --libdir="$PREFIX/lib" \
    --with-libpotrace --enable-static --disable-shared --disable-dependency-tracking \
    --disable-zlib
fi
make -C src -j "$JOBS" libpotrace.la
make -C src install-libLTLIBRARIES install-includeHEADERS DESTDIR="${PREFIX_FS%"$PREFIX"}"
