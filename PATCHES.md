# Patch e componenti di terzi

Rilevamento: **2026-12-22 05:53 +0100**, repository a `647b522`. Fonte: i file in `build/patches/`. Le righe vengono da `git apply --numstat`, quindi non contano intestazioni e contesto. URL, versioni e sha256 vengono da `build/libs/*.sh`.

Le patch dei tarball sono applicate da `fetch()` in `build/lib.sh`, quelle di Inkscape con `git am` da `build/libs/inkscape-fetch.sh`. Dettagli in `docs/patch-note/`.

Come leggere le colonne:

- **Proponibile a monte**: giudizio nostro. Non risulta che qualcuna sia già stata inviata.
- **Rimedio temporaneo**: sì se la patch aggira un limite che andrebbe tolto altrove (nella libreria, in Emscripten, in Meson) o rinuncia a una funzione.
- Le patch nostre hanno la licenza dei file che modificano.

## 1. Patch di terzi: GLib

GLib 2.88.1, LGPL-2.1-or-later. Tarball <https://download.gnome.org/sources/glib/2.88/glib-2.88.1.tar.xz>, sha256 `51ab804c56f6eab3e5045c774d1290ac5e4c923d4f9a3d8e33123bee45c1840e`.

Una sola fonte: Kleis Auke Wolthuizen, ramo `wasm-vips-2.88.1` di <https://github.com/kleisauke/glib>, scaricate da <https://github.com/GNOME/glib/compare/2.88.1...kleisauke:wasm-vips-2.88.1.patch>. Il ramo non dichiara una licenza separata: vale quella di GLib. Ogni commit si apre con `https://github.com/kleisauke/glib/commit/<commit>`. L'autore le segna "Upstream-Status: Inappropriate": non sono destinate a GLib.

### Applicate, invariate

