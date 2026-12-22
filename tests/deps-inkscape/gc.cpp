// Prova f: che cosa vede Boehm GC in wasm.
//
//   gc.js radici [casi garantiti, separati da virgola]
//       Per ogni posto in cui puo' stare l'unico puntatore a un oggetto: 100 oggetti, raccolta
//       forzata, riuso della memoria liberata, controllo del contenuto. Un oggetto "perso" era
//       ancora in uso ed e' stato sovrascritto. FAIL solo se si perde un caso garantito.
//   gc.js albero automatico|stress|punti-sicuri|spento MODIFICHE [PERCENTO DI NUOVI GRUPPI]
//       Albero XML in stile Inkscape (Anchored, stringhe condivise, vettori nell'heap del GC).
//       "stress" raccoglie ogni 101 allocazioni, qualunque sia il punto del programma.
//   gc.js disable       effetto di GC_disable su GC_gcollect
#include <chrono>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <new>
#include <stdexcept>
#include <string>
#include <vector>
#include <emscripten.h>
#include <emscripten/heap.h>
#include <gc.h>

#define ISOLATA __attribute__((noinline))
// noinline ferma solo clang: wasm-opt integra lo stesso le funzioni usate una volta. Quelle
// esportate no, e i casi che contano restano davvero quelli dichiarati.
#define ESPORTATA extern "C" EMSCRIPTEN_KEEPALIVE ISOLATA

static void avvia() { // le stesse opzioni di Inkscape, src/inkgc/gc.cpp do_init()
  GC_set_no_dls(1);
  GC_set_all_interior_pointers(1);
  GC_set_finalize_on_demand(0);
  GC_INIT();
  GC_set_warn_proc(GC_ignore_warn_proc);
}

// ------------------------------------------------------------------ radici

struct Ogg {
  unsigned segno[4];
  Ogg *succ;
  unsigned altri[5];
};

static unsigned firma(int i) { return 0xA5A50000u + (unsigned)i; }

ISOLATA static Ogg *nuovo(int i) {
  Ogg *o = (Ogg *)GC_MALLOC(sizeof(Ogg));
  for (unsigned &s : o->segno) s = firma(i);
  return o;
}
ISOLATA static bool integro(Ogg const *o, int i) {
  for (unsigned s : o->segno)
    if (s != firma(i)) return false;
  return true;
}
// Raccoglie e poi rioccupa la memoria liberata con altri oggetti della stessa taglia.
ISOLATA static void raccogli_e_riusa() {
  GC_gcollect();
  for (int i = 0; i < 3000; i++) {
    unsigned *p = (unsigned *)GC_MALLOC(sizeof(Ogg));
    for (int k = 0; k < 4; k++) p[k] = 0xDDDDDDDDu;
  }
}
ISOLATA static void raccogli_e_lancia() {
  raccogli_e_riusa();
  throw std::runtime_error("prova");
}
// Sporca lo stack lineare, cosi' i residui di chiamate precedenti non salvano nessuno.
ISOLATA static void pulisci_stack() {
  volatile char v[4096];
  for (volatile char &c : v) c = 0;
}

static Ogg *g_uno;
static Ogg *g_vettore[4];
ISOLATA static bool globale(int i) {
  g_uno = nuovo(i);
  raccogli_e_riusa();
  bool ok = integro(g_uno, i);
  g_uno = nullptr;
  return ok;
}
ISOLATA static bool globale_lista(int i) {
  g_vettore[2] = nuovo(i);
  g_vettore[2]->succ = nuovo(i + 1);
  g_vettore[2]->succ->succ = nuovo(i + 2);
  raccogli_e_riusa();
  bool ok = integro(g_vettore[2], i) && integro(g_vettore[2]->succ, i + 1) &&
            integro(g_vettore[2]->succ->succ, i + 2);
  g_vettore[2] = nullptr;
  return ok;
}

