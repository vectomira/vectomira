#!/usr/bin/env bash
# libpng 1.6.59 (licenza libpng-2.0), nessuna patch. Richiede zlib nel sysroot.
source "$(dirname "$0")/../lib.sh"
fetch libpng \
  https://download.sourceforge.net/libpng/libpng-1.6.59.tar.xz \
  d80dd2a38a37f803cb9b6ac7b14bd6e74ddc3b654780a8380bdf93523fdb4389
cmake_build libpng -DPNG_SHARED=OFF -DPNG_STATIC=ON -DPNG_TESTS=OFF -DPNG_TOOLS=OFF \
  -DPNG_HARDWARE_OPTIMIZATIONS=OFF \
  -DZLIB_INCLUDE_DIR="$PREFIX/include" -DZLIB_LIBRARY="$PREFIX/lib/libz.a"
# Quando l'host e' Windows il CMakeLists genera i .pc ma non li installa ("NOT CMAKE_HOST_WIN32").
cp "$BLD/libpng/libpng16.pc" "$PREFIX_FS/lib/pkgconfig/libpng16.pc"
cp "$BLD/libpng/libpng16.pc" "$PREFIX_FS/lib/pkgconfig/libpng.pc"
