"""Meta' Python del ponte: gira dentro Pyodide, nel worker.

Riproduce quello che Inkscape fa con un sottoprocesso (src/extension/implementation/script.cpp):
argomenti da riga di comando, cartella corrente, ambiente, stdout binario, stderr, codice di uscita.
"""
import gc
import io
import json
import logging
import os
import random
import runpy
import shutil
import subprocess
import sys
import threading
import time
import traceback
import types
import warnings
import xml.etree.ElementTree as ET

ESTENSIONI = "/estensioni"
TMP = "/tmp"
PROFILO = "/profilo"

sys.path.insert(0, ESTENSIONI)
os.makedirs(PROFILO + "/extensions", exist_ok=True)
sys.dont_write_bytecode = True  # il filesystem e' in memoria: i .pyc non servono a nessuno


# --------------------------------------------------------------------------- file .inx

def _nome(el):
    return el.tag.rsplit("}", 1)[-1].lstrip("_") if isinstance(el.tag, str) else ""


def _numero(testo, tipo, base):
    try:
        return tipo((testo or "").strip())
    except ValueError:
        return base


def _parametro(el):
    """Valore predefinito e forma testuale come in prefdialog/parameter-*.cpp (value_to_string)."""
    tipo, testo = el.get("type"), el.text or ""
    p = {"nome": (el.get("name") or "").strip(), "tipo": tipo,
         "testo": el.get("gui-text") or el.get("_gui-text"), "nascosto": el.get("gui-hidden") == "true"}
    if tipo in ("int", "float"):
        conv = int if tipo == "int" else float
        p["min"], p["max"] = _numero(el.get("min"), conv, conv(0)), _numero(el.get("max"), conv, conv(10))
        v = max(p["min"], min(p["max"], _numero(testo, conv, conv(0))))
        p["precisione"] = _numero(el.get("precision"), int, 1)
        p["valore"] = str(v) if tipo == "int" else f"{v:.{p['precisione']}f}"
    elif tipo in ("bool", "boolean"):
        p["valore"] = "true" if testo == "true" else "false"
    elif tipo == "color":
        t = testo.strip()
        # Color::parse: intero RGBA a 32 bit oppure colore CSS; vuoto = nero opaco (preferenza assente)
        try:
            n = int(t, 0) & 0xFFFFFFFF if t else 0x000000FF
            p["valore"] = f"#{n:08x}"
        except ValueError:
            p["valore"] = t
    elif tipo in ("optiongroup", "enum"):
        scelte = [(o.get("value") or (o.text or ""), o.get("default") == "true") for o in el
                  if _nome(o) in ("option", "item")]
        p["scelte"] = [s for s, _ in scelte]
        p["valore"] = next((s for s, d in scelte if d), scelte[0][0] if scelte else "")
    elif tipo == "notebook":
        p["scelte"] = [(o.get("name") or "").strip() for o in el if _nome(o) == "page"]
        p["valore"] = p["scelte"][0] if p["scelte"] else ""
    elif tipo == "path":
        p["valore"] = os.path.join(ESTENSIONI, testo) if testo and not testo.startswith("/") else testo
    else:  # string
        p["valore"] = testo
    return p


def _parametri(el):
    """Visita in profondita', come InxWidget::get_widgets: prima il contenitore, poi i figli."""
    for figlio in el:
        nome = _nome(figlio)
        if nome == "param":
            yield _parametro(figlio)
        if nome in ("param", "page", "hbox", "vbox"):
            yield from _parametri(figlio)


