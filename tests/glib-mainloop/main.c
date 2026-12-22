/* Prova di GLib + GMainLoop + JSPI + EMULATE_FUNCTION_POINTER_CASTS + libffi.
 * Argomenti: le lettere delle prove da eseguire (nessuno = tutte). */
#include <stdio.h>
#include <string.h>
#include <gio/gio.h>
#include <ffi.h>
#include <emscripten/emscripten.h>
#include "spike-mainloop.h"

EM_JS (int, js_frames, (void), { return globalThis.rafCount | 0; });
/* Fra delay ms un evento JS chiama on_js_event(), come farebbe un gestore DOM. */
EM_JS (void, js_schedule_event, (int delay), {
  setTimeout(() => _on_js_event(), delay);
});

/* Vero se sullo stack wasm c'e' una funzione con quel nome (serve --profiling-funcs). */
EM_JS (int, js_stack_has, (const char *name), {
  Error.stackTraceLimit = 100;
  return new Error().stack.includes(UTF8ToString(name)) ? 1 : 0;
});

static int failures;

static void G_GNUC_PRINTF (3, 4)
report (gboolean ok, const char *name, const char *fmt, ...)
{
  char buf[512];
  va_list ap;
  va_start (ap, fmt);
  vsnprintf (buf, sizeof buf, fmt, ap);
  va_end (ap);
  printf ("%s %s: %s\n", ok ? "OK" : "FAIL", name, buf);
  if (!ok)
    failures++;
}

static gboolean
quit_cb (gpointer loop)
{
  g_main_loop_quit (loop);
  return G_SOURCE_REMOVE;
}

/* (a) */
typedef struct { GMainLoop *loop; int n; } Ticks;

static gboolean
tick_cb (gpointer data)
{
  Ticks *t = data;
  if (++t->n < 5)
    return G_SOURCE_CONTINUE;
  g_main_loop_quit (t->loop);
  return G_SOURCE_REMOVE;
}

static void
test_a (void)
{
  Ticks t = { g_main_loop_new (NULL, FALSE), 0 };
  int f0 = js_frames (), frames;
  gint64 t0 = g_get_monotonic_time ();
  double ms;

  g_timeout_add (100, tick_cb, &t);
  g_main_loop_run (t.loop);
  ms = (g_get_monotonic_time () - t0) / 1000.0;
  frames = js_frames () - f0;
  report (t.n == 5 && ms > 480 && ms < 800 && frames >= 15, "a timeout",
          "%d scatti in %.0f ms, requestAnimationFrame +%d", t.n, ms, frames);
  g_main_loop_unref (t.loop);
}

/* (b) */
typedef struct { GMainLoop *loop; int n; gint64 end; } Idles;

static gboolean
idle_cb (gpointer data)
{
  Idles *i = data;
  i->n++;
  if (g_get_monotonic_time () < i->end)
    return G_SOURCE_CONTINUE;
  g_main_loop_quit (i->loop);
  return G_SOURCE_REMOVE;
}

static void
test_b (void)
{
  Idles i = { g_main_loop_new (NULL, FALSE), 0, 0 };
  int f0;

  g_idle_add (idle_cb, &i);
  g_main_loop_run (i.loop);
  report (i.n == 1, "b idle", "eseguito %d volta", i.n);

  /* Un idle sempre pronto non deve congelare la pagina */
  i.n = 0;
  i.end = g_get_monotonic_time () + 300 * 1000;
  f0 = js_frames ();
  g_idle_add (idle_cb, &i);
  g_main_loop_run (i.loop);
  report (js_frames () - f0 >= 8, "b2 idle continuo per 300 ms",
          "%d esecuzioni, requestAnimationFrame +%d", i.n, js_frames () - f0);
  g_main_loop_unref (i.loop);
}

/* (c) e (e2): oggetto con segnali senza marshaller */
typedef struct { GObject parent; } Obj;
typedef struct { GObjectClass parent; } ObjClass;
G_DEFINE_TYPE (Obj, obj, G_TYPE_OBJECT)
static guint sig_values, sig_nested;

