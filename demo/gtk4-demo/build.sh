#!/usr/bin/env bash
# Compila gtk4-demo di GTK in demo/gtk4-demo/dist/. Richiede build/libs/gtk.sh gia' eseguito.
# Ninja compila gli oggetti con le regole di GTK; il link per la pagina e' quello comune
# di demo/gtk-shell/link.sh. Meson non linka: le sue opzioni non bastano per il browser.
source "$(dirname "$0")/../gtk-shell/link.sh"
here="$SPIKE_ROOT/demo/gtk4-demo"
start=$SECONDS
mapfile -t objs < <(ninja -C "$BLD/gtk" -t inputs demos/gtk-demo/gtk4-demo.js \
  | tr -d '\r' | grep '^demos/gtk-demo/gtk4-demo\.js\.p/.*\.o$')
[ "${#objs[@]}" -gt 100 ] || { echo "ERRORE: solo ${#objs[@]} oggetti di gtk4-demo" >&2; exit 1; }
ninja -C "$BLD/gtk" -j "$JOBS" "${objs[@]}"
echo "TEMPO oggetti: $((SECONDS - start)) s"

# hsla.c della demo e' una copia di gdk/gdkhsla.c (stessi nomi, struttura e firme). In una
# libgtk condivisa quei simboli sono nascosti; in quella statica sono doppi: si usa il suo.
keep=()
for o in "${objs[@]}"; do [[ "$o" == */hsla.c.o ]] || keep+=("$o"); done

# La riga di comando di Windows ha un limite di lunghezza: gli oggetti passano da un file
rsp="$BLD/gtk4-demo-objs.rsp"
printf "$BLD/gtk/%s\n" "${keep[@]}" > "$rsp"
GTK_EXTRA_SCHEMAS="$SRC/gtk/demos/gtk-demo/org.gtk.Demo4.gschema.xml" \
  gtk_page_link "$here/dist" gtk4-demo "@$rsp"
