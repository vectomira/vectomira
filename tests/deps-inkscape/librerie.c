/* Prove a, b, c, e: libxml2 + libxslt, lcms2, GSL, potrace. Una riga OK o FAIL per controllo. */
#include <math.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#include <libexslt/exslt.h>
#include <libxml/hash.h>
#include <libxml/HTMLparser.h>
#include <libxml/parser.h>
#include <libxml/tree.h>
#include <libxml/xpath.h>
#include <libxml/xpathInternals.h>
#include <libxslt/transform.h>
#include <libxslt/xsltInternals.h>
#include <libxslt/xsltutils.h>

#include <gsl/gsl_errno.h>
#include <gsl/gsl_integration.h>
#include <gsl/gsl_linalg.h>
#include <gsl/gsl_min.h>
#include <gsl/gsl_multiroots.h>
#include <gsl/gsl_poly.h>
#include <gsl/gsl_roots.h>
#include <gsl/gsl_spline.h>
#include <gsl/gsl_version.h>

#include <lcms2.h>
#include <potracelib.h>

static int falliti;

static void esito(int ok, const char *nome) {
  printf("%s %s\n", ok ? "OK  " : "FAIL", nome);
  if (!ok) falliti++;
}

static int vicino(double a, double b, double tol) { return fabs(a - b) <= tol; }

/* ---------------------------------------------------------------- libxml2 e libxslt */

static const char SVG[] =
    "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n"
    "<!DOCTYPE svg [<!ENTITY rosso \"#ff0000\">]>\n"
    "<svg xmlns=\"http://www.w3.org/2000/svg\" xmlns:xlink=\"http://www.w3.org/1999/xlink\""
    " width=\"100\" height=\"50\">"
    "<g id=\"livello\"><rect id=\"r1\" x=\"1\" width=\"10\" fill=\"&rosso;\"/>"
    "<rect id=\"r2\" x=\"2\" width=\"32\"/><!-- nota --><text>perch\xc3\xa9 \xe2\x82\xac</text></g>"
    "</svg>";

static const char XSL[] =
    "<xsl:stylesheet version=\"1.0\" xmlns:xsl=\"http://www.w3.org/1999/XSL/Transform\""
    " xmlns:s=\"http://www.w3.org/2000/svg\" xmlns:math=\"http://exslt.org/math\""
    " xmlns=\"http://www.w3.org/2000/svg\" exclude-result-prefixes=\"s math\""
    " extension-element-prefixes=\"math\">"
    "<xsl:param name=\"scala\" select=\"1\"/>"
    "<xsl:key name=\"per-id\" match=\"s:rect\" use=\"@id\"/>"
    "<xsl:template match=\"/\"><esito max=\"{math:max(//s:rect/@width)}\""
    " chiave=\"{key('per-id','r2')/@x}\"><xsl:apply-templates select=\"//s:rect\">"
    "<xsl:sort select=\"@width\" data-type=\"number\" order=\"descending\"/>"
    "</xsl:apply-templates></esito></xsl:template>"
    "<xsl:template match=\"s:rect\"><circle id=\"{@id}\" r=\"{@width * $scala}\"/></xsl:template>"
    "</xsl:stylesheet>";

typedef struct { int inizi, fini, testo, commenti, attributi; } Conta;

static void sax_inizio(void *c, const xmlChar *n, const xmlChar *p, const xmlChar *u, int nn,
                       const xmlChar **ns, int na, int nd, const xmlChar **a) {
  (void)n; (void)p; (void)u; (void)nn; (void)ns; (void)nd; (void)a;
  ((Conta *)c)->inizi++;
  ((Conta *)c)->attributi += na;
}
static void sax_fine(void *c, const xmlChar *n, const xmlChar *p, const xmlChar *u) {
  (void)n; (void)p; (void)u;
  ((Conta *)c)->fini++;
}
static void sax_testo(void *c, const xmlChar *t, int l) { (void)t; ((Conta *)c)->testo += l; }
/* Firme volutamente diverse da quelle attese: un parametro in meno, un risultato in piu'.
   E' il genere di cast che l'emulazione deve reggere. */
static int sax_commento_firma_diversa(void *c) { return ++((Conta *)c)->commenti; }

static void scan_giusto(void *v, void *dati, const xmlChar *nome) {
  (void)nome;
  *(int *)dati += *(int *)v;
}
static int scan_firma_diversa(void *v, void *dati) { return *(int *)dati += *(int *)v; }
static int libera_firma_diversa(void *v) { free(v); return 1; }

