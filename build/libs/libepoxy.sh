#!/usr/bin/env bash
# libepoxy 1.5.10 (MIT), nessuna patch. EGL acceso, GLX e X11 spenti.
source "$(dirname "$0")/../lib.sh"
fetch libepoxy \
  https://download.gnome.org/sources/libepoxy/1.5/libepoxy-1.5.10.tar.xz \
  072cda4b59dd098bba8c2363a6247299db1fa89411dc221c8b81b8ee8192e623
meson_build libepoxy -Degl=yes -Dglx=no -Dx11=false -Dtests=false -Ddocs=false
