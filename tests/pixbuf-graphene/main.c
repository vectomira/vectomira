/* Prova di GdkPixbuf e Graphene in wasm: vedi esegui.sh. */
#include <math.h>
#include <stdio.h>
#include <string.h>
#include <gio/gio.h>
#include <gdk-pixbuf/gdk-pixbuf.h>
#include <graphene.h>
#include <graphene-gobject.h>

static int failures;

static void
check (gboolean ok, const char *what)
{
  printf ("%s  %s\n", ok ? "ok  " : "FAIL", what);
  if (!ok)
    failures++;
}

static void
check_error (GError **error, const char *what)
{
  printf ("%s  %s: %s\n", *error ? "ok  " : "FAIL", what,
          *error ? (*error)->message : "nessun errore");
  if (!*error)
    failures++;
  g_clear_error (error);
}

/* 64x48, sfondo (200, 40, 90) e un riquadro (10, 220, 130) in alto a sinistra */
static GdkPixbuf *
make_image (void)
{
  GdkPixbuf *p = gdk_pixbuf_new (GDK_COLORSPACE_RGB, FALSE, 8, 64, 48);
  GdkPixbuf *sub = gdk_pixbuf_new_subpixbuf (p, 0, 0, 32, 24);
  gdk_pixbuf_fill (p, 0xc8285aff);
  gdk_pixbuf_fill (sub, 0x0adc82ff);
  g_object_unref (sub);
  return p;
}

static gboolean
pixel_is (GdkPixbuf *p, int x, int y, int r, int g, int b, int tol)
{
  const guchar *c = gdk_pixbuf_read_pixels (p) + y * gdk_pixbuf_get_rowstride (p)
                    + x * gdk_pixbuf_get_n_channels (p);
  printf ("      pixel (%d,%d) = %d %d %d\n", x, y, c[0], c[1], c[2]);
  return ABS (c[0] - r) <= tol && ABS (c[1] - g) <= tol && ABS (c[2] - b) <= tol;
}

static void
check_image (GdkPixbuf *p, GError **error, int tol, const char *what)
{
  if (!p)
    {
      printf ("FAIL  %s: %s\n", what, *error ? (*error)->message : "NULL senza errore");
      failures++;
      g_clear_error (error);
      return;
    }
  printf ("      %s: %dx%d, canali %d\n", what, gdk_pixbuf_get_width (p),
          gdk_pixbuf_get_height (p), gdk_pixbuf_get_n_channels (p));
  check (gdk_pixbuf_get_width (p) == 64 && gdk_pixbuf_get_height (p) == 48
         && pixel_is (p, 5, 5, 10, 220, 130, tol)
         && pixel_is (p, 60, 40, 200, 40, 90, tol), what);
  g_object_unref (p);
}

static void
got_result (GObject *source, GAsyncResult *res, gpointer data)
{
  *(GAsyncResult **) data = g_object_ref (res);
}

static GAsyncResult *
wait_result (GAsyncResult **res)
{
  for (int i = 0; i < 1000 && *res == NULL; i++)
    g_main_context_iteration (NULL, FALSE);
  return *res;
}

