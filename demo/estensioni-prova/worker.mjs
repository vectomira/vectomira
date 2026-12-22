// Worker con Pyodide. Un messaggio alla volta: {n, op, ...} -> {n, ok, ...}.
import './parti.mjs';
import { loadPyodide } from './runtime/pyodide.mjs';

const RUNTIME = new URL('./runtime/', import.meta.url).href;
const PACCHETTI = ['lxml', 'numpy', 'tinycss2', 'cssselect'];                 // servono a inkex, sempre
const SU_RICHIESTA = {                                                        // solo ad alcuni script
  'raster_output_jpg.py': ['pillow'], 'raster_output_png.py': ['pillow'], 'raster_output_tiff.py': ['pillow'], 'raster_output_webp.py': ['pillow'],
  'hpgl2_input.py': ['pyparsing'], 'output_scour.py': ['scour', 'packaging'], 'plotter.py': ['pyserial'],
};
let py, ponte;

const scarica = async (nome) => {
  const r = await fetch(RUNTIME + nome);
  if (!r.ok) throw new Error(`${nome}: HTTP ${r.status}`);
  return r.arrayBuffer();
};

// Richieste alla pagina mentre lo script aspetta (JSPI): per ora solo "inkscape", vedi con_servizio in ponte.py.
const domande = new Map();
function chiediInkscape(file, azioni) {
  return new Promise((ok) => {
    const n = domande.size + 1;
    domande.set(n, (r) => {
      for (const [nome, dati] of Object.entries(r.file ?? {})) {
        py.FS.mkdirTree(nome.slice(0, nome.lastIndexOf('/')));
        py.FS.writeFile(nome, dati);
      }
      ok({ ok: r.ok, out: r.out, err: r.err });
    });
    self.postMessage({ servizio: n, file, azioni, dati: py.FS.readFile(file) });
  });
}

async function avvia({ riscalda = true, conServizio = false }) {
  const tempi = {};
  let t = performance.now();
  let fatte = 0;
  const segna = (nome) => { self.postMessage({ avanzamento: ++fatte / 4 }); const ora = performance.now(); tempi[nome] = Math.round(ora - t); t = ora; };
  const inizio = t;
  const [ponteSrc, zip] = [fetch(new URL('./ponte.py', import.meta.url)).then((r) => r.text()), scarica('estensioni.zip')];
  for (const p of [ponteSrc, zip]) p.catch(() => {}); // se manca la rete l'errore lo da' loadPyodide qui sotto
  // Se pyodide.asm.wasm non arriva, loadPyodide non finisce mai: l'errore resta in una sua promessa interna
  let guasto;
  const senzaRete = new Promise((_, ko) => { guasto = (e) => { e.preventDefault(); ko(e.reason); }; });
  self.addEventListener('unhandledrejection', guasto);
  py = await Promise.race([loadPyodide({ indexURL: RUNTIME, packageBaseUrl: RUNTIME, checkIntegrity: true }), senzaRete]);
  self.removeEventListener('unhandledrejection', guasto);
  segna('interprete');
  await py.loadPackage(PACCHETTI, { messageCallback() {} });
  segna('pacchetti');
  py.unpackArchive(await zip, 'zip', { extractDir: '/estensioni' });
  py.FS.writeFile('/home/pyodide/ponte.py', await ponteSrc);
  ponte = py.pyimport('ponte');
  segna('estensioni');
  if (conServizio && WebAssembly.Suspending) ponte.con_servizio(chiediInkscape);
  if (riscalda) ponte.riscalda();
  segna('importInkex');
  tempi.totale = Math.round(performance.now() - inizio);
  return { tempi, memoria: memoria() };
}

const memoria = () => py._module.HEAPU8.length;

const OPERAZIONI = {
  avvia,
  catalogo: () => ({ catalogo: JSON.parse(ponte.catalogo()) }),
  memoria: () => ({ memoria: memoria() }),
  async esegui({ richiesta, ingresso, file = {} }) {
    for (const [nome, dati] of Object.entries(file)) { // file accanto al documento (immagini collegate, dati)
      py.FS.mkdirTree(nome.slice(0, nome.lastIndexOf('/')));
      py.FS.writeFile(nome, dati);
    }
    // richiesta.script (percorso relativo a /estensioni) al posto di richiesta.estensione: la usa Inkscape
    const altri = SU_RICHIESTA[richiesta.script?.split('/').at(-1) ?? ponte.script_di(richiesta.estensione)];
    if (altri) await py.loadPackage(altri, { messageCallback() {} });
    const t0 = performance.now();
    const dentro = py.toPy(ingresso);
    const esito = JSON.parse(await (WebAssembly.Suspending ? ponte.esegui.callPromising(JSON.stringify(richiesta), dentro) : ponte.esegui(JSON.stringify(richiesta), dentro)));
    dentro.destroy();
    const uscita = py.FS.readFile('/tmp/uscita');
    const esiste = (nome) => py.FS.analyzePath(nome).exists;
    if (richiesta.conservaFile) { // chi chiede di conservare i file creati li riceve, poi si tolgono
      for (const f of esito.fileCreati) if (esiste(f.file)) { f.dati = py.FS.readFile(f.file); py.FS.unlink(f.file); }
    }
    for (const nome of Object.keys(file)) if (esiste(nome)) py.FS.unlink(nome);
    return { ...esito, uscita, tempoTotaleMs: Math.round((performance.now() - t0) * 100) / 100, memoria: memoria() };
  },
  uguali({ a, b }) { return { uguali: ponte.uguali(py.toPy(a), py.toPy(b)) }; },
  // solo per le prove
  async python({ codice, archivi = [], pacchetti = [] }) {
    if (pacchetti.length) await py.loadPackage(pacchetti, { messageCallback() {} });
    for (const [nome, dove] of archivi) py.unpackArchive(await scarica(nome), 'zip', { extractDir: dove });
    return { risultato: await py.runPythonAsync(codice) };
  },
};

let coda = Promise.resolve();
self.onmessage = ({ data }) => {
  if (data.servizio) { const r = domande.get(data.servizio); domande.delete(data.servizio); return r(data); }
  coda = coda.then(async () => {
    try {
      const r = await OPERAZIONI[data.op](data);
      self.postMessage({ n: data.n, ok: true, ...r }, r.uscita ? [r.uscita.buffer] : []);
    } catch (e) {
      self.postMessage({ n: data.n, ok: false, errore: String(e?.stack ?? e) });
    }
  });
};
