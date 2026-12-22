#!/usr/bin/env bash
# FreeType 2.14.3 (licenza FTL o GPL-2), nessuna patch. Senza HarfBuzz (autohinter semplice):
# cosi' non c'e' dipendenza circolare. PNG acceso per i font a bitmap (emoji).
source "$(dirname "$0")/../lib.sh"
fetch freetype \
  https://download.savannah.gnu.org/releases/freetype/freetype-2.14.3.tar.xz \
  36bc4f1cc413335368ee656c42afca65c5a3987e8768cc28cf11ba775e785a5f
meson_build freetype -Dharfbuzz=disabled -Dbrotli=disabled -Dbzip2=disabled -Dpng=enabled \
  -Dzlib=system -Dmmap=disabled -Dtests=disabled
