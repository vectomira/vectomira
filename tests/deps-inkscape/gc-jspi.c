/* Boehm GC con JSPI: main() e' sospesa con l'unico puntatore a un oggetto in una variabile locale.
   Intanto un evento JavaScript rientra da un export, raccoglie e rioccupa la memoria liberata.
   Esce con 0 se l'oggetto e' ancora integro dopo la ripresa. */
#include <emscripten.h>
#include <gc.h>
#include <stdio.h>

EM_ASYNC_JS(void, attendi_evento, (void), {
  await new Promise((fatto) => setTimeout(() => { _evento(); fatto(); }, 5));
});

/* I residui di chiamate gia' finite, rimasti nello stack lineare, potrebbero salvare l'oggetto. */
EMSCRIPTEN_KEEPALIVE void pulisci_stack(void) {
  volatile char v[16384];
  for (int i = 0; i < (int)sizeof v; i++) v[i] = 0;
}

EMSCRIPTEN_KEEPALIVE void evento(void) {
  pulisci_stack();
  GC_gcollect();
  for (int i = 0; i < 3000; i++) {
    unsigned *p = GC_MALLOC(48);
    for (int k = 0; k < 4; k++) p[k] = 0xDDDDDDDDu;
  }
}

EMSCRIPTEN_KEEPALIVE unsigned *nuovo(unsigned v) {
  unsigned *p = GC_MALLOC(48);
  for (int k = 0; k < 4; k++) p[k] = v;
  return p;
}

EMSCRIPTEN_KEEPALIVE int prova(unsigned v) {
  unsigned *p = nuovo(v);
  /* Senza, clang deduce che nessun altro puo' toccare l'oggetto e risolve il confronto da se'. */
  __asm__ volatile("" : "+r"(p) : : "memory");
  attendi_evento();
  return p[0] == v && p[1] == v && p[2] == v && p[3] == v;
}

int main(void) {
  GC_set_no_dls(1);
  GC_set_all_interior_pointers(1);
  GC_INIT();
  int persi = 0;
  for (unsigned i = 0; i < 100; i++) persi += !prova(0xA5A50000u + i);
  printf("     main() sospesa con JSPI: persi %d/100, raccolte %d\n", persi, (int)GC_get_gc_no());
  return persi != 0;
}
