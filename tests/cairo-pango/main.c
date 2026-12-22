/* Prova Cairo + Pango: disegna su una image surface, poi copia i pixel sul canvas. */
#include <emscripten.h>
#include <pango/pangocairo.h>
#include <pango/pangofc-fontmap.h>
#include <cairo-gobject.h>
#include <stdint.h>
#include <stdio.h>
#include <string.h>

#define W 800
#define H 500

static int failures;

static void
check (gboolean ok, const char *what)
{
  if (ok)
    return;
  failures++;
  printf ("FAIL cairo-pango %s\n", what);
}

EM_JS (void, canvas_put, (const uint8_t *rgba, int w, int h), {
  const canvas = document.getElementById ('canvas');
  canvas.width = w;
  canvas.height = h;
  const pixels = new Uint8ClampedArray (HEAPU8.slice (rgba, rgba + w * h * 4).buffer);
  canvas.getContext ('2d').putImageData (new ImageData (pixels, w, h), 0, 0);
});

/* ARGB32 premoltiplicato di Cairo (0xAARRGGBB nativo) -> RGBA non premoltiplicato */
static void
present (cairo_surface_t *surface)
{
  int w = cairo_image_surface_get_width (surface);
  int h = cairo_image_surface_get_height (surface);
  int stride = cairo_image_surface_get_stride (surface);
  uint8_t *out = g_malloc ((gsize) w * h * 4), *d = out;

  cairo_surface_flush (surface);
  for (int y = 0; y < h; y++)
    {
      const uint32_t *row = (const uint32_t *) (cairo_image_surface_get_data (surface) + y * stride);
      for (int x = 0; x < w; x++, d += 4)
        {
          uint32_t p = row[x], a = p >> 24;
          uint32_t r = (p >> 16) & 255, g = (p >> 8) & 255, b = p & 255;
          if (a != 0 && a != 255)
            {
              r = MIN (255, (r * 255 + a / 2) / a);
              g = MIN (255, (g * 255 + a / 2) / a);
              b = MIN (255, (b * 255 + a / 2) / a);
            }
          d[0] = r; d[1] = g; d[2] = b; d[3] = a;
        }
    }
  canvas_put (out, w, h);
  g_free (out);
}

/* Descrizione del font usato davvero dal primo tratto di testo del layout */
static PangoFontDescription *
resolved_font (PangoLayout *layout)
{
  PangoLayoutLine *line = pango_layout_get_line_readonly (layout, 0);
  PangoLayoutRun *run = line->runs->data;
  return pango_font_describe (run->item->analysis.font);
}

static cairo_status_t
count_bytes (void *closure, const unsigned char *data, unsigned int length)
{
  *(size_t *) closure += length;
  return CAIRO_STATUS_SUCCESS;
}

static void
draw_shapes (cairo_t *cr)
{
  cairo_set_source_rgb (cr, 1, 1, 1);
  cairo_paint (cr);

  cairo_pattern_t *gradient = cairo_pattern_create_linear (40, 0, 260, 0);
  cairo_pattern_add_color_stop_rgb (gradient, 0, 0.11, 0.44, 0.85);
  cairo_pattern_add_color_stop_rgb (gradient, 1, 0.18, 0.76, 0.49);
  cairo_rectangle (cr, 40, 40, 220, 130);
  cairo_set_source (cr, gradient);
  cairo_fill (cr);
  cairo_pattern_destroy (gradient);

  cairo_arc (cr, 380, 105, 65, 0, 2 * G_PI);
  cairo_set_source_rgba (cr, 0.90, 0.38, 0.0, 0.8);
  cairo_fill_preserve (cr);
  cairo_set_source_rgb (cr, 0.4, 0.15, 0);
  cairo_set_line_width (cr, 3);
  cairo_stroke (cr);

  cairo_move_to (cr, 500, 160);
  cairo_curve_to (cr, 570, -20, 670, 230, 760, 50);
  cairo_set_source_rgb (cr, 0.57, 0.25, 0.67);
  cairo_set_line_width (cr, 8);
  cairo_set_line_cap (cr, CAIRO_LINE_CAP_ROUND);
  cairo_stroke (cr);
}

