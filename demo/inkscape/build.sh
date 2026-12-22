#!/usr/bin/env bash
# Collega Inkscape per la pagina in demo/inkscape/dist/ e prepara i dati. Richiede build/libs/inkscape.sh.
# SOLO_LINK=1: non rifa' il pacchetto dei dati.
# RILASCIO=1: senza i nomi delle funzioni nel wasm (gli stack trace diventano numeri) e con 64 MB iniziali.
# USCITA=cartella: al posto di demo/inkscape/dist, per confrontare configurazioni. GTK_LINK_FLAGS: altre opzioni.
source "$(dirname "$0")/../gtk-shell/link.sh"
here="$SPIKE_ROOT/demo/inkscape"
b="$BLD/inkscape"
# main() di Inkscape, compilata con le stesse opzioni della libreria
ninja -C "$b" -j "$JOBS" src/CMakeFiles/inkscape.dir/inkscape-main.cpp.o
# Librerie: quelle che CMake calcola per l'eseguibile, ripetute dopo gtkmm e gtk da gtk_page_link
libs="$(awk '/^build bin\/inkscape.js:/{f=1} f&&/LINK_LIBRARIES =/{sub(/.*LINK_LIBRARIES = /,""); print; exit}' "$b/build.ninja")"
[ -n "$libs" ] || { echo "ERRORE: LINK_LIBRARIES non trovate in build.ninja" >&2; exit 1; }
libs="${libs//-Wl,--export-dynamic/}"
libs="$(printf ' %s' $libs | sed "s| lib/| $b/lib/|g")"
# Memoria iniziale: evita una ventina di ingrandimenti durante l'avvio (MEMORIA_INIZIALE per cambiarla). FORCE_FILESYSTEM: serve a dati.js.
[ -z "${RILASCIO:-}" ] || : "${GTK_LINK_FLAGS:=-g0}" "${MEMORIA_INIZIALE:=64MB}"
: "${GTK_LINK_FLAGS:=--profiling-funcs}"
# L'ultimo -sEXPORTED_FUNCTIONS vale: elenco di link.sh piu' le funzioni di page-process.cpp e page-api.cpp.
# Quella dell'assistente (page-assistant.cpp) si esporta da sola.
api=
for f in extension_finished page_activate_action page_get_document page_run_command page_get_menu page_add_font page_get_memory; do api+=",_inkscape_$f"; done
GTK_LINK_FLAGS="$GTK_LINK_FLAGS -sFORCE_FILESYSTEM -sEXPORTED_RUNTIME_METHODS=ENV,FS,UTF8ToString,stringToNewUTF8
 -sEXPORTED_FUNCTIONS=_main,_free,_emscripten_stack_get_current,__emscripten_stack_restore,__emscripten_stack_alloc$api
 -sINITIAL_MEMORY=${MEMORIA_INIZIALE:-256MB} -sSTACK_SIZE=16MB"
# shellcheck disable=SC2046
em++ $SPIKE_CFLAGS -std=c++20 -fwasm-exceptions $(pkg-config --cflags glibmm-2.68) \
  -c "$here/glibmm-prima.cpp" -o "$b/glibmm-prima.o"
# GObject e poi glibmm davanti a tutto: ordine dei costruttori statici, vedi gobject-prima.c e glibmm-prima.cpp
# shellcheck disable=SC2086
gtk_page_link "${USCITA:-$here/dist}" inkscape "$SPIKE_ROOT/demo/gtkmm-prova/gobject-prima.c" \
  -L"$PREFIX/lib" -lgobject-2.0 -lglib-2.0 "$b/glibmm-prima.o" -lglibmm-2.68 \
  "$b/src/CMakeFiles/inkscape.dir/inkscape-main.cpp.o" \
  $libs -fwasm-exceptions -sDEFAULT_TO_CXX
# I percorsi di questo PC finiscono in asserzioni e percorsi predefiniti: nel rilascio il nome utente diventa x, stessa lunghezza
senza_nome() {
  local u f prima; u="$(basename "$USERPROFILE")"
  for f in "$@"; do
    prima=$(stat -c %s "$f")
    LC_ALL=C sed -b -i -E "s#(Users[\\\\/])$u#\\1$(printf 'x%.0s' $(seq ${#u}))#g" "$f" # -b: senza, sed toglie i byte CR dal wasm
    [ "$(stat -c %s "$f")" = "$prima" ] || { echo "ERRORE: $f ha cambiato lunghezza" >&2; exit 1; }
  done
}
[ -z "${RILASCIO:-}" ] || senza_nome "${USCITA:-$here/dist}"/inkscape.{js,wasm}
# Per il sito, che prende tutti i .js di dist/. La demo usa gli originali.
cp "$here/pagina.js" "$here/caratteri.js" "$here/lingua.js" "${USCITA:-$here/dist}/"
[ -n "${SOLO_LINK:-}" ] || bash "$here/dati.sh"
[ -z "${RILASCIO:-}" ] || [ -n "${SOLO_LINK:-}" ] || senza_nome "$here"/dist/{dati,estensioni}.js
