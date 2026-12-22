#!/usr/bin/env bash
# Font per il cinese in demo/inkscape/dist/ (USCITA=cartella: altrove), da Noto Sans SC e Noto Serif SC, solo Regular:
#   cjk.otf, noto-serif-sc.otf
#                   sottoinsieme: GB2312 (cinese semplificato, kana), livello 1 di Big5 (cinese tradizionale comune), punteggiatura
#   cjk-tutti.otf, noto-serif-sc-full.otf
#                   tutti i caratteri: lingua.js lo chiede solo per uno che manca nel primo. La famiglia si chiama
#                   "Noto Sans SC Full" o "Noto Serif SC Full": Inkscape riconosce un font dalla descrizione (FontFactory::Face), e con due file
#                   dello stesso nome disegna i glifi di uno con gli indici dell'altro.
# SIL Open Font License 1.1, https://github.com/notofonts/noto-cjk (tag Sans2.004 e Serif2.003). Il nome "Noto" non e' riservato dalla
# licenza (lo e' "Source"), quindi il sottoinsieme puo' tenerlo. Richiede python con fontTools (pip install fonttools).
source "$(dirname "$0")/../../build/lib.sh"
dist="${USCITA:-$SPIKE_ROOT/demo/inkscape/dist}"
mkdir -p "$dist"
py="$(command -v python3.12 || command -v python)"
"$py" -c 'import fontTools' 2>/dev/null || py="$(cygpath -m "$USERPROFILE")/AppData/Local/Programs/Python/Python312/python.exe"
due_file() { # STILE TAG SHA256 SOTTOINSIEME TUTTI
local font="$DL/Noto$1SC-Regular.otf"
[ -s "$font" ] || { curl -fsSL --retry 3 -o "$font.part" "https://github.com/notofonts/noto-cjk/raw/$2/$1/SubsetOTF/SC/Noto$1SC-Regular.otf"; mv "$font.part" "$font"; }
echo "$3 *$font" | sha256sum -c --quiet - || { echo "ERRORE: $font non e' quello atteso" >&2; exit 1; }
"$py" - "$font" "$dist/$4" "$dist/$5" "$1" <<'PY'
import subprocess, sys, tempfile, os
from fontTools.ttLib import TTFont
sorgente, uscita, tutti, stile = sys.argv[1:]
unito, staccato = f'Noto{stile}SC', f'Noto {stile} SC'
ci_sono = set(TTFont(sorgente).getBestCmap())
def tabella(codifica, primi, secondi):
    for a in primi:
        for b in secondi:
            try: yield ord(bytes([a, b]).decode(codifica))
            except (UnicodeDecodeError, TypeError): pass
voluti = set(tabella('gb2312', range(0xa1, 0xf8), range(0xa1, 0xff)))
voluti |= set(tabella('big5', range(0xa4, 0xc7), [*range(0x40, 0x7f), *range(0xa1, 0xff)]))
for da, a in [(0x20, 0x17f), (0x2000, 0x206f), (0x20a0, 0x20bf), (0x2100, 0x214f), (0x2190, 0x21ff), (0x2460, 0x24ff),
              (0x25a0, 0x26ff), (0x3000, 0x312f), (0x31a0, 0x31ef), (0xff00, 0xffef)]:
    voluti |= set(range(da, a + 1))
with tempfile.TemporaryDirectory() as t:
    elenco = os.path.join(t, 'unicodes.txt')
    with open(elenco, 'w') as f: f.write('\n'.join('%X' % c for c in sorted(voluti & ci_sono)))
    subprocess.run([sys.executable, '-m', 'fontTools.subset', sorgente, f'--unicodes-file={elenco}', f'--output-file={uscita}',
                    '--layout-features=ccmp,locl,vert,vrt2,kern,mark,mkmk', '--name-IDs=*', '--notdef-outline', '--no-hinting'], check=True)
print(f'{os.path.basename(uscita)}: {len(voluti & ci_sono)} caratteri')
f = TTFont(sorgente, recalcTimestamp=False)
for n in list(f['name'].names):
    if n.nameID in (1, 4, 6, 16):
        t = n.toUnicode()
        nuovo = t.replace(unito, unito + 'Full') if n.nameID == 6 else t.replace(staccato, staccato + ' Full')
        # Nelle altre lingue la famiglia ha un nome suo: si toglie, vale quello inglese
        f['name'].removeNames(n.nameID, n.platformID, n.platEncID, n.langID) if nuovo == t else f['name'].setName(nuovo, n.nameID, n.platformID, n.platEncID, n.langID)
cff = f['CFF '].cff
cff.fontNames[0] = unito + 'Full-Regular'
cff.topDictIndex[0].FamilyName, cff.topDictIndex[0].FullName = staccato + ' Full', staccato + ' Full'
f.save(tutti)
print(os.path.basename(tutti) + ':', sorted({n.toUnicode() for n in TTFont(tutti)['name'].names if n.nameID in (1, 16)}))
PY
}
due_file Sans Sans2.004 faa6c9df652116dde789d351359f3d7e5d2285a2b2a1f04a2d7244df706d5ea9 cjk.otf cjk-tutti.otf
due_file Serif Serif2.003 e8f396decc1f0963a016a989c3d8852e863d1350996f573860a80767c83a1cd3 noto-serif-sc.otf noto-serif-sc-full.otf
