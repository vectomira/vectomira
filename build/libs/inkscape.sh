#!/usr/bin/env bash
# Compila la libreria statica inkscape_base (tutti i sorgenti di Inkscape 1.5 alpha) e le librerie interne
# in $BLD/inkscape. Gli eseguibili inkscape e inkview no: li collega demo/inkscape/build.sh per la pagina.
# TUTTO=1 prosegue oltre gli errori (ninja -k 0), utile per vederli tutti insieme.
source "$(dirname "$0")/../lib.sh"
if [ ! -f "$BLD/inkscape/build.ninja" ]; then
  bash "$SPIKE_ROOT/build/libs/inkscape-configure.sh"
else
  bash "$SPIKE_ROOT/build/libs/inkscape-fetch.sh"
fi
log="$SPIKE_ROOT/prove/inkscape/compilazione.log"
mkdir -p "$(dirname "$log")"
start=$SECONDS
ninja -C "$BLD/inkscape" -j "$JOBS" ${TUTTO:+-k 0} inkscape_base > "$log" 2>&1 || {
  grep -E 'error:|FAILED|ninja:' "$log" | head -60; echo "ERRORE: vedi $log" >&2; exit 1; }
tail -n 2 "$log"
echo "TEMPO compilazione: $((SECONDS - start)) s"
find "$BLD/inkscape" -name '*.a' -exec ls -l {} +
