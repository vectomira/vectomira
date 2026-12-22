/* Main loop di GLib nel browser, single thread, con JSPI. Vedi spike-mainloop.c. */
#pragma once
#include <glib.h>

G_BEGIN_DECLS

/* Funzione di poll usata da tutti i GMainContext: GLib la trova da sola (simbolo weak,
 * patch 51), basta collegare spike-mainloop.o nell'eseguibile. */
gint spike_mainloop_poll (GPollFD *fds, guint n_fds, gint timeout_ms);

/* Sveglia il contesto di default. Serve solo a chi cambia uno stato che una GSource
 * controlla in prepare/check: g_idle_add, g_source_attach ecc. svegliano gia' da soli. */
void spike_mainloop_wake (void);

/* Quante volte il poll ha sospeso il wasm restituendo il controllo al browser. */
guint spike_mainloop_get_suspensions (void);

G_END_DECLS
