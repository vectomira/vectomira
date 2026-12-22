#!/usr/bin/env bash
# libxml2 2.15.4 (MIT), nessuna patch. Con zlib e con iconv della libc di Emscripten (musl).
# Senza thread, moduli dinamici, HTTP, ICU, Python, strumenti e test. LZMA e FTP non esistono
# piu' in questa serie.
source "$(dirname "$0")/../lib.sh"
fetch libxml2 \
  https://download.gnome.org/sources/libxml2/2.15/libxml2-2.15.4.tar.xz \
  98087fd181d9070724f3fbc65c7377db03038eb92bd882374daff44940138821
cmake_build libxml2 -DLIBXML2_WITH_ZLIB=ON -DLIBXML2_WITH_ICONV=ON \
  -DLIBXML2_WITH_THREADS=OFF -DLIBXML2_WITH_TLS=OFF -DLIBXML2_WITH_MODULES=OFF \
  -DLIBXML2_WITH_HTTP=OFF -DLIBXML2_WITH_ICU=OFF -DLIBXML2_WITH_PYTHON=OFF \
  -DLIBXML2_WITH_READLINE=OFF -DLIBXML2_WITH_DEBUG=OFF -DLIBXML2_WITH_DOCS=OFF \
  -DLIBXML2_WITH_PROGRAMS=OFF -DLIBXML2_WITH_TESTS=OFF \
  -DZLIB_INCLUDE_DIR="$PREFIX/include" -DZLIB_LIBRARY="$PREFIX/lib/libz.a"
