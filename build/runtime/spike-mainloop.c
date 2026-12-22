/* Main loop di GLib nel browser, single thread, con JSPI (-sJSPI).
 *
 * g_main_loop_run() resta una normale chiamata C bloccante: quando non c'e' nulla da fare,
 * il poll sospende lo stack wasm e il browser torna a disegnare e a gestire eventi. Lo stack
 * riprende allo scadere del timer o quando un descrittore e' pronto. La pipe di risveglio di
 * GLib (GWakeup) e' un descrittore come gli altri, quindi g_idle_add() chiamata da un evento
 * JS mentre il wasm e' sospeso fa ripartire il loop (patch 51 di GLib).
 *
 * Regole per chi scrive il lato JS:
 *  1. main() e' "promising" per default con -sJSPI. Nessun altro export deve sospendere:
 *     due stack sospesi insieme si sovrascriverebbero lo stack C in memoria lineare.
 *     Un evento DOM chiama un export normale che accoda il lavoro (g_idle_add) e ritorna.
 *  2. Fra main() e il poll non deve esserci alcun frame JS (EM_JS che richiama il wasm,
 *     invoke_* di setjmp/eccezioni JS): altrimenti "SuspendError: trying to suspend JS frames".
 */
#include "spike-mainloop.h"

#include <poll.h>
#include <emscripten/emscripten.h>

/* Tempo massimo di lavoro continuo prima di cedere il controllo al browser. Senza questo
 * limite una catena di idle (poll con timeout 0) congelerebbe la scheda. */
#define SPIKE_BUDGET_MS 8.0

static double last_yield;
static guint suspensions;
static gboolean suspended;

/* Un giro dell'event loop. MessageChannel e non setTimeout(0), che dopo 5 livelli
 * viene rallentato a 4 ms. */
EM_ASYNC_JS (void, spike_js_yield, (void), {
  await new Promise((resolve) => {
    const channel = new MessageChannel();
    channel.port1.onmessage = () => { channel.port1.close(); resolve(); };
    channel.port2.postMessage(0);
  });
});

gint
spike_mainloop_poll (GPollFD *fds, guint n_fds, gint timeout_ms)
{
  struct pollfd *pfds = (struct pollfd *) fds;
  double now = emscripten_get_now ();
  int ready;

  G_STATIC_ASSERT (sizeof (GPollFD) == sizeof (struct pollfd));

  /* Con timeout 0 il poll di Emscripten non sospende mai. */
  ready = poll (pfds, n_fds, 0);

  if (suspended)
    {
      g_critical ("spike_mainloop_poll: main loop avviato da un evento JS mentre main() e' "
                  "sospeso; accodare il lavoro con g_idle_add()");
      return ready;
    }

  if (ready != 0 || timeout_ms == 0)
    {
      if (now - last_yield < SPIKE_BUDGET_MS)
        return ready;
      suspended = TRUE;
      suspensions++;
      spike_js_yield ();
      suspended = FALSE;
      last_yield = emscripten_get_now ();
      return poll (pfds, n_fds, 0);
    }

  suspended = TRUE;
  suspensions++;
  ready = poll (pfds, n_fds, timeout_ms);
  suspended = FALSE;
  last_yield = emscripten_get_now ();
  return ready;
}

EMSCRIPTEN_KEEPALIVE void
spike_mainloop_wake (void)
{
  g_main_context_wakeup (NULL);
}

guint
spike_mainloop_get_suspensions (void)
{
  return suspensions;
}
