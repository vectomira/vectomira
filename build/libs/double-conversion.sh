#!/usr/bin/env bash
# double-conversion 3.4.0 (BSD-3-Clause), nessuna patch.
source "$(dirname "$0")/../lib.sh"
fetch double-conversion \
  https://github.com/google/double-conversion/archive/v3.4.0/double-conversion-3.4.0.tar.gz \
  42fd4d980ea86426e457b24bdfa835a6f5ad9517ddb01cdb42b99ab9c8dd5dc9
# Eccezioni wasm native: motivi in libsigcplusplus.sh
SPIKE_CFLAGS="$SPIKE_CFLAGS -fwasm-exceptions"
cmake_build double-conversion -DBUILD_TESTING=OFF