static void obj_init (Obj *self) {}
static void
obj_class_init (ObjClass *klass)
{
  sig_values = g_signal_new ("values", G_TYPE_FROM_CLASS (klass), G_SIGNAL_RUN_LAST,
                             0, NULL, NULL, NULL, G_TYPE_DOUBLE, 3,
                             G_TYPE_INT, G_TYPE_DOUBLE, G_TYPE_STRING);
  /* Due argomenti: con VOID e un solo INT GLib sceglierebbe da solo il marshaller
   * predefinito g_cclosure_marshal_VOID__INT, senza passare da ffi_call. */
  sig_nested = g_signal_new ("nested", G_TYPE_FROM_CLASS (klass), G_SIGNAL_RUN_LAST,
                             0, NULL, NULL, NULL, G_TYPE_NONE, 2, G_TYPE_INT, G_TYPE_DOUBLE);
}

static int values_ok, values_generic;

static double
values_cb (Obj *obj, int i, double d, const char *s, gpointer data)
{
  if (i == -42 && d == 3.25 && g_strcmp0 (s, "ciao") == 0 && data == &values_ok)
    values_ok++;
  values_generic += js_stack_has ("g_cclosure_marshal_generic");
  return i + d;
}

static void
test_c (void)
{
  Obj *o = g_object_new (obj_get_type (), NULL);
  double r1 = 0, r2 = 0;

  values_ok = 0;
  g_signal_connect (o, "values", G_CALLBACK (values_cb), &values_ok);
  /* Un solo gestore: g_cclosure_marshal_generic_va */
  g_signal_emit (o, sig_values, 0, -42, 3.25, "ciao", &r1);
  /* Due gestori: g_cclosure_marshal_generic */
  g_signal_connect (o, "values", G_CALLBACK (values_cb), &values_ok);
  g_signal_emit (o, sig_values, 0, -42, 3.25, "ciao", &r2);
  report (values_ok == 3 && values_generic == 3 && r1 == -38.75 && r2 == -38.75, "c segnale via ffi_call",
          "argomenti giusti %d/3, da g_cclosure_marshal_generic %d/3, ritorno %g e %g "
          "(atteso -38.75)", values_ok, values_generic, r1, r2);
  g_object_unref (o);
}

/* (d) */
static int one_arg_sum;
static void one_arg (gpointer p) { one_arg_sum += GPOINTER_TO_INT (p); }
static int destroyed;
static void destroy_cb (gpointer p) { destroyed++; g_free (p); }

static void
test_d (void)
{
  GList *l = NULL, *m = NULL;
  for (int i = 1; i <= 4; i++)
    {
      l = g_list_prepend (l, GINT_TO_POINTER (i));
      m = g_list_prepend (m, g_strdup ("x"));
    }
  g_list_foreach (l, (GFunc) (void (*) (void)) one_arg, NULL);
  g_list_foreach (m, (GFunc) (void (*) (void)) destroy_cb, NULL);
  g_list_free (l);
  g_list_free (m);
  report (one_arg_sum == 10 && destroyed == 4, "d cast incompatibili",
          "GFunc a un argomento: somma %d (atteso 10); GDestroyNotify come GFunc: %d/4",
          one_arg_sum, destroyed);
}

/* (e) */
static gint64 nested_ms;

static void
run_nested (void)
{
  GMainLoop *inner = g_main_loop_new (NULL, FALSE);
  gint64 t0 = g_get_monotonic_time ();
  g_timeout_add (120, quit_cb, inner);
  g_main_loop_run (inner);
  g_main_loop_unref (inner);
  nested_ms = (g_get_monotonic_time () - t0) / 1000;
}

static gboolean nested_via_ffi;

static void
nested_handler (Obj *o, int arg, double d, gpointer data)
{
  nested_via_ffi = arg == 7 && d == 0.5 && js_stack_has ("g_cclosure_marshal_generic");
  run_nested ();
}

