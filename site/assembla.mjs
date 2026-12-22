// Assembla il sito statico in site/dist/.
// Uso: node site/assembla.mjs [--app demo/gtk4-demo/dist] [--stato file.json] [--config file.json] [--dist cartella]
// --app: cartella con broadway.js, NOME.js, NOME.wasm. NOME deve comparire in config.json ("app"). Altri file ammessi:
//   *.js        caricatori (per esempio quello di file_packager), eseguiti prima di NOME.js
//   *.data      pacchetti di dati, scaricati all'avvio e contati nella barra
//   il resto    diviso e verificato allo stesso modo, ma scaricato solo se il programma lo chiede (Module.locateFile)
// config.json, "app": "avvio" elenca altri file da scaricare all'avvio in una lingua; "estensioni": true copia anche il ponte,
//   Pyodide e le estensioni (demo/estensioni-prova/prepara.sh, PYO_DIR)
// ASSISTENTE_PROVA=1: attiva il pannello dell'assistente anche se non e' "disponibile". Solo per le prove in locale: scrive in
//   site/dist-prova, che wrangler.jsonc non pubblica. node site/server-prova.mjs --assistente lo serve con il servizio.
// config.json, "indexnow": chiave (pubblica) del file CHIAVE.txt per site/indicizza.mjs; "verifiche": { nome: codice } diventa <meta> nelle home,
//   per i motori che verificano il sito cosi' (docs/indicizzazione.md)
// --stato: chi e' disponibile oggi. Predefinito site/stato-prodotto.json: cambiarlo e' il lancio.
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, extname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { brotliCompressSync, gzipSync } from 'node:zlib';
import { dividi, sha256 } from './dividi.mjs';

const SITO = dirname(fileURLToPath(import.meta.url));
const RADICE = resolve(SITO, '..');
const opzione = (nome, predefinita) => { const i = process.argv.indexOf(`--${nome}`); return i < 0 ? predefinita : resolve(process.argv[i + 1] ?? ''); };
const PROVA = !!process.env.ASSISTENTE_PROVA;
const DIST = opzione('dist', join(SITO, PROVA ? 'dist-prova' : 'dist'));
if (PROVA && DIST === join(SITO, 'dist')) throw new Error('ASSISTENTE_PROVA non puo\' scrivere in site/dist, la cartella da pubblicare');
const LIMITE = 25 * 1024 * 1024; // Cloudflare, per file: docs/pubblicazione-cloudflare.md
const PAGINE = { home: '', extensions: 'extensions/', assistant: 'assistant/', pricing: 'pricing/', faq: 'faq/', browsers: 'browsers/', licenses: 'licenses/', privacy: 'privacy/' };
const STATI = { editor: ['anteprima-tecnica', 'disponibile'], estensioni: ['dimostrazione', 'disponibile'], assistente: ['in-arrivo', 'disponibile'] };

const leggi = (...p) => readFileSync(join(SITO, ...p), 'utf8');
const html = (v) => String(v).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const jsonInHtml = (v) => JSON.stringify(v).replace(/</g, '\\u003c');
const scrivi = (percorso, dati) => {
  mkdirSync(dirname(join(DIST, percorso)), { recursive: true });
  writeFileSync(join(DIST, percorso), dati);
};
// {{chiave}} con escape HTML, {{{chiave}}} senza. Una chiave sconosciuta e' un errore.
const riempi = (modello, valori, grezzo = false) => modello.replace(/\{\{(\{?)([^{}]+)\}?\}\}/g, (tutto, tripla, k) => {
  if (!(k in valori)) throw new Error(`segnaposto sconosciuto: ${tutto}`);
  return tripla || grezzo ? valori[k] : html(valori[k]);
});
const prefissa = (prefisso, o) => Object.fromEntries(Object.entries(o).filter(([, v]) => typeof v === 'string').map(([k, v]) => [prefisso + k, v]));

