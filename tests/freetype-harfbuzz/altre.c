/* Una operazione reale per ciascuna delle altre librerie, cosi' il link non e' solo formale. */
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <expat.h>
#include <epoxy/gl.h>
#include <jpeglib.h>
#include <pixman.h>
#include <png.h>
#include <tiffio.h>

#define CHECK(c) do { if (!(c)) { printf("FALLITO %s:%d: %s\n", __FILE__, __LINE__, #c); return 1; } } while (0)
enum { L = 16, A = 16 };

static int prova_png(const unsigned char *rgb)
{
  unsigned char out[L * A * 3], *mem;
  png_alloc_size_t n = 0;
  png_image im = { .version = PNG_IMAGE_VERSION, .width = L, .height = A, .format = PNG_FORMAT_RGB };
  CHECK(png_image_write_to_memory(&im, NULL, &n, 0, rgb, 0, NULL));
  CHECK((mem = malloc(n)) != NULL);
  CHECK(png_image_write_to_memory(&im, mem, &n, 0, rgb, 0, NULL));
  png_image rd = { .version = PNG_IMAGE_VERSION };
  CHECK(png_image_begin_read_from_memory(&rd, mem, n));
  rd.format = PNG_FORMAT_RGB;
  CHECK(png_image_finish_read(&rd, NULL, out, 0, NULL));
  CHECK(memcmp(out, rgb, sizeof out) == 0);
  printf("libpng %s: scrittura e rilettura identiche (%u byte)\n", png_get_libpng_ver(NULL), (unsigned) n);
  free(mem);
  return 0;
}

static int prova_jpeg(const unsigned char *rgb)
{
  struct jpeg_error_mgr err;
  struct jpeg_compress_struct c = { 0 };
  struct jpeg_decompress_struct d = { 0 };
  unsigned char *mem = NULL, riga[L * 3];
  unsigned long n = 0;
  int diff = 0;
  c.err = d.err = jpeg_std_error(&err);
  jpeg_create_compress(&c);
  jpeg_mem_dest(&c, &mem, &n);
  c.image_width = L; c.image_height = A; c.input_components = 3; c.in_color_space = JCS_RGB;
  jpeg_set_defaults(&c);
  jpeg_set_quality(&c, 95, TRUE);
  jpeg_start_compress(&c, TRUE);
  while (c.next_scanline < A) {
    JSAMPROW r = (JSAMPROW) rgb + c.next_scanline * L * 3;
    jpeg_write_scanlines(&c, &r, 1);
  }
  jpeg_finish_compress(&c);
  jpeg_create_decompress(&d);
  jpeg_mem_src(&d, mem, n);
  CHECK(jpeg_read_header(&d, TRUE) == JPEG_HEADER_OK);
  jpeg_start_decompress(&d);
  while (d.output_scanline < A) {
    int y = d.output_scanline;
    JSAMPROW r = riga;
    jpeg_read_scanlines(&d, &r, 1);
    for (int i = 0; i < L * 3; i++) {
      int e = abs(riga[i] - rgb[y * L * 3 + i]);
      if (e > diff) diff = e;
    }
  }
  jpeg_finish_decompress(&d);
  printf("libjpeg-turbo: scrittura e rilettura, errore massimo %d/255 (%lu byte)\n", diff, n);
  CHECK(diff < 40);
  return 0;
}

static int prova_tiff(const unsigned char *rgb, int compressione, const char *nome)
{
  unsigned char riga[L * 3];
  TIFF *t = TIFFOpen("/tmp/prova.tif", "w");
  CHECK(t);
  TIFFSetField(t, TIFFTAG_IMAGEWIDTH, L);
  TIFFSetField(t, TIFFTAG_IMAGELENGTH, A);
  TIFFSetField(t, TIFFTAG_SAMPLESPERPIXEL, 3);
  TIFFSetField(t, TIFFTAG_BITSPERSAMPLE, 8);
  TIFFSetField(t, TIFFTAG_PHOTOMETRIC, PHOTOMETRIC_RGB);
  TIFFSetField(t, TIFFTAG_PLANARCONFIG, PLANARCONFIG_CONTIG);
  TIFFSetField(t, TIFFTAG_ROWSPERSTRIP, A);
  CHECK(TIFFSetField(t, TIFFTAG_COMPRESSION, compressione));
  for (int y = 0; y < A; y++)
    CHECK(TIFFWriteScanline(t, (void *) (rgb + y * L * 3), y, 0) == 1);
  TIFFClose(t);
  CHECK((t = TIFFOpen("/tmp/prova.tif", "r")) != NULL);
  for (int y = 0; y < A; y++) {
    CHECK(TIFFReadScanline(t, riga, y, 0) == 1);
    if (compressione != COMPRESSION_JPEG) CHECK(memcmp(riga, rgb + y * L * 3, sizeof riga) == 0);
  }
  TIFFClose(t);
  printf("libtiff %d (%s): scrittura e rilettura riuscite\n", TIFFLIB_VERSION, nome);
  return 0;
}

int prova_altre_librerie(void)
{
  unsigned char rgb[L * A * 3];
  for (int y = 0; y < A; y++)
    for (int x = 0; x < L; x++) {
      rgb[(y * L + x) * 3] = x * 16;
      rgb[(y * L + x) * 3 + 1] = y * 16;
      rgb[(y * L + x) * 3 + 2] = 128;
    }
  if (prova_png(rgb) || prova_jpeg(rgb)) return 1;
  if (prova_tiff(rgb, COMPRESSION_ADOBE_DEFLATE, "deflate")) return 1;
  if (prova_tiff(rgb, COMPRESSION_LZW, "lzw")) return 1;
  if (prova_tiff(rgb, COMPRESSION_JPEG, "jpeg")) return 1;

  /* rosso al 50% sopra blu */
  uint32_t px = 0xff0000ff;
  pixman_color_t rosso = { 0x8000, 0, 0, 0x8000 };
  pixman_image_t *src = pixman_image_create_solid_fill(&rosso);
  pixman_image_t *dst = pixman_image_create_bits(PIXMAN_a8r8g8b8, 1, 1, &px, 4);
  pixman_image_composite32(PIXMAN_OP_OVER, src, NULL, dst, 0, 0, 0, 0, 0, 0, 1, 1);
  printf("pixman %s: rosso 50%% su blu = %08x\n", pixman_version_string(), (unsigned) px);
  CHECK(px == 0xff80007f);

  XML_Parser xp = XML_ParserCreate(NULL);
  CHECK(xp && XML_Parse(xp, "<a><b/></a>", 11, 1) == XML_STATUS_OK);
  XML_ParserFree(xp);
  printf("%s: analisi riuscita\n", XML_ExpatVersion());

  /* Senza un contesto GL si puo' provare solo una funzione che non risolve simboli GL. */
  CHECK(epoxy_extension_in_string("GL_A GL_B", "GL_B") && !epoxy_extension_in_string("GL_A GL_B", "GL_C"));
  puts("libepoxy: collegata, epoxy_extension_in_string corretta (nessuna chiamata GL provata)");
  return 0;
}