def leggi_inx(percorso):
    radice = ET.parse(percorso).getroot()
    figli = {}
    for el in radice:
        figli.setdefault(_nome(el), []).append(el)
    tipo = next((t for t in ("effect", "input", "output", "template", "path-effect") if t in figli), "?")
    nodo = figli[tipo][0] if tipo in figli else radice
    script = interprete = None
    for s in figli.get("script", []) + figli.get("xslt", []):
        for c in s:
            if _nome(c) in ("command", "file"):
                script, interprete = (c.text or "").strip(), c.get("interpreter") or _nome(s)
                break
    return {
        "file": os.path.relpath(percorso, ESTENSIONI),
        "id": figli["id"][0].text.strip(),
        "nome": figli["name"][0].text.strip(),
        "tipo": tipo, "script": script, "interprete": interprete,
        "raster": nodo.get("raster") == "true",
        "estensione": next(((e.text or "").strip() for e in nodo if _nome(e) == "extension"), None),
        "aiutante": next((h.text for s in figli.get("script", []) for h in s if _nome(h) == "helper_extension"), None),
        "anteprima": nodo.get("needs-live-preview") != "false" if tipo == "effect" else False,
        "guiPropria": nodo.get("implements-custom-gui") == "true",
        "pipeDiffs": nodo.get("pipe-diffs") == "true",
        "senzaDocumento": nodo.get("needs-document") == "false",
        "menuNascosto": any(_nome(m) == "effects-menu" and m.get("hidden") == "true" for m in nodo),
        "dominio": radice.get("translationdomain"),
        "parametri": list(_parametri(radice)),
        # modelli: gli attributi della preimpostazione scelta diventano valori dei parametri omonimi
        "preimpostazioni": [dict(p.attrib) for p in nodo if _nome(p) == "preset"],
        "dipendenze": [{"tipo": d.get("type") or "file", "dove": d.get("location") or "path", "nome": (d.text or "").strip()}
                       for d in figli.get("dependency", [])],
    }


CATALOGO = {}


def catalogo():
    if not CATALOGO:
        for d, _, ff in os.walk(ESTENSIONI):
            for f in ff:
                if f.endswith(".inx"):
                    e = leggi_inx(os.path.join(d, f))
                    CATALOGO[e["file"]] = e
    return json.dumps(sorted(CATALOGO.values(), key=lambda e: e["file"]))


def trova(quale):
    catalogo()
    for e in CATALOGO.values():
        if quale in (e["id"], e["file"], e["file"][:-4]):
            return e
    raise KeyError(f"estensione sconosciuta: {quale}")


def _richiesta_da_inkscape(r):
    """Inkscape manda lo script e gli argomenti gia' pronti: il file .inx lo ha letto lui."""
    return {"file": r["script"], "script": os.path.basename(r["script"]), "interprete": "python",
            "senzaDocumento": not r.get("conIngresso", True)}


def script_di(quale):
    return trova(quale)["script"]


def argomenti_predefiniti(est, diversi):
    """'--nome=valore' per ogni parametro; i vuoti si saltano (Extension::paramListString)."""
    diversi, fuori = dict(diversi), []
    for p in est["parametri"]:
        v = str(diversi.pop(p["nome"], p["valore"]))
        if v:
            fuori.append(f"--{p['nome']}={v}")
    return fuori + [f"--{k}={v}" for k, v in diversi.items()]


# --------------------------------------------------------------------------- esecuzione

class _Uscita(io.BytesIO):
    """stdout del finto processo: sopravvive a close(), come i byte gia' scritti in una pipe."""
    finale = None

    def close(self):
        if not self.closed:
            self.finale = self.getvalue()
        super().close()

    def tutto(self):
        return self.finale if self.closed else self.getvalue()


chiamate = []


def _registra_programmi():
    """Annota quali programmi esterni chiede inkex.command, senza cambiarne il comportamento."""
    import inkex.command as c
    if getattr(c._call, "_spia", False):
        return
    vero = c._call

    def _call(program, *args, **kwargs):
        voce = {"programma": program, "argomenti": c.to_args(program, *args, **{k: v for k, v in kwargs.items() if k != "stdin"})[1:],
                "da": [f"{os.path.basename(f.filename)}:{f.name}" for f in traceback.extract_stack()[:-1]
                       if f.filename.startswith(ESTENSIONI)][-4:]}
        chiamate.append(voce)
        return vero(program, *args, **kwargs)

    _call._spia = True
    c._call = _call


_servizio = None  # funzione JS del worker: (file, azioni) -> Promise({ok, out, err}); None = nessun Inkscape


