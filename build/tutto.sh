#!/usr/bin/env bash
# Build completa da zero: tutte le librerie, GTK e le demo. Un solo comando (criterio 4).
#
#   bash build/tutto.sh            compila cio' che manca
#   WORK=/altra/cartella bash build/tutto.sh    build pulita in una cartella nuova
#
# Prerequisiti: vedi build/README.md (MSYS2 UCRT64 o Linux, emsdk con la versione di env.sh).
set -euo pipefail
source "$(dirname "$0")/env.sh"
cd "$SPIKE_ROOT"

# L'ordine conta: ogni riga dipende da quelle sopra.
LIBS=(
  zlib libffi pcre2 glib
  libpng libjpeg-turbo libtiff
  pixman freetype harfbuzz fribidi expat fontconfig libepoxy
  cairo pango graphene gdk-pixbuf
  gtk
  libsigcplusplus glibmm cairomm pangomm gtkmm
  libxml2 libxslt lcms2 gsl double-conversion potrace bdwgc boost lib2geom
)
inizio=$SECONDS
for l in "${LIBS[@]}"; do
  t=$SECONDS
  if bash "build/libs/$l.sh" > "$WORK/tutto-$l.log" 2>&1; then
    printf 'ok       %-14s %4d s\n' "$l" $((SECONDS - t))
  else
    printf 'FALLITA  %-14s (log: %s)\n' "$l" "$WORK/tutto-$l.log"
    tail -n 25 "$WORK/tutto-$l.log"
    exit 1
  fi
done
bash build/controlla-longjmp.sh

for d in prima-finestra gtk4-demo gtkmm-prova; do
  if [ -f "demo/$d/build.sh" ]; then
    t=$SECONDS
    bash "demo/$d/build.sh" > "$WORK/tutto-demo-$d.log" 2>&1 \
      && printf 'ok       demo %-9s %4d s\n' "$d" $((SECONDS - t)) \
      || { echo "FALLITA demo $d"; tail -n 25 "$WORK/tutto-demo-$d.log"; exit 1; }
  fi
done
echo "Build completa in $((SECONDS - inizio)) s. Per servire: node demo/serve.mjs"