ISOLATA static void prendi_indirizzo(void *p) { __asm__ volatile("" : : "r"(p) : "memory"); }
ISOLATA static bool stack_lineare(int i) {
  Ogg *o = nuovo(i);
  prendi_indirizzo(&o);
  raccogli_e_riusa();
  return integro(o, i);
}
ISOLATA static bool locale(int i) {
  Ogg *o = nuovo(i);
  raccogli_e_riusa();
  return integro(o, i);
}
ESPORTATA bool usa_parametro(Ogg *o, int i) {
  raccogli_e_riusa();
  return integro(o, i);
}
ISOLATA static bool parametro(int i) { return usa_parametro(nuovo(i), i); }

// Il primo argomento aspetta sullo stack degli operandi wasm, senza passare da una locale.
ESPORTATA bool entrambi(Ogg *a, Ogg *b, int i) { return integro(a, i) && integro(b, i + 1); }
ESPORTATA Ogg *raccogli_e_nuovo(int i) {
  raccogli_e_riusa();
  return nuovo(i);
}
ISOLATA static bool operando(int i) { return entrambi(nuovo(i), raccogli_e_nuovo(i + 1), i); }

// Solo un puntatore interno, come con l'ereditarieta' multipla di Inkscape::XML::Node.
ISOLATA static bool interno(int i) {
  unsigned *p = &nuovo(i)->altri[2];
  raccogli_e_riusa();
  return integro((Ogg *)((char *)p - offsetof(Ogg, altri[2])), i);
}

// Allocatore chiamato tramite puntatore, come Inkscape::GC::Ops. Con i cast emulati il risultato
// passa da un i64.
static Ogg *(*volatile alloca_indiretto)(int) = nuovo;
ISOLATA static bool indiretto(int i) {
  Ogg *o = alloca_indiretto(i);
  raccogli_e_riusa();
  return integro(o, i);
}
struct Base {
  virtual ~Base() = default;
  virtual bool usa(Ogg *o, int i) = 0;
};
struct Derivata : Base {
  ISOLATA bool usa(Ogg *o, int i) override {
    raccogli_e_riusa();
    return integro(o, i);
  }
};
static Base *volatile g_base = new Derivata;
ISOLATA static bool virtuale(int i) {
  Ogg *o = nuovo(i);
  bool r = g_base->usa(o, i);
  return r && integro(o, i);
}
ISOLATA static bool nel_catch(int i) {
  Ogg *o = nuovo(i);
  try {
    raccogli_e_lancia();
  } catch (std::exception const &) {
    raccogli_e_riusa();
    return integro(o, i);
  }
  return false;
}
ISOLATA static bool nel_ciclo(int i) {
  Ogg *testa = nuovo(i), *p = testa;
  for (int k = 1; k < 20; k++) {
    Ogg *q = nuovo(i + k);
    p->succ = q;
    p = q;
  }
  raccogli_e_riusa();
  int k = 0;
  for (Ogg *q = testa; q; q = q->succ, k++)
    if (!integro(q, i + k)) return false;
  return k == 20;
}
// Memoria di malloc: il GC non la scandisce su nessuna piattaforma.
ISOLATA static bool heap_malloc(int i) {
  Ogg **scatola = (Ogg **)malloc(sizeof *scatola);
  *scatola = nuovo(i);
  prendi_indirizzo(scatola);
  raccogli_e_riusa();
  bool ok = integro(*scatola, i);
  free(scatola);
  return ok;
}
// Come sopra, ma con un'ancora non raccoglibile: e' cio' che fa Inkscape::GC::Anchored.
ISOLATA static bool ancorato(int i) {
  Ogg **scatola = (Ogg **)malloc(sizeof *scatola);
  void **ancora = (void **)GC_MALLOC_UNCOLLECTABLE(sizeof(void *));
  *scatola = nuovo(i);
  *ancora = *scatola;
  prendi_indirizzo(scatola);
  raccogli_e_riusa();
  bool ok = integro(*scatola, i);
  GC_FREE(ancora);
  free(scatola);
  return ok;
}