def con_servizio(funzione):
    """Attiva il finto programma "inkscape": le chiamate vanno all'istanza aperta nella pagina."""
    global _servizio
    _servizio = funzione
    os.makedirs("/usr/bin", exist_ok=True)
    with open("/usr/bin/inkscape", "w") as f:
        f.write("servito dalla pagina, vedi ponte.py\n")
    os.chmod("/usr/bin/inkscape", 0o755)
    os.environ["PATH"] = "/usr/bin:" + os.environ.get("PATH", "")


CORTE = {"-X": "--query-x", "-Y": "--query-y", "-W": "--query-width", "-H": "--query-height", "-S": "--query-all",
         "-I": "--query-id", "-o": "--export-filename", "-d": "--export-dpi", "-a": "--export-area", "-i": "--export-id",
         "-j": "--export-id-only", "-w": "--export-width", "-h": "--export-height", "-C": "--export-area-page",
         "-D": "--export-area-drawing", "-b": "--export-background", "-l": "--export-plain-svg", "-T": "--export-text-to-path"}


def _azioni_inkscape(argomenti, ingresso):
    """Riga di comando di Inkscape -> (file, azioni). Le opzioni hanno quasi tutte un'azione omonima."""
    file, prima, poi, esporta = None, [], "", False
    for a in argomenti:
        if not a.startswith("-"):
            file = a
            continue
        nome, _, valore = a.partition("=")
        nome = CORTE.get(nome, nome)
        if nome == "--actions":
            poi = valore
        elif nome in ("--select", "--query-id"):
            prima.append(f"select-by-id:{valore}")
        elif nome in ("--query-x", "--query-y", "--query-width", "--query-height", "--query-all", "--query-pages"):
            prima.append(nome[2:])
        elif nome.startswith("--export-"):
            esporta = esporta or nome in ("--export-filename", "--export-type", "--export-overwrite")
            prima.append(f"{nome[2:]}:{valore}" if valore else nome[2:])
        elif nome not in ("--batch-process", "--shell"):
            raise ValueError(f"inkscape {nome}: not available in the web version")
    if ingresso:
        poi = ingresso.decode() if isinstance(ingresso, bytes) else ingresso
    return file, ";".join(prima + [poi] + ["export-do"] * esporta)


class _Popen:
    """Nel browser nessun programma e' installato: stesso errore di un eseguibile assente.

    Pyodide solleverebbe OSError(ENOTSUP), che le estensioni non si aspettano.
    Fa eccezione "inkscape", se la pagina offre il servizio (con_servizio).
    """
    stdin = stdout = stderr = None
    pid = 1

    def __init__(self, args, *_, **opzioni):
        self.args = args.split() if isinstance(args, str) else [str(a) for a in args]
        chiamate.append({"programma": self.args[0], "argomenti": self.args[1:], "da": ["subprocess"]})
        # Come su Linux: una stringa senza shell=True e' il nome del programma, spazi compresi (webslicer_export ci conta)
        intera = isinstance(args, str) and " " in args and not opzioni.get("shell")
        if _servizio is None or intera or os.path.basename(self.args[0]) != "inkscape":
            raise FileNotFoundError(2, "No such file or directory", self.args[0])
        self.returncode, self._esito = None, None
        self._testo = opzioni.get("text") or opzioni.get("universal_newlines") or opzioni.get("encoding")

    def communicate(self, input=None, timeout=None):  # noqa: A002  firma di subprocess
        if self._esito is None:
            from pyodide.ffi import run_sync
            try:
                file, azioni = _azioni_inkscape(self.args[1:], input)
                r = run_sync(_servizio(os.path.abspath(file), azioni))
                self.returncode, self._esito = 0 if r.ok else 1, (r.out, r.err)
            except ValueError as e:
                self.returncode, self._esito = 1, ("", str(e))
        return self._esito if self._testo else tuple(s.encode() for s in self._esito)

    def wait(self, timeout=None):
        self.communicate()
        return self.returncode

    poll = wait

    def __enter__(self):
        return self

    def __exit__(self, *_):
        self.wait()


subprocess.Popen = _Popen


