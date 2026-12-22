#!/usr/bin/env bash
# Ricompila le librerie senza GLib che usano setjmp (dopo un cambio di SPIKE_CFLAGS).
set -euo pipefail
source "$(dirname "$0")/env.sh"
for l in libpng libtiff freetype; do
  rm -rf "$BLD/$l"
  bash "$SPIKE_ROOT/build/libs/$l.sh" > "$WORK/ricompila-$l.log" 2>&1 \
    && echo "ok $l" || { echo "FALLITA $l"; tail -n 20 "$WORK/ricompila-$l.log"; exit 1; }
done
bash "$SPIKE_ROOT/build/controlla-longjmp.sh" || true