struct Caso { const char *nome; bool (*f)(int); const char *dove; };
static const Caso casi[] = {
    {"globale", globale, "variabile globale"},
    {"globale-lista", globale_lista, "lista che parte da un vettore globale"},
    {"ancorato", ancorato, "malloc + ancora non raccoglibile (GC::Anchored)"},
    {"stack-lineare", stack_lineare, "variabile locale di cui si prende l'indirizzo"},
    {"locale", locale, "variabile locale wasm"},
    {"parametro", parametro, "parametro di funzione"},
    {"operando", operando, "stack degli operandi wasm"},
    {"interno", interno, "puntatore interno in una locale"},
    {"indiretto", indiretto, "locale, da allocatore via puntatore a funzione"},
    {"virtuale", virtuale, "locale e parametro di un metodo virtuale"},
    {"catch", nel_catch, "locale usata nel catch (eccezioni wasm)"},
    {"ciclo", nel_ciclo, "testa di una lista costruita in un ciclo"},
    {"heap-malloc", heap_malloc, "solo memoria di malloc (mai scandita, neanche su Linux)"},
};

static int radici(std::string garantiti) {
  garantiti = "," + garantiti + ",";
  int falliti = 0;
  for (Caso const &c : casi) {
    int persi = 0;
    for (int i = 0; i < 100; i++) {
      pulisci_stack();
      persi += !c.f(i * 32);
    }
    bool garantito = garantiti.find("," + std::string(c.nome) + ",") != std::string::npos;
    const char *esito = garantito ? (persi ? "FAIL  " : "OK    ") : (persi ? "LIMITE" : "salvo ");
    std::printf("%s persi %3d/100  %-14s %s\n", esito, persi, c.nome, c.dove);
    falliti += garantito && persi;
  }
  return falliti;
}

// ------------------------------------------------------------------ albero

enum class Modo { Automatico, Stress, PuntiSicuri, Spento };

// Come Inkscape::GC::Ops: l'allocatore si sceglie all'avvio.
static struct { void *(*normale)(size_t); void *(*atomico)(size_t); void *(*fisso)(size_t); void (*libera)(void *); } ops;

static bool stress;
static size_t allocati;
static void *prendi(void *(*f)(size_t), size_t n) {
  static unsigned conta;
  if (stress && ++conta % 101 == 0) GC_gcollect();
  void *p = f(n);
  if (!p) throw std::bad_alloc();
  allocati += n;
  return p;
}
template <class T> struct Alloc { // Inkscape::GC::Alloc
  using value_type = T;
  Alloc() = default;
  template <class U> Alloc(Alloc<U> const &) {}
  T *allocate(size_t n) { return (T *)prendi(ops.normale, n * sizeof(T)); }
  void deallocate(T *p, size_t) { ops.libera(p); }
  bool operator==(Alloc const &) const { return true; }
};

struct Ancorato { // Inkscape::GC::Anchored
  struct Ancora { int conto; void *base; };
  Ancora *ancora = nullptr;
  Ancorato() { ancora_piu(); }
  virtual ~Ancorato() = default;
  ISOLATA void ancora_piu() {
    if (!ancora) {
      Ancora *a = (Ancora *)prendi(ops.fisso, sizeof(Ancora));
      a->conto = 0;
      a->base = this;
      ancora = a;
    }
    ancora->conto++;
  }
  ISOLATA void rilascia() {
    if (!--ancora->conto) {
      ops.libera(ancora);
      ancora = nullptr;
    }
  }
};

ISOLATA static char const *stringa(char const *s, size_t n) { // Util::share_string
  char *p = (char *)prendi(ops.atomico, n + 1);
  std::memcpy(p, s, n);
  p[n] = 0;
  return p;
}

struct Attr { int chiave; char const *valore; };
static const unsigned VIVO = 0x4E4F444Fu;

struct Nodo : Ancorato {
  unsigned segno = VIVO;
  int id, figli = 0;
  Nodo *padre = nullptr, *succ = nullptr, *prec = nullptr, *primo = nullptr;
  std::vector<Attr, Alloc<Attr>> attributi;
  explicit Nodo(int i) : id(i) {}
  void *operator new(size_t n) { return prendi(ops.normale, n); }
  void operator delete(void *p) { ops.libera(p); }

