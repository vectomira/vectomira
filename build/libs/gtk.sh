#!/usr/bin/env bash
# GTK 4.22.5 (LGPL-2.1+): solo backend Broadway, libreria statica, per wasm.
# Patch in build/patches/gtk/, descritte in docs/patch-note/gtk.md.
# Richiede nel sysroot: glib, pango, cairo, gdk-pixbuf, graphene, harfbuzz-subset, libepoxy, libtiff, libjpeg, libpng.
# Compila e installa solo libgtk-4.a, header e gtk4.pc: demo e strumenti si chiedono a parte, per esempio
#   ninja -C "$BLD/gtk" demos/gtk-demo/gtk4-demo.js
source "$(dirname "$0")/../lib.sh"
bash "$(dirname "$0")/gtk-fetch.sh"
gen_cross_file

if [ ! -f "$BLD/gtk/build.ninja" ]; then
  start=$SECONDS
  # Strumenti GLib dell'host. Senza, Meson legge i loro percorsi dai .pc del sysroot
  # (/Users/...) e su Windows non riesce a eseguirli.
  {
    echo "[binaries]"
    for t in glib-mkenums glib-genmarshal glib-compile-resources glib-compile-schemas gdbus-codegen; do
      echo "$t = '$t'"
    done
  } > "$BLD/gtk-host-tools.ini"
  # -Dc_args sostituisce quelli del cross-file, quindi vanno ripetuti.
  # -fno-strict-aliasing: GTK lo aggiunge solo per gcc e clang, non riconosce emcc.
  meson setup "$BLD/gtk" "$SRC/gtk" --cross-file "$CROSS_FILE" \
    --cross-file "$BLD/gtk-host-tools.ini" \
    --prefix "$PREFIX" --libdir lib --buildtype release \
    --default-library static --wrap-mode nofallback \
    "-Dc_args=$SPIKE_CFLAGS -I$PREFIX/include -fno-strict-aliasing" \
    -Dx11-backend=false -Dwayland-backend=false -Dbroadway-backend=true \
    -Dwin32-backend=false -Dmacos-backend=false -Dandroid-backend=false \
    -Dmedia-gstreamer=disabled -Dprint-cpdb=disabled -Dprint-cups=disabled \
    -Dvulkan=disabled -Dcloudproviders=disabled -Dsysprof=disabled \
    -Dtracker=disabled -Dcolord=disabled -Df16c=disabled -Daccesskit=disabled \
    -Dandroid-runtime=disabled -Dintrospection=disabled -Ddocumentation=false \
    -Dscreenshots=false -Dman-pages=false -Dprofile=default -Dbuild-demos=true \
    -Dbuild-testsuite=false -Dbuild-examples=false -Dbuild-tests=false
  echo "TEMPO configurazione: $((SECONDS - start)) s"
fi

start=$SECONDS
ninja -C "$BLD/gtk" -j "$JOBS" gtk/libgtk-4.a
echo "TEMPO compilazione: $((SECONDS - start)) s"
# Solo il tag devel: libreria, header e .pc. Gli altri elementi non sono stati compilati.
meson install -C "$BLD/gtk" --no-rebuild --tags devel --quiet
ls -l "$PREFIX_FS/lib/libgtk-4.a" "$PREFIX_FS/lib/pkgconfig/gtk4.pc"
