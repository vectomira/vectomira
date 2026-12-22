#!/usr/bin/env bash
# GSL 2.9 (GPL-3.0+) con libgslcblas, nessuna patch. Senza strumenti, test e documentazione.
source "$(dirname "$0")/../lib.sh"
fetch gsl \
  https://ftp.gnu.org/gnu/gsl/gsl-2.9.tar.gz \
  9af74cd9f2dde82f36eb9bab12b6c56e408f2f635f56e0b117cb29ba6dd1b31e
mkdir -p "$BLD/gsl"
cd "$BLD/gsl"
if [ ! -f Makefile ]; then
  # Come libffi: senza emconfigure, che su Windows non sa avviare uno script di shell
  CC=emcc AR=emar RANLIB=emranlib NM=emnm CFLAGS="$SPIKE_CFLAGS" \
    ../../src/gsl/configure \
    --host=wasm32-unknown-emscripten --prefix="$PREFIX" --libdir="$PREFIX/lib" \
    --enable-static --disable-shared --disable-dependency-tracking
fi
# bin_PROGRAMS vuoto: niente gsl-randist e gsl-histogram. MAKEINFO=true: niente manuale.
# libtool riunisce le librerie parziali con "emar x /c/Users/...": quei percorsi MSYS vanno
# convertiti in "C:/...", mentre il prefisso senza lettera di unita' resta com'e' (vedi env.sh).
if [ -n "${MSYS2_ARG_CONV_EXCL:-}" ]; then export MSYS2_ARG_CONV_EXCL="$PREFIX"; fi
make -j "$JOBS" bin_PROGRAMS= MAKEINFO=true
make install bin_PROGRAMS= MAKEINFO=true DESTDIR="${PREFIX_FS%"$PREFIX"}"
