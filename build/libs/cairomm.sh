#!/usr/bin/env bash
# cairomm 1.18.1 (LGPL-2.0+), API 1.16. Richiede libsigc++ e cairo.
source "$(dirname "$0")/../lib.sh"
fetch cairomm \
  https://cairographics.org/releases/cairomm-1.18.1.tar.xz \
  e0e996a979ee52c840dca3ee74f5d005e3259b94ddce58f255d3b6f47c8cb41d
# Eccezioni wasm native: motivi in libsigcplusplus.sh
cxx="$SPIKE_CFLAGS -fwasm-exceptions"
meson_build cairomm -Dcpp_args="$cxx -I$PREFIX/include" -Dcpp_link_args="$cxx -L$PREFIX/lib" \
  -Dmaintainer-mode=false -Dbuild-documentation=false -Dbuild-examples=false -Dbuild-tests=false
