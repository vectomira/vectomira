#!/usr/bin/env bash
# Compila ed esegue con Node le prove delle dipendenze C e C++ di Inkscape.
# Scrive prove/inkscape-deps/deps-c.log; esce con 0 solo se l'ultima riga e' "TUTTO OK".
source "$(dirname "$0")/../../build/lib.sh"
here="$SPIKE_ROOT/tests/deps-inkscape"
out="$BLD/test-deps-inkscape"
log="${LOG:-$SPIKE_ROOT/prove/inkscape-deps/deps-c.log}"
mkdir -p "$out" "$(dirname "$log")"
rm -f "$out"/*.js "$out"/*.wasm "$out"/*.o

# Come tests/pixbuf-graphene: con setjmp in modalita' wasm lo stack si esporta a mano.
exports=_main,_emscripten_stack_get_current,__emscripten_stack_restore,__emscripten_stack_alloc
LINK=(-sEMULATE_FUNCTION_POINTER_CASTS -sSUPPORT_LONGJMP=wasm -sALLOW_TABLE_GROWTH
  -sALLOW_MEMORY_GROWTH -sSTACK_SIZE=1MB "-sEXPORTED_FUNCTIONS=$exports" -sENVIRONMENT=node
  -sEXIT_RUNTIME=1 -sASSERTIONS=1 --profiling-funcs)
CXX=($SPIKE_CFLAGS -std=c++20 -fwasm-exceptions -Wall)

compila() {
  # potrace non installa un .pc
  # shellcheck disable=SC2046,SC2086
  emcc $SPIKE_CFLAGS -Wall "$here/librerie.c" -o "$out/librerie.js" \
    $(pkg-config --static --cflags --libs libexslt libxslt libxml-2.0 lcms2 gsl) -lpotrace \
    "${LINK[@]}"
  em++ "${CXX[@]}" "$here/doppi.cpp" -o "$out/doppi.js" -I"$PREFIX/include" -L"$PREFIX/lib" \
    -ldouble-conversion "${LINK[@]}"
  # shellcheck disable=SC2046
  em++ "${CXX[@]}" -c "$here/gc.cpp" -o "$out/gc.o" $(pkg-config --cflags bdw-gc)
  # shellcheck disable=SC2046
  em++ "${CXX[@]}" "$out/gc.o" -o "$out/gc.js" $(pkg-config --static --libs bdw-gc) "${LINK[@]}"
  # shellcheck disable=SC2046
  em++ "${CXX[@]}" "$out/gc.o" -o "$out/gc-spill.js" $(pkg-config --static --libs bdw-gc) \
    "${LINK[@]}" -sBINARYEN_EXTRA_PASSES=spill-pointers,-O2
  # shellcheck disable=SC2046,SC2086
  emcc $SPIKE_CFLAGS -Wall "$here/gc-jspi.c" -o "$out/gc-jspi.js" -sJSPI \
    $(pkg-config --static --cflags --libs bdw-gc) "${LINK[@]}"
  # shellcheck disable=SC2046,SC2086
  emcc $SPIKE_CFLAGS -Wall "$here/gc-jspi.c" -o "$out/gc-jspi-spill.js" -sJSPI \
    $(pkg-config --static --cflags --libs bdw-gc) "${LINK[@]}" \
    -sBINARYEN_EXTRA_PASSES=spill-pointers,-O2
}

# riga ESITO TESTO
riga() { printf '%s %s\n' "$1" "$2"; }

prova() { # una prova che deve finire con codice 0
  local nome="$1"; shift
  node "$@" 2>&1 && riga "OK  " "$nome: codice di uscita 0" || riga FAIL "$nome: codice di uscita $?"
}

in_memoria=globale,globale-lista,ancorato,stack-lineare
in_locali=locale,parametro,operando,interno,indiretto,virtuale,catch,ciclo

prova_gc() {
  echo "--- Boehm GC, link normale (-O2): garantito solo cio' che sta in memoria lineare"
  prova "gc, radici" "$out/gc.js" radici "$in_memoria"
  prova "gc, GC_disable e punti sicuri" "$out/gc.js" disable
  echo "     raccolta in un punto qualsiasi (una ogni 101 allocazioni), senza contromisure:"
  # Qui la corruzione e' il risultato atteso: se sparisse, la raccomandazione andrebbe rivista.
  if node "$out/gc.js" albero stress 3000 2>&1; then
    riga FAIL "gc, albero, stress: nessuna corruzione, il limite noto non si riproduce"
  else
    riga "OK  " "gc, albero, stress: corruzione riprodotta (limite noto, configurazione da non usare)"
  fi
  echo "     raccolta automatica di Boehm, senza contromisure (solo informativa):"
  node "$out/gc.js" albero automatico 100000 2>&1 || true
  prova "gc, albero, GC_disable e raccolta solo in punti sicuri" "$out/gc.js" albero punti-sicuri 100000
  prova "gc, albero, _INKSCAPE_GC=disable (malloc, nessuna raccolta)" "$out/gc.js" albero spento 100000
  echo "     raccolta da un evento mentre main() e' sospesa, come in un dialogo modale:"
  if node --experimental-wasm-jspi "$out/gc-jspi.js" 2>&1; then
    riga FAIL "gc, JSPI: nessun oggetto perso, il limite noto non si riproduce"
  else
    riga "OK  " "gc, JSPI: oggetti persi (limite noto: non raccogliere con loop annidati)"
  fi
  echo "--- Boehm GC, link con -sBINARYEN_EXTRA_PASSES=spill-pointers,-O2"
  prova "gc+spill, radici" "$out/gc-spill.js" radici "$in_memoria,$in_locali"
  prova "gc+spill, JSPI" --experimental-wasm-jspi "$out/gc-jspi-spill.js"
  prova "gc+spill, albero, stress" "$out/gc-spill.js" albero stress 3000
  prova "gc+spill, albero, solo nuovi gruppi, stress" "$out/gc-spill.js" albero stress 1000 100
  prova "gc+spill, albero, raccolta automatica" "$out/gc-spill.js" albero automatico 100000
  prova "gc+spill, albero, punti sicuri" "$out/gc-spill.js" albero punti-sicuri 100000
}

simboli() { # nessuna libreria C++ con le eccezioni in modalita' JS
  local n
  n="$("$EMSDK_DIR/upstream/bin/llvm-nm" -u "$PREFIX_FS/lib/libdouble-conversion.a" 2>/dev/null \
    | grep -c '__cxa_find_matching_catch\|invoke_' || true)"
  [ "$n" = 0 ] && riga "OK  " "double-conversion: nessun simbolo di eccezioni in modalita' JS" \
    || riga FAIL "double-conversion: $n simboli di eccezioni in modalita' JS"
}

compila
{
  echo "Emscripten $EMSCRIPTEN_VERSION, Node $(node --version)"
  prova "libxml2, libxslt, lcms2, GSL, potrace" "$out/librerie.js"
  prova "double-conversion" "$out/doppi.js"
  simboli
  prova_gc
} 2>&1 | tee "$log.tmp"
if grep -q '^FAIL' "$log.tmp"; then echo FAIL; else echo "TUTTO OK"; fi | tee -a "$log.tmp"
mv -f "$log.tmp" "$log"
[ "$(tail -n 1 "$log")" = "TUTTO OK" ]
