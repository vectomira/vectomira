#!/usr/bin/env bash
# Cairo 1.18.6 (LGPL-2.1 o MPL-1.1), con cairo-gobject. Nessuna patch.
# Richiede zlib, libpng, pixman, freetype, fontconfig e GLib nel sysroot.
source "$(dirname "$0")/../lib.sh"
fetch cairo \
  https://www.cairographics.org/releases/cairo-1.18.6.tar.xz \
  1c767308174337a74694da0f3ec069c271452163a1ef4540964c50c301f157d4
meson_build cairo -Dtests=disabled -Dgtk_doc=false \
  -Dpng=enabled -Dzlib=enabled -Dfreetype=enabled -Dfontconfig=enabled -Dglib=enabled \
  -Dxlib=disabled -Dxcb=disabled -Dxlib-xcb=disabled -Dquartz=disabled -Ddwrite=disabled \
  -Dtee=disabled -Dlzo=disabled -Dgtk2-utils=disabled -Dspectre=disabled -Dsymbol-lookup=disabled
