"""Ripete con un processo Python vero (quello di Windows) le esecuzioni fatte nel browser e confronta le uscite.

Uso: python confronto-nativo.py risultati.json CARTELLA_ESTENSIONI CARTELLA_PACCHETTI [uscita.json]
CARTELLA_PACCHETTI: pip install --target ... tinycss2 webencodings cssselect six pyserial scour (lxml e numpy dal Python di sistema).
"""
import base64
import io
import json
import os
import re
import shutil
import subprocess
import sys
import tarfile
import tempfile
import zipfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np
from PIL import Image

risultati = json.loads(Path(sys.argv[1]).read_text("utf-8"))
EST, PACCHETTI = Path(sys.argv[2]), sys.argv[3]
DATI = EST / "tests/data"
CASI = json.loads(Path(__file__).with_name("casi.json").read_text("utf-8"))["casi"]
# Estensioni con effetti sulla macchina vera: stampante predefinita, browser dell'utente, porte seriali. Mai eseguirle qui.
VIETATE = {"print_win32_vector.inx", "inkscape_follow_link.inx", "plotter.inx"}
# Seconda barriera: nessun programma esterno e nessuna pagina web, qualunque cosa faccia lo script.
AVVIO = """
import random, runpy, subprocess, sys, webbrowser
def _no(*a, **k): raise FileNotFoundError(2, "bloccato dal confronto", str(a[:1]))
subprocess.Popen = webbrowser.open = _no
random.seed(1)
s = sys.argv[1]
sys.argv = sys.argv[1:]
runpy.run_path(s, run_name='__main__')
"""
NUMERO = re.compile(rb"[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?")


def simili(a, b):
    """Stesso testo e stessi numeri entro 1e-6 (relativo o assoluto)."""
    if NUMERO.sub(b"#", a) != NUMERO.sub(b"#", b):
        return False
    return all(abs(float(x) - float(y)) <= 1e-6 * max(1, abs(float(x))) for x, y in zip(NUMERO.findall(a), NUMERO.findall(b)))


def contenuto(x):
    """Archivi e immagini si confrontano per contenuto: date, intestazioni e versione del codificatore cambiano sempre."""
    if x[:4] == b"PK\3\4":
        with zipfile.ZipFile(io.BytesIO(x)) as z:
            return [(n, z.read(n)) for n in z.namelist()]
    if x[257:262] == b"ustar":
        with tarfile.open(fileobj=io.BytesIO(x)) as t:
            return [(m.name, t.extractfile(m).read()) for m in t if m.isfile()]
    return None


def scarto_pixel(a, b):
    a, b = (np.asarray(Image.open(io.BytesIO(x)).convert("RGBA"), dtype=int) for x in (a, b))
    return int(abs(a - b).max()) if a.shape == b.shape else 255


def ripeti(voce):
    est, c = voce
    base = Path(tempfile.mkdtemp(prefix="confronto-"))
    try:
        # stesse due cartelle del browser, sotto una radice temporanea
        (base / "documento").mkdir()
        (base / "tmp").mkdir()
        (base / "profilo/extensions").mkdir(parents=True)
        (base / "casa").mkdir()
        for dove, da in (CASI.get(est["file"], {}).get("file") or {}).items():
            p = base / dove.lstrip("/")
            p.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy(DATI / da.removeprefix("upstream/"), p)
        radice = base.as_posix()
        (base / "tmp" / c["nomeIngresso"]).write_bytes(base64.b64decode(c["ingresso"]))
        argv = [re.sub(r"(^|=)/(tmp|documento)(?=/|$)", rf"\g<1>{radice}/\2", a) for a in c["argv"]]
        script = EST / Path(est["file"]).parent / est["script"]
        env = {**os.environ, "PYTHONPATH": os.pathsep.join([PACCHETTI, str(EST)]), "PYTHONDONTWRITEBYTECODE": "1", "PYTHONIOENCODING": "utf-8",
               "DOCUMENT_PATH": f"{radice}/documento/prova.svg", "SELF_CALL": "true", "INKSCAPE_PROFILE_DIR": f"{radice}/profilo",
               "TMP": str(base / "tmp"), "TEMP": str(base / "tmp"), "USERPROFILE": str(base / "casa"), "HOME": str(base / "casa")}
        r = subprocess.run([sys.executable, "-c", AVVIO, script.name, *argv], cwd=script.parent, env=env, capture_output=True, timeout=60)
        qui, la = r.stdout, base64.b64decode(c["uscita"])
        codice = r.returncode & 0xFF
        if codice != c["codice"]:
            esito = "codice diverso"
        elif qui == la:
            esito = "identica"
        elif contenuto(qui):
            esito = "stesso contenuto" if contenuto(qui) == contenuto(la) else "diversa"
        elif est["script"].startswith("raster_output"):
            scarto = scarto_pixel(qui, la)
            esito = "stessi pixel" if scarto == 0 else f"pixel entro {scarto}/255"
        else:
            a, b = (x.replace(b"file:///" + radice.encode(), b"file://").replace(radice.encode(), b"").replace(b"\r\n", b"\n") for x in (qui, la))
            esito = "identica" if a == b else "numeri entro 1e-6" if simili(a, b) else "diversa"
        if esito == "codice diverso" and est["script"] == "ps_input.py":
            esito = "ramo per Windows"  # ps_input.py cerca GhostScript su Windows, ps2pdf altrove: fallisce in entrambi
        ultima = r.stderr.decode("utf-8", "replace").strip().splitlines()[-1:]
        return {"file": est["file"], "svg": c["svg"], "esito": esito, "codiceBrowser": c["codice"], "codiceNativo": codice,
                "byteBrowser": len(la), "byteNativo": len(qui), "stderrNativo": ultima[0] if ultima else "",
                "stderrBrowser": (c["stderr"].strip().splitlines() or [""])[-1],
                "_a": qui, "_b": la}
    finally:
        shutil.rmtree(base, ignore_errors=True)


voci = [(e, c) for e in risultati if e["file"] not in VIETATE for c in e["confronto"]]
with ThreadPoolExecutor(3) as ex:
    esiti = list(ex.map(ripeti, voci))
conti = {}
for e in esiti:
    a, b = e.pop("_a"), e.pop("_b")
    conti[e["esito"]] = conti.get(e["esito"], 0) + 1
    if e["esito"] in ("diversa", "codice diverso"):
        i = next((i for i, (x, y) in enumerate(zip(a, b)) if x != y), min(len(a), len(b)))
        e["nativo"], e["browser"] = (x[max(0, i - 40):i + 60].decode("utf-8", "replace") for x in (a, b))
        print(json.dumps(e, ensure_ascii=False))
print(json.dumps({"esecuzioni": len(esiti), "conteggi": conti}))
if len(sys.argv) > 4:
    Path(sys.argv[4]).write_text(json.dumps({"python": sys.version.split()[0], "conteggi": conti, "esiti": esiti}, indent=1, ensure_ascii=False), "utf-8")
