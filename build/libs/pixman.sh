#!/usr/bin/env bash
# pixman 0.46.4 (MIT). Patch nostra: niente dipendenza dai thread su Emscripten.
# Il tarball contiene collegamenti simbolici verso file non ancora estratti (solo CI, non
# servono): con l'impostazione predefinita di MSYS2 tar fallisce. winsymlinks:sys li crea come
# file speciali di MSYS senza chiedere privilegi. Su Linux la variabile non ha effetto.
export MSYS="${MSYS:+$MSYS }winsymlinks:sys"
source "$(dirname "$0")/../lib.sh"
fetch pixman \
  https://www.cairographics.org/releases/pixman-0.46.4.tar.xz \
  a098c33924754ad43f981b740f6d576c70f9ed1006e12221b1845431ebce1239
meson_build pixman -Dtests=disabled -Ddemos=disabled -Dgtk=disabled -Dlibpng=disabled \
  -Dopenmp=disabled -Dmmx=disabled -Dsse2=disabled -Dssse3=disabled -Dgnu-inline-asm=disabled
