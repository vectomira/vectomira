#!/usr/bin/env bash
# Compila la lista di prova in demo/lista-prova/dist/. Richiede build/libs/gtk.sh gia' eseguito.
source "$(dirname "$0")/../gtk-shell/link.sh"
here="$SPIKE_ROOT/demo/lista-prova"
gtk_page_link "$here/dist" lista-prova "$here/main.c"
