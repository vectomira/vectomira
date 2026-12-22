/* Ordine dei costruttori statici. glibmm crea GQuark e GVariantType in variabili globali C++, che
 * richiedono GLib gia' inizializzata. Con le librerie condivise ci pensa il caricatore; in un solo
 * wasm i costruttori girano nell'ordine in cui il linker estrae gli oggetti dagli archivi.
 * Questo file va collegato per primo, seguito da -lgobject-2.0 -lglib-2.0: il riferimento fa
 * estrarre gtype.o, il cui costruttore inizializza GLib e GObject prima di tutto il resto.
 * Senza: "GLib:ERROR:gquark.c:63:g_quark_init: assertion failed: (quark_seq_id == 0)". */
#include <glib-object.h>

GType (*const spike_gobject_prima) (const char *) = g_type_from_name;
