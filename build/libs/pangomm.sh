#!/usr/bin/env bash
# pangomm 2.56.2 (LGPL-2.1+), API 2.48. Richiede glibmm, cairomm e Pango >= 1.56.
# Patch nostra: niente strumenti generate_defs.
source "$(dirname "$0")/../lib.sh"
fetch pangomm \
  https://download.gnome.org/sources/pangomm/2.56/pangomm-2.56.2.tar.xz \
  f1e984c85a85b6a0e61616366521f51dd8282a072bb45d15b5084762b62f4c0e
# Eccezioni wasm native: motivi in libsigcplusplus.sh
cxx="$SPIKE_CFLAGS -fwasm-exceptions"
meson_build pangomm -Dcpp_args="$cxx -I$PREFIX/include" -Dcpp_link_args="$cxx -L$PREFIX/lib" \
  -Dmaintainer-mode=false -Dbuild-documentation=false
