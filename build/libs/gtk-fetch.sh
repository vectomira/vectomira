#!/usr/bin/env bash
# GTK 4.22.5 (LGPL-2.1+): scarica, verifica ed estrae i sorgenti in $SRC/gtk. Non compila.
# sha256 confrontato con https://download.gnome.org/sources/gtk/4.22/gtk-4.22.5.sha256sum
source "$(dirname "$0")/../lib.sh"
fetch gtk \
  https://download.gnome.org/sources/gtk/4.22/gtk-4.22.5.tar.xz \
  7fd725deb2cb3f8dc218ad862c5056ff8548f49d3b0e4081796e444c22d19686

# L'albero estratto deve essere davvero la versione attesa.
grep -q "version: '$GTK_VERSION'" "$SRC/gtk/meson.build" || {
  echo "ERRORE: $SRC/gtk non e' GTK $GTK_VERSION" >&2
  exit 1
}
echo "GTK $GTK_VERSION in $SRC/gtk"
