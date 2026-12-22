#!/usr/bin/env bash
# Compila le varianti usate per gli esperimenti. FFI_ORIGINALE = libffi.a senza la nostra patch.
set -euo pipefail
cd "$(dirname "$0")"
NAME=glib-mainloop bash build.sh
NAME=senza-cast LINK_MODE="-sJSPI" bash build.sh
if [ -n "${FFI_ORIGINALE:-}" ]; then
  NAME=ffi-originale FFI_LIB="$FFI_ORIGINALE" bash build.sh
  NAME=ffi-originale-senza-cast LINK_MODE="-sJSPI" FFI_LIB="$FFI_ORIGINALE" bash build.sh
fi