static PangoLayout *
draw_text (cairo_t *cr, const char *font, const char *text, double y, int width)
{
  PangoLayout *layout = pango_cairo_create_layout (cr);
  PangoFontDescription *desc = pango_font_description_from_string (font);

  pango_layout_set_font_description (layout, desc);
  pango_font_description_free (desc);
  pango_layout_set_text (layout, text, -1);
  if (width > 0)
    {
      pango_layout_set_width (layout, width * PANGO_SCALE);
      pango_layout_set_wrap (layout, PANGO_WRAP_WORD_CHAR);
    }
  cairo_set_source_rgb (cr, 0.1, 0.1, 0.12);
  cairo_move_to (cr, 40, y);
  pango_cairo_show_layout (cr, layout);
  check (pango_layout_get_unknown_glyphs_count (layout) == 0, "glifi mancanti");
  return layout;
}

int
main (void)
{
  cairo_surface_t *surface = cairo_image_surface_create (CAIRO_FORMAT_ARGB32, W, H);
  cairo_t *cr = cairo_create (surface);
  PangoLayout *title, *paragraph, *mono;
  PangoFontDescription *title_font, *body_font, *mono_font;

  printf ("cairo %s, pango %s, fontmap %s\n", cairo_version_string (), pango_version_string (),
          G_OBJECT_TYPE_NAME (pango_cairo_font_map_get_default ()));

  draw_shapes (cr);
  title = draw_text (cr, "Sans Bold 28", "Cairo e Pango nel browser", 200, 0);
  paragraph = draw_text (cr, "Sans 13",
      "Questo paragrafo va a capo da solo, a 720 pixel di larghezza, e contiene lettere accentate: "
      "perché, città, però, così, più, è, È, à, ù. Altre lingue: Straße, garçon, niño, Łódź, Ελληνικά, "
      "Русский. HarfBuzz sceglie i glifi, FreeType li disegna, fontconfig trova il font e "
      "Pango compone le righe.", 262, 720);
  mono = draw_text (cr, "Monospace 13", "int main (void) { return 0; }  /* 0123456789 */", 420, 0);

  title_font = resolved_font (title);
  body_font = resolved_font (paragraph);
  mono_font = resolved_font (mono);
  check (pango_font_description_get_weight (title_font) == PANGO_WEIGHT_BOLD, "titolo non in grassetto");
  check (g_str_has_suffix (pango_font_description_get_family (mono_font), "Mono"), "monospace non risolto");
  check (pango_layout_get_line_count (paragraph) >= 3, "il paragrafo non va a capo");
  printf ("titolo=%s paragrafo=%s (%d righe) monospace=%s\n",
          pango_font_description_to_string (title_font), pango_font_description_to_string (body_font),
          pango_layout_get_line_count (paragraph), pango_font_description_to_string (mono_font));

  /* Carattere assente da DejaVu: obbliga Pango a chiedere anche i font successivi (FcFontSort),
   * l'altro percorso che in upstream passa dal thread. Il layout non viene disegnato. */
  PangoLayout *missing = pango_cairo_create_layout (cr);
  pango_layout_set_text (missing, "\346\274\242", -1);
  check (pango_layout_get_unknown_glyphs_count (missing) == 1, "ricerca dei font di riserva");
  g_object_unref (missing);

  /* cairo-gobject e scrittura PNG */
  check (g_type_is_a (CAIRO_GOBJECT_TYPE_SURFACE, G_TYPE_BOXED), "cairo-gobject");
  GValue value = G_VALUE_INIT;
  g_value_init (&value, CAIRO_GOBJECT_TYPE_SURFACE);
  g_value_set_boxed (&value, surface);
  g_value_unset (&value);
  size_t png = 0;
  check (cairo_surface_write_to_png_stream (surface, count_bytes, &png) == CAIRO_STATUS_SUCCESS && png > 1000,
         "scrittura PNG");
  printf ("png=%zu byte\n", png);

  check (cairo_status (cr) == CAIRO_STATUS_SUCCESS, cairo_status_to_string (cairo_status (cr)));
  present (surface);
  if (failures == 0)
    printf ("OK cairo-pango %dx%d font=%s\n", W, H, pango_font_description_get_family (body_font));

  pango_font_description_free (title_font);
  pango_font_description_free (body_font);
  pango_font_description_free (mono_font);
  g_object_unref (title);
  g_object_unref (paragraph);
  g_object_unref (mono);
  cairo_destroy (cr);
  cairo_surface_destroy (surface);
  /* Distrugge anche la mappa dei font: percorso FC_END della patch */
  pango_cairo_font_map_set_default (NULL);
  printf ("FINE\n");
  return 0;
}
