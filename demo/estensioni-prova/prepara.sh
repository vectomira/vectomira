#!/usr/bin/env bash
# Scarica e dispone Pyodide, le wheel e le estensioni di Inkscape, tutto fuori da git. Ripetibile.
# Uso (Git Bash):  bash demo/estensioni-prova/prepara.sh
# Variabili: PYO_DIR (predefinita ~/spike-tools/w/pyodide), ESTENSIONI (checkout di inkscape/extensions).
# Con PROVE_UPSTREAM=1 prepara anche pytest e i dati della suite di upstream (33 MB).
set -euo pipefail
QUI=$(cd "$(dirname "$0")" && pwd)
SPIKE="$(cygpath -m "$USERPROFILE")/spike-tools/w"
PYO_DIR=${PYO_DIR:-$SPIKE/pyodide}
VER=314.0.8
COMMIT=59fbb7bb7e2abd824339bda3e203a0bfcb06e5c8   # share/extensions al tag INKSCAPE_1_5_ALPHA
mkdir -p "$PYO_DIR/dl"

prendi() { # file sha256 url
  local f="$PYO_DIR/dl/$1"
  [ -f "$f" ] || { echo "scarico $1"; curl -fsSL --retry 3 -o "$f.parte" "$3"; mv "$f.parte" "$f"; }
  echo "$2 *$f" | sha256sum -c --quiet -
}
REL=https://github.com/pyodide/pyodide/releases/download/$VER
PYPI=https://files.pythonhosted.org/packages
prendi pyodide-$VER.tar.bz2 ce4ac9b450c22b1cee278ddda7c12ee5b83acb1f967d0675fff189be6739e574 $REL/pyodide-$VER.tar.bz2
prendi tinycss2-1.5.1-py3-none-any.whl 3415ba0f5839c062696996998176c4a3751d18b7edaaeeb658c9ce21ec150661 $PYPI/py3/t/tinycss2/tinycss2-1.5.1-py3-none-any.whl
prendi pyserial-3.5-py2.py3-none-any.whl c4451db6ba391ca6ca299fb3ec7bae67a5c55dde170964c7a14ceefec02f2cf0 $PYPI/py2.py3/p/pyserial/pyserial-3.5-py2.py3-none-any.whl
prendi scour-0.38.2.tar.gz 6881ec26660c130c5ecd996ac6f6b03939dd574198f50773f2508b81a68e0daf $PYPI/source/s/scour/scour-0.38.2.tar.gz

ESTENSIONI=${ESTENSIONI:-$SPIKE/src/inkscape/share/extensions}
if [ ! -f "$ESTENSIONI/inkex/base.py" ]; then
  ESTENSIONI="$SPIKE/src/inkscape-extensions"
  if [ ! -d "$ESTENSIONI/.git" ]; then
    git init -q "$ESTENSIONI"
    git -C "$ESTENSIONI" fetch -q --depth 1 https://gitlab.com/inkscape/extensions.git $COMMIT
    git -C "$ESTENSIONI" checkout -q FETCH_HEAD
  fi
fi
[ "$(git -C "$ESTENSIONI" rev-parse HEAD)" = $COMMIT ] || { echo "commit delle estensioni diverso da $COMMIT" >&2; exit 1; }

python -I "$QUI/prepara.py" "$PYO_DIR" "$ESTENSIONI" "${PROVE_UPSTREAM:-0}"
