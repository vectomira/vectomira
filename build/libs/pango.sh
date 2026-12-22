#!/usr/bin/env bash
# Pango 1.56.4 (LGPL-2.0+): pango, pangoft2, pangofc, pangocairo.
# Patch nostre in build/patches/pango/: niente strumenti, fontconfig senza thread.
# Richiede GLib, fribidi, harfbuzz, fontconfig, freetype e cairo nel sysroot.
source "$(dirname "$0")/../lib.sh"
fetch pango \
  https://download.gnome.org/sources/pango/1.56/pango-1.56.4.tar.xz \
  17065e2fcc5f5a5bdbffc884c956bfc7c451a96e8c4fb2f8ad837c6413cb5a01
# Il glib-mkenums del sysroot e' uno script Python senza estensione: su Windows Meson non lo
# riconosce come programma. Si indica quello dell'host con un secondo cross-file.
mkenums="$(command -v glib-mkenums)" || { echo "ERRORE: manca glib-mkenums sull'host" >&2; exit 1; }
if command -v cygpath >/dev/null 2>&1; then mkenums="$(cygpath -m "$mkenums")"; fi
printf "[binaries]\nglib-mkenums = '%s'\n" "$mkenums" > "$BLD/pango-host-tools.ini"
# -fno-strict-aliasing: Pango lo aggiunge solo se il compilatore si chiama gcc o clang, e per
# Meson emcc e' "emscripten". -Dc_args sostituisce quelli del cross-file, quindi si ripetono.
meson_build pango --cross-file "$BLD/pango-host-tools.ini" \
  -Dc_args="$SPIKE_CFLAGS -I$PREFIX/include -fno-strict-aliasing" \
  -Dintrospection=disabled -Ddocumentation=false -Dman-pages=false \
  -Dbuild-testsuite=false -Dbuild-examples=false -Dsysprof=disabled \
  -Dlibthai=disabled -Dxft=disabled -Dfontconfig=enabled -Dfreetype=enabled -Dcairo=enabled
