#!/usr/bin/env bash
# Ambiente comune per tutti gli script di build. Da caricare con: source build/env.sh
# Funziona in MSYS2 UCRT64 (Windows) e su Linux con emsdk.

# Versioni fissate
export EMSCRIPTEN_VERSION=7.0.5
export GTK_VERSION=4.22.5
export GLIB_VERSION=2.88.1

_here="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
if command -v cygpath >/dev/null 2>&1; then
  # MSYS2: percorsi in forma C:/... cosi' li capiscono sia bash sia i programmi nativi
  _p() { cygpath -m "$1"; }
  _sep=';'
  : "${SPIKE_TOOLS:=$(cygpath -m "$USERPROFILE")/spike-tools}"
  # Cartella di lavoro corta: i percorsi di build di GTK superano facilmente i 260 caratteri
  : "${WORK:=$SPIKE_TOOLS/w}"
else
  _p() { printf '%s' "$1"; }
  _sep=':'
  : "${SPIKE_TOOLS:=$HOME/spike-tools}"
  : "${WORK:=$_here/work}"
fi
export SPIKE_ROOT="$(_p "$_here")"
export SPIKE_TOOLS WORK
export EMSDK_DIR="${EMSDK_DIR:-$SPIKE_TOOLS/emsdk}"

# Sorgenti, build e sysroot wasm (fuori da git)
export SRC="$WORK/src"       # sorgenti scaricati
export BLD="$WORK/build"     # cartelle di build
export DL="$WORK/dl"         # archivi scaricati
# Sysroot wasm: include/, lib/, lib/pkgconfig/
#   PREFIX_FS = percorso per bash (C:/... su Windows)
#   PREFIX    = percorso passato a Meson, CMake, emcc, pkg-config
# Su Windows i due differiscono: Meson, compilando per Emscripten, applica le regole POSIX
# e rifiuta "C:/..." come prefisso ("must be an absolute path"). Si usa allora il percorso
# senza lettera di unita' ("/Users/..."), che i programmi nativi risolvono sull'unita' corrente.
# Vincolo: la cartella di lavoro e la shell devono stare sulla stessa unita'.
export PREFIX_FS="$WORK/prefix"
if command -v cygpath >/dev/null 2>&1; then
  export PREFIX="${PREFIX_FS#?:}"
  # MSYS non deve riscrivere argomenti e variabili che iniziano con "/"
  export MSYS2_ARG_CONV_EXCL='*'
  export MSYS2_ENV_CONV_EXCL='PREFIX;PKG_CONFIG_LIBDIR;CROSS_FILE'
else
  export PREFIX="$PREFIX_FS"
fi
mkdir -p "$SRC" "$BLD" "$PREFIX_FS/lib/pkgconfig" "$DL"

# Emscripten. emsdk_env.sh non regge un secondo caricamento (toglie Node dal PATH e
# cancella EMSDK_DIR): se uno script padre ha gia' preparato l'ambiente, non si ricarica.
_emver() { emcc --version 2>/dev/null | head -n1 | grep -o '[0-9]\+\.[0-9]\+\.[0-9]\+' | head -n1; }
if [ "${SPIKE_ENV_READY:-}" != "$EMSCRIPTEN_VERSION" ] || ! command -v node >/dev/null 2>&1 \
   || [ "$(_emver)" != "$EMSCRIPTEN_VERSION" ]; then
  export EMSDK_QUIET=1
  _emsdk_dir="$EMSDK_DIR"
  # shellcheck disable=SC1091
  source "$_emsdk_dir/emsdk_env.sh" >/dev/null 2>&1
  export EMSDK_DIR="$_emsdk_dir"
fi
export SPIKE_ENV_READY="$EMSCRIPTEN_VERSION"

_have="$(emcc --version 2>/dev/null | head -n1 | grep -o '[0-9]\+\.[0-9]\+\.[0-9]\+' | head -n1)"
if [ "$_have" != "$EMSCRIPTEN_VERSION" ]; then
  echo "ERRORE: Emscripten $EMSCRIPTEN_VERSION atteso, trovato '${_have:-nessuno}'" >&2
  return 1 2>/dev/null || exit 1
fi

# pkg-config deve vedere solo il sysroot wasm, mai le librerie native dell'host
export PKG_CONFIG_LIBDIR="$PREFIX/lib/pkgconfig${_sep}$PREFIX/share/pkgconfig"
unset PKG_CONFIG_PATH
export PKG_CONFIG_ALLOW_SYSTEM_CFLAGS=1

# Opzioni di compilazione comuni a tutte le librerie.
# Niente -pthread: lo spike e' single thread (vedi docs/ricognizione.md).
# JSPI ed EMULATE_FUNCTION_POINTER_CASTS sono opzioni di link e stanno negli eseguibili finali.
# -sSUPPORT_LONGJMP=wasm: setjmp/longjmp con le eccezioni wasm native. La modalita' predefinita
# (JS) passa da wrapper invoke_* in JavaScript, che non si linkano con i cast emulati e che
# JSPI non puo' sospendere. Va passata anche al link.
export SPIKE_CFLAGS="-O2 -sSUPPORT_LONGJMP=wasm"

export CROSS_FILE="$WORK/emscripten-cross.ini"
export JOBS="${JOBS:-$(nproc)}"
