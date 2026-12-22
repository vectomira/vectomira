#!/usr/bin/env bash
# Compila e installa nel sysroot wasm le librerie grafiche e di testo senza GLib, poi le prova.
# Uso: bash build/libs-grafiche.sh [--da-zero]
#   --da-zero cancella prima le loro cartelle in $SRC e $BLD (non gli archivi in $DL).
# Risultato in prove/fase1/librerie-grafiche.log; log di compilazione in $BLD/log/.
path_iniziale="$PATH"
source "$(dirname "$0")/lib.sh"
# Caricare emsdk_env.sh due volte (qui e in ogni script figlio) toglie Node dal PATH.
# I figli partono quindi dal PATH iniziale e senza variabili EMSDK*, come se lanciati da soli.
figlio() {
  local v togli=()
  for v in $(compgen -e | grep '^EMSDK'); do togli+=(-u "$v"); done
  env "${togli[@]}" PATH="$path_iniziale" bash "$@"
}
libs="libpng libjpeg-turbo libtiff pixman freetype harfbuzz expat fontconfig libepoxy"
root="$SPIKE_ROOT"
log="$root/prove/fase1/librerie-grafiche.log"
mkdir -p "$BLD/log" "$(dirname "$log")"

# Strumento host per fontconfig
if ! command -v gperf >/dev/null && command -v pacman >/dev/null; then
  pacman -S --noconfirm --needed gperf
fi
# zlib ha il suo script; qui la si compila solo se manca
[ -f "$PREFIX_FS/lib/libz.a" ] || figlio "$root/build/libs/zlib.sh" > "$BLD/log/zlib.log" 2>&1

if [ "${1:-}" = "--da-zero" ]; then
  for l in $libs; do rm -rf "${SRC:?}/$l" "${BLD:?}/$l"; done
fi

for l in $libs; do
  t=$SECONDS
  if ! figlio "$root/build/libs/$l.sh" > "$BLD/log/$l.log" 2>&1; then
    echo "ERRORE: $l (log completo: $BLD/log/$l.log)" >&2
    tail -n 30 "$BLD/log/$l.log" >&2
    exit 1
  fi
  echo "compilata $l in $((SECONDS - t)) s"
done

{
  echo "# $(date '+%Y-%m-%d %H:%M'), Emscripten $EMSCRIPTEN_VERSION, build/libs-grafiche.sh ${1:-}"
  echo; echo "== pkg-config --static --libs"
  for p in libpng libjpeg libtiff-4 pixman-1 freetype2 harfbuzz harfbuzz-subset expat fontconfig epoxy; do
    flags="$(pkg-config --static --libs "$p")"
    echo "$p $(pkg-config --modversion "$p"): $flags"
    case "$flags" in *pthread*) echo "ERRORE: $p porta con se' -pthread"; exit 1;; esac
  done
  echo; echo "== dimensione degli archivi (byte)"
  for a in png16 jpeg tiff pixman-1 freetype harfbuzz harfbuzz-subset expat fontconfig epoxy; do
    printf '%-22s %s\n' "lib$a.a" "$(wc -c < "$PREFIX_FS/lib/lib$a.a")"
  done
  echo; echo "== tests/freetype-harfbuzz (Node)"
  figlio "$root/tests/freetype-harfbuzz/esegui.sh" 2>&1
} | tee "$log"