/* ffi_call diretta, senza GObject: caso minimo per JSPI sotto ffi_call */
static void
nested_ffi_target (int arg)
{
  nested_via_ffi = arg == 7;
  run_nested ();
}

static gboolean
nested_ffi_cb (gpointer outer)
{
  ffi_cif cif;
  ffi_type *types[1] = { &ffi_type_sint };
  int arg = 7;
  void *values[1] = { &arg };
  ffi_prep_cif (&cif, FFI_DEFAULT_ABI, 1, &ffi_type_void, types);
  ffi_call (&cif, FFI_FN (nested_ffi_target), NULL, values);
  g_main_loop_quit (outer);
  return G_SOURCE_REMOVE;
}

static gboolean
nested_direct_cb (gpointer outer)
{
  nested_via_ffi = TRUE; /* non richiesto qui */
  run_nested ();
  g_main_loop_quit (outer);
  return G_SOURCE_REMOVE;
}

static gboolean
nested_signal_cb (gpointer outer)
{
  Obj *o = g_object_new (obj_get_type (), NULL);
  g_signal_connect (o, "nested", G_CALLBACK (nested_handler), NULL);
  g_signal_emit (o, sig_nested, 0, 7, 0.5);
  g_object_unref (o);
  g_main_loop_quit (outer);
  return G_SOURCE_REMOVE;
}

static void
test_e (const char *name, GSourceFunc cb)
{
  GMainLoop *outer = g_main_loop_new (NULL, FALSE);
  int f0 = js_frames (), frames;

  nested_ms = -1;
  nested_via_ffi = FALSE;
  g_timeout_add (10, cb, outer);
  g_main_loop_run (outer);
  frames = js_frames () - f0;
  report (nested_via_ffi && nested_ms >= 110 && nested_ms < 400 && frames >= 3, name,
          "loop interno di %d ms, requestAnimationFrame +%d%s", (int) nested_ms, frames,
          nested_via_ffi ? "" : ", NON passato da ffi_call");
  g_main_loop_unref (outer);
}

/* (f) */
static void
test_f (void)
{
  GError *error = NULL;
  GMatchInfo *mi = NULL;
  GRegex *re = g_regex_new ("(?<k>\\p{L}+)=(\\d+)", G_REGEX_OPTIMIZE, 0, &error);
  char *k = NULL, *v = NULL, *rep = NULL;

  if (re && g_regex_match (re, "  perch\303\251=17;", 0, &mi))
    {
      k = g_match_info_fetch_named (mi, "k");
      v = g_match_info_fetch (mi, 2);
      rep = g_regex_replace (re, "a=1 b=2", -1, 0, "\\2=\\1", 0, NULL);
    }
  report (g_strcmp0 (k, "perch\303\251") == 0 && g_strcmp0 (v, "17") == 0
          && g_strcmp0 (rep, "1=a 2=b") == 0, "f GRegex", "k=%s v=%s sostituzione=\"%s\"%s%s",
          k ? k : "-", v ? v : "-", rep ? rep : "-", error ? " errore: " : "",
          error ? error->message : "");
}

/* (g) */
static int pool_sum, task_ran, task_done;

static void pool_func (gpointer data, gpointer user) { pool_sum += GPOINTER_TO_INT (data); }

static void
task_thread (GTask *task, gpointer src, gpointer data, GCancellable *c)
{
  task_ran++;
  g_task_return_int (task, 1234);
}

static void
task_ready (GObject *src, GAsyncResult *res, gpointer loop)
{
  if (g_task_propagate_int (G_TASK (res), NULL) == 1234)
    task_done++;
  g_main_loop_quit (loop);
}

