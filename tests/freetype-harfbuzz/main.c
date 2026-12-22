/* Prova delle librerie grafiche in wasm: fontconfig trova il font nel filesystem virtuale,
 * FreeType lo apre, HarfBuzz fa lo shaping e ne ricava un sottoinsieme.
 * Esce con codice diverso da zero se un passo non da' il risultato atteso. */
#include <stdio.h>
#include <string.h>
#include <fontconfig/fontconfig.h>
#include <ft2build.h>
#include FT_FREETYPE_H
#include <hb.h>
#include <hb-ft.h>
#include <hb-subset.h>

int prova_altre_librerie(void);

#define CHECK(c) do { if (!(c)) { printf("FALLITO %s:%d: %s\n", __FILE__, __LINE__, #c); return 1; } } while (0)

static int trova(const char *nome, const char *atteso, char *percorso, size_t n)
{
  FcResult res;
  FcChar8 *file = NULL, *famiglia = NULL;
  FcPattern *p = FcNameParse((const FcChar8 *) nome);
  CHECK(p);
  FcConfigSubstitute(NULL, p, FcMatchPattern);
  FcDefaultSubstitute(p);
  FcPattern *m = FcFontMatch(NULL, p, &res);
  CHECK(m && res == FcResultMatch);
  CHECK(FcPatternGetString(m, FC_FILE, 0, &file) == FcResultMatch);
  CHECK(FcPatternGetString(m, FC_FAMILY, 0, &famiglia) == FcResultMatch);
  printf("FcFontMatch(\"%s\") -> %s (%s)\n", nome, file, famiglia);
  CHECK(strcmp((char *) file, atteso) == 0);
  snprintf(percorso, n, "%s", file);
  FcPatternDestroy(m);
  FcPatternDestroy(p);
  return 0;
}

int main(void)
{
  const char *testo = "Ciao GTK4 nel browser: AVATAR, ufficio, perch\xc3\xa9";
  char file[256];

  CHECK(FcInit());
  printf("fontconfig %d, configurazione: %s\n", FcGetVersion(),
         (const char *) FcConfigFilename(NULL));
  FcFontSet *set = FcConfigGetFonts(NULL, FcSetSystem);
  CHECK(set);
  printf("font visti da fontconfig: %d\n", set->nfont);
  CHECK(set->nfont == 3);
  if (trova("monospace", "/usr/share/fonts/DejaVuSansMono.ttf", file, sizeof file)) return 1;
  if (trova("Sans:bold", "/usr/share/fonts/DejaVuSans-Bold.ttf", file, sizeof file)) return 1;
  if (trova("Sans", "/usr/share/fonts/DejaVuSans.ttf", file, sizeof file)) return 1;

  FT_Library lib;
  FT_Face face;
  FT_Int a, b, c;
  CHECK(FT_Init_FreeType(&lib) == 0);
  FT_Library_Version(lib, &a, &b, &c);
  CHECK(FT_New_Face(lib, file, 0, &face) == 0);
  CHECK(FT_Set_Pixel_Sizes(face, 0, 32) == 0);
  printf("FreeType %d.%d.%d: %s %s, %ld glifi nel font\n", a, b, c,
         face->family_name, face->style_name, face->num_glyphs);

  hb_font_t *font = hb_ft_font_create_referenced(face);
  hb_buffer_t *buf = hb_buffer_create();
  hb_buffer_add_utf8(buf, testo, -1, 0, -1);
  hb_buffer_guess_segment_properties(buf);
  unsigned caratteri = hb_buffer_get_length(buf);
  hb_shape(font, buf, NULL, 0);
  unsigned n;
  hb_glyph_info_t *info = hb_buffer_get_glyph_infos(buf, &n);
  hb_glyph_position_t *pos = hb_buffer_get_glyph_positions(buf, NULL);
  long larghezza = 0;
  for (unsigned i = 0; i < n; i++) {
    CHECK(info[i].codepoint != 0); /* 0 = glifo mancante */
    larghezza += pos[i].x_advance;
  }
  printf("HarfBuzz %s: \"%s\"\n  caratteri: %u, numero di glifi: %u, larghezza: %.1f px\n",
         hb_version_string(), testo, caratteri, n, larghezza / 64.0);
  CHECK(n > 0 && n < caratteri); /* la legatura "ffi" riduce il conteggio */
  CHECK(larghezza > 0);

  CHECK(FT_Load_Glyph(face, info[0].codepoint, FT_LOAD_RENDER) == 0);
  FT_Bitmap *bm = &face->glyph->bitmap;
  unsigned long coperti = 0;
  for (unsigned y = 0; y < bm->rows; y++)
    for (unsigned x = 0; x < bm->width; x++)
      coperti += bm->buffer[y * bm->pitch + x] != 0;
  printf("  primo glifo disegnato: %ux%u px, %lu pixel coperti\n", bm->width, bm->rows, coperti);
  CHECK(coperti > 0);

  hb_face_t *hbface = hb_font_get_face(font);
  hb_blob_t *intero = hb_face_reference_blob(hbface);
  hb_subset_input_t *in = hb_subset_input_create_or_fail();
  CHECK(in);
  for (const char *s = "GTK4"; *s; s++)
    hb_set_add(hb_subset_input_unicode_set(in), (unsigned char) *s);
  hb_face_t *ridotto = hb_subset_or_fail(hbface, in);
  CHECK(ridotto);
  hb_blob_t *blob = hb_face_reference_blob(ridotto);
  printf("harfbuzz-subset: %u -> %u byte, %u glifi\n", hb_blob_get_length(intero),
         hb_blob_get_length(blob), hb_face_get_glyph_count(ridotto));
  CHECK(hb_blob_get_length(blob) > 0 && hb_blob_get_length(blob) < hb_blob_get_length(intero) / 10);

  if (prova_altre_librerie()) return 1;
  puts("TUTTO OK");
  return 0;
}
