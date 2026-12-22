#!/usr/bin/env bash
# Font per il cinese in demo/inkscape/dist/, da Noto Sans SC Regular:
#   cjk.otf         sottoinsieme: GB2312 (cinese semplificato, kana), livello 1 di Big5 (cinese tradizionale comune), punteggiatura
#   cjk-tutti.otf   tutti i caratteri: lingua.js lo chiede solo per uno che manca nel primo. La famiglia si chiama
#                   "Noto Sans SC Full": Inkscape riconosce un font dalla descrizione (FontFactory::Face), e con due file
#                   dello stesso nome disegna i glifi di uno con gli indici dell'altro.
# SIL Open Font License 1.1, https://github.com/notofonts/noto-cjk (tag Sans2.004). Il nome "Noto" non e' riservato dalla
# licenza (lo e' "Source"), quindi il sottoinsieme puo' tenerlo. Richiede python con fontTools (pip install fonttools).
source "$(dirname "$0")/../../build/lib.sh"
dist="$SPIKE_ROOT/demo/inkscape/dist"
font="$DL/NotoSansSC-Regular.otf"
sha=faa6c9df652116dde789d351359f3d7e5d2285a2b2a1f04a2d7244df706d5ea9
[ -s "$font" ] || curl -fsSL --retry 3 -o "$font" \
  https://github.com/notofonts/noto-cjk/raw/Sans2.004/Sans/SubsetOTF/SC/NotoSansSC-Regular.otf
echo "$sha *$font" | sha256sum -c --quiet - || { echo "ERRORE: $font non e' quello atteso" >&2; exit 1; }
py="$(command -v python3.12 || command -v python)"
"$py" -c 'import fontTools' 2>/dev/null || py="$(cygpath -m "$USERPROFILE")/AppData/Local/Programs/Python/Python312/python.exe"
"$py" - "$font" "$dist/cjk.otf" "$dist/cjk-tutti.otf" <<'PY'
import subprocess, sys, tempfile, os
from fontTools.ttLib import TTFont
sorgente, uscita, tutti = sys.argv[1:]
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
print(f'cjk.otf: {len(voluti & ci_sono)} caratteri')
f = TTFont(sorgente, recalcTimestamp=False)
for n in list(f['name'].names):
    if n.nameID in (1, 4, 6, 16):
        t = n.toUnicode()
        nuovo = t.replace('NotoSansSC', 'NotoSansSCFull') if n.nameID == 6 else t.replace('Noto Sans SC', 'Noto Sans SC Full')
        # Nelle altre lingue la famiglia ha un nome suo: si toglie, vale quello inglese
        f['name'].removeNames(n.nameID, n.platformID, n.platEncID, n.langID) if nuovo == t else f['name'].setName(nuovo, n.nameID, n.platformID, n.platEncID, n.langID)
cff = f['CFF '].cff
cff.fontNames[0] = 'NotoSansSCFull-Regular'
cff.topDictIndex[0].FamilyName, cff.topDictIndex[0].FullName = 'Noto Sans SC Full', 'Noto Sans SC Full'
f.save(tutti)
print('cjk-tutti.otf:', sorted({n.toUnicode() for n in TTFont(tutti)['name'].names if n.nameID in (1, 16)}))
PY
