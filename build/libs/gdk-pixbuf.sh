#!/usr/bin/env bash
# GdkPixbuf 2.44.8 (LGPL-2.1+) con i loader PNG, JPEG, TIFF e GIF dentro la libreria.
# Il tipo di immagine si riconosce dalle firme interne (gio_sniffing=false), quindi
# shared-mime-info non serve. Patch nostre: niente moduli ne' strumenti su
# Emscripten; al massimo 16 parametri nelle funzioni chiamate tramite puntatore.
# L'archivio contiene link simbolici a file non ancora estratti: vedi glib.sh.
export MSYS="${MSYS:+$MSYS }winsymlinks:sys"
source "$(dirname "$0")/../lib.sh"
fetch gdk-pixbuf \
  https://download.gnome.org/sources/gdk-pixbuf/2.44/gdk-pixbuf-2.44.8.tar.xz \
  919f529512961a12e81cd4b4b466a48c3933469e7f9a310c6513cd4fb252ba3c
# -Dc_args sostituisce quelli del cross-file, quindi vanno ripetuti. GdkPixbuf aggiunge
# -fno-strict-aliasing solo se l'id del compilatore e' gcc o clang (emcc: 'emscripten').
meson_build gdk-pixbuf \
  --cross-file "$SPIKE_ROOT/build/patches/gdk-pixbuf/strumenti-host.ini" \
  "-Dc_args=$SPIKE_CFLAGS -I$PREFIX/include -fno-strict-aliasing" \
  -Dbuiltin_loaders=png,jpeg,tiff,gif \
  -Dpng=enabled -Djpeg=enabled -Dtiff=enabled -Dgif=enabled \
  -Dothers=disabled -Dlegacy_xpm=disabled -Dglycin=disabled -Dandroid=disabled \
  -Dgio_sniffing=false -Drelocatable=false -Dthumbnailer=disabled \
  -Dintrospection=disabled -Ddocumentation=false -Dman=false \
  -Dtests=false -Dinstalled_tests=false
