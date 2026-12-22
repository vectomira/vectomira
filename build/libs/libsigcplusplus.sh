#!/usr/bin/env bash
# libsigc++ 3.6.0 (LGPL-3.0+), API 3.0. Primo anello dello stack C++: nessuna patch.
source "$(dirname "$0")/../lib.sh"
fetch libsigcplusplus \
  https://download.gnome.org/sources/libsigc++/3.6/libsigc++-3.6.0.tar.xz \
  c3d23b37dfd6e39f2e09f091b77b1541fbfa17c4f0b6bf5c89baef7229080e17
# Eccezioni wasm native in tutte le librerie C++ e negli eseguibili che le usano. Mai -fexceptions:
# e' la modalita' JS, incompatibile con -sSUPPORT_LONGJMP=wasm e con JSPI.
# -Dcpp_args e -Dcpp_link_args sostituiscono quelli del cross-file, quindi si ripetono.
cxx="$SPIKE_CFLAGS -fwasm-exceptions"
meson_build libsigcplusplus -Dcpp_args="$cxx -I$PREFIX/include" -Dcpp_link_args="$cxx -L$PREFIX/lib" \
  -Dmaintainer-mode=false -Dbuild-documentation=false -Dbuild-examples=false -Dbuild-tests=false