# Aprire una pagina spetta al browser: l'indirizzo torna a chi ha chiamato, che decide (window.open).
collegamenti = []
_web = types.ModuleType("webbrowser")
_web.open = _web.open_new = _web.open_new_tab = lambda url, *_, **__: collegamenti.append(url) or True
sys.modules["webbrowser"] = _web

# Un solo thread: start() esegue subito il lavoro. Basta all'unica estensione che usa threading (inkscape_follow_link).
threading.Thread.start = lambda self: self.run()
threading.Thread.join = lambda self, timeout=None: None


def _moduli(prefisso_escluso=None):
    for nome, m in list(sys.modules.items()):
        f = getattr(m, "__file__", None) or ""
        if f.startswith(ESTENSIONI + "/") and not (prefisso_escluso and f.startswith(prefisso_escluso)):
            yield nome


_pulito = None


def _contenitori():
    """Dizionari, liste e insiemi modificabili a livello di modulo o di classe dentro inkex."""
    visti = set()
    for nome, m in list(sys.modules.items()):
        if nome != "inkex" and not nome.startswith("inkex."):
            continue
        for dove in [m] + [v for v in vars(m).values() if isinstance(v, type) and v.__module__.startswith("inkex")]:
            for k, v in list(vars(dove).items()):
                if not k.startswith("__") and type(v).__name__ in ("dict", "list", "set", "defaultdict") and id(v) not in visti:
                    visti.add(id(v))
                    yield v


def _copia(v):
    # un livello in piu' per i dizionari di liste (NodeBasedLookup.lookup_table)
    if isinstance(v, dict):
        return {k: (list(x) if type(x) is list else x) for k, x in v.items()}
    return v.copy()


def _fotografa():
    global _pulito
    import inkex  # noqa: F401  (carica anche elementi, colori, css)
    import inkex.command, inkex.localization  # noqa: F401,E401
    _registra_programmi()
    _pulito = [(v, _copia(v)) for v in _contenitori()]


def _ripristina():
    for v, prima in _pulito:
        nuovo = _copia(prima)
        if isinstance(v, list):
            v[:] = nuovo
        else:
            v.clear()
            v.update(nuovo)


def riscalda():
    """Importa inkex una volta: il costo passa dalla prima esecuzione all'avvio."""
    if _pulito is None:
        _fotografa()


def _svuota(cartella):
    for n in os.listdir(cartella):
        p = os.path.join(cartella, n)
        shutil.rmtree(p, ignore_errors=True) if os.path.isdir(p) and not os.path.islink(p) else os.unlink(p)


def _elenco(cartella):
    return {os.path.join(d, f) for d, _, ff in os.walk(cartella) for f in ff}


