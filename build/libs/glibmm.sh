#!/usr/bin/env bash
# glibmm 2.88.1 (LGPL-2.1+): glibmm e giomm, API 2.68. Richiede libsigc++ e GLib >= 2.87.3.
# Patch nostra: niente esempi, test e strumenti.
source "$(dirname "$0")/../lib.sh"
fetch glibmm \
  https://download.gnome.org/sources/glibmm/2.88/glibmm-2.88.1.tar.xz \
  c139f962b1575c8827cd39d1ac21b7a367be3bda1409c0c7e21a29090f371506
# Eccezioni wasm native: motivi in libsigcplusplus.sh
cxx="$SPIKE_CFLAGS -fwasm-exceptions"
meson_build glibmm -Dcpp_args="$cxx -I$PREFIX/include" -Dcpp_link_args="$cxx -L$PREFIX/lib" \
  -Dmaintainer-mode=false -Dbuild-documentation=false -Dbuild-examples=false
