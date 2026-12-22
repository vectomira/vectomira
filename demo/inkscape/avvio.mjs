// Avvia la pagina di prova di Inkscape: programma, estensioni Python e, se chiesto, pannello dell'assistente.
//   ?lang=zh               interfaccia in cinese (predefinita: inglese)
//   ?assistente            pannello dell'assistente aperto; ?assistente=chiuso solo la barra; ?livello=rapido|equilibrato|massimo.
//                          Il servizio deve stare sulla stessa origine: node assistente/servizio/avvia-locale.mjs
//   ?file=/VIA.svg=URL     copia prima un file della stessa origine nel filesystem virtuale; si ripete
//   ?arg=/VIA.svg          argomento della riga di comando, per esempio un file da aprire; si ripete
//   ?env=NOME=VALORE       aggiunge o cambia una variabile d'ambiente (diagnosi)
//   ?selettore=gtk         finestre dei file di GTK sul filesystem virtuale al posto di quelle della pagina
// Le estensioni vogliono Pyodide: demo/estensioni-prova/servi.mjs o avvia-locale.mjs, non demo/serve.mjs.
const $ = (id) => document.getElementById(id), query = new URLSearchParams(location.search);
const T = {
  en: { carico: 'Loading…', titolo: 'Assistant', apri: 'Open the assistant', chiudi: 'Close', larghezza: 'Panel width', assistenteCarico: 'Loading the assistant…', assistenteErrore: 'The assistant could not start. Close this panel and open it again.' },
  zh: { carico: '正在加载…', titolo: '助手', apri: '打开助手', chiudi: '关闭', larghezza: '面板宽度', assistenteCarico: '正在加载助手…', assistenteErrore: '助手无法启动。请关闭面板后重新打开。' },
};
const lingua = query.get('lang')?.startsWith('zh') ? 'zh' : 'en', testi = T[lingua];
document.documentElement.lang = lingua === 'zh' ? 'zh-Hans' : 'en';
$('stato').textContent = testi.carico;

if (query.has('assistente')) { // prima di broadway.js: lato.js cambia window.innerWidth
  const lato = await import('../../site/statici/lato.js');
  $('titolo-assistente').textContent = testi.titolo;
  for (const [id, t] of [['apri-assistente', testi.apri], ['chiudi-assistente', testi.chiudi], ['bordo', testi.larghezza]]) { $(id).setAttribute('aria-label', t); $(id).title = t; }
  globalThis.assistenteConfig = { servizio: '/assistente/v1/turno', estensioni: '/demo/estensioni-prova/', consenso: false, livello: query.get('livello') ?? undefined };
  lato.configura({ modulo: new URL('../../assistente/pagina/monta.mjs', import.meta.url).href, lingua: document.documentElement.lang, testi });
  addEventListener('assistente-pronto', async ({ detail }) => {
    // il pannello ha appena ristretto la finestra: l'intera pagina torna in vista
    await new Promise((ok) => setTimeout(ok, 400));
    await inkscapeAssistant.request('action', '', '', '', 'canvas-zoom-page', '', 'restore').catch(console.error);
    Object.assign(globalThis, { motore: detail.motore, assistente: detail.assistente }); document.body.dataset.assistente = 'pronto';
  });
  new MutationObserver((_, o) => { if (!$('gtk-loading')) { o.disconnect(); lato.mostra(); if (query.get('assistente') !== 'chiuso') lato.apri(); } }).observe(document.body, { childList: true });
}

const file = await Promise.all(query.getAll('file').map(async (coppia) => {
  const [via, ...url] = coppia.split('='), indirizzo = new URL(url.join('='), location.href);
  if (indirizzo.origin !== location.origin) throw new Error(`altra origine: ${indirizzo}`);
  return [via, new Uint8Array(await (await fetch(indirizzo)).arrayBuffer())];
}));
// L'indirizzo dei NOSTRI sorgenti sta solo in site/config.json: finche' e' un segnaposto, site/pubblica.mjs non da' il via
const { repository } = await (await fetch('../../site/config.json')).json();
const carica = (src) => new Promise((ok, ko) => document.head.append(Object.assign(document.createElement('script'), { src, onload: ok, onerror: () => ko(new Error(src)) })));
await carica('dist/broadway.js');
await carica('../gtk-shell/gtk-shell.js'); // dichiara Module
Module.locateFile = (nome) => `dist/${nome}`;
Module.preRun.push(() => {
  // Motivi di ogni variabile: docs/patch-note/inkscape-avvio.md. GC: docs/patch-note/integrazione.md
  Object.assign(ENV, { INKSCAPE_DATADIR: '/usr/share', INKSCAPE_PROFILE_DIR: '/home/web_user/inkscape', INKSCAPE_APP_ID_TAG: 'web', INKSCAPE_PRODUCT_SOURCE: repository, _INKSCAPE_GC: 'enable' });
  for (const coppia of query.getAll('env')) {
    const [nome, ...valore] = coppia.split('=');
    ENV[nome] = valore.join('=');
  }
  if (!file.length) return;
  Module.addRunDependency('file');
  for (const [via, dati] of file) { FS.mkdirTree(via.slice(0, via.lastIndexOf('/')) || '/'); FS.writeFile(via, dati); }
  Promise.all(file.map(([, dati]) => inkscapeLanguage.ready(dati))).finally(() => Module.removeRunDependency('file'));
});
await carica('caratteri.js');
await carica('lingua.js');
await carica('pagina.js');
if (query.get('selettore') === 'gtk') { delete inkscapePage.chooseOpen; delete inkscapePage.chooseSave; }
const { installaPonte } = await import('./ponte-inkscape.mjs'); // il C++ cerca globalThis.inkscapeExtensions al primo uso
installaPonte(Module);
for (const s of ['dati.js', 'estensioni.js', 'inkscape.js']) await carica(`dist/${s}`);
