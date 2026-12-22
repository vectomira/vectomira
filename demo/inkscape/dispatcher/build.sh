#!/usr/bin/env bash
# Compila ed esegue in Node la prova di Glib::Dispatcher. Uscita 0 se tutto passa.
source "$(dirname "$0")/../../../build/lib.sh"
here="$SPIKE_ROOT/demo/inkscape/dispatcher"
out="$BLD/inkscape-dispatcher"; mkdir -p "$out"
cflags="$(pkg-config --cflags glibmm-2.68)"
libs="$(pkg-config --static --cflags --libs glibmm-2.68)"
# shellcheck disable=SC2086
em++ $SPIKE_CFLAGS -std=c++17 -fwasm-exceptions $cflags -c "$here/main.cpp" -o "$out/main.o"
# shellcheck disable=SC2086
emcc $SPIKE_CFLAGS -fwasm-exceptions -sDEFAULT_TO_CXX "$SPIKE_ROOT/demo/gtkmm-prova/gobject-prima.c" \
  "$SPIKE_ROOT/build/runtime/spike-mainloop.c" "$SPIKE_ROOT/demo/gtk-shell/libc-mancanti.c" \
  -I"$SPIKE_ROOT/build/runtime" -L"$PREFIX/lib" -lgobject-2.0 -lglib-2.0 "$out/main.o" ${libs//-Wl,--export-dynamic/} \
  -sJSPI -sEMULATE_FUNCTION_POINTER_CASTS -sALLOW_TABLE_GROWTH -sSTACK_SIZE=1MB -sENVIRONMENT=node -sEXIT_RUNTIME \
  -sEXPORTED_FUNCTIONS=_main,_emscripten_stack_get_current,__emscripten_stack_restore,__emscripten_stack_alloc \
  -o "$out/dispatcher.cjs"
node --experimental-wasm-jspi "$out/dispatcher.cjs"
