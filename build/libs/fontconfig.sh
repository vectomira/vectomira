#!/usr/bin/env bash
# fontconfig 2.16.0 (licenza MIT-like). Patch nostra: niente dipendenza dai thread su Emscripten.
# Strumento host richiesto: gperf (in MSYS2: pacman -S gperf).
source "$(dirname "$0")/../lib.sh"
command -v gperf >/dev/null || { echo "ERRORE: manca gperf (pacman -S gperf)" >&2; exit 1; }
fetch fontconfig \
  https://www.freedesktop.org/software/fontconfig/release/fontconfig-2.16.0.tar.xz \
  6a33dc555cc9ba8b10caf7695878ef134eeb36d0af366041f639b1da9b6ed220
gen_cross_file
# I percorsi compilati nella libreria sono quelli del filesystem virtuale del browser, non
# quelli della macchina di build: per questo si installa solo la parte "devel" (libreria,
# header, .pc). Un install completo scriverebbe in /etc e /usr della macchina di build.
# Il fonts.conf usato a runtime e' demo/fonts/fonts.conf, da mettere in /etc/fonts.
# Cache in /tmp: fontconfig non sa creare /var/cache/... se manca anche /var, come in MEMFS.
if [ ! -f "$BLD/fontconfig/build.ninja" ]; then
  meson setup "$BLD/fontconfig" "$SRC/fontconfig" --cross-file "$CROSS_FILE" \
    --prefix "$PREFIX" --libdir lib --buildtype release \
    --default-library static --wrap-mode nofallback \
    -Dc_args="$SPIKE_CFLAGS -I$PREFIX/include -DFC_NO_MT" \
    -Ddoc=disabled -Dnls=disabled -Dtests=disabled -Dtools=disabled -Dcache-build=disabled \
    -Diconv=disabled -Dxml-backend=expat -Dfontations=disabled \
    -Ddefault-fonts-dirs=/usr/share/fonts -Dadditional-fonts-dirs=no \
    -Dcache-dir=/tmp/fontconfig -Dbaseconfig-dir=/etc/fonts -Dconfig-dir=/etc/fonts/conf.d \
    -Dtemplate-dir=/usr/share/fontconfig/conf.avail -Dxml-dir=/usr/share/xml/fontconfig
fi
meson compile -C "$BLD/fontconfig" -j "$JOBS"
meson install -C "$BLD/fontconfig" --no-rebuild --tags devel
