#!/usr/bin/env bash
# Sorgenti di Inkscape 1.5 alpha (GPL-3.0-or-later) in $SRC/inkscape, ramo locale "wasm" con le nostre
# patch (build/patches/inkscape/*.patch, applicate con git am). Non esiste un tarball di release: clone
# superficiale del tag. Sottomodulo escluso perche' spento nella build: capypdf. po serve solo a demo/inkscape/dati.sh.
# Ripetibile: se il ramo "wasm" esiste gia', non tocca nulla e stampa solo i commit.
source "$(dirname "$0")/../lib.sh"
TAG=INKSCAPE_1_5_ALPHA
COMMIT=5ebced10d5dc94c813b3d715c6d8e157735267eb
SUB="src/3rdparty/2geom src/3rdparty/libcroco src/3rdparty/libdepixelize src/3rdparty/libuemf
 share/extensions share/themes po"
dir="$SRC/inkscape"
# Fine riga LF e percorsi lunghi: senza, le patch non si applicano e il checkout puo' fallire
g() { git -c core.autocrlf=false -c core.longpaths=true "$@"; }

if [ ! -d "$dir/.git" ]; then
  rm -rf "$dir.tmp"
  g clone --depth 1 --branch "$TAG" https://gitlab.com/inkscape/inkscape.git "$dir.tmp"
  mv "$dir.tmp" "$dir"
  git -C "$dir" config core.autocrlf false
  git -C "$dir" config core.longpaths true
  git -C "$dir" config user.name spike
  git -C "$dir" config user.email spike@localhost
fi
cd "$dir"
if ! git rev-parse -q --verify refs/heads/wasm >/dev/null; then
  [ "$(git rev-parse HEAD)" = "$COMMIT" ] || { echo "ERRORE: commit inatteso $(git rev-parse HEAD)" >&2; exit 1; }
  # shellcheck disable=SC2086
  g submodule update --init --depth 1 --jobs 4 $SUB
  # Il ramo nasce solo a patch applicate, cosi' un'interruzione non lascia uno stato a meta'
  git checkout -q --detach "$COMMIT"
  if compgen -G "$SPIKE_ROOT/build/patches/inkscape/*.patch" >/dev/null; then
    git am --keep-cr "$SPIKE_ROOT"/build/patches/inkscape/*.patch
  fi
  git checkout -q -b wasm
fi
echo "inkscape $COMMIT ($TAG), ramo $(git rev-parse --abbrev-ref HEAD), patch: $(git rev-list --count "$COMMIT"..HEAD)"
git submodule status
du -sh "$dir"
