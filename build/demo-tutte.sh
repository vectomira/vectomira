#!/usr/bin/env bash
# Rilinka tutte le demo contro la libgtk installata nel sysroot.
set -euo pipefail
source "$(dirname "$0")/env.sh"
cd "$SPIKE_ROOT"
for d in prima-finestra gtk4-demo gtkmm-prova lista-prova; do
  t=$SECONDS
  bash "demo/$d/build.sh" > "$WORK/demo-$d.log" 2>&1 \
    && printf 'ok       %-15s %4d s\n' "$d" $((SECONDS - t)) \
    || { echo "FALLITA $d"; tail -n 25 "$WORK/demo-$d.log"; exit 1; }
done
ls -l demo/*/dist/*.wasm