  ISOLATA void imposta(int chiave, char const *v, size_t n) { // SimpleNode::setAttributeImpl
    char const *nuovo = stringa(v, n);
    for (Attr &a : attributi)
      if (a.chiave == chiave) { a.valore = nuovo; return; }
    attributi.push_back({chiave, nuovo});
  }
  ISOLATA void aggiungi(Nodo *f) {
    f->padre = this;
    figli++;
    f->succ = primo;
    if (primo) primo->prec = f;
    primo = f;
  }
  ISOLATA void togli(Nodo *f) {
    (f->prec ? f->prec->succ : primo) = f->succ;
    if (f->succ) f->succ->prec = f->prec;
    figli--;
    f->padre = f->succ = f->prec = nullptr;
  }
};

// Il valore dice da solo a chi appartiene: "nodo:chiave:xxxx..."
ISOLATA static std::string valore(int id, int chiave, int n) {
  std::string s = std::to_string(id) + ":" + std::to_string(chiave) + ":";
  s.append(n, 'x');
  return s;
}
ISOLATA static bool sano(Nodo *n) {
  if (n->segno != VIVO) return false;
  for (Attr const &a : n->attributi) {
    std::string p = std::to_string(n->id) + ":" + std::to_string(a.chiave) + ":x";
    if (std::strncmp(a.valore, p.c_str(), p.size())) return false;
  }
  return true;
}
// Controlla nodo e figli, senza seguire collegamenti gia' dimostrati falsi.
ISOLATA static bool gruppo_sano(Nodo *g, int &nodi) {
  nodi++;
  if (!sano(g)) return false;
  int n = 0;
  Nodo *prec = nullptr;
  for (Nodo *f = g->primo; f; prec = f, f = f->succ, n++, nodi++)
    if (n >= g->figli || f->segno != VIVO || f->padre != g || f->prec != prec || !sano(f)) return false;
  return n == g->figli;
}
ISOLATA static Nodo *crea(int id) { // xml_doc->createElement() piu' alcuni setAttribute()
  Nodo *n = new Nodo(id);
  for (int k = 0; k < 4; k++) {
    std::string v = valore(id, k, 20 + 60 * k);
    n->imposta(k, v.c_str(), v.size());
  }
  return n;
}

static double ora() {
  return std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now().time_since_epoch()).count();
}

static int profondita; // main loop annidati: si raccoglie solo a zero
static double pausa_max, pausa_tot;
static int raccolte;
ISOLATA static bool raccogli_se_sicuro() {
  if (profondita > 0) return false;
  double t = ora();
  GC_enable(); // con il GC disabilitato GC_gcollect non fa nulla
  GC_gcollect();
  GC_disable();
  t = ora() - t;
  pausa_tot += t;
  if (t > pausa_max) pausa_max = t;
  raccolte++;
  return true;
}

static int guasti_in_corsa;
static unsigned percento_gruppi = 5;
ISOLATA static void modifica(Nodo *radice, unsigned &caso, int &prossimo) {
  auto rnd = [&] { caso = caso * 1103515245u + 12345u; return (caso >> 8) & 0xffffff; };
  Nodo *n = radice->primo;
  for (unsigned k = rnd() % 40; k && n->succ; k--) n = n->succ;
  if (rnd() % 100 < percento_gruppi) { // sostituisce un gruppo intero
    int letti = 0;
    if (!gruppo_sano(n, letti)) guasti_in_corsa++;
    radice->togli(n);
    Nodo *g = crea(prossimo++);
    for (int i = 0; i < 50; i++) {
      Nodo *f = crea(prossimo++);
      g->aggiungi(f);
      f->rilascia();
    }
    radice->aggiungi(g);
    g->rilascia();
  } else { // trascinamento: riscrive "d" (2 KB)
    std::string v = valore(n->id, 3, 2000);
    n->imposta(3, v.c_str(), v.size());
  }
}

