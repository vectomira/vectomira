#!/usr/bin/env bash
# Compila la prova gtkmm in demo/gtkmm-prova/dist/. Richiede build/libs/gtkmm.sh gia' eseguito.
source "$(dirname "$0")/../gtk-shell/link.sh"
here="$SPIKE_ROOT/demo/gtkmm-prova"
obj="$BLD/gtkmm-prova"
mkdir -p "$obj"
# Il C++ si compila a parte: gtk_page_link passa a emcc anche sorgenti C.
# -fwasm-exceptions serve sia qui sia al link, come nelle librerie C++.
# shellcheck disable=SC2046
em++ $SPIKE_CFLAGS -std=c++17 -fwasm-exceptions -Wall -I"$SPIKE_ROOT/build/runtime" \
  $(pkg-config --cflags gtkmm-4.0) -c "$here/main.cpp" -o "$obj/main.o"
# -sDEFAULT_TO_CXX: gtk_page_link collega con emcc, che da solo non aggiunge libc++.
# Senza --export-dynamic: motivo in gtk_page_link
libs="$(pkg-config --static --libs gtkmm-4.0)"
# gobject-prima.c e GObject davanti a tutto: ordine dei costruttori statici, vedi il file
# shellcheck disable=SC2086
gtk_page_link "$here/dist" gtkmm-prova "$here/gobject-prima.c" -L"$PREFIX/lib" -lgobject-2.0 -lglib-2.0 \
  "$obj/main.o" -fwasm-exceptions -sDEFAULT_TO_CXX ${libs//-Wl,--export-dynamic/}
