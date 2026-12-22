#!/usr/bin/env bash
# Verifica che env.sh regga il caricamento da uno script figlio (padre -> figlio).
set -euo pipefail
source "$(dirname "$0")/env.sh"
echo "padre: emcc=$(_emver) node=$(node --version)"
bash -c 'source "$0/build/env.sh" && echo "figlio: emcc=$(_emver) node=$(node --version) EMSDK_DIR=$EMSDK_DIR"' "$SPIKE_ROOT"
