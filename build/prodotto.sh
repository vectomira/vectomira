#!/usr/bin/env bash
# Il prodotto dopo build/tutto.sh: scarica Inkscape, applica le patch, compila e collega la pagina.
# Uso: bash build/prodotto.sh        (RILASCIO=1 per la versione da pubblicare)
# Variabili passate a demo/inkscape/build.sh: USCITA, SOLO_LINK, RILASCIO. WORK come in build/env.sh.
set -euo pipefail
cd "$(dirname "$0")/.."
inizio=$SECONDS
bash build/libs/inkscape.sh
bash demo/inkscape/build.sh
echo "Prodotto pronto in $((SECONDS - inizio)) s. Per servire: node demo/serve.mjs, poi /demo/inkscape/"
