#!/usr/bin/env bash
# Riesegue le prove della base di Inkscape: lib2geom e configurazione CMake.
set -uo pipefail
cd "$(dirname "$0")/.."
bash tests/lib2geom/esegui.sh 2>&1 | tail -n 14; echo "lib2geom rc=${PIPESTATUS[0]}"
bash build/libs/inkscape-configure.sh 2>&1 | tail -n 6; echo "configure rc=${PIPESTATUS[0]}"
