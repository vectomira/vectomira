#!/usr/bin/env bash
# libffi 3.8.3 (MIT). Patch nostra: ffi_call senza JavaScript con EMULATE_FUNCTION_POINTER_CASTS.
source "$(dirname "$0")/../lib.sh"
fetch libffi \
  https://github.com/libffi/libffi/releases/download/v3.8.3/libffi-3.8.3.tar.gz \
  ec4eced49619165c5a18a66b00a0a501250e74eb1b0e7b6547c8beabf95a98e2
mkdir -p "$BLD/libffi"
cd "$BLD/libffi"
if [ ! -f Makefile ]; then
  # Senza emconfigure: su Windows non sa avviare uno script di shell
  CC=emcc CXX=em++ AR=emar RANLIB=emranlib NM=emnm CFLAGS="-O2" \
    ../../src/libffi/configure \
    --host=wasm32-unknown-emscripten --prefix="$PREFIX" --libdir="$PREFIX/lib" \
    --enable-static --disable-shared --disable-dependency-tracking \
    --disable-builddir --disable-multi-os-directory --disable-raw-api --disable-docs
  # configure aggiunge -fexceptions a CFLAGS: con -sSUPPORT_LONGJMP=wasm clang lo rifiuta e ogni
  # prova di configure fallirebbe (misure sbagliate, es. long double). Percio' si configura con -O2
  # soltanto e poi si toglie -fexceptions dai Makefile: libffi e' C e non usa setjmp.
  find . -name Makefile -exec sed -i 's/ -fexceptions//g' {} +
fi
make -j "$JOBS"
# Il prefisso senza lettera di unita' per MSYS sarebbe dentro msys64/: DESTDIR rimette "C:"
make install DESTDIR="${PREFIX_FS%"$PREFIX"}"
