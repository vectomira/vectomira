#!/usr/bin/env bash
# Compila il caso minimo in tests/cpp-eccezioni/dist/. EXTRA: opzioni di link in piu'.
set -euo pipefail
cd "$(dirname "$0")"
source ../../build/env.sh
mkdir -p dist
set -x
emcc $SPIKE_CFLAGS -c frame.c -o dist/frame.o
# shellcheck disable=SC2086
em++ $SPIKE_CFLAGS -std=c++17 -fwasm-exceptions main.cpp dist/frame.o \
  -sJSPI -sEMULATE_FUNCTION_POINTER_CASTS -sALLOW_TABLE_GROWTH -sSTACK_SIZE=1MB \
  -sENVIRONMENT=web --profiling-funcs ${EXTRA:-} -o dist/cpp-eccezioni.js