static void
test_g (void)
{
  GMainLoop *loop = g_main_loop_new (NULL, FALSE);
  GError *error = NULL;
  GThreadPool *pool;
  GTask *task;
  int done_before, sync_val;

  pool = g_thread_pool_new (pool_func, NULL, 4, FALSE, &error);
  for (int i = 1; pool && i <= 4; i++)
    g_thread_pool_push (pool, GINT_TO_POINTER (i), &error);
  if (pool)
    g_thread_pool_free (pool, FALSE, TRUE);
  pool = g_thread_pool_new (pool_func, NULL, 2, TRUE, &error);
  if (pool)
    {
      g_thread_pool_push (pool, GINT_TO_POINTER (100), &error);
      g_thread_pool_free (pool, FALSE, TRUE);
    }
  report (pool_sum == 110 && !error, "g GThreadPool", "somma %d (atteso 110)%s%s",
          pool_sum, error ? " errore: " : "", error ? error->message : "");
  g_clear_error (&error);

  task = g_task_new (NULL, NULL, task_ready, loop);
  g_task_run_in_thread (task, task_thread);
  g_object_unref (task);
  done_before = task_done;
  g_main_loop_run (loop);
  /* Un secondo giro: il callback non deve arrivare due volte */
  g_timeout_add (30, quit_cb, loop);
  g_main_loop_run (loop);

  task = g_task_new (NULL, NULL, NULL, NULL);
  g_task_run_in_thread_sync (task, task_thread);
  sync_val = g_task_propagate_int (task, NULL);
  g_object_unref (task);
  report (task_ran == 2 && done_before == 0 && task_done == 1 && sync_val == 1234, "g GTask",
          "funzione eseguita %d/2, callback %d/1 (asincrono: %s), sync=%d", task_ran, task_done,
          done_before == 0 ? "si'" : "no", sync_val);
  g_main_loop_unref (loop);
}

/* (h) un evento JS sveglia un loop che dorme senza alcun timer */
static GMainLoop *event_loop;

EMSCRIPTEN_KEEPALIVE void
on_js_event (void)
{
  g_idle_add (quit_cb, event_loop);
}

static void
test_h (void)
{
  gint64 t0 = g_get_monotonic_time ();
  int ms;

  event_loop = g_main_loop_new (NULL, FALSE);
  js_schedule_event (150);
  g_main_loop_run (event_loop);
  ms = (g_get_monotonic_time () - t0) / 1000;
  report (ms >= 140 && ms < 400, "h risveglio da evento JS", "dopo %d ms", ms);
}

/* (i) tipi passati e restituiti da ffi_call (la nostra versione in C) */
typedef struct { int a; double b; } Pair;
typedef struct { float x; } One;

static float
ffi_many (gint8 i8, guint8 u8, gint16 i16, guint16 u16, gint64 i64, float f, Pair p, One o)
{
  p.a++; /* copia: il chiamante non deve vedere la modifica */
  return (i8 == -5 && u8 == 250 && i16 == -300 && u16 == 65000 && i64 == -5000000000LL
          && f == 1.5f && p.a == 12 && p.b == 0.25 && o.x == 2.5f) ? 0.75f : -1.0f;
}
static gint8 ffi_i8 (gint8 v) { return v - 1; }
static gint64 ffi_i64 (gint64 v) { return v * 3; }
static Pair ffi_pair (int a) { return (Pair) { a, a / 2.0 }; }
static long double ffi_ld (long double v) { return v * 2; }

