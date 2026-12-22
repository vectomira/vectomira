#!/usr/bin/env bash
# Boehm GC 8.2.12 (licenza MIT-like), senza thread. Limiti e uso: docs/patch-note/deps-inkscape-c.md
# Patch nostra: su Emscripten i dati statici del programma sono radici, come sulle altre piattaforme.
source "$(dirname "$0")/../lib.sh"
fetch bdwgc \
  https://github.com/bdwgc/bdwgc/releases/download/v8.2.12/gc-8.2.12.tar.gz \
  42e5194ad06ab6ffb806c83eb99c03462b495d979cda782f3c72c08af833cd4e
cmake_build bdwgc -Denable_threads=OFF -Denable_parallel_mark=OFF \
  -Denable_thread_local_alloc=OFF -Denable_handle_fork=OFF -Denable_munmap=OFF \
  -Denable_dynamic_loading=OFF -Denable_emscripten_asyncify=OFF -Dbuild_cord=OFF \
  -Denable_cplusplus=OFF -Dbuild_tests=OFF -Denable_docs=OFF