static int albero(Modo modo, int modifiche) {
  if (modo == Modo::Spento) ops = {malloc, malloc, malloc, free};
  else ops = {GC_malloc, GC_malloc_atomic, GC_malloc_uncollectable, GC_free};
  if (modo == Modo::PuntiSicuri) GC_disable();
  stress = modo == Modo::Stress;

  // Come SPDocument: il puntatore alla radice sta in memoria di malloc, la salva l'ancora.
  Nodo **documento = (Nodo **)malloc(sizeof *documento);
  int prossimo = 1;
  *documento = crea(0);
  for (int g = 0; g < 100; g++) {
    Nodo *gr = crea(prossimo++);
    (*documento)->aggiungi(gr);
    gr->rilascia();
    for (int i = 0; i < 100; i++) {
      Nodo *f = crea(prossimo++);
      gr->aggiungi(f);
      f->rilascia();
    }
  }
  double inizio = ora();
  unsigned caso = 42;
  GC_word prima = GC_get_gc_no();
  size_t ultimo = allocati;
  for (int i = 0; i < modifiche; i++) {
    modifica(*documento, caso, prossimo);
    // Qui si e' tornati al main loop: nessun frame tiene un nodo.
    if (modo == Modo::PuntiSicuri && allocati - ultimo > (32u << 20)) {
      raccogli_se_sicuro();
      ultimo = allocati;
    }
  }
  double durata = ora() - inizio;
  int nodi = 0, guasti = 0;
  stress = false;
  int gruppi = 0;
  for (Nodo *g = (*documento)->primo; g && gruppi < 100; g = g->succ, gruppi++)
    if (!gruppo_sano(g, nodi)) guasti++;
  if (gruppi != 100) guasti++;
  std::printf("     %d modifiche (%u%% nuovi gruppi): nodi letti %d, gruppi corrotti %d, raccolte %d, %.0f ms, memoria wasm %.0f MB, allocati in tutto %.0f MB\n",
              modifiche, percento_gruppi, nodi, guasti + guasti_in_corsa, modo == Modo::PuntiSicuri ? raccolte : (int)(GC_get_gc_no() - prima), durata,
              emscripten_get_heap_size() / 1048576.0, allocati / 1048576.0);
  if (raccolte) std::printf("     pausa per raccolta: media %.1f ms, massima %.1f ms\n", pausa_tot / raccolte, pausa_max);
  return guasti + guasti_in_corsa != 0;
}

// ------------------------------------------------------------------ disable

static int disabilita() {
  GC_disable();
  GC_word prima = GC_get_gc_no();
  GC_gcollect();
  for (int i = 0; i < 200000; i++) (void)GC_MALLOC(100);
  bool fermo = GC_get_gc_no() == prima;
  std::printf("%s GC_disable: nessuna raccolta con 20 MB allocati, GC_gcollect non fa nulla\n", fermo ? "OK    " : "FAIL  ");
  size_t pieno = GC_get_heap_size() - GC_get_free_bytes();
  profondita = 1;
  bool rifiuta = !raccogli_se_sicuro() && GC_get_gc_no() == prima;
  std::printf("%s dentro un main loop annidato la raccolta e' rimandata\n", rifiuta ? "OK    " : "FAIL  ");
  profondita = 0;
  raccogli_se_sicuro();
  size_t dopo = GC_get_heap_size() - GC_get_free_bytes();
  bool ok = GC_get_gc_no() == prima + 1 && dopo < pieno / 4;
  std::printf("%s a loop esterno enable+gcollect+disable libera (%zu KB -> %zu KB)\n", ok ? "OK    " : "FAIL  ", pieno / 1024, dopo / 1024);
  return !(fermo && rifiuta && ok);
}

int main(int argc, char **argv) {
  std::setvbuf(stdout, nullptr, _IOLBF, 0);
  std::string cosa = argc > 1 ? argv[1] : "";
  avvia();
  if (cosa == "radici") return radici(argc > 2 ? argv[2] : "");
  if (cosa == "disable") return disabilita();
  if (cosa == "albero" && argc > 3) {
    std::string m = argv[2];
    if (argc > 4) percento_gruppi = (unsigned)std::atoi(argv[4]);
    return albero(m == "automatico" ? Modo::Automatico : m == "stress" ? Modo::Stress : m == "spento" ? Modo::Spento : Modo::PuntiSicuri, std::atoi(argv[3]));
  }
  return 2;
}
