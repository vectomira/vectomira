// Caso minimo, senza GTK: eccezioni wasm native + cast dei puntatori a funzione emulati + JSPI
// + longjmp wasm nello stesso modulo. Ogni caso stampa "OK nome" o "FAIL nome".
#include <csetjmp>
#include <cstdio>
#include <exception>
#include <functional>
#include <stdexcept>
#include <string>
#include <emscripten/emscripten.h>

extern "C" void c_frame(void (*callback)(void*), void* data); // frame.c, senza eccezioni

EM_ASYNC_JS(void, js_sleep, (int ms), { await new Promise((r) => setTimeout(r, ms)); });

static int alive;
struct Guard
{
  Guard() { alive++; }
  ~Guard() { alive--; }
};

static void check(const char* name, bool ok) { printf("%s %s\n", ok ? "OK" : "FAIL", name); }

template <class F> static bool throws(const char* message, F f)
{
  try { f(); }
  catch (const std::exception& e) { return std::string(e.what()) == message; }
  return false;
}

__attribute__((noinline)) static void deep(int n, bool suspend)
{
  Guard g;
  if (n == 0)
  {
    if (suspend) js_sleep(5);
    throw std::runtime_error("fondo");
  }
  deep(n - 1, suspend);
}

// Chiamata con 1 argomento e un risultato invece di 2 e void: serve l'emulazione dei cast
static void two_args(void* data, void*)
{
  Guard g;
  js_sleep(1);
  if (data) throw std::runtime_error("cast");
}

struct Base { virtual ~Base() = default; virtual int f(int) = 0; };
struct Derived : Base
{
  int f(int x) override { js_sleep(1); if (x > 1) throw std::out_of_range("virtuale"); return x; }
};

static void throwing_callback(void*) { Guard g; throw std::runtime_error("oltre il C"); }

struct AsyncCleanup { ~AsyncCleanup() { js_sleep(2); } }; // sospende durante lo srotolamento

int main()
{
  setvbuf(stdout, nullptr, _IOLBF, 0);
  check("semplice", throws("prima", [] { throw std::runtime_error("prima"); }));
  check("piu' frame con distruttori", throws("fondo", [] { deep(20, false); }) && alive == 0);

  js_sleep(10);
  check("dopo una sospensione", throws("dopo", [] { throw std::runtime_error("dopo"); }));
  check("sospensione nel frame che lancia", throws("fondo", [] { deep(20, true); }) && alive == 0);
  check("sospensione dentro try", throws("in try", [] { Guard g; js_sleep(5); throw std::runtime_error("in try"); }) && alive == 0);

  auto wrong = reinterpret_cast<int (*)(void*)>(reinterpret_cast<void*>(two_args));
  volatile auto call = wrong;
  check("puntatore con firma sbagliata", throws("cast", [&] { call(&alive); }) && alive == 0);
  Derived d;
  Base* volatile b = &d;
  check("chiamata virtuale", b->f(1) == 1 && throws("virtuale", [&] { b->f(2); }));
  std::function<void(double, float)> fn = [](double x, float y) { if (x > y) throw std::runtime_error("function"); };
  check("std::function con double e float", throws("function", [&] { fn(2.5, 1.5f); }));
  check("attraverso un frame C", throws("oltre il C", [] { c_frame(throwing_callback, nullptr); }) && alive == 0);

  bool nested = false;
  try { throw std::runtime_error("esterna"); }
  catch (const std::runtime_error& e)
  {
    js_sleep(5); // sospende con un'eccezione ancora attiva
    nested = throws("interna", [] { throw std::runtime_error("interna"); });
    nested = nested && std::string(e.what()) == "esterna" && std::uncaught_exceptions() == 0;
  }
  check("sospensione dentro catch", nested);
  check("rilancio dopo sospensione", throws("rilancio", [] {
    try { throw std::runtime_error("rilancio"); } catch (...) { js_sleep(5); throw; }
  }));
  check("sospensione in un distruttore", throws("srotola", [] { AsyncCleanup c; throw std::runtime_error("srotola"); }));

  std::exception_ptr saved;
  try { throw std::runtime_error("salvata"); } catch (...) { saved = std::current_exception(); }
  js_sleep(5);
  check("exception_ptr dopo sospensione", throws("salvata", [&] { std::rethrow_exception(saved); }));

  static jmp_buf env;
  volatile int step = 0;
  if (setjmp(env) == 0) { js_sleep(5); step = 1; longjmp(env, 1); }
  else step = step + 1;
  check("longjmp dopo sospensione, poi eccezione", step == 2 && throws("x", [] { throw std::runtime_error("x"); }));

  bool many = true;
  double start = emscripten_get_now();
  for (int i = 0; i < 10000; i++) many = many && throws("fondo", [] { deep(5, false); });
  printf("MISURA microsecondi per eccezione (6 frame): %.2f\n", (emscripten_get_now() - start) / 10);
  check("10000 eccezioni", many && alive == 0);
  puts("FINE");
}
