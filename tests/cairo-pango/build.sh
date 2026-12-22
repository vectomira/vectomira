#!/usr/bin/env bash
# Compila la prova in tests/cairo-pango/dist/. Variante: LINK_MODE="" (senza emulazione dei cast).
set -euo pipefail
cd "$(dirname "$0")"
source ../../build/env.sh
LINK_MODE="${LINK_MODE--sEMULATE_FUNCTION_POINTER_CASTS -sSUPPORT_LONGJMP=wasm}"
NAME="${NAME:-cairo-pango}"
fonts=../../demo/fonts
embed=(--embed-file "$fonts/fonts.conf@/etc/fonts/fonts.conf")
for f in DejaVuSans DejaVuSans-Bold DejaVuSansMono; do
  embed+=(--embed-file "$fonts/$f.ttf@/usr/share/fonts/$f.ttf")
done
# Il codice JS di libffi usa stackSave, stackRestore e stackAlloc; con setjmp in modalita' wasm
# Emscripten non esporta piu' da solo le funzioni che stanno dietro a questi nomi.
exports=_main,_emscripten_stack_get_current,__emscripten_stack_restore,__emscripten_stack_alloc
mkdir -p dist
set -x
# shellcheck disable=SC2046,SC2086
emcc $SPIKE_CFLAGS -Wall main.c \
  $(pkg-config --static --cflags --libs pangocairo cairo-gobject) \
  $LINK_MODE -sEXPORTED_FUNCTIONS=$exports "${embed[@]}" -sALLOW_MEMORY_GROWTH -sSTACK_SIZE=1MB \
  -sENVIRONMENT=web -sASSERTIONS=1 --profiling-funcs \
  -o "dist/$NAME.js"