static void
test_format (const char *type, int tol)
{
  GError *error = NULL;
  GdkPixbuf *image = make_image ();
  char *path = g_strdup_printf ("/tmp/prova.%s", type);
  char *name = NULL, *data = NULL, *buffer = NULL;
  gsize len = 0, buffer_len = 0;
  GInputStream *stream;
  GdkPixbufFormat *format;
  GdkPixbufLoader *loader;
  GAsyncResult *res = NULL;
  GOutputStream *out;
  gboolean ok;
  int w = 0, h = 0;

  printf ("\n== %s ==\n", type);
  ok = gdk_pixbuf_save (image, path, type, &error, NULL);
  if (error)
    printf ("      %s\n", error->message);
  g_clear_error (&error);
  check (ok, "gdk_pixbuf_save su MEMFS");
  ok = gdk_pixbuf_save_to_buffer (image, &buffer, &buffer_len, type, &error, NULL);
  g_clear_error (&error);
  check (ok && buffer_len > 0, "gdk_pixbuf_save_to_buffer");

  check_image (gdk_pixbuf_new_from_file (path, &error), &error, tol, "gdk_pixbuf_new_from_file");

  format = gdk_pixbuf_get_file_info (path, &w, &h);
  name = format ? gdk_pixbuf_format_get_name (format) : NULL;
  check (g_strcmp0 (name, type) == 0 && w == 64 && h == 48, "gdk_pixbuf_get_file_info (tipo riconosciuto)");
  g_free (name);

  if (!g_file_get_contents (path, &data, &len, &error))
    g_error ("%s", error->message);

  stream = g_memory_input_stream_new_from_data (data, len, NULL);
  check_image (gdk_pixbuf_new_from_stream (stream, NULL, &error), &error, tol, "gdk_pixbuf_new_from_stream");
  g_object_unref (stream);

  stream = g_memory_input_stream_new_from_data (data, len, NULL);
  gdk_pixbuf_new_from_stream_async (stream, NULL, got_result, &res);
  check (res == NULL, "new_from_stream_async: callback non chiamato subito");
  if (wait_result (&res))
    check_image (gdk_pixbuf_new_from_stream_finish (res, &error), &error, tol, "gdk_pixbuf_new_from_stream_async");
  else
    check (FALSE, "gdk_pixbuf_new_from_stream_async: nessuna risposta");
  g_clear_object (&res);
  g_object_unref (stream);

  out = g_memory_output_stream_new_resizable ();
  gdk_pixbuf_save_to_stream_async (image, out, type, NULL, got_result, &res, NULL);
  ok = wait_result (&res) && gdk_pixbuf_save_to_stream_finish (res, &error);
  g_clear_error (&error);
  check (ok && g_memory_output_stream_get_data_size (G_MEMORY_OUTPUT_STREAM (out)) > 0,
         "gdk_pixbuf_save_to_stream_async");
  g_clear_object (&res);
  g_object_unref (out);

  /* incrementale, a pezzi di 50 byte: segnali size-prepared, area-prepared, closed */
  loader = gdk_pixbuf_loader_new ();
  ok = TRUE;
  for (gsize i = 0; ok && i < len; i += 50)
    ok = gdk_pixbuf_loader_write (loader, (guchar *) data + i, MIN (50, len - i), &error);
  if (gdk_pixbuf_loader_close (loader, ok ? &error : NULL) && ok)
    check_image (g_object_ref (gdk_pixbuf_loader_get_pixbuf (loader)), &error, tol, "GdkPixbufLoader a pezzi");
  else
    check_image (NULL, &error, tol, "GdkPixbufLoader a pezzi");
  g_object_unref (loader);

  g_free (data);
  g_free (buffer);
  g_free (path);
  g_object_unref (image);
}

/* Dati rovinati: i loader escono con longjmp, che deve funzionare. */
static void
test_corrupt (void)
{
  GError *error = NULL;
  GdkPixbuf *image = make_image (), *p;
  char *data;
  gsize len;
  GInputStream *stream;

  printf ("\n== dati rovinati ==\n");
  gdk_pixbuf_save_to_buffer (image, &data, &len, "png", NULL, NULL);
  data[len / 2] ^= 0x55;
  stream = g_memory_input_stream_new_from_data (data, len, NULL);
  p = gdk_pixbuf_new_from_stream (stream, NULL, &error);
  check_error (&error, "PNG con CRC sbagliato (longjmp)");
  g_clear_object (&p);
  g_object_unref (stream);
  g_free (data);

  /* SOI, poi un SOF0 con lunghezza impossibile */
  static const guchar bad_jpeg[] = { 0xff, 0xd8, 0xff, 0xc0, 0x00, 0x03, 0x08, 0xff, 0xd9 };
  stream = g_memory_input_stream_new_from_data (bad_jpeg, sizeof bad_jpeg, NULL);
  p = gdk_pixbuf_new_from_stream (stream, NULL, &error);
  check_error (&error, "JPEG con intestazione sbagliata (longjmp)");
  g_clear_object (&p);
  g_object_unref (stream);

  stream = g_memory_input_stream_new_from_data ("non un'immagine", 15, NULL);
  p = gdk_pixbuf_new_from_stream (stream, NULL, &error);
  check_error (&error, "testo al posto dell'immagine");
  g_clear_object (&p);
  g_object_unref (stream);
  g_object_unref (image);
}

static void
test_formats (void)
{
  gboolean png = FALSE, jpeg = FALSE, tiff = FALSE;
  GSList *formats = gdk_pixbuf_get_formats ();

  printf ("== formati ==\n");
  for (GSList *l = formats; l; l = l->next)
    {
      char *name = gdk_pixbuf_format_get_name (l->data);
      printf ("      %s, scrivibile: %s\n", name, gdk_pixbuf_format_is_writable (l->data) ? "si" : "no");
      png |= !strcmp (name, "png");
      jpeg |= !strcmp (name, "jpeg");
      tiff |= !strcmp (name, "tiff");
      g_free (name);
    }
  g_slist_free (formats);
  check (png && jpeg && tiff, "png, jpeg e tiff presenti");
}

