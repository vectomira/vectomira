#!/usr/bin/env bash
# libxslt e libexslt 1.1.45 (MIT), nessuna patch. Richiede libxml2 nel sysroot.
# Senza crypto, moduli dinamici, thread, debugger, Python, strumenti e test.
source "$(dirname "$0")/../lib.sh"
fetch libxslt \
  https://download.gnome.org/sources/libxslt/1.1/libxslt-1.1.45.tar.xz \
  9acfe68419c4d06a45c550321b3212762d92f41465062ca4ea19e632ee5d216e
cmake_build libxslt -DLIBXSLT_WITH_CRYPTO=OFF -DLIBXSLT_WITH_MODULES=OFF \
  -DLIBXSLT_WITH_THREADS=OFF -DLIBXSLT_WITH_DEBUGGER=OFF -DLIBXSLT_WITH_PROFILER=OFF \
  -DLIBXSLT_WITH_PYTHON=OFF -DLIBXSLT_WITH_PROGRAMS=OFF -DLIBXSLT_WITH_TESTS=OFF \
  -DLibXml2_DIR="$(ls -d "$PREFIX_FS"/lib/cmake/libxml2*)" \
  -DZLIB_INCLUDE_DIR="$PREFIX/include" -DZLIB_LIBRARY="$PREFIX/lib/libz.a"