static int codifica(const char *nome, const char *byte, const char *atteso) {
  char buf[256];
  snprintf(buf, sizeof buf, "<?xml version=\"1.0\" encoding=\"%s\"?><a>%s</a>", nome, byte);
  xmlDocPtr d = xmlReadMemory(buf, (int)strlen(buf), NULL, NULL, XML_PARSE_NOERROR);
  if (!d) return 0;
  xmlChar *t = xmlNodeGetContent(xmlDocGetRootElement(d));
  int ok = t && strcmp((char *)t, atteso) == 0;
  xmlFree(t);
  xmlFreeDoc(d);
  return ok;
}

static void prova_xml(void) {
  printf("--- libxml2 %s, libxslt %s\n", LIBXML_DOTTED_VERSION, LIBXSLT_DOTTED_VERSION);
  xmlInitParser();
  xmlDocPtr doc = xmlReadMemory(SVG, sizeof SVG - 1, "prova.svg", NULL, XML_PARSE_NOENT);
  esito(doc != NULL, "libxml2: analisi dell'SVG");
  if (!doc) return;

  xmlXPathContextPtr cx = xmlXPathNewContext(doc);
  xmlXPathRegisterNs(cx, BAD_CAST "s", BAD_CAST "http://www.w3.org/2000/svg");
  xmlXPathObjectPtr o = xmlXPathEvalExpression(BAD_CAST "//s:rect[@width > 20]/@id", cx);
  xmlChar *id = o && o->nodesetval && o->nodesetval->nodeNr == 1
                    ? xmlNodeGetContent(o->nodesetval->nodeTab[0]) : NULL;
  esito(id && !strcmp((char *)id, "r2"), "libxml2: XPath con namespace e predicato");
  xmlFree(id);
  xmlXPathFreeObject(o);
  o = xmlXPathEvalExpression(BAD_CAST "sum(//s:rect/@width)", cx);
  esito(o && o->type == XPATH_NUMBER && o->floatval == 42, "libxml2: funzione XPath sum()");
  xmlXPathFreeObject(o);
  o = xmlXPathEvalExpression(BAD_CAST "string(//s:rect[1]/@fill)", cx);
  esito(o && !strcmp((char *)o->stringval, "#ff0000"), "libxml2: entita' interna sostituita");
  xmlXPathFreeObject(o);
  xmlXPathFreeContext(cx);

  Conta c = {0};
  xmlSAXHandler h;
  memset(&h, 0, sizeof h);
  h.initialized = XML_SAX2_MAGIC;
  h.startElementNs = sax_inizio;
  h.endElementNs = sax_fine;
  h.characters = sax_testo;
#pragma clang diagnostic push
#pragma clang diagnostic ignored "-Wcast-function-type"
  h.comment = (commentSAXFunc)sax_commento_firma_diversa;
#pragma clang diagnostic pop
  xmlParserCtxtPtr sax = xmlNewSAXParserCtxt(&h, &c);
  /* Dal tag radice in poi: senza i gestori di default nessuno registrerebbe l'entita' del DOCTYPE. */
  const char *corpo = strstr(SVG, "<svg");
  char *senza = strdup(corpo);
  memcpy(strstr(senza, "&rosso;"), "#ff0000", 7);
  xmlCtxtReadMemory(sax, senza, (int)strlen(senza), NULL, NULL, 0);
  int r = xmlCtxtGetLastError(sax) != NULL;
  xmlFreeParserCtxt(sax);
  free(senza);
  printf("     SAX: %d inizi, %d fini, %d attributi, %d byte di testo, %d commenti\n", c.inizi,
         c.fini, c.attributi, c.testo, c.commenti);
  /* svg, g, due rect, text */
  esito(r == 0 && c.inizi == 5 && c.fini == 5 && c.testo == 11,
        "libxml2: SAX2 con callback utente");
  esito(c.commenti == 1, "libxml2: callback SAX con firma diversa (cast emulato)");

  xmlParserCtxtPtr push = xmlCreatePushParserCtxt(NULL, NULL, NULL, 0, "push.svg");
  int err = 0;
  for (size_t i = 0; i < sizeof SVG - 1; i += 7) {
    size_t n = sizeof SVG - 1 - i;
    err |= xmlParseChunk(push, SVG + i, (int)(n < 7 ? n : 7), 0);
  }
  err |= xmlParseChunk(push, NULL, 0, 1);
  esito(!err && push->wellFormed && push->myDoc, "libxml2: analisi a blocchi di 7 byte");
  xmlFreeDoc(push->myDoc);
  xmlFreeParserCtxt(push);

  xmlHashTablePtr t = xmlHashCreate(4);
  int somma = 0;
  for (int i = 1; i <= 100; i++) {
    char k[16];
    int *v = malloc(sizeof *v);
    *v = i;
    snprintf(k, sizeof k, "k%d", i);
    xmlHashAddEntry(t, BAD_CAST k, v);
  }
  xmlHashScan(t, scan_giusto, &somma);
  esito(somma == 5050, "libxml2: xmlHashScan (libxml2 converte la callback a xmlHashScannerFull)");
  somma = 0;
#pragma clang diagnostic push
#pragma clang diagnostic ignored "-Wcast-function-type"
  xmlHashScan(t, (xmlHashScanner)scan_firma_diversa, &somma);
  esito(somma == 5050, "libxml2: xmlHashScan con firma diversa (cast emulato)");
  xmlHashFree(t, (xmlHashDeallocator)libera_firma_diversa);
#pragma clang diagnostic pop
  esito(1, "libxml2: xmlHashFree con deallocatore di firma diversa");

  esito(codifica("ISO-8859-1", "\xe8", "\xc3\xa8"), "libxml2: ISO-8859-1");
  esito(codifica("windows-1252", "\x80", "\xe2\x82\xac"), "iconv di musl: windows-1252");
  esito(codifica("KOI8-R", "\xc1", "\xd0\xb0"), "iconv di musl: KOI8-R");
  esito(codifica("Shift_JIS", "\x82\xa0", "\xe3\x81\x82"), "iconv di musl: Shift_JIS");
  esito(codifica("GB18030", "\xc4\xe3", "\xe4\xbd\xa0"), "iconv di musl: GB18030");

  htmlDocPtr html = htmlReadMemory("<p>uno<p>due", 12, NULL, NULL, HTML_PARSE_NOERROR);
  esito(html && xmlDocGetRootElement(html), "libxml2: HTML tollerante");
  xmlFreeDoc(html);

  xmlDocPtr rotto = xmlReadMemory("<a><b></a>", 10, NULL, NULL, XML_PARSE_NOERROR);
  esito(rotto == NULL && xmlGetLastError() != NULL, "libxml2: documento malformato rifiutato");
  xmlFreeDoc(rotto);

  exsltRegisterAll();
  xmlDocPtr xsl = xmlReadMemory(XSL, sizeof XSL - 1, "foglio.xsl", NULL, 0);
  xsltStylesheetPtr foglio = xsl ? xsltParseStylesheetDoc(xsl) : NULL;
  esito(foglio && foglio->errors == 0, "libxslt: foglio di stile caricato");
  const char *par[] = {"scala", "2", NULL};
  xmlDocPtr ris = foglio ? xsltApplyStylesheet(foglio, doc, par) : NULL;
  xmlChar *out = NULL;
  int len = 0;
  if (ris) xsltSaveResultToString(&out, &len, ris, foglio);
  printf("     %s", out ? (char *)out : "(niente)\n");
  esito(out && strstr((char *)out, "max=\"32\" chiave=\"2\"") &&
            strstr((char *)out, "<circle id=\"r2\" r=\"64\"/><circle id=\"r1\" r=\"20\"/>"),
        "libxslt: chiavi, ordinamento, parametro, EXSLT math:max");
  xmlFree(out);
  xmlFreeDoc(ris);
  if (foglio) xsltFreeStylesheet(foglio);
  xsltCleanupGlobals();

  xmlNodePtr radice = xmlDocGetRootElement(doc);
  xmlNewProp(radice, BAD_CAST "viewBox", BAD_CAST "0 0 100 50");
  xmlChar *ser = NULL;
  xmlDocDumpFormatMemoryEnc(doc, &ser, &len, "UTF-8", 1);
  esito(ser && strstr((char *)ser, "viewBox=\"0 0 100 50\"") &&
            strstr((char *)ser, "perch\xc3\xa9 \xe2\x82\xac"), "libxml2: serializzazione UTF-8");
  xmlFree(ser);
  /* .svgz: Inkscape comprime da se', ma libxml2 con zlib sa scrivere e rileggere */
  xmlSetDocCompressMode(doc, 9);
  int scritti = xmlSaveFormatFile("/prova.svgz", doc, 0);
  FILE *f = fopen("/prova.svgz", "rb");
  int m1 = f ? fgetc(f) : 0, m2 = f ? fgetc(f) : 0;
  if (f) fclose(f);
  xmlParserCtxtPtr zc = xmlNewParserCtxt();
  xmlDocPtr z = xmlCtxtReadFile(zc, "/prova.svgz", NULL, XML_PARSE_NONET | XML_PARSE_UNZIP);
  esito(scritti > 0 && m1 == 0x1f && m2 == 0x8b && z, "libxml2: file .svgz scritto e riletto");
  xmlFreeDoc(z);
  xmlFreeParserCtxt(zc);
  xmlFreeDoc(doc);
  xmlCleanupParser();
}

