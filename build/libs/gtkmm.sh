#!/usr/bin/env bash
# gtkmm 4.22.0 (LGPL-2.1+), API 4.0: gdkmm, gskmm e gtkmm in una libreria. La serie deve essere quella
# di GTK (4.22). Richiede glibmm, cairomm, pangomm, GdkPixbuf e GTK nel sysroot.
# Patch nostra: niente strumenti generate_defs.
source "$(dirname "$0")/../lib.sh"
fetch gtkmm \
  https://download.gnome.org/sources/gtkmm/4.22/gtkmm-4.22.0.tar.xz \
  2e8a21b4b0725f620e33aaee0cd343ed121b533275b632896619b1c89e96de67
# Eccezioni wasm native: motivi in libsigcplusplus.sh
cxx="$SPIKE_CFLAGS -fwasm-exceptions"
meson_build gtkmm -Dcpp_args="$cxx -I$PREFIX/include" -Dcpp_link_args="$cxx -L$PREFIX/lib" \
  -Dmaintainer-mode=false -Dbuild-documentation=false -Dbuild-demos=false -Dbuild-tests=false