static void
test_i (void)
{
  ffi_type *pair_el[] = { &ffi_type_sint, &ffi_type_double, NULL };
  ffi_type pair_t = { 0, 0, FFI_TYPE_STRUCT, pair_el };
  ffi_type *one_el[] = { &ffi_type_float, NULL };
  ffi_type one_t = { 0, 0, FFI_TYPE_STRUCT, one_el };
  gint8 i8 = -5; guint8 u8 = 250; gint16 i16 = -300; guint16 u16 = 65000;
  gint64 i64 = -5000000000LL, r64 = 0;
  float f = 1.5f, rf = 0;
  Pair p = { 11, 0.25 }, rp = { 0, 0 };
  One o = { 2.5f };
  long double ld = 1.25L, rld = 0;
  ffi_sarg r8 = 0;
  int n = 10;
  char buf[64] = "";
  const char *bufp = buf, *fmt = "%d %.2f %s %lld", *str = "tre";
  size_t len = sizeof buf;
  int vi = 1; double vd = 2.5; ffi_arg rv = 0;
  ffi_cif cif;
  gboolean a, b, c, d, e, g;

  ffi_prep_cif (&cif, FFI_DEFAULT_ABI, 8, &ffi_type_float,
                (ffi_type *[]) { &ffi_type_sint8, &ffi_type_uint8, &ffi_type_sint16, &ffi_type_uint16,
                                 &ffi_type_sint64, &ffi_type_float, &pair_t, &one_t });
  ffi_call (&cif, FFI_FN (ffi_many), &rf, (void *[]) { &i8, &u8, &i16, &u16, &i64, &f, &p, &o });
  a = rf == 0.75f && p.a == 11;
  ffi_prep_cif (&cif, FFI_DEFAULT_ABI, 1, &ffi_type_sint8, (ffi_type *[]) { &ffi_type_sint8 });
  ffi_call (&cif, FFI_FN (ffi_i8), &r8, (void *[]) { &i8 });
  b = r8 == -6;
  ffi_prep_cif (&cif, FFI_DEFAULT_ABI, 1, &ffi_type_sint64, (ffi_type *[]) { &ffi_type_sint64 });
  ffi_call (&cif, FFI_FN (ffi_i64), &r64, (void *[]) { &i64 });
  c = r64 == -15000000000LL;
  ffi_prep_cif (&cif, FFI_DEFAULT_ABI, 1, &pair_t, (ffi_type *[]) { &ffi_type_sint });
  ffi_call (&cif, FFI_FN (ffi_pair), &rp, (void *[]) { &n });
  d = rp.a == 10 && rp.b == 5.0;
  ffi_prep_cif (&cif, FFI_DEFAULT_ABI, 1, &ffi_type_longdouble, (ffi_type *[]) { &ffi_type_longdouble });
  ffi_call (&cif, FFI_FN (ffi_ld), &rld, (void *[]) { &ld });
  e = rld == 2.5L;
  ffi_prep_cif_var (&cif, FFI_DEFAULT_ABI, 3, 7, &ffi_type_sint,
                    (ffi_type *[]) { &ffi_type_pointer, &ffi_type_uint32, &ffi_type_pointer,
                                     &ffi_type_sint, &ffi_type_double, &ffi_type_pointer, &ffi_type_sint64 });
  ffi_call (&cif, FFI_FN (snprintf), &rv, (void *[]) { &bufp, &len, &fmt, &vi, &vd, &str, &i64 });
  g = strcmp (buf, "1 2.50 tre -5000000000") == 0;
  report (a && b && c && d && e && g, "i tipi di ffi_call",
          "misti+struct %d, int8 %d, int64 %d, ritorno struct %d, long double %d, varargs %d",
          a, b, c, d, e, g);
}

int
main (int argc, char **argv)
{
  const char *which = argc > 1 ? argv[1] : "abcdeEFfghi";

  setvbuf (stdout, NULL, _IOLBF, 0);
  printf ("GLib %u.%u.%u, prove: %s\n", glib_major_version, glib_minor_version,
          glib_micro_version, which);
  for (const char *p = which; *p; p++)
    switch (*p)
      {
      case 'a': test_a (); break;
      case 'b': test_b (); break;
      case 'c': test_c (); break;
      case 'd': test_d (); break;
      case 'e': test_e ("e1 loop annidato da callback diretto", nested_direct_cb); break;
      case 'E': test_e ("e2 loop annidato da segnale via ffi_call", nested_signal_cb); break;
      case 'F': test_e ("e3 loop annidato da ffi_call diretta", nested_ffi_cb); break;
      case 'f': test_f (); break;
      case 'g': test_g (); break;
      case 'h': test_h (); break;
      case 'i': test_i (); break;
      }
  printf ("FINE: %d errori, %u sospensioni\n", failures, spike_mainloop_get_suspensions ());
  return failures != 0;
}
