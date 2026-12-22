// Prova d: double-conversion, andata e ritorno.
#include <cmath>
#include <cstdio>
#include <cstring>
#include <limits>
#include <stdexcept>
#include <string>
#include <double-conversion/double-conversion.h>

using namespace double_conversion;

static std::string scrivi(double v) {
  char buf[128];
  StringBuilder b(buf, sizeof buf);
  if (!DoubleToStringConverter::EcmaScriptConverter().ToShortest(v, &b))
    throw std::runtime_error("ToShortest");
  return b.Finalize();
}

int main() {
  int falliti = 0;
  auto esito = [&](bool ok, const char *nome) {
    std::printf("%s double-conversion: %s\n", ok ? "OK  " : "FAIL", nome);
    falliti += !ok;
  };
  std::printf("--- double-conversion\n");
  StringToDoubleConverter leggi(StringToDoubleConverter::NO_FLAGS, 0.0,
                                std::numeric_limits<double>::quiet_NaN(), "Infinity", "NaN");
  auto torna = [&](double v) {
    std::string s = scrivi(v);
    int n = 0;
    double r = leggi.StringToDouble(s.c_str(), (int)s.size(), &n);
    return n == (int)s.size() && std::memcmp(&r, &v, sizeof v) == 0;
  };
  const double casi[] = {0.0, -0.0, 0.1, 1.0 / 3, M_PI, 1e21, 1e-7, 123456789.125, -2.5e-310,
                         5e-324, std::numeric_limits<double>::max(),
                         std::numeric_limits<double>::min(), std::numeric_limits<double>::infinity()};
  bool ok = true;
  for (double v : casi) {
    // EcmaScriptConverter scrive -0 come "0": e' il comportamento di JavaScript
    if (v == 0 && std::signbit(v)) continue;
    if (!torna(v)) { std::printf("     non torna: %s\n", scrivi(v).c_str()); ok = false; }
  }
  esito(ok, "casi limite, denormali compresi");

  unsigned long long s = 88172645463325252ULL;
  int persi = 0;
  for (int i = 0; i < 200000; i++) {
    s ^= s << 13; s ^= s >> 7; s ^= s << 17;
    double v;
    std::memcpy(&v, &s, sizeof v);
    if (std::isfinite(v) && !torna(v)) persi++;
  }
  esito(persi == 0, "200000 double casuali, bit per bit");
  esito(scrivi(0.1) == "0.1" && scrivi(100) == "100", "forma piu' breve");

  bool preso = false;
  try {
    throw std::runtime_error("prova");
  } catch (std::exception const &) { preso = true; }
  esito(preso, "eccezioni C++ in modalita' wasm nello stesso modulo");
  return falliti ? 1 : 0;
}
