// Prova di Glib::Dispatcher sul nostro runtime, prima di fidarsene in Inkscape (canvas/synchronizer.h,
// async/channel.h). Un solo thread, main() sospesa con JSPI; emit() scrive nella pipe che il loop osserva.
#include <cstdio>
#include <optional>
#include <glibmm.h>

static int failures = 0;
static void check(bool ok, char const *what)
{
    std::printf("%s %s\n", ok ? "OK" : "FAIL", what);
    failures += !ok;
}

int main()
{
    auto loop = Glib::MainLoop::create();
    Glib::Dispatcher d;
    int count = 0;
    bool in_emit = false, sync = false;
    d.connect([&] { sync |= in_emit; ++count; });

    // 1. Emissione dal main loop addormentato: il callback arriva dopo, mai dentro emit()
    double start = g_get_monotonic_time(), latency = -1;
    Glib::signal_timeout().connect_once([&] {
        start = g_get_monotonic_time();
        in_emit = true; d.emit(); in_emit = false;
    }, 50);
    auto c = d.connect([&] { latency = (g_get_monotonic_time() - start) / 1000; loop->quit(); });
    loop->run();
    c.disconnect();
    check(count == 1 && !sync, "una emissione, callback differito");
    std::printf("latenza %.2f ms\n", latency);

    // 2. Molte emissioni in un colpo: la pipe non si riempie e non se ne perde nessuna
    count = 0;
    for (int i = 0; i < 2000; ++i) d.emit();
    Glib::signal_timeout().connect_once([&] { loop->quit(); }, 200);
    loop->run();
    check(count == 2000, "2000 emissioni consecutive");

    // 3. Dispatcher distrutto con un messaggio in volo
    std::optional<Glib::Dispatcher> gone(std::in_place);
    bool called = false;
    gone->connect([&] { called = true; });
    gone->emit();
    gone.reset();
    Glib::signal_timeout().connect_once([&] { loop->quit(); }, 50);
    loop->run();
    check(!called, "dispatcher distrutto prima della consegna");

    // 4. Loop annidato dentro il callback, con una seconda emissione consegnata la' dentro
    int depth2 = 0;
    Glib::Dispatcher outer, inner;
    inner.connect([&] { ++depth2; });
    outer.connect([&] {
        auto nested = Glib::MainLoop::create();
        Glib::signal_timeout().connect_once([&] { inner.emit(); }, 10);
        Glib::signal_timeout().connect_once([&] { nested->quit(); }, 60);
        nested->run();
        loop->quit();
    });
    outer.emit();
    loop->run();
    check(depth2 == 1, "consegna in un loop annidato");

    std::printf("FINE errori=%d\n", failures);
    return failures;
}