static void
test_scale (void)
{
  GdkPixbuf *image = make_image ();
  GdkPixbuf *s = gdk_pixbuf_scale_simple (image, 32, 24, GDK_INTERP_BILINEAR);

  printf ("\n== ridimensionamento ==\n");
  check (s && gdk_pixbuf_get_width (s) == 32 && pixel_is (s, 2, 2, 10, 220, 130, 1)
         && pixel_is (s, 30, 20, 200, 40, 90, 1), "gdk_pixbuf_scale_simple");
  g_object_unref (s);

  /* meta' immagine e meta' scacchiera di 8 pixel, rossa (color1) e blu (color2) */
  s = gdk_pixbuf_composite_color_simple (image, 128, 96, GDK_INTERP_BILINEAR, 128, 8,
                                         0xff0000, 0x0000ff);
  check (s && pixel_is (s, 4, 4, 132, 110, 65, 2) && pixel_is (s, 12, 4, 5, 110, 192, 2),
         "gdk_pixbuf_composite_color_simple");
  g_object_unref (s);
  g_object_unref (image);
}

static gboolean
near (float a, float b)
{
  return fabsf (a - b) < 1e-4f;
}

static void
test_graphene (void)
{
  graphene_matrix_t scale, move, both, inverse;
  graphene_point_t p = GRAPHENE_POINT_INIT (3, 4), q, back;
  graphene_rect_t rect = GRAPHENE_RECT_INIT (1, 2, 3, 4), bounds, *copy;
  graphene_vec3_t v;
  graphene_box_t box;
  GValue value = G_VALUE_INIT;
  GType type;

  printf ("\n== graphene ==\n");
  graphene_matrix_init_scale (&scale, 2, 3, 1);
  graphene_matrix_init_translate (&move, &GRAPHENE_POINT3D_INIT (10, 20, 0));
  graphene_matrix_multiply (&scale, &move, &both); /* prima scala, poi sposta */
  graphene_matrix_transform_point (&both, &p, &q);
  printf ("      (3,4) scala (2,3) sposta (10,20) -> (%g,%g)\n", q.x, q.y);
  check (near (q.x, 16) && near (q.y, 32), "matrix_multiply e transform_point");

  graphene_matrix_inverse (&both, &inverse);
  graphene_matrix_transform_point (&inverse, &q, &back);
  check (near (back.x, 3) && near (back.y, 4), "matrix_inverse");

  graphene_matrix_transform_bounds (&both, &rect, &bounds);
  printf ("      bounds %g %g %g %g\n", bounds.origin.x, bounds.origin.y,
          bounds.size.width, bounds.size.height);
  check (near (bounds.origin.x, 12) && near (bounds.origin.y, 26)
         && near (bounds.size.width, 6) && near (bounds.size.height, 12), "matrix_transform_bounds");

  graphene_vec3_init (&v, 3, 0, 4);
  check (near (graphene_vec3_length (&v), 5), "vec3_length");

  graphene_box_init_from_box (&box, graphene_box_empty ());
  graphene_box_expand_scalar (&box, 0, &box);
  graphene_point3d_t pt = GRAPHENE_POINT3D_INIT (1, 2, 3), min;
  graphene_box_init_from_points (&box, 1, &pt); /* parte dalla scatola vuota: usa INFINITY */
  graphene_box_get_min (&box, &min);
  check (near (min.x, 1) && near (min.y, 2) && near (min.z, 3)
         && graphene_box_contains_box (graphene_box_infinite (), &box)
         && !graphene_box_contains_box (graphene_box_empty (), &box), "scatole con infiniti");

  type = graphene_rect_get_type ();
  printf ("      tipo %s, fondamentale %s\n", g_type_name (type), g_type_name (G_TYPE_FUNDAMENTAL (type)));
  check (G_TYPE_IS_BOXED (type), "graphene_rect_get_type e' boxed");
  g_value_init (&value, GRAPHENE_TYPE_RECT);
  g_value_set_boxed (&value, &rect);
  copy = g_value_dup_boxed (&value);
  check (copy != &rect && graphene_rect_equal (copy, &rect), "GValue con graphene_rect_t (copia e libera)");
  g_boxed_free (type, copy);
  g_value_unset (&value);
}

int
main (void)
{
  setvbuf (stdout, NULL, _IONBF, 0);
  printf ("GdkPixbuf %s, GLib %u.%u.%u, Graphene %d.%d.%d\n", gdk_pixbuf_version,
          glib_major_version, glib_minor_version, glib_micro_version,
          GRAPHENE_MAJOR_VERSION, GRAPHENE_MINOR_VERSION, GRAPHENE_MICRO_VERSION);
  test_formats ();
  test_format ("png", 0);
  test_format ("jpeg", 6);
  test_format ("tiff", 0);
  test_scale ();
  test_graphene ();
  test_corrupt ();
  printf ("\n%s\n", failures ? "FAIL" : "TUTTO OK");
  return failures != 0;
}
