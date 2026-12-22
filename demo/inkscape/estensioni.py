"""File delle estensioni che servono al C++: python -I estensioni.py SORGENTE DESTINAZIONE

- i .inx, da cui nascono menu, azioni e dialoghi;
- le trasformazioni XSLT, che esegue Inkscape;
- le icone della galleria e i modelli SVG;
- un segnaposto vuoto per ogni altro file dichiarato nei .inx (script, moduli, dati): il controllo delle dipendenze
  resta quello di Inkscape, il contenuto lo legge solo Pyodide. I programmi esterni non hanno segnaposto: le
  estensioni che li dichiarano risultano disattivate.
"""
import shutil
import sys
import xml.etree.ElementTree as ET
from pathlib import Path

NS = "{http://www.inkscape.org/namespace/inkscape/extension}"
sorgente, destinazione = map(Path, sys.argv[1:])
conta = {"inx": 0, "veri": 0, "segnaposto": 0}


def copia(rel):
    (destinazione / rel).parent.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(sorgente / rel, destinazione / rel)


inx = [p for p in sorgente.rglob("*.inx") if "tests" not in p.relative_to(sorgente).parts and p.name != "print_win32_vector.inx"]
for p in sorted(inx):
    rel = p.relative_to(sorgente)
    copia(rel)
    conta["inx"] += 1
    for el in ET.parse(p).getroot().iter():
        nome = str(el.tag).removeprefix(NS)
        if nome == "command" or nome == "file" or (nome == "dependency" and el.get("type") in ("file", None)) \
           or (nome == "dependency" and (el.text or "").strip().endswith(".py")):
            f = rel.parent / (el.text or "").strip()
            if not (sorgente / f).is_file() or (destinazione / f).exists():
                continue
            if f.suffix in (".xslt", ".xsl"):
                copia(f)
                conta["veri"] += 1
            else:
                (destinazione / f).parent.mkdir(parents=True, exist_ok=True)
                (destinazione / f).touch()
                conta["segnaposto"] += 1
for p in sorted([*sorgente.glob("*.svg"), *sorgente.glob("icons/*.svg"), *sorgente.glob("other/**/*.svg")]):
    copia(p.relative_to(sorgente))
    conta["veri"] += 1
print(conta)
