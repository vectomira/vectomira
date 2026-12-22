#!/usr/bin/env bash
# Expat 2.11.0 (MIT), nessuna patch.
source "$(dirname "$0")/../lib.sh"
fetch expat \
  https://github.com/libexpat/libexpat/releases/download/R_2_11_0/expat-2.11.0.tar.xz \
  61e7614b602201c28a189dafee78f5bceaee192bbde46a930752ff09cf5542fa
cmake_build expat -DEXPAT_SHARED_LIBS=OFF -DEXPAT_BUILD_TOOLS=OFF -DEXPAT_BUILD_EXAMPLES=OFF \
  -DEXPAT_BUILD_TESTS=OFF -DEXPAT_BUILD_DOCS=OFF -DEXPAT_BUILD_PKGCONFIG=ON
