#!/usr/bin/env bash
# Little CMS 2.20 (MIT), senza i plugin GPL (fastfloat, threaded).
# Patch nostra: niente dipendenza dai thread su Emscripten.
source "$(dirname "$0")/../lib.sh"
fetch lcms2 \
  https://github.com/mm2/Little-CMS/releases/download/lcms2.20/lcms2-2.20.tar.gz \
  18ff5504fa9cc8a2b1f3591180d90ead16c8a2ea78e530523b46eab70e1ca6b9
meson_build lcms2 -Dtests=disabled -Djpeg=disabled -Dtiff=disabled -Dutils=false \
  -Dfastfloat=false -Dthreaded=false
