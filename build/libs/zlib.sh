#!/usr/bin/env bash
# zlib 1.4 (licenza zlib), nessuna patch.
source "$(dirname "$0")/../lib.sh"
fetch zlib \
  https://github.com/madler/zlib/releases/download/v1.4/zlib-1.4.tar.xz \
  4f11c512053d7bab8d9e9b89bde3575add3e4c50a383b42ef6cb837035fc5a7c
cmake_build zlib -DZLIB_BUILD_SHARED=OFF -DZLIB_BUILD_STATIC=ON -DZLIB_BUILD_TESTING=OFF