/* ---------------------------------------------------------------- lcms2 */

static void prova_lcms(void) {
  printf("--- lcms2 %d\n", cmsGetEncodedCMMversion());
  cmsHPROFILE srgb = cmsCreate_sRGBProfile(), lab = cmsCreateLab4Profile(NULL);
  cmsHTRANSFORM va = cmsCreateTransform(srgb, TYPE_RGB_8, lab, TYPE_Lab_DBL,
                                        INTENT_RELATIVE_COLORIMETRIC, cmsFLAGS_NOCACHE);
  cmsHTRANSFORM torna = cmsCreateTransform(lab, TYPE_Lab_DBL, srgb, TYPE_RGB_8,
                                           INTENT_RELATIVE_COLORIMETRIC, cmsFLAGS_NOCACHE);
  esito(va && torna, "lcms2: trasformazioni sRGB-Lab create");
  if (!va || !torna) return;
  static const unsigned char col[][3] = {{0, 0, 0}, {255, 255, 255}, {255, 0, 0}, {0, 255, 0},
                                         {0, 0, 255}, {128, 128, 128}, {12, 200, 99}, {250, 17, 180}};
  int peggiore = 0;
  cmsCIELab l;
  for (size_t i = 0; i < sizeof col / 3; i++) {
    unsigned char b[3];
    cmsDoTransform(va, col[i], &l, 1);
    cmsDoTransform(torna, &l, b, 1);
    for (int k = 0; k < 3; k++) {
      int d = abs(b[k] - col[i][k]);
      if (d > peggiore) peggiore = d;
    }
  }
  printf("     andata e ritorno: errore massimo %d/255\n", peggiore);
  esito(peggiore <= 1, "lcms2: sRGB, Lab, sRGB entro 1/255");
  cmsDoTransform(va, col[2], &l, 1);
  printf("     rosso: L=%.2f a=%.2f b=%.2f\n", l.L, l.a, l.b);
  /* Valore noto per sRGB in Lab D50 */
  esito(vicino(l.L, 54.29, 0.2) && vicino(l.a, 80.8, 0.3) && vicino(l.b, 69.9, 0.3),
        "lcms2: rosso sRGB in Lab D50");

  cmsUInt32Number dim = 0;
  cmsSaveProfileToMem(srgb, NULL, &dim);
  void *mem = malloc(dim);
  cmsSaveProfileToMem(srgb, mem, &dim);
  cmsHPROFILE copia = cmsOpenProfileFromMem(mem, dim);
  esito(copia && cmsGetColorSpace(copia) == cmsSigRgbData, "lcms2: profilo ICC salvato e riletto");
  cmsCloseProfile(copia);
  free(mem);
  cmsDeleteTransform(va);
  cmsDeleteTransform(torna);
  cmsCloseProfile(srgb);
  cmsCloseProfile(lab);
}