const cartellaApp = opzione('app', join(RADICE, 'demo/gtk4-demo/dist'));
const config = JSON.parse(readFileSync(opzione('config', join(SITO, 'config.json')), 'utf8'));
const stato = JSON.parse(readFileSync(opzione('stato', join(SITO, 'stato-prodotto.json')), 'utf8'));
for (const [parte, valori] of Object.entries(STATI)) {
  if (!valori.includes(stato[parte])) throw new Error(`stato-prodotto.json: "${parte}" vale "${stato[parte]}", ammessi: ${valori.join(', ')}`);
}
// {{#parte=valore}}...{{/}}: testo che vale solo in quello stato. Non si annidano.
const secondoStato = (testo) => testo.replace(/\{\{#([\w-]+)=([\w-]+)\}\}([\s\S]*?)\{\{\/\}\}/g, (tutto, parte, valore, dentro) => {
  if (!STATI[parte]?.includes(valore)) throw new Error(`stato sconosciuto: ${tutto.slice(0, 60)}`);
  return stato[parte] === valore ? dentro : '';
});
const testi = JSON.parse(secondoStato(leggi('testi.json')));
// dominioAttivo: false finche' il dominio non e' nell'account Cloudflare; il sito sta allora su *.workers.dev e non va indicizzato
const provvisorio = config.dominio === 'example.com' || config.dominioAttivo === false;
if (!/^[\w-]{8,128}$/.test(config.indexnow ?? '') || config.indexnow.includes('_')) throw new Error('config.json, "indexnow": servono da 8 a 128 lettere, cifre o trattini');

const fileApp = readdirSync(cartellaApp);
const wasm = fileApp.filter((f) => f.endsWith('.wasm'));
if (wasm.length !== 1) throw new Error(`${cartellaApp}: atteso un solo .wasm, trovati ${wasm.length}`);
const nomeApp = basename(wasm[0], '.wasm');
const app = config.app[nomeApp];
if (!app) throw new Error(`"${nomeApp}" manca in site/config.json, voce "app"`);
const cartelle = fileApp.filter((f) => !statSync(join(cartellaApp, f)).isFile());
if (cartelle.length) throw new Error(`${cartellaApp}: sottocartelle non gestite: ${cartelle.join(', ')}`);
const caricatori = fileApp.filter((f) => f.endsWith('.js') && ![`${nomeApp}.js`, 'broadway.js'].includes(f));
const binari = fileApp.filter((f) => !f.endsWith('.js'));
const attesi = binari.filter((f) => /\.(wasm|data)$/.test(f));
const attesiIn = (codice) => [...attesi, ...(app.avvio?.[codice] ?? [])];
for (const f of Object.values(app.avvio ?? {}).flat()) if (!binari.includes(f)) throw new Error(`${cartellaApp}: manca ${f}, voce "avvio" di "${nomeApp}" in config.json`);

// Il sito non deve poter dire il falso: uno stato non passa se manca cio' che promette
const disponibile = (parte) => stato[parte] === 'disponibile';
const assistente = config.assistente;
const tradotto = (o) => Object.keys(config.lingue).every((c) => o?.[c]);
const bugie = [
  disponibile('editor') !== !!app.editor && (app.editor
    ? `"${nomeApp}" e' l'editor, ma stato-prodotto.json dice "${stato.editor}": usare "disponibile", o --stato con un altro file per le prove`
    : `editor "disponibile", ma "${nomeApp}" non e' l'editor (config.json, "app", voce "editor")`),
  (disponibile('estensioni') || disponibile('assistente')) && !disponibile('editor') && 'estensioni e assistente non possono essere disponibili senza l\'editor',
  disponibile('estensioni') && !app.estensioni && `estensioni "disponibile", ma "${nomeApp}" non le ha (config.json, "app", voce "estensioni")`,
  disponibile('assistente') && !assistente.modulo && 'assistente "disponibile" senza config.json "assistente.modulo"',
  disponibile('assistente') && !(assistente.fornitore && tradotto(assistente.conservazione) && tradotto(assistente.pagamento)) && 'assistente "disponibile", ma in config.json mancano fornitore, conservazione o pagamento: la pagina privacy promette di dirli prima',
  disponibile('assistente') && !/^https:\/\/[^/]+$/.test(assistente.url ?? '') && 'assistente "disponibile" senza config.json "assistente.url", l\'origine https del servizio pubblicato',
  disponibile('assistente') && !config.piani.some((p) => tradotto(p.nome) && tradotto(p.prezzo)) && 'assistente "disponibile" senza un piano con nome e prezzo in config.json',
].filter(Boolean);
if (bugie.length) throw new Error(`il sito direbbe cose non vere:\n  - ${bugie.join('\n  - ')}`);

rmSync(DIST, { recursive: true, force: true });
mkdirSync(DIST, { recursive: true });

// 1. File dell'app
const conHash = (cartella, nome, dati) => {
  const est = extname(nome);
  const url = `/${cartella}/${basename(nome, est)}.${sha256(dati).slice(0, 16)}${est}`;
  scrivi(url.slice(1), dati);
  return url;
};
const script = [join(cartellaApp, 'broadway.js'), join(RADICE, 'demo/gtk-shell/gtk-shell.js'), ...caricatori.map((f) => join(cartellaApp, f)), join(cartellaApp, `${nomeApp}.js`)]
  .map((f) => conHash('app-files', basename(f), readFileSync(f)));
console.log(`Comprimo ${binari.join(', ')} (brotli 11: la prima volta puo' durare minuti)...`);
const file = {};
for (const f of binari) {
  const nomeParti = (f === wasm[0] ? nomeApp : f).replace(/[^\w.-]/g, '_');
  file[f] = await dividi(readFileSync(join(cartellaApp, f)), nomeParti, { cartella: join(DIST, 'parts'), url: '/parts/' });
}
const byteAvvio = (formato, codice) => attesiIn(codice).reduce((n, f) => n + file[f].formati[formato].byte, 0);

// Una cartella con un hash nel nome: gli import e i fetch relativi continuano a valere. voci: { percorso: dati }
const cartellaConHash = (nome, voci) => {
  const elenco = Object.entries(voci).sort(([a], [b]) => (a < b ? -1 : 1));
  const url = `/${nome}/${sha256(elenco.map(([f, d]) => `${f.replaceAll('\\', '/')} ${sha256(d)}`).join('\n')).slice(0, 16)}/`;
  for (const [f, d] of elenco) scrivi(join(url, f), d);
  return url;
};

// Estensioni: ponte, Pyodide e le wheel che servono. Prima del primo uso si scarica solo il ponte
let cartellaEstensioni = null;
const python = { br: 0, gzip: 0, grezzi: 0 }; // primo uso di un'estensione
if (app.estensioni) {
  const { RUNTIME } = await import('../demo/estensioni-prova/servi.mjs');
  if (!existsSync(join(RUNTIME, 'estensioni.zip'))) throw new Error(`manca ${RUNTIME}: bash demo/estensioni-prova/prepara.sh`);
  const lock = JSON.parse(readFileSync(join(RUNTIME, 'pyodide-lock.json'), 'utf8'));
  const con = (nomi) => { const s = new Set(); const metti = (n) => { if (!s.has(n)) { s.add(n); lock.packages[n].depends.forEach(metti); } }; nomi.forEach(metti); return s; };
  const SUBITO = con(['lxml', 'numpy', 'tinycss2', 'cssselect']), tutti = con([...SUBITO, 'pillow', 'pyparsing', 'scour', 'packaging', 'pyserial']); // come in worker.mjs
  lock.packages = Object.fromEntries(Object.entries(lock.packages).filter(([n]) => tutti.has(n))); // via i pacchetti delle prove
  const prova = (f) => readFileSync(join(RADICE, 'demo/estensioni-prova', f)), ink = (f) => readFileSync(join(RADICE, 'demo/inkscape', f));
  const voci = {
    'ponte-inkscape.mjs': ink('ponte-inkscape.mjs'), 'ponte.css': ink('ponte.css'),
    'estensioni.mjs': prova('estensioni.mjs'), 'worker.mjs': prova('worker.mjs'), 'ponte.py': prova('ponte.py'),
    'runtime/pyodide-lock.json': JSON.stringify(lock),
  };
  for (const f of ['pyodide.mjs', 'pyodide.asm.mjs', 'python_stdlib.zip', ...[...tutti].map((n) => lock.packages[n].file_name)]) voci[`runtime/${f}`] = readFileSync(join(RUNTIME, f));
  const aParti = {};
  for (const f of ['pyodide.asm.wasm', 'estensioni.zip']) aParti[f] = await dividi(readFileSync(join(RUNTIME, f)), f, { cartella: join(DIST, 'parts'), url: '/parts/' });
  voci['parti.mjs'] = `// Generato da assembla.mjs: i file grandi arrivano in parti compresse e verificate, come quelli dell'app
import { scarica, scegliFormato } from '${conHash('assets', 'scarica.js', leggi('statici/scarica.js'))}';
const file = ${JSON.stringify(aParti)};
const cartella = new URL('./runtime/', import.meta.url).href, vera = globalThis.fetch, formato = scegliFormato();
globalThis.fetch = (risorsa, ...altro) => {
  const url = String(risorsa?.url ?? risorsa), nome = url.startsWith(cartella) ? url.slice(cartella.length) : '';
  if (!Object.hasOwn(file, nome)) return vera.call(globalThis, risorsa, ...altro);
  return Promise.resolve(new Response(scarica(file[nome], { formato }), { headers: { 'Content-Type': nome.endsWith('.wasm') ? 'application/wasm' : 'application/octet-stream' } }));
};
`;
  cartellaEstensioni = cartellaConHash('extension-files', voci);
  const subito = new Set([...SUBITO].map((n) => `runtime/${lock.packages[n].file_name}`));
  for (const [f, d] of Object.entries(voci)) {
    if (/\.whl$/.test(f) && !subito.has(f)) continue;
    const chiuso = /\.(whl|zip)$/.test(f), b = Buffer.from(d); // gia' compressi
    python.grezzi += b.length; python.gzip += chiuso ? b.length : gzipSync(b, { level: 9 }).length; python.br += chiuso ? b.length : brotliCompressSync(b).length;
  }
  for (const f of Object.values(aParti)) { python.grezzi += f.byte; python.gzip += f.formati.gzip.byte; python.br += f.formati.br.byte; }
}

// Modulo dell'assistente
let modulo = null;
if (assistente.modulo && (PROVA || disponibile('assistente'))) {
  const base = join(RADICE, assistente.cartella);
  const elenco = assistente.includi.flatMap((c) => readdirSync(join(base, c), { recursive: true }).map((f) => join(c, f))).filter((f) => statSync(join(base, f)).isFile());
  modulo = cartellaConHash('assistant-files', Object.fromEntries(elenco.map((f) => [f, readFileSync(join(base, f))]))) + assistente.modulo;
  if (!existsSync(join(DIST, modulo))) throw new Error(`assistente.modulo: ${assistente.modulo} non e' tra le cartelle incluse`);
}
// Il servizio sta su un'altra origine (assistente.url), che la CSP deve ammettere; nelle prove in locale risponde server-prova.mjs, sulla stessa
const servizio = modulo ? new URL(assistente.servizio ?? '/assistente/v1/turno', PROVA ? 'http://prova' : assistente.url).href.replace(/^http:\/\/prova/, '') : null;
const origineServizio = servizio && /^https:/.test(servizio) ? ` ${new URL(servizio).origin}` : '';

// Uscite vere delle estensioni sull'uccello: genera-esempi.mjs
const ESEMPI = ['flatten', 'fractalize', 'voronoi', 'long-shadow', 'pattern', 'negative', 'number-nodes', 'handles'];

// 2. File statici del sito. L'ordine conta: chi e' importato viene prima di chi importa.
const statici = {};
const lingueSchermate = Object.keys(config.lingue).map((c) => `schermata-${c}.png`); // genera-schermate.mjs
const immagine = (codice) => statici[app.editor ? `schermata-${codice}.png` : 'anteprima.png'];
for (const nome of ['segno.svg', 'icona-180.png', 'icona-192.png', 'icona-512.png', 'icona-maschera-512.png', ...(app.editor ? lingueSchermate : ['anteprima.png']), 'stile.css', 'app.css', 'scarica.js', 'lato.js', 'curva.js', 'app.js', 'sito.js',
  ...ESEMPI.map((e) => `esempi/${e}.svg`)]) {
  if (nome.endsWith('.png')) { statici[nome] = conHash('assets', nome, readFileSync(join(SITO, 'statici', nome))); continue; }
  const testo = leggi('statici', nome).replace(/'\.\/([\w-]+\.js)'/g, (_, f) => {
    if (!statici[f]) throw new Error(`${nome} importa ${f}, non ancora scritto`);
    return `'${statici[f]}'`;
  });
  statici[nome] = conHash('assets', nome, testo);
}
cpSync(join(SITO, 'licenze'), join(DIST, 'licenses'), { recursive: true });

// 3. Pagine
const { uccello: UCCELLO, ala: ALA } = JSON.parse(leggi('disegno.json'));
const estensioni = JSON.parse(leggi('estensioni.json'));
const componenti = JSON.parse(leggi('componenti.json'));
const mb = (n, lang) => (n / 1e6).toLocaleString(lang, { maximumFractionDigits: 0 });
const lingue = Object.entries(config.lingue);

const icone = (codice) => `<link rel="icon" href="${statici['segno.svg']}" type="image/svg+xml">
<link rel="apple-touch-icon" href="${statici['icona-180.png']}">
<link rel="manifest" href="${config.lingue[codice].percorso}/site.webmanifest">`;

function pezziEstensioni(t) {
  const per = (stato) => estensioni.filter((e) => e.stato === stato);
  const nomi = (l) => l.map((e) => html(e.nome)).join(', ');
  const ordine = Object.keys(t.categorie);
  const ignota = estensioni.find((e) => !ordine.includes(e.categoria));
  if (ignota) throw new Error(`categoria senza nome in testi.json: ${ignota.categoria}`);
  const dentro = JSON.parse(leggi('estensioni-editor.json'));
  return {
    estEffetti: String(dentro.provate), estEffettiOk: String(dentro.riuscite),
    estTotale: String(estensioni.length), estOk: String(per('ok').length), estAltre: String(estensioni.length - per('ok').length),
    estCategorie: `<div class="categorie">${ordine.map((c) => {
      const tutte = estensioni.filter((e) => e.categoria === c), ok = tutte.filter((e) => e.stato === 'ok');
      return `<section><h3>${html(t.categorie[c])} <small>${html(t.conteggio.replace('{ok}', ok.length).replace('{tutti}', tutte.length))}</small></h3><ul lang="en">${ok.map((e) => `<li>${html(e.nome)}</li>`).join('')}</ul></section>`;
    }).join('\n')}</div>`,
    estMotivi: Object.entries(t.motivi).map(([k, v]) => {
      const programmi = [...new Set(per(k).map((e) => e.programma).filter(Boolean))].join(', ');
      return `<tr><td>${html(v.replace('{programmi}', programmi))}</td><td lang="en">${nomi(per(k))}</td></tr>`;
    }).join('\n'),
    esempi: ESEMPI.map((e) => `<li><img src="${statici[`esempi/${e}.svg`]}" width="620" height="400" loading="lazy" alt=""><span>${html(t.esempi[e])}</span></li>`).join(''),
  };
}
function pezziPiani(t, codice, p) {
  const v = t.piani;
  const piano = (nome, prezzo, stato, voci, altro = '') => `<section><h2>${html(nome)}</h2><p class="prezzo">${html(prezzo)}</p><p class="stato">${html(stato)}</p><ul>${voci.map((x) => `<li>${html(x)}</li>`).join('')}</ul>${altro}</section>`;
  return [piano(v.editorNome, v.editorPrezzo, v.statoEditor, v.editorVoci, `<p><a class="bottone" href="${p}/app/">${html(t.apri)}</a></p>`),
    ...config.piani.map((x) => piano(x.nome?.[codice] ? `${v.assistenteNome}: ${x.nome[codice]}` : v.assistenteNome, x.prezzo?.[codice] ?? v.daAnnunciare, v.stato,
      [...v.assistenteVoci, ...(x.note?.[codice] ? [x.note[codice]] : [])], `<p><a href="${p}/assistant/">${html(v.comeFunziona)}</a></p>`))].join('\n');
}
const tabellaComponenti = (gruppi, t) => componenti.filter((c) => gruppi.includes(c.gruppo)).map((c) => {
  if (!existsSync(join(SITO, 'licenze', `${c.testo}.txt`))) throw new Error(`manca site/licenze/${c.testo}.txt (${c.nome})`);
  return `<tr><th scope="row"><a href="${html(c.url)}">${html(c.nome)}</a></th><td>${html(c.versione)}</td><td><a href="/licenses/${c.testo}.txt">${html(c.licenza)}</a></td><td>${html(c.patch ? t.si : t.no)}</td></tr>`;
}).join('\n');
// L'offerta riguarda l'editor, gratuito; non l'assistente. Niente valutazioni ne' recensioni: non ne abbiamo
const SITO_WEB = `https://${config.dominio}`;
const datiStrutturati = (codice, lingua, descrizione) => `<script type="application/ld+json">${jsonInHtml({
  '@context': 'https://schema.org', '@graph': [
    { '@type': 'Organization', '@id': `${SITO_WEB}/#organization`, name: config.nome, url: `${SITO_WEB}/`, logo: `${SITO_WEB}${statici['icona-512.png']}`, sameAs: [config.repository] },
    { '@type': 'WebSite', '@id': `${SITO_WEB}/#website`, name: config.nome, url: `${SITO_WEB}/`, inLanguage: lingue.map(([, l]) => l.hreflang), publisher: { '@id': `${SITO_WEB}/#organization` } },
    { '@type': ['SoftwareApplication', 'WebApplication'], '@id': `${SITO_WEB}/#software`, name: config.nome, description: descrizione,
      url: `${SITO_WEB}${lingua.percorso}/`, image: `${SITO_WEB}${immagine(codice)}`, inLanguage: lingua.hreflang,
      applicationCategory: 'DesignApplication', operatingSystem: 'Web browser', browserRequirements: 'WebAssembly JSPI (Chrome or Edge 137+)',
      isAccessibleForFree: true, offers: { '@type': 'Offer', price: 0, priceCurrency: 'USD' },
      license: 'https://www.gnu.org/licenses/gpl-3.0.html', creativeWorkStatus: disponibile('editor') ? 'Published' : 'Technical preview', publisher: { '@id': `${SITO_WEB}/#organization` } },
  ],
})}</script>\n`;

// lastmod: il giorno in cui e' cambiato il contenuto di una pagina (titolo, descrizione, corpo), non quello dell'assemblaggio.
// Le impronte stanno in date-pagine.json, aggiornato solo quando si scrive site/dist; va in git
const FILE_DATE = join(SITO, 'date-pagine.json');
const datePrima = existsSync(FILE_DATE) ? JSON.parse(readFileSync(FILE_DATE, 'utf8')) : {};
const date = {};
const segnaData = (percorso, ...contenuto) => {
  const impronta = sha256(contenuto.join('\n').replace(/\r\n/g, '\n').replace(/\.[0-9a-f]{16}\./g, '.')).slice(0, 16);
  date[percorso] = datePrima[percorso]?.impronta === impronta ? datePrima[percorso] : { impronta, data: new Date().toISOString().slice(0, 10) };
};

for (const [codice, lingua] of lingue) {
  const [altraCodice, altra] = lingue.find(([c]) => c !== codice);
  const t = testi[codice];
  const lang = lingua.hreflang;
  const comuni = {
    nome: config.nome, dominio: config.dominio, repository: config.repository, contatto: config.contatto, ospite: config.ospite,
    lang, p: lingua.percorso, altraLang: altra.hreflang, altraP: altra.percorso, altraCodice,
    app: app.descrizione[codice], uccello: UCCELLO, ala: ALA,
    // Il peso mostrato e' quello di gzip, il formato che scarica Chromium
    mb: mb(byteAvvio('gzip', codice), lang), mbGrezzi: mb(attesiIn(codice).reduce((n, f) => n + file[f].byte, 0), lang),
    mbPython: mb(python.gzip, lang), mbCinese: mb((app.avvio?.zh ?? []).reduce((n, f) => n + file[f].formati.gzip.byte, 0), lang),
    provvisorio: config.nomeProvvisorio ? `<small>${html(t.provvisorio)}</small>` : '',
    componenti: tabellaComponenti(app.gruppi, t), componentiPython: tabellaComponenti(['estensioni'], t),
    ...pezziEstensioni(t), piani: pezziPiani(t, codice, lingua.percorso), icone: icone(codice),
    ogLocale: lingua.locale, ogLocaleAltra: altra.locale, immagine: immagine(codice),
    assistenteFornitore: assistente.fornitore ?? '', assistenteConservazione: assistente.conservazione?.[codice] ?? '', assistentePagamento: assistente.pagamento?.[codice] ?? '',
    // Formula ammessa dalla politica del marchio: docs/nome-e-marchio.md
    avviso: html(t.piede.replace('{nome}', config.nome)).replace('{inkscape}', '<a href="https://inkscape.org/">Inkscape</a>™'),
    ...prefissa('t:', t), ...prefissa('altra:', testi[altraCodice]), ...prefissa('a:', statici),
  };
  const alternate = (slug) => [...lingue.map(([, l]) => [l.hreflang, l.percorso]), ['x-default', '']]
    .map(([h, p]) => `<link rel="alternate" hreflang="${h}" href="https://${html(config.dominio)}${p}/${slug}">`).join('\n');

  for (const [pagina, slug] of Object.entries(PAGINE)) {
    const sorgente = secondoStato(leggi('pagine', codice, `${pagina}.html`));
    const [, testata, corpo] = sorgente.match(/^<!--(\{.*\})-->\r?\n([\s\S]*)$/);
    const meta = JSON.parse(testata);
    const qui = Object.fromEntries(Object.keys(PAGINE).map((k) => [`qui:${k}`, k === pagina ? ' aria-current="page"' : '']));
    const titolo = riempi(meta.titolo, comuni, true), descrizione = riempi(meta.descrizione, comuni, true), contenuto = riempi(corpo, comuni);
    segnaData(`${lingua.percorso}/${slug}`, titolo, descrizione, contenuto);
    scrivi(`${lingua.percorso.slice(1)}/${slug}index.html`.replace(/^\//, ''), riempi(leggi('pagine/base.html'), {
      ...comuni, ...qui, pagina, slug,
      titolo, descrizione,
      strutturati: pagina === 'home' ? Object.entries(config.verifiche ?? {}).map(([k, v]) => `<meta name="${html(k)}" content="${html(v)}">\n`).join('') + datiStrutturati(codice, lingua, descrizione) : '',
      alternate: alternate(slug), corpo: contenuto,
      lingue: lingue.map(([c, l]) => `<a href="${l.percorso}/${slug}" lang="${l.hreflang}" hreflang="${l.hreflang}" data-lingua="${c}"${c === codice ? ' aria-current="true"' : ''}>${html(l.nome)}</a>`).join(''),
    }));
  }

  const ta = Object.fromEntries(Object.entries(t.app).map(([k, v]) => [k, v.replace('{app}', app.descrizione[codice]).replace('{contatto}', config.contatto).replaceAll('{nome}', config.nome)]));
  const titoloApp = app.editor ? ta.titolo : `${app.titolo[codice]} – ${config.nome}`, descrizioneApp = app.editor ? ta.descrizione : `${config.nome}: ${app.descrizione[codice]}`;
  if (app.editor) segnaData(`${lingua.percorso}/app/`, titoloApp, descrizioneApp, ta.presentazione);
  scrivi(`${lingua.percorso.slice(1)}/app/index.html`.replace(/^\//, ''), riempi(leggi('pagine/app.html'), {
    ...comuni, ...prefissa('ta:', ta), nota: ta.nota,
    // Solo l'editor va indicizzato: le altre app sono prove
    titolo: titoloApp, descrizione: descrizioneApp, robots: app.editor ? '' : '<meta name="robots" content="noindex">\n', presentazione: app.editor ? `<p class="nota">${html(ta.presentazione)}</p>` : '', alternate: alternate('app/'),
    dati: jsonInHtml({ testi: ta, file, attesi: attesiIn(codice), script, browsers: `${lingua.percorso}/browsers/`,
      env: { ...app.env, ...(app.editor ? { INKSCAPE_PRODUCT_NAME: config.nome, INKSCAPE_PRODUCT_SOURCE: config.repository } : {}) }, modulo, servizio, estensioni: cartellaEstensioni, privacy: `${lingua.percorso}/privacy/` }),
  }));
  const icona = (nome, lato, scopo) => ({ src: statici[nome], sizes: `${lato}x${lato}`, type: 'image/png', purpose: scopo });
  scrivi(`${lingua.percorso.slice(1)}/site.webmanifest`.replace(/^\//, ''), JSON.stringify({
    name: config.nome, short_name: config.nome, lang, id: '/app/', start_url: `${lingua.percorso}/app/`, scope: '/', display: 'standalone',
    background_color: '#ffc61a', theme_color: '#ffc61a',
    icons: [icona('icona-192.png', 192, 'any'), icona('icona-512.png', 512, 'any'), icona('icona-maschera-512.png', 512, 'maskable')],
  }, null, 1));
}
if (DIST === join(SITO, 'dist')) writeFileSync(FILE_DATE, `${JSON.stringify(date, null, 1)}\n`);
const indirizzi = [...Object.values(PAGINE), ...(app.editor ? ['app/'] : [])].flatMap((slug) => lingue.map(([, l]) => [slug, l]));
scrivi('sitemap.xml', `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">
${indirizzi.map(([slug, l]) => `<url><loc>https://${html(config.dominio)}${l.percorso}/${slug}</loc><lastmod>${date[`${l.percorso}/${slug}`].data}</lastmod>${[...lingue.map(([, x]) => [x.hreflang, x.percorso]), ['x-default', '']]
    .map(([h, p]) => `<xhtml:link rel="alternate" hreflang="${h}" href="https://${html(config.dominio)}${p}/${slug}"/>`).join('')}</url>`).join('\n')}
