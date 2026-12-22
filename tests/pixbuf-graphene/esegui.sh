#!/usr/bin/env bash
# Compila la prova di GdkPixbuf e Graphene, la esegue con Node e scrive
# prove/fase1/pixbuf-graphene.log. LINK_MODE cambia le opzioni di link, LOG il file.
source "$(dirname "$0")/../../build/lib.sh"
here="$SPIKE_ROOT/tests/pixbuf-graphene"
out="$BLD/test-pixbuf-graphene"
log="${LOG:-$SPIKE_ROOT/prove/fase1/pixbuf-graphene.log}"
LINK_MODE="${LINK_MODE--sEMULATE_FUNCTION_POINTER_CASTS -sSUPPORT_LONGJMP=wasm}"
mkdir -p "$out" "$(dirname "$log")"
rm -f "$out/prova.js" "$out/prova.wasm"
# Il codice JS di libffi usa stackSave, stackRestore e stackAlloc. Con setjmp in modalita'
# wasm Emscripten non esporta piu' da solo le funzioni native corrispondenti.
exports=_main,_emscripten_stack_get_current,__emscripten_stack_restore,__emscripten_stack_alloc
# shellcheck disable=SC2046,SC2086
emcc $SPIKE_CFLAGS -Wall "$here/main.c" -o "$out/prova.js" \
  $(pkg-config --static --cflags --libs gdk-pixbuf-2.0 graphene-gobject-1.0) \
  $LINK_MODE -sALLOW_TABLE_GROWTH -sALLOW_MEMORY_GROWTH -sSTACK_SIZE=1MB \
  -sEXPORTED_FUNCTIONS=$exports \
  -sENVIRONMENT=node -sEXIT_RUNTIME=1 -sASSERTIONS=1 --profiling-funcs
{ echo "opzioni di link: $LINK_MODE"; node "$out/prova.js" 2>&1 || echo "FAIL (codice di uscita $?)"; } | tee "$log"
[ "$(tail -n 1 "$log")" = "TUTTO OK" ]
