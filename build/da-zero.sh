#!/usr/bin/env bash
# Criterio 4: esegue build/tutto.sh in una cartella di lavoro vuota.
# Uso: bash build/da-zero.sh [CARTELLA]   (forma C:/... su Windows; predefinita: w-zero accanto a quella normale)
# Il risultato va in CARTELLA/da-zero.log; l'ultima riga e' "Fine: ... rc=N".
set -uo pipefail
cd "$(dirname "$0")/.."
if command -v cygpath >/dev/null 2>&1; then
  export WORK="${1:-$(cygpath -m "$USERPROFILE")/spike-tools/w-zero}"
else
  export WORK="${1:-$HOME/spike-tools/w-zero}"
fi
if [ -e "$WORK" ] && [ -n "$(ls -A "$WORK" 2>/dev/null)" ]; then echo "La cartella $WORK non e' vuota: scegline una vuota."; exit 2; fi
mkdir -p "$WORK"
{
  echo "Inizio: $(date '+%F %T')  WORK=$WORK  JOBS=${JOBS:-predefinito}"
  bash build/tutto.sh
  rc=$?
  du -sh "$WORK" 2>/dev/null
  echo "Fine: $(date '+%F %T')  rc=$rc"
} > "$WORK/da-zero.log" 2>&1
exit "$(tail -n 1 "$WORK/da-zero.log" | sed 's/.*rc=//')"
