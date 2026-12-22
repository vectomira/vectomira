"""Compone la cartella servita al browser (PYO_DIR/runtime). Chiamato da prepara.sh.

- estrae dal tarball di Pyodide solo il nucleo e i pacchetti che servono;
- aggiunge le wheel di PyPI al lock file: loadPackage le tratta come le altre, senza micropip;
- impacchetta le estensioni in uno zip non compresso, che brotli riduce meglio di uno zip deflate.
"""
import hashlib
import io
import json
import shutil
import subprocess
import sys
import tarfile
import zipfile
from pathlib import Path

NUCLEO = ["pyodide.mjs", "pyodide.asm.mjs", "pyodide.asm.wasm", "python_stdlib.zip"]
PACCHETTI = ["lxml", "numpy", "pillow", "cssselect", "webencodings", "pyparsing", "packaging", "six"]
PACCHETTI_PROVA = ["pytest", "pluggy", "iniconfig", "pygments", "atomicwrites", "attrs",
                   "more-itertools", "py", "setuptools", "exceptiongroup"]
ESCLUSI = ("tests/", "docs/", "tools/", "inkex/tester/", "inkex/gui/")  # i sottomoduli in other/ non sono scaricati
DATA = (2026, 1, 1, 0, 0, 0)

pyo, est, prova = Path(sys.argv[1]), Path(sys.argv[2]), sys.argv[3] == "1"
dl, run = pyo / "dl", pyo / "runtime"
VER = "314.0.8"


def sha(p):
    return hashlib.sha256(p.read_bytes()).hexdigest()


def scrivi_zip(dest, voci, modo=zipfile.ZIP_STORED):
    with zipfile.ZipFile(dest, "w", modo) as z:
        for nome, dati in voci:
            info = zipfile.ZipInfo(nome, DATA)
            info.compress_type = modo
            info.external_attr = 0o644 << 16
            z.writestr(info, dati)


if run.exists():
    shutil.rmtree(run)
run.mkdir(parents=True)

# --- Pyodide
estratti = pyo / f"x-{VER}"
segno = estratti / ("completo-prova" if prova else "completo")
if not segno.exists():
    estratti.mkdir(exist_ok=True)
    with tarfile.open(dl / f"pyodide-{VER}.tar.bz2", "r|bz2") as t:  # una sola passata: il lock puo' essere in fondo
        prefissi = tuple(p.replace("-", "_").lower() + "-" for p in PACCHETTI + (PACCHETTI_PROVA if prova else []))
        for m in t:
            nome = m.name.split("/")[-1]
            if m.isfile() and (nome in NUCLEO or nome == "pyodide-lock.json"
                               or (nome.endswith(".whl") and nome.lower().startswith(prefissi))):
                (estratti / nome).write_bytes(t.extractfile(m).read())
    segno.touch()
for nome in NUCLEO:
    shutil.copy2(estratti / nome, run)
lock = json.loads((estratti / "pyodide-lock.json").read_text("utf-8"))
scelti = {}
for nome in PACCHETTI + (PACCHETTI_PROVA if prova else []):
    p = lock["packages"][nome]
    assert sha(estratti / p["file_name"]) == p["sha256"], nome
    shutil.copy2(estratti / p["file_name"], run)
    scelti[nome] = p


# --- wheel di PyPI
def aggiungi(nome, versione, file, dipende, importa):
    scelti[nome] = {"name": nome, "version": versione, "file_name": file, "sha256": sha(run / file),
                    "install_dir": "site", "package_type": "package", "depends": dipende, "imports": importa,
                    "unvendored_tests": False}


for nome, versione, file, dipende, importa in [
    ("tinycss2", "1.5.1", "tinycss2-1.5.1-py3-none-any.whl", ["webencodings"], ["tinycss2"]),
    ("pyserial", "3.5", "pyserial-3.5-py2.py3-none-any.whl", [], ["serial"]),
]:
    shutil.copy2(dl / file, run)
    aggiungi(nome, versione, file, dipende, importa)

# scour ha solo il sorgente su PyPI: Python puro, quindi la wheel si compone copiando i file, senza eseguire setup.py
voci = []
with tarfile.open(dl / "scour-0.38.2.tar.gz") as t:
    for m in t:
        rel = m.name.split("/", 1)[-1]
        if m.isfile() and rel.startswith("scour/") and rel.endswith(".py"):
            voci.append((rel, t.extractfile(m).read()))
        elif rel == "PKG-INFO":
            voci.append(("scour-0.38.2.dist-info/METADATA", t.extractfile(m).read()))
        elif rel == "LICENSE":
            voci.append(("scour-0.38.2.dist-info/LICENSE", t.extractfile(m).read()))
voci.append(("scour-0.38.2.dist-info/WHEEL", b"Wheel-Version: 1.0\nGenerator: prepara.py\nRoot-Is-Purelib: true\nTag: py3-none-any\n"))
voci.append(("scour-0.38.2.dist-info/RECORD", "".join(f"{n},,\n" for n, _ in voci).encode()))
scrivi_zip(run / "scour-0.38.2-py3-none-any.whl", voci, zipfile.ZIP_DEFLATED)
aggiungi("scour", "0.38.2", "scour-0.38.2-py3-none-any.whl", ["six"], ["scour"])

lock["packages"] = scelti
(run / "pyodide-lock.json").write_text(json.dumps(lock), "utf-8")

# --- estensioni
elenco = subprocess.run(["git", "-C", str(est), "ls-files", "-z"], capture_output=True, check=True).stdout
file = sorted(f for f in elenco.decode().split("\0") if f and (est / f).is_file())
radice = {"pyproject.toml", "poetry.lock", "tox.ini", "MANIFEST.in", "doxygen-main.dox", "genpofiles.sh",
          "CONTRIBUTING.md", "TESTING.md", "package-readme.md", "README.md"}
scrivi_zip(run / "estensioni.zip", ((f, (est / f).read_bytes()) for f in file
           if not f.startswith(ESCLUSI) and f not in radice and not f.startswith(".")
           and not (f.startswith("icons/") and f.endswith(".svg"))))
shutil.copytree(est / "tests/data", run / "dati-prova", ignore=shutil.ignore_patterns("refs", "cmd", "ui", "batches"))
if prova:
    scrivi_zip(run / "prove-upstream.zip", ((f, (est / f).read_bytes()) for f in file
               if f.startswith(("tests/", "inkex/tester/", "inkex/gui/")) or f == "pyproject.toml"), zipfile.ZIP_DEFLATED)

tot = 0
for p in sorted(p for p in run.iterdir() if p.is_file()):
    tot += p.stat().st_size
    print(f"{p.stat().st_size:>10}  {p.name}")
print(f"{tot:>10}  totale in {run}")
