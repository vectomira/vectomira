#!/usr/bin/env bash
# Caratteri latini dell'editor in demo/inkscape/dist/ (USCITA=cartella: altrove), non modificati. Le famiglie e i nomi che
# sostituiscono sono in caratteri.js; il cinese lo fa cjk.sh. Tutti SIL Open Font License 1.1.
source "$(dirname "$0")/../../build/lib.sh"
dist="${USCITA:-$SPIKE_ROOT/demo/inkscape/dist}"
mkdir -p "$dist"
noto=https://github.com/notofonts/latin-greek-cyrillic/releases/download
google=https://github.com/google/fonts/raw/ba5b6e57f9ba58c967fbe54dafb5eaa12fcc77c9/ofl
scarica() { # URL SHA256 -> percorso in $file
  file="$DL/$(basename "$1")"
  [ -s "$file" ] || { curl -fsSL --retry 3 -o "$file.part" "$1"; mv "$file.part" "$file"; }
  echo "$2 *$file" | sha256sum -c --quiet - || { echo "ERRORE: $file non e' quello atteso" >&2; exit 1; }
}
# "unhinted": Inkscape non usa le istruzioni di hinting, e i file pesano un terzo in meno
scarica $noto/NotoSerif-v2.015/NotoSerif-v2.015.zip 0e9a43c8a4b94ac76f55069ed1d7385bbcaf6b99527a94deb5619e032b7e76c1
for s in Regular Italic Bold BoldItalic; do unzip -joq "$file" "NotoSerif/unhinted/ttf/NotoSerif-$s.ttf" -d "$dist"; done
scarica $noto/NotoSansMono-v2.015/NotoSansMono-v2.015.zip 0ae8a469e7a4bcd2be9c340c3327c8caeb8455bc28d708a70ec3a7a824b8d455
for s in Regular Bold; do unzip -joq "$file" "NotoSansMono/unhinted/ttf/NotoSansMono-$s.ttf" -d "$dist"; done
scarica $google/greatvibes/GreatVibes-Regular.ttf 8d509802186f1b51572531ecf313e8098f9a5bfdfaca93f0c9b34467f9982d15
cp "$file" "$dist/"
scarica $google/anton/Anton-Regular.ttf a4ba3a92350ebb031da0cb47630ac49eb265082ca1bc0450442f4a83ab947cab
cp "$file" "$dist/"
chmod 644 "$dist"/*.ttf
ls -l "$dist"/*.ttf