</urlset>
`);
scrivi('robots.txt', `User-agent: *
Allow: /

Sitemap: https://${config.dominio}/sitemap.xml
`);
scrivi(`${config.indexnow}.txt`, config.indexnow); // IndexNow: site/indicizza.mjs
scrivi('404.html', `<!doctype html>
<html lang="en">
<meta charset="utf-8"><meta name="robots" content="noindex"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="color-scheme" content="light dark">
<title>404 – ${html(config.nome)}</title>
<link rel="icon" href="${statici['segno.svg']}" type="image/svg+xml"><link rel="stylesheet" href="${statici['stile.css']}">
<body class="pagina-404"><main>
${riempi(leggi('pagine/404.html'), { uccello: UCCELLO })}</main></body>
</html>
`);

// 4. Intestazioni. Ogni nome in /assets, /app-files, /extension-files, /assistant-files e /parts contiene un hash: la copia in cache non scade.
// Regole che si sovrappongono si sommano con una virgola: qui nessuna intestazione e' ripetuta.
scrivi('_headers', `/*
  X-Content-Type-Options: nosniff
  Referrer-Policy: strict-origin-when-cross-origin
${provvisorio ? '  X-Robots-Tag: noindex\n' : ''}  Content-Security-Policy: default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; connect-src 'self'${origineServizio}; manifest-src 'self'; worker-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'
${config.isolamento ? '  Cross-Origin-Opener-Policy: same-origin\n  Cross-Origin-Embedder-Policy: require-corp\n' : ''}
/assets/*
  Cache-Control: public, max-age=31536000, immutable

/app-files/*
  Cache-Control: public, max-age=31536000, immutable

/extension-files/*
  Cache-Control: public, max-age=31536000, immutable

/assistant-files/*
  Cache-Control: public, max-age=31536000, immutable

# Gia' compresse da noi: senza un tipo esplicito, workerd in locale le ricomprimeva
/parts/*
  Content-Type: application/octet-stream
  Cache-Control: public, max-age=31536000, immutable, no-transform
`);

// 5. Configurazione di Wrangler, generata per avere nome e dominio in un posto solo
if (DIST === join(SITO, 'dist')) writeFileSync(join(SITO, 'wrangler.jsonc'), `// Generato da assembla.mjs: modificare config.json, non questo file.
${JSON.stringify({
    $schema: 'https://unpkg.com/wrangler/config-schema.json',
    name: config.worker,
    compatibility_date: '2026-12-21',
    send_metrics: false,
    workers_dev: provvisorio,
    preview_urls: false,
    assets: { directory: './dist', html_handling: 'auto-trailing-slash', not_found_handling: '404-page' },
    ...(provvisorio ? {} : { routes: [{ pattern: config.dominio, custom_domain: true }] }),
  }, null, 2)}
`);

// 6. Manifesto e controllo dei limiti
const tutti = readdirSync(DIST, { recursive: true }).map((f) => join(DIST, f)).filter((f) => statSync(f).isFile());
const voci = tutti.map((f) => {
  const dati = readFileSync(f);
  const nome = relative(DIST, f).replaceAll('\\', '/');
  if (dati.length > LIMITE) throw new Error(`${nome}: ${dati.length} byte, oltre il limite di 25 MiB`);
  return nome.endsWith('.part') ? { nome, byte: dati.length }
    : { nome, byte: dati.length, br: brotliCompressSync(dati).length, gzip: gzipSync(dati, { level: 9 }).length };
});
const somma = (scelte, k) => scelte.reduce((s, v) => s + (v[k] ?? v.byte), 0);
const daApp = voci.filter((v) => script.includes(`/${v.nome}`));
const manifesto = {
  app: nomeApp,
  stato,
  binari: Object.fromEntries(Object.entries(file).map(([k, f]) => [k, { byte: f.byte, sha256: f.sha256, br: f.formati.br.byte, gzip: f.formati.gzip.byte, partiBr: f.formati.br.parti.length, partiGzip: f.formati.gzip.parti.length, avvio: attesi.includes(k) }])),
  file: voci.length, byteCaricati: somma(voci, 'byte'),
  provaAssistente: PROVA || undefined,
  // primo avvio, per lingua: binari e script; python: in piu' alla prima estensione
  scaricoApp: Object.fromEntries(lingue.map(([c]) => [c, { grezzi: attesiIn(c).reduce((n, f) => n + file[f].byte, 0) + somma(daApp, 'byte'), br: byteAvvio('br', c) + somma(daApp, 'br'), gzip: byteAvvio('gzip', c) + somma(daApp, 'gzip') }])),
  python,
  voci,
};
scrivi('manifest.json', JSON.stringify(manifesto, null, 1));
console.log(`${relative(RADICE, DIST).replaceAll('\\', '/')}: ${manifesto.file + 1} file, ${(manifesto.byteCaricati / 1e6).toFixed(1)} MB. Stato: ${Object.entries(stato).map((x) => x.join('=')).join(', ')}`);
for (const [k, f] of Object.entries(manifesto.binari)) console.log(`${k}: ${f.byte} byte; brotli ${f.br} in ${f.partiBr} parti; gzip ${f.gzip} in ${f.partiGzip} parti${f.avvio ? '' : ' (su richiesta)'}`);
