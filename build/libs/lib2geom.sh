#!/usr/bin/env bash
# lib2geom 1.5.0 di sviluppo (LGPL-2.1 o MPL-1.1; con 2GEOM_USE_GPL_CODE anche file GPL), nessuna patch.
# Si usa il commit fissato dal sottomodulo di Inkscape 1.5 alpha (src/3rdparty/2geom), non un tag.
# Richiede nel sysroot Boost, double-conversion, GSL e GLib. Cairo serve solo a un header (cairo-path-sink.h).
source "$(dirname "$0")/../lib.sh"
sub="$SRC/inkscape/src/3rdparty/2geom"
[ -e "$sub/.git" ] || bash "$SPIKE_ROOT/build/libs/inkscape-fetch.sh"
if [ ! -d "$SRC/lib2geom" ]; then
  rm -rf "$SRC/lib2geom.tmp"; mkdir -p "$SRC/lib2geom.tmp"
  git -C "$sub" archive HEAD | tar --force-local -xf - -C "$SRC/lib2geom.tmp"
  for p in "$SPIKE_ROOT"/build/patches/lib2geom/*.patch; do
    [ -f "$p" ] || continue
    echo "patch: $p"; patch -d "$SRC/lib2geom.tmp" -p1 < "$p"
  done
  mv "$SRC/lib2geom.tmp" "$SRC/lib2geom"
fi
echo "lib2geom: commit $(git -C "$sub" rev-parse HEAD)"
# Eccezioni wasm native: motivi in libsigcplusplus.sh
SPIKE_CFLAGS="$SPIKE_CFLAGS -fwasm-exceptions"
# Nomi GSL espliciti: FindGSL di CMake non riceve i percorsi da pkg-config in cross-build.
# CMAKE_DISABLE_FIND_PACKAGE_*: niente thread (-pthread) ne' Cython.
# RAGEL_PROGRAM vuoto: si usa svg-path-parser.cpp gia' generato, senza riscriverlo.
cmake_build lib2geom -DCMAKE_PREFIX_PATH="$PREFIX" \
  -D2GEOM_TESTING=OFF -D2GEOM_BUILD_SHARED=OFF \
  -DGSL_INCLUDE_DIR="$PREFIX/include" -DGSL_LIBRARY="$PREFIX/lib/libgsl.a" \
  -DGSL_CBLAS_LIBRARY="$PREFIX/lib/libgslcblas.a" \
  -DCMAKE_DISABLE_FIND_PACKAGE_Threads=ON -DCMAKE_DISABLE_FIND_PACKAGE_Cython=ON -DRAGEL_PROGRAM=
ls -l "$PREFIX_FS/lib/lib2geom.a"
