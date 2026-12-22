#!/usr/bin/env bash
# File virtuali di Inkscape in demo/inkscape/dist/. Si possono rifare da soli, senza ricollegare il wasm.
#   dati.data, estensioni.data (con i loro .js)   caricati prima di main: i file che installa CMake; menu e dialoghi delle estensioni
#   *.ttf, *.otf, zh_CN-*.mo                      scaricati da lingua.js solo quando servono (caratteri.sh, cjk.sh)
source "$(dirname "$0")/../../build/lib.sh"
here="$SPIKE_ROOT/demo/inkscape"
root="$BLD/inkscape-dati"
rm -rf "$root"; mkdir -p "$root" "$here/dist"
# Esclusi: tutorials (89 MB), extensions (43 MB: gli script stanno nel worker di Pyodide), examples, screens (marchio di Inkscape)
for d in attributes doc filters icons keys markers paint palettes symbols templates themes ui; do
  DESTDIR="$root" cmake -DCMAKE_INSTALL_PREFIX=/usr -P "$BLD/inkscape/share/$d/cmake_install.cmake" >/dev/null
done
# Niente logo di Inkscape: segnaposto neutri, tutti in SVG
share="$root/usr/share"
find "$share" \( -name '*org.inkscape.Inkscape*.png' -o -name 'inkscape.png' \) -delete
find "$share" \( -name 'inkscape-logo.svg' -o -name 'org.inkscape.Inkscape.svg' \) -exec cp "$here/dati/segno.svg" {} \;
find "$share" \( -name 'inkscape-logo-symbolic.svg' -o -name 'org.inkscape.Inkscape-symbolic.svg' \) -exec cp "$here/dati/segno-symbolic.svg" {} \;
mkdir -p "$share/inkscape/screens"
cp "$here/dati/about.svg" "$share/inkscape/screens/"
# Fuori da /home, che e' dell'utente e conservata nel browser: pagina.js le copia al primo avvio
mkdir -p "$share/inkscape-page"
cp "$here/dati/preferences.xml" "$share/inkscape-page/"
cp "$here/dati/prova.svg" "$root/"
pacchetto() { # NOME CARTELLA VOCI...
  local nome="$1" da="$2"; shift 2
  (cd "$da" && python "$EMSDK_DIR/upstream/emscripten/tools/file_packager.py" "$here/dist/$nome.data" \
    --preload "$@" --js-output="$here/dist/$nome.js" --no-node --quiet)
  echo "$nome: $(find "$da" -type f | wc -l) file"
}
pacchetto dati "$root" usr@/usr prova.svg@/prova.svg
est="$BLD/inkscape-dati-estensioni"
rm -rf "$est"
python -I "$here/estensioni.py" "$SRC/inkscape/share/extensions" "$est/usr/share/inkscape/extensions"
pacchetto estensioni "$est" usr@/usr

# Cinese. Traduzioni di Inkscape (GPL-2.0+) e di GTK (LGPL-2.1+), dai rispettivi sorgenti
msgfmt -o "$here/dist/zh_CN-inkscape.mo" "$SRC/inkscape/po/zh_CN.po"
msgfmt -o "$here/dist/zh_CN-gtk40.mo" "$SRC/gtk/po/zh_CN.po"
bash "$here/caratteri.sh"
bash "$here/cjk.sh"
# Un file che manca non deve passare inosservato: senza font il testo diventa riquadri, senza errori
for f in cjk.otf cjk-tutti.otf noto-serif-sc.otf noto-serif-sc-full.otf {NotoSerif-{Regular,Italic,Bold,BoldItalic},NotoSansMono-{Regular,Bold},GreatVibes-Regular,Anton-Regular}.ttf zh_CN-inkscape.mo zh_CN-gtk40.mo estensioni.data dati.data; do
  [ "$(stat -c %s "$here/dist/$f" 2>/dev/null || echo 0)" -gt 50000 ] || { echo "ERRORE: dist/$f manca o e' troppo piccolo" >&2; exit 1; }
done
ls -l "$here"/dist/*.{data,otf,ttf,mo}
