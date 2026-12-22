# Vectomira — source code

Vectomira is a vector editor that runs in a browser tab. It is based on
[Inkscape](https://inkscape.org/) 1.5 alpha and GTK 4.22, compiled to WebAssembly.
The interface is the real GTK interface: GTK's Broadway backend runs inside the page,
with no streaming and no application server.

Vectomira is an independent project. It is not affiliated with or endorsed by the
Inkscape Project or Software Freedom Conservancy. Inkscape is a trademark of its owner.

This repository is the corresponding source for the program served by the Vectomira
website: the build scripts, every patch we apply to upstream projects, the page code
that hosts the program, and the website.

## What is here

| Folder | Content |
|---|---|
| `build/` | Build scripts. `build/libs/*.sh` fetches each upstream source by URL and checksum and builds it; `build/patches/` holds every patch, by library |
| `demo/` | The pages that host the programs: the shell around Broadway, the Inkscape page, the bridge that runs Inkscape's Python extensions in Pyodide |
| `site/` | The website (English and Simplified Chinese) and the scripts that assemble it |
| `tests/` | Playwright tests and measuring tools |
| `PATCHES.md` | Origin, licence and purpose of every patch (in Italian) |

Upstream sources are not copied here: the scripts download the exact versions.
Inkscape is fetched at tag `INKSCAPE_1_5_ALPHA` and the 21 patches in
`build/patches/inkscape/` are applied on top.

## Building

Requirements: Emscripten 7.0.5, Node 22 or later, Meson, Ninja, CMake, pkg-config and a
POSIX shell. It has been built on Windows with MSYS2 (UCRT64); other systems are untested.

```
bash build/tutto.sh        # libraries, GTK and the demo programs (about 45 minutes)
bash build/prodotto.sh     # Inkscape and its page (RILASCIO=1 for the release build)
node demo/serve.mjs        # then open http://127.0.0.1:8080/demo/inkscape/
```

The website: `node site/assembla.mjs --app demo/inkscape/dist`, then
`node site/server-prova.mjs`.

It needs a browser with WebAssembly JSPI: a recent Chrome or Edge on a computer.

## Licence

The program as a whole is distributed under the GNU General Public License, version 3
or later (see `LICENSE`), because it combines Inkscape (GPL) with libraries under the
LGPL and other compatible licences. Our own patches and scripts are offered under the
same licence as the project they modify. The licences of all bundled components are in
`site/licenze/` and on the website's "Source and licences" page.

The optional AI assistant is a separate online service and is not part of this
repository; the editor works without it.
