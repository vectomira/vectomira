#!/usr/bin/env bash
# libjpeg-turbo 3.2.2 (IJG + BSD-3-Clause), nessuna patch. Senza SIMD, API libjpeg v6b.
source "$(dirname "$0")/../lib.sh"
fetch libjpeg-turbo \
  https://github.com/libjpeg-turbo/libjpeg-turbo/releases/download/3.2.2/libjpeg-turbo-3.2.2.tar.gz \
  6d47c2b56790451c118a7a5d6a905c7a0f0ca51ba7adeaf5321f576d95ed385a
cmake_build libjpeg-turbo -DENABLE_SHARED=OFF -DENABLE_STATIC=ON -DWITH_SIMD=OFF \
  -DWITH_TURBOJPEG=OFF -DWITH_TOOLS=OFF -DWITH_TESTS=OFF
