#!/usr/bin/env bash
# Compila la prima finestra in demo/prima-finestra/dist/. Richiede build/libs/gtk.sh gia' eseguito.
source "$(dirname "$0")/../gtk-shell/link.sh"
here="$SPIKE_ROOT/demo/prima-finestra"
gtk_page_link "$here/dist" prima-finestra "$here/main.c"
