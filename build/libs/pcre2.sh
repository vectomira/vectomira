#!/usr/bin/env bash
# PCRE2 10.50 (BSD-3-Clause), nessuna patch. Solo la libreria a 8 bit, senza JIT.
source "$(dirname "$0")/../lib.sh"
fetch pcre2 \
  https://github.com/PCRE2Project/pcre2/releases/download/pcre2-10.50/pcre2-10.50.tar.bz2 \
  7fab184d17d8f24f52deb4eb3782af7484541913cbc75295c5d292b1cf9e1a1d
cmake_build pcre2 -DPCRE2_BUILD_PCRE2_8=ON -DPCRE2_SUPPORT_UNICODE=ON -DPCRE2_SUPPORT_JIT=OFF \
  -DPCRE2_BUILD_TESTS=OFF -DPCRE2_BUILD_PCRE2GREP=OFF
