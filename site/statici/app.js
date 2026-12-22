// Pagina dell'app: controlla il browser, scarica wasm e dati con avanzamento, avvia il programma.
import { scarica, scegliFormato } from './scarica.js';
import * as lato from './lato.js';

// file: { "nome.wasm": voce, "nome.data": voce, ... }; attesi: quelli scaricati all'avvio, contati nella barra
const { testi: T, file, attesi, script, browsers, env, modulo, servizio, estensioni, privacy } = JSON.parse(document.getElementById('dati').textContent);
const $ = (id) => document.getElementById(id);
const pannello = $('gtk-loading');
const tratto = pannello.querySelector('.fatto');
const mb = (n) => (n / 1e6).toLocaleString(document.documentElement.lang, { minimumFractionDigits: 1, maximumFractionDigits: 1 });

let fermo = false;
function mostraErrore(titolo, testo, { dettagli, link } = {}) {
  if (fermo) return; // conta il primo errore, gli altri sono conseguenze
  fermo = true;
  if (dettagli) console.error(dettagli);
  let azione;
  if (link) azione = Object.assign(document.createElement('a'), { href: link[0], textContent: link[1] });
  else {
    azione = Object.assign(document.createElement('button'), { type: 'button', textContent: T.riprova });
    azione.addEventListener('click', () => location.reload());
  }
  if (!pannello.isConnected) { // il programma era gia' partito
    const d = document.createElement('dialog');
    const h = Object.assign(document.createElement('h1'), { textContent: titolo });
    const p = Object.assign(document.createElement('p'), { textContent: testo });
    const a = Object.assign(document.createElement('p'), { className: 'azioni' });
    a.append(azione);
    d.append(h, p, a);
    lato.isola(d); // altrimenti broadway.js annulla Invio e Spazio sul bottone
    document.body.append(d);
    d.showModal();
    return;
  }
  pannello.classList.add('errore');
  $('stato').textContent = titolo;
  $('testo').textContent = testo;
  $('testo').setAttribute('role', 'alert');
  $('azioni').prepend(azione);
  if (dettagli) {
    $('dettagli').hidden = false;
    $('dettagli').querySelector('pre').textContent = String(dettagli?.stack ?? dettagli);
  }
}
lato.configura({ modulo, lingua: document.documentElement.lang, testi: T });
function erroreAvvio(e) {
  if (pannello.isConnected) return mostraErrore(T.erroreAvvioTitolo, T.erroreAvvio, { dettagli: e });
  // Programma avviato: un errore qualunque nella pagina (rete, permesso negato) non vuol dire che sia caduto
  if (!(e instanceof WebAssembly.RuntimeError || (WebAssembly.SuspendError && e instanceof WebAssembly.SuspendError))) return console.error(e);
  // La pagina di Inkscape ha la sua schermata, con i file salvati e le copie automatiche
  if (globalThis.inkscapePage) inkscapePage.crashed(); else mostraErrore(T.crashTitolo, T.crash, { dettagli: e });
}

const formato = scegliFormato();
const totale = attesi.reduce((s, n) => s + file[n].formati[formato].byte, 0);
const ricevuti = {};
function avanzamento(nome, byte) {
  ricevuti[nome] = byte;
  const fatti = Object.values(ricevuti).reduce((a, b) => a + b, 0);
  $('barra').value = fatti / totale;
  tratto.setAttribute('stroke-dashoffset', 100 * (1 - fatti / totale));
  $('quanto').textContent = T.avanzamento.replace('{fatti}', mb(fatti)).replace('{totale}', mb(totale));
  if (fatti === totale && !fermo) $('stato').textContent = T.avvio;
}

const caricaScript = (src) => new Promise((ok, ko) => {
  const s = Object.assign(document.createElement('script'), { src, onload: ok, onerror: () => ko(new Error(src)) });
  document.head.append(s);
});

async function avvia() {
  // Per assistente/pagina/monta.mjs, che lato.js carica alla prima apertura del pannello
  globalThis.assistenteConfig = { servizio, estensioni, privacy };
  // Il codice generato da Emscripten chiama fetch() sul wasm (e lo compila mentre arriva, instantiateStreaming)
  // e sui pacchetti .data. Gli si risponde con le parti ricomposte: la cartella finta non esiste sul server.
  const cartella = new URL('/app-files/virtual/', location).href;
  const fetchVera = globalThis.fetch;
  globalThis.fetch = (risorsa, ...altro) => {
    const url = String(risorsa?.url ?? risorsa);
    if (!url.startsWith(cartella)) return fetchVera(risorsa, ...altro);
    if (fermo) return Promise.reject(new Error('avvio interrotto'));
    const nome = decodeURIComponent(url.slice(cartella.length));
    if (!Object.hasOwn(file, nome)) return Promise.reject(new Error(`file non previsto: ${nome}`));
    const allAvvio = attesi.includes(nome);
    const flusso = scarica(file[nome], {
      formato,
      avanzamento: allAvvio ? (byte) => avanzamento(nome, byte) : undefined,
      // I file chiesti piu' tardi li gestisce il programma: il loro errore arriva dal flusso
      errore: allAvvio ? (e) => mostraErrore(T.erroreReteTitolo, T.erroreRete, { dettagli: e }) : undefined,
    });
    return Promise.resolve(new Response(flusso, { headers: { 'Content-Type': nome.endsWith('.wasm') ? 'application/wasm' : 'application/octet-stream' } }));
  };

  const [broadway, guscio, ...programma] = script; // programma: caricatori dei dati, poi l'app
  try {
    await caricaScript(broadway);
    await caricaScript(guscio); // dichiara Module
  } catch (e) {
    return mostraErrore(T.erroreReteTitolo, T.erroreRete, { dettagli: e });
  }
  Module.locateFile = (nome) => cartella + encodeURIComponent(nome);
  Module.preRun.push(() => Object.assign(ENV, env));
  Module.onAbort = (e) => { if (pannello.isConnected || !globalThis.inkscapePage) mostraErrore(...(pannello.isConnected ? [T.erroreAvvioTitolo, T.erroreAvvio] : [T.crashTitolo, T.crash]), { dettagli: e }); };
  addEventListener('error', (e) => erroreAvvio(e.error ?? e.message));
  addEventListener('unhandledrejection', (e) => erroreAvvio(e.reason));
  new MutationObserver((_, o) => { if (!pannello.isConnected) { o.disconnect(); lato.mostra(); } }).observe(document.body, { childList: true });
  try {
    for (const s of programma) {
      // Il programma e' l'ultimo: prima, il ponte verso le estensioni. Pyodide si scarica solo al primo uso
      if (estensioni && s === programma.at(-1)) (await import(`${estensioni}ponte-inkscape.mjs`)).installaPonte(Module, { estensioni: './' });
      await caricaScript(s);
    }
  } catch (e) { mostraErrore(T.erroreReteTitolo, T.erroreRete, { dettagli: e }); }
}

if (typeof WebAssembly !== 'object' || !('Suspending' in WebAssembly) || !('promising' in WebAssembly)) {
  mostraErrore(T.noJspiTitolo, T.noJspi, { link: [browsers, T.noJspiLink] });
} else {
  avvia();
}
