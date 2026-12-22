// Confronta gli intervalli di Boost fra x86 (arrotondamento dell'hardware) e wasm (patch boost/0001).
// Stampa gli estremi in esadecimale: i due output devono coincidere riga per riga.
#include <boost/numeric/interval.hpp>
#include <cmath>
#include <cstdint>
#include <cstdio>
#include <cstring>

using I = boost::numeric::interval<double>;

static std::uint64_t stato = 88172645463325252ull;
static std::uint64_t caso()
{
    stato ^= stato << 13; stato ^= stato >> 7; stato ^= stato << 17;
    return stato;
}
// Metodo 0: numeri "da disegno"; 1: esponenti lontani; 2: interi piccoli (operazioni spesso esatte)
static double numero(int metodo)
{
    if (metodo == 2) return double(int(caso() % 201) - 100) / 4;
    double m = double(caso() >> 11) / 9007199254740992.0 + 1;
    int e = metodo ? int(caso() % 200) - 100 : int(caso() % 12) - 2;
    return std::ldexp(caso() & 1 ? m : -m, e);
}
static void stampa(char const *nome, I const &i)
{
    // + 0.0 toglie il segno allo zero: l'hardware puo' dare -0 come estremo, qui non conta
    double a = i.lower() + 0.0, b = i.upper() + 0.0;
    std::uint64_t ua, ub;
    std::memcpy(&ua, &a, 8); std::memcpy(&ub, &b, 8);
    std::printf("%s %016llx %016llx\n", nome, (unsigned long long)ua, (unsigned long long)ub);
}
int main()
{
    for (int n = 0; n < 30000; ++n) {
        int m = n % 3;
        I a(numero(m)), b(numero(m));
        stampa("+", a + b);
        stampa("-", a - b);
        stampa("*", a * b);
        if (b.lower() != 0) stampa("/", a / b);
        stampa("q", sqrt(square(a) + square(b)));
        stampa("e", (a + b) * (a - b) + 1.0);
    }
    I uno(1.0), zero(0.0), max(1.7976931348623157e308), min(5e-324);
    stampa("1/3", uno / 3.0);
    stampa("max+max", max + max);
    stampa("-max-max", -max - max);
    stampa("max*2", max * 2.0);
    stampa("0+0", zero + zero);
    stampa("1-1", uno - uno);
    stampa("min*0.5", min * 0.5);
}