/* ---------------------------------------------------------------- GSL */

static double f_cubica(double x, void *p) { return x * x * x - *(double *)p; }
static double f_seno(double x, void *p) { (void)p; return sin(x); }
static double f_minimo(double x, void *p) { (void)p; return (x - 1.5) * (x - 1.5) + 2; }
static int sistema(const gsl_vector *x, void *p, gsl_vector *f) {
  (void)p;
  double a = gsl_vector_get(x, 0), b = gsl_vector_get(x, 1);
  gsl_vector_set(f, 0, a * a + b * b - 4); /* cerchio */
  gsl_vector_set(f, 1, a - b);             /* retta */
  return GSL_SUCCESS;
}

static void prova_gsl(void) {
  printf("--- GSL %s\n", gsl_version);
  gsl_set_error_handler_off();

  double a[] = {0.18, 0.60, 0.57, 0.96, 0.41, 0.24, 0.99, 0.58,
                0.14, 0.30, 0.97, 0.66, 0.51, 0.13, 0.19, 0.85};
  double copia[16], b[] = {1, 2, 3, 4};
  memcpy(copia, a, sizeof a);
  gsl_matrix_view m = gsl_matrix_view_array(a, 4, 4);
  gsl_vector_view vb = gsl_vector_view_array(b, 4);
  gsl_vector *x = gsl_vector_alloc(4);
  gsl_permutation *p = gsl_permutation_alloc(4);
  int segno;
  gsl_linalg_LU_decomp(&m.matrix, p, &segno);
  gsl_linalg_LU_solve(&m.matrix, p, &vb.vector, x);
  double res = 0;
  for (int i = 0; i < 4; i++) {
    double s = -b[i];
    for (int j = 0; j < 4; j++) s += copia[i * 4 + j] * gsl_vector_get(x, j);
    res = fmax(res, fabs(s));
  }
  printf("     LU: residuo massimo %.2g\n", res);
  esito(res < 1e-12, "GSL: sistema lineare 4x4 con LU");
  gsl_permutation_free(p);

  gsl_matrix *u = gsl_matrix_alloc(4, 4), *v = gsl_matrix_alloc(4, 4);
  gsl_vector *s = gsl_vector_alloc(4), *w = gsl_vector_alloc(4);
  gsl_matrix_view mc = gsl_matrix_view_array(copia, 4, 4);
  gsl_matrix_memcpy(u, &mc.matrix);
  gsl_linalg_SV_decomp(u, v, s, w); /* lib2geom, fitting */
  gsl_vector *x2 = gsl_vector_alloc(4);
  gsl_linalg_SV_solve(u, v, s, &vb.vector, x2);
  double d = 0;
  for (int i = 0; i < 4; i++) d = fmax(d, fabs(gsl_vector_get(x, i) - gsl_vector_get(x2, i)));
  esito(d < 1e-10, "GSL: stessa soluzione con SVD (lib2geom, fitting)");
  gsl_matrix_free(u); gsl_matrix_free(v);
  gsl_vector_free(s); gsl_vector_free(w); gsl_vector_free(x); gsl_vector_free(x2);

  double xs[11], ys[11], err = 0;
  for (int i = 0; i < 11; i++) { xs[i] = i * M_PI / 10; ys[i] = sin(xs[i]); }
  gsl_interp_accel *acc = gsl_interp_accel_alloc();
  gsl_spline *spl = gsl_spline_alloc(gsl_interp_cspline, 11);
  gsl_spline_init(spl, xs, ys, 11);
  for (double t = 0; t < M_PI; t += 0.01) err = fmax(err, fabs(gsl_spline_eval(spl, t, acc) - sin(t)));
  printf("     spline: errore massimo %.2g\n", err);
  esito(err < 1e-4, "GSL: spline cubica di sin(x) su 11 punti");
  gsl_spline_free(spl);
  gsl_interp_accel_free(acc);

  double otto = 8, r = 0;
  gsl_function F = {f_cubica, &otto};
  gsl_root_fsolver *so = gsl_root_fsolver_alloc(gsl_root_fsolver_brent);
  gsl_root_fsolver_set(so, &F, 0, 5);
  for (int i = 0; i < 100; i++) {
    gsl_root_fsolver_iterate(so);
    r = gsl_root_fsolver_root(so);
    if (gsl_root_test_interval(gsl_root_fsolver_x_lower(so), gsl_root_fsolver_x_upper(so), 1e-12,
                               0) == GSL_SUCCESS) break;
  }
  esito(vicino(r, 2, 1e-10), "GSL: radice con Brent (lib2geom)");
  gsl_root_fsolver_free(so);

  gsl_multiroot_function mf = {sistema, 2, NULL};
  gsl_multiroot_fsolver *ms = gsl_multiroot_fsolver_alloc(gsl_multiroot_fsolver_hybrids, 2);
  gsl_vector *x0 = gsl_vector_alloc(2);
  gsl_vector_set(x0, 0, 1); gsl_vector_set(x0, 1, 2);
  gsl_multiroot_fsolver_set(ms, &mf, x0);
  for (int i = 0; i < 100; i++) {
    if (gsl_multiroot_fsolver_iterate(ms)) break;
    if (gsl_multiroot_test_residual(ms->f, 1e-12) == GSL_SUCCESS) break;
  }
  esito(vicino(gsl_vector_get(ms->x, 0), sqrt(2), 1e-9) && vicino(gsl_vector_get(ms->x, 1), sqrt(2), 1e-9),
        "GSL: sistema non lineare con hybrids (lib2geom, intersezioni)");
  gsl_multiroot_fsolver_free(ms);
  gsl_vector_free(x0);

  gsl_function G = {f_minimo, NULL};
  gsl_min_fminimizer *mi = gsl_min_fminimizer_alloc(gsl_min_fminimizer_brent);
  gsl_min_fminimizer_set(mi, &G, 1, 0, 5);
  for (int i = 0; i < 100; i++) {
    gsl_min_fminimizer_iterate(mi);
    if (gsl_min_test_interval(gsl_min_fminimizer_x_lower(mi), gsl_min_fminimizer_x_upper(mi), 1e-7,
                              0) == GSL_SUCCESS) break;
  }
  esito(vicino(gsl_min_fminimizer_x_minimum(mi), 1.5, 1e-6), "GSL: minimo con Brent (lib2geom)");
  gsl_min_fminimizer_free(mi);

  double coef[] = {-6, 11, -6, 1}, z[6]; /* (x-1)(x-2)(x-3) */
  gsl_poly_complex_workspace *pw = gsl_poly_complex_workspace_alloc(4);
  gsl_poly_complex_solve(coef, 4, pw, z);
  double somma = z[0] + z[2] + z[4], prod = z[0] * z[2] * z[4];
  esito(vicino(somma, 6, 1e-9) && vicino(prod, 6, 1e-9), "GSL: radici di un polinomio (lib2geom)");
  gsl_poly_complex_workspace_free(pw);

  gsl_integration_workspace *iw = gsl_integration_workspace_alloc(200);
  double ris, abserr;
  gsl_function S = {f_seno, NULL};
  gsl_integration_qag(&S, 0, M_PI, 1e-10, 1e-10, 200, GSL_INTEG_GAUSS21, iw, &ris, &abserr);
  esito(vicino(ris, 2, 1e-10), "GSL: integrale adattivo di sin(x)");
  gsl_integration_workspace_free(iw);
}

