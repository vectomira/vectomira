#!/usr/bin/env bash
# Funzioni comuni agli script build/libs/*.sh. Uso: source "$(dirname "$0")/../lib.sh"
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/env.sh"

# Genera il cross-file Meson dal modello, con il prefisso reale.
gen_cross_file() {
  # Scrittura atomica e solo se cambia: piu' build in parallelo condividono il file.
  local tmp="$CROSS_FILE.$$"
  local list; list="$(printf "'%s', " $SPIKE_CFLAGS)"; list="${list%, }"
  sed -e "s|@PREFIX@|$PREFIX|g" -e "s|@CFLAGS_LIST@|$list|g" \
    "$SPIKE_ROOT/build/emscripten-cross.ini.in" > "$tmp"
  if cmp -s "$tmp" "$CROSS_FILE" 2>/dev/null; then rm -f "$tmp"; else mv -f "$tmp" "$CROSS_FILE"; fi
}

# fetch NOME URL SHA256 -> scarica (una sola volta), verifica, estrae in $SRC/NOME
fetch() {
  local name="$1" url="$2" sha="$3" file
  file="$DL/$(basename "$url")"
  if [ ! -f "$file" ]; then
    curl -fsSL --retry 3 -o "$file.part" "$url"
    mv "$file.part" "$file"
  fi
  local got
  got="$(sha256sum "$file" | cut -d' ' -f1)"
  if [ "$got" != "$sha" ]; then
    echo "ERRORE sha256 di $file: atteso $sha, trovato $got" >&2
    exit 1
  fi
  if [ ! -d "$SRC/$name" ]; then
    mkdir -p "$SRC/$name.tmp"
    rm -rf "$SRC/$name.tmp"; mkdir -p "$SRC/$name.tmp"
    # --force-local: senza, tar legge "C:/..." come host remoto
    tar --force-local -xf "$file" -C "$SRC/$name.tmp" --strip-components=1
    mv "$SRC/$name.tmp" "$SRC/$name"
    # Patch locali, se esistono: build/patches/NOME/*.patch, in ordine
    if compgen -G "$SPIKE_ROOT/build/patches/$name/*.patch" >/dev/null; then
      for p in "$SPIKE_ROOT/build/patches/$name"/*.patch; do
        echo "patch: $p"
        patch -d "$SRC/$name" -p1 < "$p"
      done
    fi
  fi
}

# meson_build NOME [opzioni meson...] -> configura, compila, installa in $PREFIX
meson_build() {
  local name="$1"; shift
  gen_cross_file
  if [ ! -f "$BLD/$name/build.ninja" ]; then
    meson setup "$BLD/$name" "$SRC/$name" --cross-file "$CROSS_FILE" \
      --prefix "$PREFIX" --libdir lib --buildtype release \
      --default-library static --wrap-mode nofallback "$@"
  fi
  meson compile -C "$BLD/$name" -j "$JOBS"
  meson install -C "$BLD/$name" --no-rebuild
}

# cmake_build NOME [opzioni cmake...]
cmake_build() {
  local name="$1"; shift
  emcmake cmake -S "$SRC/$name" -B "$BLD/$name" -G Ninja \
    -DCMAKE_BUILD_TYPE=Release -DCMAKE_INSTALL_PREFIX="$PREFIX" \
    -DCMAKE_INSTALL_LIBDIR=lib -DBUILD_SHARED_LIBS=OFF \
    -DCMAKE_C_FLAGS="$SPIKE_CFLAGS" -DCMAKE_CXX_FLAGS="$SPIKE_CFLAGS" \
    -DCMAKE_FIND_ROOT_PATH="$PREFIX" "$@"
  cmake --build "$BLD/$name" -j "$JOBS"
  cmake --install "$BLD/$name"
}
