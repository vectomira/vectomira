#!/usr/bin/env bash
# Funzioni per collegare un programma GTK statico per la pagina. Uso: source demo/gtk-shell/link.sh
source "$(dirname "${BASH_SOURCE[0]}")/../../build/lib.sh"

# gtk_page_link CARTELLA NOME [sorgenti e opzioni emcc...]
# Produce CARTELLA/NOME.js, NOME.wasm e broadway.js. File virtuali incorporati nel wasm:
# font, fonts.conf e schemi GSettings di GTK. Icone, tema e CSS sono risorse di libgtk.
# GTK_EXTRA_SCHEMAS: file .gschema.xml dell'applicazione, separati da spazi.
gtk_page_link() {
  local out="$1" name="$2" fonts="$SPIKE_ROOT/demo/fonts" schemas start f
  shift 2
  mkdir -p "$out"
  schemas="$BLD/gtk-schemas/$name"
  # Una cartella per programma: i file di un'altra applicazione non devono entrarci
  rm -rf "$schemas"
  mkdir -p "$schemas"
  # shellcheck disable=SC2086
  cp "$SRC"/gtk/gtk/*.gschema.xml ${GTK_EXTRA_SCHEMAS:-} "$schemas/"
  # Gli schemi di GTK usano enum e chiavi definiti solo li': bastano da soli
  glib-compile-schemas --strict "$schemas"

  local embed=(--embed-file "$fonts/fonts.conf@/etc/fonts/fonts.conf"
    --embed-file "$schemas/gschemas.compiled@/usr/share/glib-2.0/schemas/gschemas.compiled")
  for f in DejaVuSans DejaVuSans-Bold DejaVuSansMono; do
    embed+=(--embed-file "$fonts/$f.ttf@/usr/share/fonts/$f.ttf")
  done

  # gmodule chiede --export-dynamic, che esporta ogni simbolo e impedisce di scartare
  # il codice non usato. Senza dlsym non serve a nulla.
  local pkg
  pkg="$(pkg-config --static --cflags --libs gtk4)"
  pkg="${pkg//-Wl,--export-dynamic/}"

  start=$SECONDS
  # shellcheck disable=SC2086
  (set -x; emcc $SPIKE_CFLAGS -Wall "$@" "$SPIKE_ROOT/build/runtime/spike-mainloop.c" \
    "$SPIKE_ROOT/demo/gtk-shell/libc-mancanti.c" \
    -I"$SPIKE_ROOT/build/runtime" $pkg "${embed[@]}" \
    -sJSPI -sEMULATE_FUNCTION_POINTER_CASTS \
    -sALLOW_TABLE_GROWTH -sALLOW_MEMORY_GROWTH -sINITIAL_MEMORY=64MB -sSTACK_SIZE=8MB \
    -sENVIRONMENT=web -sEXPORTED_RUNTIME_METHODS=ENV \
    -sEXPORTED_FUNCTIONS=_main,_emscripten_stack_get_current,__emscripten_stack_restore,__emscripten_stack_alloc ${GTK_LINK_FLAGS:---profiling-funcs} \
    -o "$out/$name.js")
  echo "TEMPO link: $((SECONDS - start)) s"
  cp "$SRC/gtk/gdk/broadway/broadway.js" "$out/"
  ls -l "$out/$name.js" "$out/$name.wasm"
}