/* ---------------------------------------------------------------- potrace */

static int passi;
static void avanzamento(double p, void *d) { (void)p; (void)d; passi++; }

static void prova_potrace(void) {
  printf("--- %s\n", potrace_version());
  enum { N = 32, BIT = 8 * (int)sizeof(potrace_word) };
  potrace_word mappa[N * ((N + BIT - 1) / BIT)];
  memset(mappa, 0, sizeof mappa);
  potrace_bitmap_t bm = {N, N, (N + BIT - 1) / BIT, mappa};
  for (int y = 0; y < N; y++)
    for (int x = 0; x < N; x++)
      if ((x - 15.5) * (x - 15.5) + (y - 15.5) * (y - 15.5) <= 100)
        mappa[y * bm.dy + x / BIT] |= (potrace_word)1 << (BIT - 1 - x % BIT);
  potrace_param_t *par = potrace_param_default();
  par->progress.callback = avanzamento;
  potrace_state_t *st = potrace_trace(par, &bm);
  esito(st && st->status == POTRACE_STATUS_OK && st->plist, "potrace: cerchio 32x32 tracciato");
  if (!st || !st->plist) return;
  int curve = 0;
  for (int i = 0; i < st->plist->curve.n; i++) curve += st->plist->curve.tag[i] == POTRACE_CURVETO;
  printf("     %d segmenti, %d curve, area %d (cerchio: %.0f), %d chiamate di avanzamento\n",
         st->plist->curve.n, curve, st->plist->area, M_PI * 100, passi);
  esito(curve > 0 && !st->plist->next, "potrace: un solo tracciato, con curve");
  esito(abs(st->plist->area - 314) < 15, "potrace: area corretta");
  potrace_state_free(st);
  potrace_param_free(par);
}

int main(void) {
  setvbuf(stdout, NULL, _IOLBF, 0);
  prova_xml();
  prova_lcms();
  prova_gsl();
  prova_potrace();
  return falliti ? 1 : 0;
}
