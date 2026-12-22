// Prova di lib2geom in wasm: intersezioni, bounding box, parsing SVG, eccezioni C++.
// Esce con 0 solo se ogni controllo passa.
#include <2geom/bezier-curve.h>
#include <2geom/elliptical-arc.h>
#include <2geom/exception.h>
#include <2geom/path.h>
#include <2geom/pathvector.h>
#include <2geom/svg-path-parser.h>
#include <2geom/svg-path-writer.h>
#include <cmath>
#include <cstdio>

using namespace Geom;

static int errori = 0;
static void controlla(char const *nome, bool ok)
{
    std::printf("%s %s\n", ok ? "OK    " : "ERRORE", nome);
    errori += !ok;
}
static bool circa(double a, double b, double eps = 1e-6) { return std::fabs(a - b) < eps; }

int main()
{
    // Due cubiche a S simmetriche rispetto alla retta y = 50: si incrociano in (50,50)
    CubicBezier a(Point(0, 0), Point(50, 0), Point(50, 100), Point(100, 100));
    CubicBezier b(Point(0, 100), Point(50, 100), Point(50, 0), Point(100, 0));
    auto xs = a.intersect(b);
    std::printf("cubiche: %zu intersezioni\n", xs.size());
    for (auto const &x : xs)
        std::printf("  (%.9f, %.9f) t=%.9f u=%.9f\n", x.point()[X], x.point()[Y], x.first, x.second);
    controlla("intersezione di due cubiche in (50,50)",
              xs.size() == 1 && circa(xs[0].point()[X], 50) && circa(xs[0].point()[Y], 50));

    // Bounding box esatto: y(t)=300t(1-t), massimo 75 in t=0.5
    PathVector pv = parse_svg_path("M 0,0 C 0,100 100,100 100,0 Z");
    auto box = pv.boundsExact();
    controlla("parsing di \"M 0,0 C ... Z\": un path chiuso", pv.size() == 1 && pv[0].closed());
    if (box)
        std::printf("bounding box: (%.9f, %.9f) - (%.9f, %.9f)\n", box->left(), box->top(), box->right(), box->bottom());
    controlla("bounding box esatto 0,0 - 100,75", box && circa(box->left(), 0) && circa(box->top(), 0) &&
                                                       circa(box->right(), 100) && circa(box->bottom(), 75));

    // Scrittura e rilettura: usa double-conversion
    std::string d = write_svg_path(pv);
    std::printf("riscritto: %s\n", d.c_str());
    controlla("scrittura e rilettura danno lo stesso path", parse_svg_path(d.c_str()) == pv);

    // Archi: intersezioni fra due cerchi di raggio 50, in x=50, y=+-sqrt(50^2-25^2)... usa i polinomi
    PathVector c1 = parse_svg_path("M 50,0 A 50,50 0 1 1 -50,0 A 50,50 0 1 1 50,0 Z");
    PathVector c2 = parse_svg_path("M 100,0 A 50,50 0 1 1 0,0 A 50,50 0 1 1 100,0 Z");
    auto cx = c1.intersect(c2);
    std::printf("cerchi: %zu intersezioni\n", cx.size());
    bool archi = cx.size() == 2;
    for (auto const &x : cx) {
        std::printf("  (%.9f, %.9f)\n", x.point()[X], x.point()[Y]);
        archi = archi && circa(x.point()[X], 25) && circa(std::fabs(x.point()[Y]), std::sqrt(1875.0));
    }
    controlla("intersezione di due cerchi (archi)", archi);

    // Eccezione lanciata dentro la libreria e intercettata qui
    bool presa = false;
    try {
        parse_svg_path("M 0,0 C pippo");
    } catch (SVGPathParseError const &e) {
        presa = true;
        std::printf("eccezione: %s\n", e.what());
    }
    controlla("path non valido: SVGPathParseError intercettata per tipo", presa);

    // Stessa cosa per classe base, e lo stato della libreria resta usabile
    presa = false;
    try {
        parse_svg_path("L 1,1");
    } catch (std::exception const &e) {
        presa = true;
        std::printf("eccezione: %s\n", e.what());
    }
    controlla("path senza M iniziale: intercettata come std::exception", presa);
    controlla("la libreria funziona ancora dopo le eccezioni", parse_svg_path("M 1,2 L 3,4").size() == 1);

    std::printf(errori ? "FALLITI: %d\n" : "TUTTO OK\n", errori);
    return errori != 0;
}
