#!/usr/bin/env bash
# Configura Inkscape 1.5 alpha con emcmake in $BLD/inkscape. NON compila.
# Opzioni e motivi: docs/inkscape-port-piano.md. Log: prove/inkscape-deps/inkscape-configure.log
# Uso: inkscape-configure.sh [opzioni cmake in piu']. PULITA=1 riparte da una cartella vuota.
source "$(dirname "$0")/../lib.sh"
bash "$SPIKE_ROOT/build/libs/inkscape-fetch.sh"
log="$SPIKE_ROOT/prove/inkscape-deps/inkscape-configure.log"
mkdir -p "$(dirname "$log")"
[ -z "${PULITA:-}" ] || rm -rf "$BLD/inkscape"

flags="$SPIKE_CFLAGS"
opt=(
  -G Ninja
  -DCMAKE_BUILD_TYPE=Release
  -DCMAKE_C_FLAGS="$flags"
  # Eccezioni wasm native: motivi in libsigcplusplus.sh
  -DCMAKE_CXX_FLAGS="$flags -fwasm-exceptions"
  -DCMAKE_EXPORT_COMPILE_COMMANDS=ON

  # Dove cercare. La toolchain di Emscripten sovrascrive PKG_CONFIG_LIBDIR: CMake aggiunge pero'
  # CMAKE_PREFIX_PATH a PKG_CONFIG_PATH, e cosi' i .pc del sysroot si trovano lo stesso.
  -DCMAKE_FIND_ROOT_PATH="$PREFIX"
  -DCMAKE_PREFIX_PATH="$PREFIX"
  -DPKG_CONFIG_ARGN=--static

  # Percorsi nel filesystem virtuale della pagina: i dati finiranno in /usr/share/inkscape
  -DCMAKE_INSTALL_PREFIX=/usr
  -DCMAKE_INSTALL_LIBDIR=lib

  -DBUILD_SHARED_LIBS=OFF
  -DBUILD_TESTING=OFF

  # Funzioni rimandate (docs/fase4-inkscape.md)
  -DWITH_NLS=OFF
  -DWITH_ICU=OFF   # opzione nostra, patch 0001: ICU serve solo ai nomi dei caratteri
  -DWITH_POPPLER=OFF -DENABLE_POPPLER_CAIRO=OFF
  -DWITH_CAPYPDF=OFF
  -DWITH_LIBCDR=OFF -DWITH_LIBVISIO=OFF -DWITH_LIBWPG=OFF
  -DWITH_IMAGE_MAGICK=OFF -DWITH_GRAPHICS_MAGICK=OFF
  -DWITH_LIBSPELLING=OFF -DWITH_GSOURCEVIEW=OFF
  -DWITH_GNU_READLINE=OFF -DWITH_JEMALLOC=OFF -DWITH_ASAN=OFF -DTESTS_WITH_ASAN=OFF
  -DWITH_MANPAGE_COMPRESSION=OFF

  # lib2geom dal sysroot (stesso commit del sottomodulo); le altre dalle copie interne
  -DWITH_INTERNAL_2GEOM=OFF
  -DWITH_INTERNAL_UEMF=ON -DWITH_INTERNAL_DEPIXELIZE=ON
  -DWITH_INTERNAL_AUTOTRACE=ON -DWITH_INTERNAL_ADAPTAGRAMS=ON

  # FindGSL non riceve i percorsi da pkg-config in cross-build
  -DGSL_INCLUDE_DIR="$PREFIX/include" -DGSL_LIBRARY="$PREFIX/lib/libgsl.a"
  -DGSL_CBLAS_LIBRARY="$PREFIX/lib/libgslcblas.a"
)
# Senza pipefail qui si perderebbe l'esito di cmake dietro a tee
emcmake cmake -S "$SRC/inkscape" -B "$BLD/inkscape" "${opt[@]}" "$@" 2>&1 | tee "$log"
