#!/usr/bin/env bash
# Compila la prova in tests/glib-mainloop/dist/.
# Varianti per gli esperimenti: NAME=... LINK_MODE="..." FFI_LIB=/percorso/libffi.a
set -euo pipefail
cd "$(dirname "$0")"
source ../../build/env.sh
NAME="${NAME:-glib-mainloop}"
LINK_MODE="${LINK_MODE--sJSPI -sEMULATE_FUNCTION_POINTER_CASTS}"
mkdir -p dist
libs="$(pkg-config --static --libs gio-2.0)"
if [ -n "${FFI_LIB:-}" ]; then libs="${libs//-lffi/$FFI_LIB}"; fi
set -x
# shellcheck disable=SC2046,SC2086
emcc $SPIKE_CFLAGS -Wall -Wno-unused-parameter -I../../build/runtime \
  main.c ../../build/runtime/spike-mainloop.c \
  $(pkg-config --cflags gio-2.0) $libs \
  $LINK_MODE -sALLOW_TABLE_GROWTH -sALLOW_MEMORY_GROWTH -sSTACK_SIZE=1MB \
  -sENVIRONMENT=web -sASSERTIONS=1 --profiling-funcs \
  -o "dist/$NAME.js"