| File in `build/patches/` | Commit | Righe | Cosa fa | Proponibile a monte | Rimedio temporaneo |
|---|---|---|---|---|---|
| `glib/01-kleisauke-no-tools.patch` | `0e5465ae` | +1 -131 | non compila gli strumenti (`gio`, `gresource`, `glib-compile-*`) | no (così dice l'autore) | no |
| `glib/04-kleisauke-atomic-define.patch` | `84981eb5` | +2 -2 | definisce `__GCC_HAVE_SYNC_COMPARE_AND_SWAP_4` | no (così dice l'autore) | sì |
| `glib/05-kleisauke-pthread-getname.patch` | `8ced885e` | +1 -1 | niente `pthread_getname_np` | no (così dice l'autore) | sì |
| `glib/06-kleisauke-network-libs.patch` | `c6a63fcd` | +1 -1 | niente librerie di rete (`libresolv`) | no (così dice l'autore) | no |
| `glib/07-kleisauke-compiler-checks.patch` | `bc4812fd` | +4 -4 | controlli del compilatore anche per `emscripten` | no (così dice l'autore) | no |
| `glib/08-kleisauke-printf-musl.patch` | `c0bb73dd` | +3 -3 | usa la printf di musl | no (così dice l'autore) | no |

### Scartate, conservate in `build/patches/glib-non-applicate/`

Non entrano nella build.

| File in `build/patches/` | Commit | Righe | Contenuto | Perché è scartata |
|---|---|---|---|---|
| `glib-non-applicate/02-kleisauke-remove-gregex.patch` | `27a067f6` | +2 -126 | rimuove GRegex e PCRE2 | GTK usa GRegex |
| `glib-non-applicate/03-kleisauke-disable-nls.patch` | `1f4fa40a` | +3 -12 | disattiva gettext in `gi18n-lib.h` | non serve: musl ha `libintl.h` |
| `glib-non-applicate/09-kleisauke-wasm-support.patch` | `fc0d0319` | +498 -150 | "Add support for WebAssembly": toglie `glib-unix.h` e `gio-unix-2.0`, trasforma `g_wakeup_*` in `g_error()` | `g_main_context_new` si chiuderebbe. Emscripten 7 ha pipe, poll e fcntl: il wakeup di upstream funziona |
| `glib-non-applicate/10-kleisauke-function-casts.patch` | `1afd0d28` | +519 -260 | corregge i cast di puntatori a funzione | superflua con `-sEMULATE_FUNCTION_POINTER_CASTS`; cambia header pubblici. **Da riprendere se si abbandona l'emulazione** |

## 2. Patch nostre alle librerie di base

### GLib 2.88.1

Tarball e licenza come sopra. Note: `docs/patch-note/glib.md`.

| File in `build/patches/` | Righe | Cosa fa | Proponibile a monte | Rimedio temporaneo |
|---|---|---|---|---|
| `glib/50-spike-no-spawn.patch` | +2 -2 | usa `gspawn-unsupported.c`: avviare un processo restituisce un errore | forse, come scelta per Emscripten | no: nel browser non ci sono processi |
| `glib/51-spike-main-context.patch` | +34 -0 | il poll predefinito è `spike_mainloop_poll` (`build/runtime/`); una sorgente aggiunta da un evento JS sveglia il poll sospeso; `g_get_worker_context()` restituisce il contesto predefinito | no: dipende dal nostro runtime | sì, finché non ci sono thread |
| `glib/52-spike-sync-thread-pool.patch` | +33 -1 | `g_thread_pool_push()` e `GTask` in thread eseguono il lavoro subito, nel chiamante | no | sì: un lavoro lungo ferma la pagina |
| `glib/53-spike-no-pthread-unix-files.patch` | +3 -2 | Meson non aggiunge `-pthread`; `g_unix_fd_query_path()` su Emscripten | forse la seconda parte | sì, per `-pthread` |

### libffi

3.8.3, MIT. Tarball <https://github.com/libffi/libffi/releases/download/v3.8.3/libffi-3.8.3.tar.gz>, sha256 `ec4eced49619165c5a18a66b00a0a501250e74eb1b0e7b6547c8beabf95a98e2`. Note: `docs/patch-note/glib.md`.

| File in `build/patches/` | Righe | Cosa fa | Proponibile a monte | Rimedio temporaneo |
|---|---|---|---|---|
| `libffi/50-spike-ffi-call-fpcast.patch` | +246 -0 | `ffi_call` in C quando i cast sono emulati: evita l'errore BigInt e toglie il frame JavaScript che impediva a JSPI di sospendere. Al massimo 16 parametri | forse: utile a chi usa la stessa opzione di Emscripten | sì, legato all'emulazione dei cast |

### pixman

0.46.4, MIT. Tarball <https://www.cairographics.org/releases/pixman-0.46.4.tar.xz>, sha256 `a098c33924754ad43f981b740f6d576c70f9ed1006e12221b1845431ebce1239`. Note: `docs/patch-note/grafiche.md`.

| File in `build/patches/` | Righe | Cosa fa | Proponibile a monte | Rimedio temporaneo |
|---|---|---|---|---|
| `pixman/0001-emscripten-senza-thread.patch` | +1 -1 | Meson traduce `dependency('threads')` in `-pthread`: su Emscripten la dipendenza è esclusa | solo come opzione di build | sì |

### HarfBuzz

14.6.0, MIT ("Old MIT"). Tarball <https://github.com/harfbuzz/harfbuzz/releases/download/14.6.0/harfbuzz-14.6.0.tar.xz>, sha256 `d07a007327277708a2a73ae437887cdbaf282937f6d03ca5467723e9099af586`. Note: `docs/patch-note/grafiche.md`.

| File in `build/patches/` | Righe | Cosa fa | Proponibile a monte | Rimedio temporaneo |
|---|---|---|---|---|
| `harfbuzz/0001-emscripten-senza-thread.patch` | +1 -1 | come pixman; lo script aggiunge `-DHB_NO_MT` | solo come opzione di build | sì |

### fontconfig

2.16.0, stile MIT. Tarball <https://www.freedesktop.org/software/fontconfig/release/fontconfig-2.16.0.tar.xz>, sha256 `6a33dc555cc9ba8b10caf7695878ef134eeb36d0af366041f639b1da9b6ed220`. Note: `docs/patch-note/grafiche.md`.

| File in `build/patches/` | Righe | Cosa fa | Proponibile a monte | Rimedio temporaneo |
|---|---|---|---|---|
| `fontconfig/0001-emscripten-senza-thread.patch` | +1 -1 | come pixman, e niente `HAVE_PTHREAD`; lo script aggiunge `-DFC_NO_MT` | solo come opzione di build | sì |

### Pango

1.56.4, LGPL-2.0-or-later (vedi `docs/incongruenze.md`). Tarball <https://download.gnome.org/sources/pango/1.56/pango-1.56.4.tar.xz>, sha256 `17065e2fcc5f5a5bdbffc884c956bfc7c451a96e8c4fb2f8ad837c6413cb5a01`. Note: `docs/patch-note/cairo-pango.md`.

| File in `build/patches/` | Righe | Cosa fa | Proponibile a monte | Rimedio temporaneo |
|---|---|---|---|---|
| `pango/0001-emscripten-senza-strumenti.patch` | +4 -2 | non compila `utils/` e `tools/` | solo come opzione di build | no |
| `pango/0002-emscripten-fontconfig-sincrono.patch` | +45 -3 | niente thread per la mappa dei font: `FcInit`, match e sort nel chiamante | no | sì: la prima ricerca di un font ferma la pagina |

### Graphene

1.10.8, MIT. Tarball <https://download.gnome.org/sources/graphene/1.10/graphene-1.10.8.tar.xz>, sha256 `a37bb0e78a419dcbeaa9c7027bcff52f5ec2367c25ec859da31dfde2928f279a`. Note: `docs/patch-note/pixbuf-graphene.md`.

| File in `build/patches/` | Righe | Cosa fa | Proponibile a monte | Rimedio temporaneo |
|---|---|---|---|---|
| `graphene/0001-emscripten.patch` | +6 -2 | niente `-pthread`; divisione IEEE 754 dichiarata per emcc; `-fno-finite-math-only` dopo `-ffast-math` | sì, divisione e fast-math | in parte (`-pthread`) |

### GdkPixbuf

2.44.8, LGPL-2.1-or-later. Tarball <https://download.gnome.org/sources/gdk-pixbuf/2.44/gdk-pixbuf-2.44.8.tar.xz>, sha256 `919f529512961a12e81cd4b4b466a48c3933469e7f9a310c6513cd4fb252ba3c`. Note: `docs/patch-note/pixbuf-graphene.md`.

| File in `build/patches/` | Righe | Cosa fa | Proponibile a monte | Rimedio temporaneo |
|---|---|---|---|---|
| `gdk-pixbuf/0001-emscripten-loader-integrati.patch` | +7 -0 | `USE_GMODULE` spento: loader dentro la libreria, niente dlopen; niente strumenti | forse | no |
| `gdk-pixbuf/0002-pixops-16-parametri.patch` | +12 -10 | `PixopsLineFunc` da 17 a 16 parametri: i due colori in un intero a 64 bit | no | sì, legato all'emulazione dei cast |

`gdk-pixbuf/strumenti-host.ini` sta nella stessa cartella ma **non è una patch**: è un secondo cross-file che indica a Meson `glib-genmarshal` e `glib-mkenums` dell'host. Non è contato nei totali.

### Little CMS

2.20, MIT. Tarball <https://github.com/mm2/Little-CMS/releases/download/lcms2.20/lcms2-2.20.tar.gz>, sha256 `18ff5504fa9cc8a2b1f3591180d90ead16c8a2ea78e530523b46eab70e1ca6b9`. Note: `docs/patch-note/deps-inkscape-c.md`.

| File in `build/patches/` | Righe | Cosa fa | Proponibile a monte | Rimedio temporaneo |
|---|---|---|---|---|
| `lcms2/0001-emscripten-senza-thread.patch` | +5 -1 | niente `dependency('threads')`, `HasTHREADS=0` | solo come opzione di build | sì |

### Boehm GC (bdwgc)

8.2.12, stile MIT. Tarball <https://github.com/bdwgc/bdwgc/releases/download/v8.2.12/gc-8.2.12.tar.gz>, sha256 `42e5194ad06ab6ffb806c83eb99c03462b495d979cda782f3c72c08af833cd4e`. Note: `docs/patch-note/deps-inkscape-c.md`.

| File in `build/patches/` | Righe | Cosa fa | Proponibile a monte | Rimedio temporaneo |
|---|---|---|---|---|
| `bdwgc/0001-emscripten-radici-statiche.patch` | +6 -2 | registra come radici i dati statici: senza, un oggetto raggiungibile solo da una variabile globale viene liberato mentre è in uso | **sì**, [issue 508](https://github.com/bdwgc/bdwgc/issues/508) | no |

### Boost

1.90.0, solo header, BSL-1.0. Tarball <https://archives.boost.io/release/1.90.0/source/boost_1_90_0.tar.bz2>, sha256 `49551aff3b22cbc5c5a9ed3dbc92f0e23ea50a0f7325b0d198b705e8ee3fc305`. Note: `docs/patch-note/inkscape-base.md`.

| File in `build/patches/` | Righe | Cosa fa | Proponibile a monte | Rimedio temporaneo |
|---|---|---|---|---|
| `boost/0001-interval-wasm-rounding.patch` | +117 -0 | aritmetica degli intervalli senza arrotondamento orientato, che in wasm non esiste: estremi ricavati dall'errore esatto (TwoSum e `fma`) | sì | no |

## 3. GTK

4.22.5, LGPL-2.0-or-later secondo i sorgenti e il sito, 2.1-or-later secondo le nostre note (vedi `docs/incongruenze.md`). Tarball <https://download.gnome.org/sources/gtk/4.22/gtk-4.22.5.tar.xz>, sha256 `7fd725deb2cb3f8dc218ad862c5056ff8548f49d3b0e4081796e444c22d19686`. Note: `docs/patch-note/gtk.md`, `gtk4-demo.md`, `scorrimento.md`, `inkscape-uso.md`.

I numeri da 0006 a 0009 non esistono. **`gdk/broadway/broadway.js` non è più quello di upstream**: lo cambiano le patch segnate con "JS".

| File in `build/patches/` | Righe | Cosa fa | Proponibile a monte | Rimedio temporaneo |
|---|---|---|---|---|
| `gtk/0001-build-static-libgtk-on-Emscripten-without-tools.patch` | +27 -3 | `libgtk-4` statica; niente `gtk4-broadwayd`, `tools/`, documentazione di riferimento | no, così com'è | no |
| `gtk/0002-broadway-client-server-and-browser-in-one-web-page.patch` | +358 -3 | il ponte: applicazione, server Broadway e pagina nello stesso processo (`broadway-page.h`) | da discutere: è una funzione nuova | no |
| `gtk/0003-main-don-t-require-HarfBuzz-built-with-GLib.patch` | +2 -2 | `gtkmain.c` senza `hb-glib.h` | sì | no |
| `gtk/0004-gtk-demo-register-GtkBuilder-callbacks-explicitly.patch` | +36 -4 | gtk4-demo registra i callback di GtkBuilder in modo esplicito, perché manca dlsym | sì | no |
| `gtk/0005-gtk-demo-maximize-the-main-window-in-a-web-page.patch` | +5 -0 | finestra di gtk4-demo massimizzata su Emscripten | no | no |
| `gtk/0010-broadway-don-t-spin-on-frames-that-paint-nothing-in-.patch` | +18 -0 | non spedisce un ROUNDTRIP per i frame che non disegnano nulla (erano oltre 100.000 al secondo) | sì, in parte | no |
| `gtk/0011-broadway-cheaper-PNG-encoding-for-textures-sent-to-t.patch` | +29 -5 | codifica PNG più rapida. Dopo la 0012 vale solo per il demone separato: **nella pagina non ha più effetto** | sì | no |
| `gtk/0012-broadway-send-pixels-instead-of-PNG-files-inside-a-w.patch` | +112 -2 | **JS: +56 -0.** comando `BROADWAY_OP_UPLOAD_PIXELS`: pixel grezzi su `<canvas>` al posto dei PNG | no: solo nella pagina | no |
| `gtk/0013-broadway-don-t-reuse-the-same-node-twice-in-a-frame.patch` | +62 -3 | non riusa due volte lo stesso nodo DOM in un frame (`NotFoundError: insertBefore`) | **sì, difetto di GTK** | no |
| `gtk/0014-broadway-place-and-raise-windows-inside-a-web-page.patch` | +138 -0 | **JS: +2 -0.** finestre centrate sulla madre, dentro la pagina, sopra le altre e con il fuoco | in parte | no |
| `gtk/0015-broadway-connect-the-clipboard-and-the-window-titles.patch` | +397 -0 | appunti e titoli delle finestre verso la pagina | no: solo nella pagina | no |
| `gtk/0016-broadway-finish-drag-and-drop-and-report-buttons-as-.patch` | +420 -18 | **JS: +12 -3.** trascinamento interno, che prima chiudeva il programma, e stato dei pulsanti del mouse prima dell'evento | **sì, difetti di Broadway** | no |

## 4. Strato C++

Note: `docs/patch-note/gtkmm.md`. libsigc++ e cairomm non hanno patch.

### glibmm e giomm

2.88.1, LGPL-2.1-or-later. Tarball <https://download.gnome.org/sources/glibmm/2.88/glibmm-2.88.1.tar.xz>, sha256 `c139f962b1575c8827cd39d1ac21b7a367be3bda1409c0c7e21a29090f371506`. Note: `docs/patch-note/gtkmm.md`.

| File in `build/patches/` | Righe | Cosa fa | Proponibile a monte | Rimedio temporaneo |
|---|---|---|---|---|
| `glibmm/0001-emscripten-senza-strumenti.patch` | +6 -2 | non compila `generate_defs_*`, esempi e test: non si collegano (`res_query`) | solo come opzione di build | no |

### pangomm

2.56.2, LGPL-2.1-or-later. Tarball <https://download.gnome.org/sources/pangomm/2.56/pangomm-2.56.2.tar.xz>, sha256 `f1e984c85a85b6a0e61616366521f51dd8282a072bb45d15b5084762b62f4c0e`. Note: `docs/patch-note/gtkmm.md`.

| File in `build/patches/` | Righe | Cosa fa | Proponibile a monte | Rimedio temporaneo |
|---|---|---|---|---|
| `pangomm/0001-emscripten-senza-strumenti.patch` | +2 -0 | non compila `generate_defs_*` | solo come opzione di build | no |

### gtkmm

4.22.0, LGPL-2.1-or-later. Tarball <https://download.gnome.org/sources/gtkmm/4.22/gtkmm-4.22.0.tar.xz>, sha256 `2e8a21b4b0725f620e33aaee0cd343ed121b533275b632896619b1c89e96de67`. Note: `docs/patch-note/gtkmm.md`.

| File in `build/patches/` | Righe | Cosa fa | Proponibile a monte | Rimedio temporaneo |
|---|---|---|---|---|
| `gtkmm/0001-emscripten-senza-strumenti.patch` | +2 -0 | non compila `generate_defs_*` | solo come opzione di build | no |

## 5. Inkscape

> **Rilevamento 2026-12-22 05:53 +0100.** Un altro lavoratore sta unendo i rami e può rinumerare le patch: qui c'è ciò che era su disco in quel momento, 18 file. Se la cartella è cambiata, vale la cartella.
>
> Nello stesso momento il ramo `wasm` del clone aveva 20 commit nostri. I due non ancora esportati in `build/patches/inkscape/` sono `a5970ec` (raccolta del GC in punti sicuri del ciclo principale, +120 -1) e `f719478` (traduzioni e font dalla pagina, +32). Non sono contati nei totali.

1.5 alpha, clone di <https://gitlab.com/inkscape/inkscape.git>, tag `INKSCAPE_1_5_ALPHA`, commit `5ebced10d5dc94c813b3d715c6d8e157735267eb`: non esiste un tarball di release. Codice GPL-2.0-or-later, binario complessivo GPL-3.0-or-later. Tutte le patch sono nostre. Note: `docs/patch-note/inkscape-base.md`, `inkscape-avvio.md`, `inkscape-uso.md`, `inkscape-estensioni.md`, `inkscape-assistente.md`.

### Compilazione e differenze di piattaforma

| File in `build/patches/` | Righe | Cosa fa | Proponibile a monte | Rimedio temporaneo |
|---|---|---|---|---|
| `inkscape/0001-Make-ICU-optional.patch` | +11 -2 | opzione `WITH_ICU`: senza ICU mancano i nomi dei caratteri nel visualizzatore di glifi | forse | sì |
| `inkscape/0002-Use-the-no-op-Boost.Stacktrace-backend-on-Emscripten.patch` | +4 -0 | Boost.Stacktrace con il backend vuoto | no | no |
| `inkscape/0003-Don-t-link-CapyPDF-when-WITH_CAPYPDF-is-off.patch` | +1 -1 | non collega CapyPDF se `WITH_CAPYPDF` è spento | **sì, errore di upstream** | no |
| `inkscape/0004-Pass-std-array-data-to-OpenGL-without-relying-on-ite.patch` | +7 -7 | `.data()` al posto degli iteratori di `std::array` verso OpenGL | **sì** | no |
| `inkscape/0007-Return-a-fixed-program-path-on-Emscripten.patch` | +3 -0 | percorso fisso del programma: manca `/proc/self/exe` | no | no |
| `inkscape/0008-Fix-build-with-libc.patch` | +11 -8 | compila con libc++ | **sì** | no |
| `inkscape/0009-Draw-the-export-preview-placeholder-without-a-gdk-pi.patch` | +7 -1 | segnaposto dell'anteprima di Export disegnato senza lettore SVG di gdk-pixbuf | forse | sì: manca librsvg |

### Thread

| File in `build/patches/` | Righe | Cosa fa | Proponibile a monte | Rimedio temporaneo |
|---|---|---|---|---|
| `inkscape/0005-Render-canvas-tiles-in-the-main-thread-on-Emscripten.patch` | +38 -0 | riquadri del canvas disegnati nel thread principale (sostituto di Asio) | no | sì, finché non ci sono thread |
| `inkscape/0006-Run-background-work-in-the-main-loop-on-Emscripten.patch` | +53 -0 | filtri, lavori asincroni e `BackgroundTask` nel ciclo principale | no | sì: un ricalco grande ferma la pagina |

### File, appunti e collegamenti dell'utente

| File in `build/patches/` | Righe | Cosa fa | Proponibile a monte | Rimedio temporaneo |
|---|---|---|---|---|
| `inkscape/0010-Open-web-links-in-a-new-tab-on-Emscripten.patch` | +37 -3 | i collegamenti web si aprono in una scheda nuova; solo http, https e mailto | no | no |
| `inkscape/0011-Open-and-save-the-user-s-files-through-the-web-page-.patch` | +348 -1 | apertura, salvataggio ed esportazione attraverso la pagina; preferenze scritte ogni 10 secondi | no | no |
| `inkscape/0012-Don-t-crash-when-pasting-from-an-empty-clipboard.patch` | +5 -9 | incollare con gli appunti vuoti non chiude più il programma | **sì, errore di upstream** | no |

### Marchio

| File in `build/patches/` | Righe | Cosa fa | Proponibile a monte | Rimedio temporaneo |
|---|---|---|---|---|
| `inkscape/0013-Use-another-product-name-in-the-version-for-the-brow.patch` | +110 -15 | altro nome del prodotto, finestra Informazioni e testi dei menu | no | no |

### Estensioni Python

| File in `build/patches/` | Righe | Cosa fa | Proponibile a monte | Rimedio temporaneo |
|---|---|---|---|---|
| `inkscape/0020-Run-Python-extensions-in-the-web-page-on-Emscripten.patch` | +236 -3 | `PageProcess`: lo script va a Pyodide nella pagina, il risultato torna con un export | no | no |
| `inkscape/0021-Let-the-page-run-actions-and-read-the-document-on-Em.patch` | +197 -0 | azioni, documento e menu letti dalla pagina; azioni su un altro file per le estensioni che lanciano `inkscape` | no | no: in parte doppione della 0032 |

### Disegno e ponte dell'assistente

| File in `build/patches/` | Righe | Cosa fa | Proponibile a monte | Rimedio temporaneo |
|---|---|---|---|---|
| `inkscape/0030-Redraw-the-new-area-of-a-changed-text.patch` | +3 -2 | ridisegna l'area nuova di un testo cambiato. Serve anche senza assistente | **sì, difetto di upstream** | no |
| `inkscape/0031-Allow-recording-several-changes-as-one-undo-step.patch` | +66 -5 | `DocumentUndo::ScopedMerge`: più modifiche in un passo di annullamento | forse | no |
| `inkscape/0032-Let-the-page-read-and-change-the-active-document-on-.patch` | +750 -0 | `inkscapeAssistant.request()`: lettura e modifica del documento dalla pagina | no | no |

## 6. Librerie senza patch

| Libreria | Versione | Licenza | Tarball | sha256 |
|---|---|---|---|---|
| zlib | 1.4 | Zlib | <https://github.com/madler/zlib/releases/download/v1.4/zlib-1.4.tar.xz> | `4f11c512053d7bab8d9e9b89bde3575add3e4c50a383b42ef6cb837035fc5a7c` |
| libpng | 1.6.59 | libpng-2.0 | <https://download.sourceforge.net/libpng/libpng-1.6.59.tar.xz> | `d80dd2a38a37f803cb9b6ac7b14bd6e74ddc3b654780a8380bdf93523fdb4389` |
| libjpeg-turbo | 3.2.2 | IJG e BSD-3-Clause | <https://github.com/libjpeg-turbo/libjpeg-turbo/releases/download/3.2.2/libjpeg-turbo-3.2.2.tar.gz> | `6d47c2b56790451c118a7a5d6a905c7a0f0ca51ba7adeaf5321f576d95ed385a` |
| libtiff | 4.7.2 | libtiff | <https://download.osgeo.org/libtiff/tiff-4.7.2.tar.xz> | `4996f0c4f93094719b1ca5c6279b20e588773ba8a247533e486416fb662ddb88` |
| FreeType | 2.14.3 | FTL o GPL-2.0-or-later | <https://download.savannah.gnu.org/releases/freetype/freetype-2.14.3.tar.xz> | `36bc4f1cc413335368ee656c42afca65c5a3987e8768cc28cf11ba775e785a5f` |
| expat | 2.11.0 | MIT | <https://github.com/libexpat/libexpat/releases/download/R_2_11_0/expat-2.11.0.tar.xz> | `61e7614b602201c28a189dafee78f5bceaee192bbde46a930752ff09cf5542fa` |
| libepoxy | 1.5.10 | MIT | <https://download.gnome.org/sources/libepoxy/1.5/libepoxy-1.5.10.tar.xz> | `072cda4b59dd098bba8c2363a6247299db1fa89411dc221c8b81b8ee8192e623` |
| PCRE2 | 10.50 | BSD-3-Clause | <https://github.com/PCRE2Project/pcre2/releases/download/pcre2-10.50/pcre2-10.50.tar.bz2> | `7fab184d17d8f24f52deb4eb3782af7484541913cbc75295c5d292b1cf9e1a1d` |
| FriBidi | 1.0.16 | LGPL-2.1-or-later | <https://github.com/fribidi/fribidi/releases/download/v1.0.16/fribidi-1.0.16.tar.xz> | `1b1cde5b235d40479e91be2f0e88a309e3214c8ab470ec8a2744d82a5a9ea05c` |
| Cairo | 1.18.6 | LGPL-2.1 o MPL-1.1 | <https://www.cairographics.org/releases/cairo-1.18.6.tar.xz> | `1c767308174337a74694da0f3ec069c271452163a1ef4540964c50c301f157d4` |
| libsigc++ | 3.6.0 | intestazioni LGPL-2.1-or-later, `COPYING` LGPL-3.0 | <https://download.gnome.org/sources/libsigc++/3.6/libsigc++-3.6.0.tar.xz> | `c3d23b37dfd6e39f2e09f091b77b1541fbfa17c4f0b6bf5c89baef7229080e17` |
| cairomm | 1.18.1 | LGPL-2.1-or-later | <https://cairographics.org/releases/cairomm-1.18.1.tar.xz> | `e0e996a979ee52c840dca3ee74f5d005e3259b94ddce58f255d3b6f47c8cb41d` |
| libxml2 | 2.15.4 | MIT | <https://download.gnome.org/sources/libxml2/2.15/libxml2-2.15.4.tar.xz> | `98087fd181d9070724f3fbc65c7377db03038eb92bd882374daff44940138821` |
| libxslt | 1.1.45 | MIT | <https://download.gnome.org/sources/libxslt/1.1/libxslt-1.1.45.tar.xz> | `9acfe68419c4d06a45c550321b3212762d92f41465062ca4ea19e632ee5d216e` |
| GSL | 2.9 | **GPL-3.0-or-later** | <https://ftp.gnu.org/gnu/gsl/gsl-2.9.tar.gz> | `9af74cd9f2dde82f36eb9bab12b6c56e408f2f635f56e0b117cb29ba6dd1b31e` |
| double-conversion | 3.4.0 | BSD-3-Clause | <https://github.com/google/double-conversion/archive/v3.4.0/double-conversion-3.4.0.tar.gz> | `42fd4d980ea86426e457b24bdfa835a6f5ad9517ddb01cdb42b99ab9c8dd5dc9` |
| potrace | 1.16 | GPL-2.0-or-later | <https://potrace.sourceforge.net/download/1.16/potrace-1.16.tar.gz> | `be8248a17dedd6ccbaab2fcc45835bb0502d062e40fbded3bc56028ce5eb7acc` |

lib2geom non ha un tarball: è il sottomodulo di Inkscape al commit `c7d8378ccc109bdb2ed30f0c8407725e93ffdd9b` (<https://gitlab.com/inkscape/lib2geom>, LGPL-2.1 o MPL-1.1). Dentro Inkscape ci sono altre librerie incluse nei suoi sorgenti (`src/3rdparty/`): libcroco, libdepixelize, libuemf, adaptagrams, autotrace. Seguono le licenze riportate nelle rispettive cartelle.

Runtime: Emscripten 7.0.5 (MIT o NCSA), con musl (MIT) e le librerie di LLVM (Apache-2.0 con eccezione LLVM).

## 7. Componenti di terzi distribuiti ma non modificati

### Font

| Nome | Versione | Licenza | Origine | Dove sta |
|---|---|---|---|---|
| DejaVu Sans, Sans Bold, Sans Mono | 2.37 | Bitstream Vera, Arev | <https://github.com/dejavu-fonts/dejavu-fonts/releases/download/version_2_37/dejavu-fonts-ttf-2.37.tar.bz2>, sha256 `fa9ca4d13871dd122f61258a80d01751d603b4d3ee14095d65453b4e846e17d7` | `demo/fonts/`, con `PROVENIENZA.txt` e il testo della licenza |
| Noto Sans SC Regular | Sans2.004 | SIL OFL 1.1 | <https://github.com/notofonts/noto-cjk/raw/Sans2.004/Sans/SubsetOTF/SC/NotoSansSC-Regular.otf>, sha256 `faa6c9df652116dde789d351359f3d7e5d2285a2b2a1f04a2d7244df706d5ea9` | non in git. Lo scaricano `demo/inkscape-assistente/build.sh` (senza controllo dello sha256) e `demo/inkscape/cjk.sh` (con il controllo; file non ancora in git al rilevamento), che ne ricava anche un sottoinsieme `cjk.otf`: quello è un file **modificato** |

### Estensioni di Inkscape e Python

Scaricati da `demo/estensioni-prova/prepara.sh` in `spike-tools/w/pyodide`, fuori da git, con controllo dello sha256. Il runtime si compone con `prepara.py`.

| Nome | Versione | Licenza | Origine |
|---|---|---|---|
| Estensioni di Inkscape e inkex | commit `59fbb7bb7e2abd824339bda3e203a0bfcb06e5c8` | GPL-2.0-or-later | <https://gitlab.com/inkscape/extensions> |
| Pyodide | 314.0.8 | MPL-2.0 | <https://github.com/pyodide/pyodide/releases/tag/314.0.8>, sha256 `ce4ac9b450c22b1cee278ddda7c12ee5b83acb1f967d0675fff189be6739e574` |
| CPython | 3.14.2, dentro Pyodide | PSF-2.0 | <https://www.python.org/downloads/release/python-3142/> |
| lxml | 6.1.3 | BSD-3-Clause | tarball di Pyodide |
| NumPy | 2.4.6 | BSD-3-Clause e altre permissive | tarball di Pyodide |
| Pillow | 12.2.0 | MIT-CMU | tarball di Pyodide |
| cssselect | 1.4.0 | BSD-3-Clause | tarball di Pyodide |
| webencodings | 0.5.1 | BSD | tarball di Pyodide |
| pyparsing | 3.3.2 | MIT | tarball di Pyodide |
| six | 1.17.0 | MIT | tarball di Pyodide |
| packaging | 26.1 | Apache-2.0 o BSD-2-Clause | tarball di Pyodide |
| tinycss2 | 1.5.1 | BSD-3-Clause | <https://pypi.org/project/tinycss2/1.5.1/>, sha256 `3415ba0f5839c062696996998176c4a3751d18b7edaaeeb658c9ce21ec150661` |
| pySerial | 3.5 | BSD-3-Clause | <https://pypi.org/project/pyserial/3.5/>, sha256 `c4451db6ba391ca6ca299fb3ec7bae67a5c55dde170964c7a14ceefec02f2cf0` |
| scour | 0.38.2 | Apache-2.0 | <https://pypi.org/project/scour/0.38.2/>, sha256 `6881ec26660c130c5ecd996ac6f6b03939dd574198f50773f2508b81a68e0daf` |

I pacchetti del tarball di Pyodide si verificano con gli sha256 del suo lock file.

### Servizio dell'assistente

`@anthropic-ai/sdk` 1.24.0, Apache-2.0, <https://github.com/anthropics/anthropic-sdk-typescript>. Si installa con npm in `assistente/servizio/`. Gira nel servizio, non nel wasm né nella pagina. Dipendenze transitive: `@babel/runtime` 7.29.20 (MIT), `@opentelemetry/api` 1.10.0 (Apache-2.0), `@stablelib/base64` 1.0.1 (MIT), `fast-sha256` 1.3.0 (Unlicense), `json-schema-to-ts` 3.1.1 (MIT), `standardwebhooks` 1.3.0 (MIT), `ts-algebra` 2.0.0 (MIT).

### Solo per i test, non distribuiti

| Nome | Versione | Licenza | Origine |
|---|---|---|---|
| axe-core, `@axe-core/playwright` | 4.14.1 | MPL-2.0 | <https://github.com/dequelabs/axe-core> |
| jsqr | 1.4.0 | Apache-2.0 | <https://github.com/cozmo/jsQR> |
| `@playwright/test` | 1.66.1 | Apache-2.0 | <https://github.com/microsoft/playwright> |

### Fonti lette e non copiate

- `Fracital/vibeOS`: BSD-3 dichiarata, con un `COPYING` GPL-2 di portata non chiara.
- `JakeTrock/inkscape-wasm`: nessuna licenza.
- `udevbe/gtk-emscripten` (LGPL, <https://github.com/udevbe/gtk-emscripten>): ripresa solo l'idea della `libgtk` non condivisa.

## 8. Totali

| Gruppo | Patch | Righe aggiunte | Righe tolte | Totale |
|---|---|---|---|---|
| Di terzi, applicate | 6 | 12 | 142 | 154 |
| Nostre | 49 | 4024 | 127 | 4151 |
| Di terzi, scartate (non nella build) | 4 | 1022 | 548 | 1570 |
| **Applicate in tutto** | 55 | 4036 | 269 | 4305 |

Per libreria (patch; righe aggiunte e tolte): glib 10 (+84 -147); glib-non-applicate 4 (+1022 -548); libffi 1 (+246 -0); pixman 1 (+1 -1); harfbuzz 1 (+1 -1); fontconfig 1 (+1 -1); pango 2 (+49 -5); graphene 1 (+6 -2); gdk-pixbuf 2 (+19 -10); lcms2 1 (+5 -1); bdwgc 1 (+6 -2); boost 1 (+117 -0); gtk 12 (+1604 -40); glibmm 1 (+6 -2); pangomm 1 (+2 -0); gtkmm 1 (+2 -0); inkscape 18 (+1887 -57).

Codice nostro fuori dalle patch, non contato: `build/runtime/spike-mainloop.{c,h}` (poll di GLib sospendibile con JSPI), `demo/gtk-shell/` (lato pagina del ponte, link, funzioni mancanti nella libc), le pagine in `demo/`, `assistente/`, `site/`.

## 9. Obblighi di licenza del binario finale

Non è un parere legale.

- **Il wasm di Inkscape va distribuito come GPL-3.0-or-later.** Lo dice il `COPYING` di Inkscape per i binari completi, e GSL è GPL-3.0-or-later. Anche le estensioni con scour vanno insieme sotto GPL-3.0-or-later: Apache-2.0 non è compatibile con la GPLv2. Su questo `docs/nome-e-marchio.md`, `docs/patch-note/estensioni.md` e le pagine di `site/` concordano.
- **Servire il wasm a un browser è distribuzione.** Accanto all'editor serve un collegamento ai sorgenti corrispondenti della versione pubblicata: Inkscape e librerie, tutte le patch di questo documento, script di build e di collegamento.
- **LGPL** (GTK, GLib, Pango, GdkPixbuf, FriBidi, Cairo, strato C++): il collegamento statico nello stesso wasm è coperto se si pubblicano i sorgenti e gli script per ricollegare, cosa che la GPL già impone.
- **Licenze permissive e font**: vanno riportati avvisi e testi. OFL e Bitstream Vera chiedono di accompagnare il font con la licenza.
- **Marchio**: la licenza non dà il diritto di usare il nome Inkscape; da qui la patch 0013. Vedi `docs/nome-e-marchio.md`.
- Il servizio dell'assistente è un programma separato, raggiunto via HTTP. Il modulo che gira nella pagina è legato al programma GPL: la sua licenza **non è decisa**.

Punti aperti, elencati in `docs/incongruenze.md` e non risolti qui: testo di licenza di Noto Sans SC assente da `site/licenze/`; indirizzo dei sorgenti ancora segnaposto; versione della LGPL di libsigc++, GTK e Pango indicata in modo diverso nei documenti; librerie interne di Inkscape assenti da `site/componenti.json`.
