#!/usr/bin/env bash
# HarfBuzz 14.6.0 (MIT "Old MIT") con FreeType e harfbuzz-subset, senza GLib.
# Patch nostra: niente dipendenza dai thread su Emscripten.
source "$(dirname "$0")/../lib.sh"
fetch harfbuzz \
  https://github.com/harfbuzz/harfbuzz/releases/download/14.6.0/harfbuzz-14.6.0.tar.xz \
  d07a007327277708a2a73ae437887cdbaf282937f6d03ca5467723e9099af586
# -Dc_args sostituisce quelli del cross-file, quindi vanno ripetuti qui
args="$SPIKE_CFLAGS -I$PREFIX/include -DHB_NO_MT"
meson_build harfbuzz -Dc_args="$args" -Dcpp_args="$args" \
  -Dfreetype=enabled -Dsubset=enabled \
  -Dglib=disabled -Dgobject=disabled -Dcairo=disabled -Dchafa=disabled -Dicu=disabled \
  -Dpng=disabled -Dzlib=disabled -Draster=disabled -Dvector=disabled -Dgpu=disabled \
  -Dgpu_demo=disabled -Dtests=disabled -Dintrospection=disabled -Ddocs=disabled \
  -Dutilities=disabled