def esegui(richiesta, ingresso):
    r = json.loads(richiesta)
    est = trova(r["estensione"]) if "estensione" in r else _richiesta_da_inkscape(r)
    if est["interprete"] != "python":
        raise ValueError(f"{est['file']}: interprete {est['interprete']}, non Python")
    modo = r.get("modo", "riusa")
    if modo == "purga":  # come un processo nuovo, tranne le librerie di sistema (lxml, numpy...)
        global _pulito
        for n in _moduli():
            del sys.modules[n]
        _pulito = None

    documento = r.get("documento", "")
    cartella_doc = os.path.dirname(documento)
    if cartella_doc:
        os.makedirs(cartella_doc, exist_ok=True)
    file_in = os.path.join(TMP, r.get("nomeIngresso") or "ink_ext_ingresso.svg")
    with open(file_in, "wb") as f:
        f.write(ingresso)
    argv = list(r["argomentiEsatti"]) if "argomentiEsatti" in r else \
        [f"--id={i}" for i in r.get("selezione", [])] + argomenti_predefiniti(est, r.get("parametri", {}))
    if not est["senzaDocumento"]:
        argv.append(file_in)

    # quello che va rimesso a posto
    prima = dict(argv=sys.argv, path=list(sys.path), cwd=os.getcwd(), env=dict(os.environ),
                 out=sys.stdout, err=sys.stderr, inp=sys.stdin, main=sys.modules["__main__"])
    registro = list(logging.root.handlers), logging.root.level
    if cartella_doc == "/":  # documento nella radice: elencare tutto il filesystem non avrebbe senso
        cartella_doc = ""
    cartelle = {cartella_doc or PROFILO, PROFILO, os.path.expanduser("~"), *r.get("cartelle", [])}
    for c in r.get("cartelle", []):
        os.makedirs(c, exist_ok=True)
    file_prima = set().union(*map(_elenco, cartelle))
    chiamate.clear()
    collegamenti.clear()

    script = os.path.join(ESTENSIONI, os.path.dirname(est["file"]), est["script"])
    uscita, errori = _Uscita(), _Uscita()
    codice, eccezione = 0, None
    t0 = time.perf_counter()
    try:
        os.environ.update(INKSCAPE_PROFILE_DIR=PROFILO, SELF_CALL="true", DOCUMENT_PATH=documento)
        os.chdir(os.path.dirname(script))
        sys.argv = [os.path.basename(script)] + argv
        sys.path[0:0] = [os.path.dirname(script)]
        sys.stdin = io.TextIOWrapper(io.BytesIO(), encoding="utf-8")
        sys.stdout = io.TextIOWrapper(uscita, encoding="utf-8", write_through=True)
        sys.stderr = io.TextIOWrapper(errori, encoding="utf-8", errors="backslashreplace", write_through=True)
        random.seed(r.get("seme"))
        with warnings.catch_warnings():
            try:
                if _pulito is None:
                    _fotografa()
                # inkex fissa il dominio di traduzione all'import: con l'interprete riusato va rimesso a ogni esecuzione
                sys.modules["inkex.localization"].localize.__defaults__ = (r.get("dominio"), r.get("cataloghi"))
                runpy.run_path(script, run_name="__main__")
            except SystemExit as e:
                if isinstance(e.code, str):
                    print(e.code, file=sys.stderr)
                    codice = 1
                else:
                    codice = (e.code or 0) & 0xFF
            except BaseException as e:  # noqa: BLE001  un processo morirebbe con codice 1
                codice, eccezione = 1, type(e).__name__
                traceback.print_exc()
        for s in (sys.stdout, sys.stderr):
            try:
                s.flush()
            except ValueError:
                pass
    finally:
        sys.stdout, sys.stderr, sys.stdin = prima["out"], prima["err"], prima["inp"]
        ms = (time.perf_counter() - t0) * 1000
        sys.argv, sys.path[:] = prima["argv"], prima["path"]
        sys.modules["__main__"] = prima["main"]
        os.chdir(prima["cwd"])
        os.environ.clear()
        os.environ.update(prima["env"])
        logging.root.handlers[:], logging.root.level = registro
        # i moduli delle estensioni (non inkex) se ne vanno: due estensioni possono avere aiutanti omonimi
        for n in _moduli(ESTENSIONI + "/inkex/"):
            del sys.modules[n]
        if _pulito is not None:
            _ripristina()
        nuovi = set().union(*map(_elenco, cartelle)) - file_prima
        creati = []
        for p in sorted(nuovi):
            creati.append({"file": p, "byte": os.path.getsize(p)})
            if not r.get("conservaFile"):
                os.unlink(p)
        _svuota(TMP)
        gc.collect()

    dati = uscita.tutto()
    with open("/tmp/uscita", "wb") as f:
        f.write(dati)
    return json.dumps({"stderr": errori.tutto().decode("utf-8", "replace"), "codiceUscita": codice, "eccezione": eccezione,
                       "tempoMs": round(ms, 2), "byteUscita": len(dati), "argv": argv, "chiamate": chiamate,
                       "fileCreati": creati, "collegamenti": collegamenti, "script": est["script"]})


def uguali(a, b):
    """Stesso documento dopo canonicalizzazione XML?"""
    from lxml import etree
    p = etree.XMLParser(huge_tree=True, recover=False)
    try:
        return etree.tostring(etree.fromstring(bytes(a), p), method="c14n") == etree.tostring(etree.fromstring(bytes(b), p), method="c14n")
    except etree.XMLSyntaxError:
        return False
