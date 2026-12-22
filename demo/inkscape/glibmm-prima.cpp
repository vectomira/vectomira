// Ordine dei costruttori statici, seconda parte (la prima e' demo/gtkmm-prova/gobject-prima.c).
// value_custom.cc di glibmm tiene in std::map globali le funzioni dei tipi registrati da
// Glib::Value<T>. Inkscape ne registra alcuni in variabili globali (colonne di TreeModel): se quelle
// mappe nascono dopo, partono vuote. Collegato prima di Inkscape e seguito da -lglibmm-2.68, il
// riferimento fa estrarre value_custom.o per primo.
// Senza: "Value_custom_init_func(): No init_func for GValue glibmm__CustomBoxed_N3Gtk8AccelKeyE".
#include <glibmm/value.h>

GType (*const spike_glibmm_prima)(char const *, Glib::ValueInitFunc, Glib::ValueFreeFunc, Glib::ValueCopyFunc) =
    Glib::custom_boxed_type_register;
