// Prova sistematica, eseguita nella pagina: ogni estensione con i parametri predefiniti sui documenti di prova.
const xmlValido = (testo, radice) => {
  const d = new DOMParser().parseFromString(testo, 'application/xml');
  return !d.querySelector('parsererror') && (!radice || d.documentElement.localName === radice);
};
const byte = async (via) => {
  const r = await fetch(via);
  if (!r.ok) throw new Error(`${via}: HTTP ${r.status}`);
  return new Uint8Array(await r.arrayBuffer());
};
const datiDi = (nome) => byte(nome.startsWith('upstream/') ? `runtime/dati-prova/${nome.slice(9)}` : `svg/${nome}`);
const testo = (b) => new TextDecoder().decode(b);
const base64 = (b) => { let s = ''; for (let i = 0; i < b.length; i += 32768) s += String.fromCharCode(...b.subarray(i, i + 32768)); return btoa(s); };
// quanto serve a confronto-nativo.py per ripetere la stessa esecuzione con un processo Python vero
const perConfronto = (p, ingresso, nomeIngresso) => (p.r.fuoriTempo ? [] : [{
  svg: p.svg, argv: p.r.argv, nomeIngresso, codice: p.r.codiceUscita, stderr: p.r.stderr, ingresso: base64(ingresso), uscita: base64(p.r.uscita),
}]);
const TEMPO_MASSIMO = 60_000;

// Si prova senza selezione e poi con selezioni sempre piu' specifiche, finche' l'estensione modifica il documento.
const SELEZIONI = {
  semplice: [[], ['aperto'], ['rettangolo'], ['chiuso', 'aperto'], ['stella', 'aperto'], ['testo'], ['livello1']],
  composto: [[], ['aperto'], ['rettangolo'], ['chiuso', 'aperto'], ['testo'], ['gruppo'], ['immagine']],
};

export function esitoEffetto(r) {
  const mancante = /No module named '([\w.]+)'/.exec(r.stderr);
  const programma = r.chiamate.at(-1)?.programma.split('/').at(-1);
  if (r.fuoriTempo) return { classe: 'errore', dettaglio: `oltre ${TEMPO_MASSIMO / 1000} s` };
  if (r.codiceUscita !== 0 || r.eccezione) {
    if (mancante) return { classe: 'dipendenza', dettaglio: mancante[1] };
    if (/CommandNotFound|Can not find the command/.test(r.stderr) && programma) {
      return { classe: programma === 'inkscape' ? 'inkscape' : 'programma', dettaglio: programma };
    }
    if (/name 'wintypes'/.test(r.stderr)) return { classe: 'windows', dettaglio: 'API di stampa di Windows' };
    if (r.eccezione && programma) return { classe: programma === 'inkscape' ? 'inkscape' : 'programma', dettaglio: `${programma} (poi ${r.eccezione})` };
    const righe = r.stderr.trim().split('\n');
    return r.eccezione ? { classe: 'errore', dettaglio: righe.at(-1) } : { classe: 'messaggio', dettaglio: righe.join(' ') };
  }
  // riuscita apparente: il programma esterno mancava e l'estensione ha taciuto
  if (programma) return { classe: programma === 'inkscape' ? 'inkscape' : 'programma', dettaglio: `${programma} (nessun errore segnalato)` };
  if (r.byteUscita && !xmlValido(r.svgUscita, 'svg')) return { classe: 'errore', dettaglio: 'uscita non XML' };
  if (r.modificato) return { classe: 'ok', dettaglio: r.stderr.trim() };
  if (r.collegamenti?.length) return { classe: 'ok', dettaglio: `pagina da aprire: ${r.collegamenti[0]}` };
  if (r.fileCreati.length) return { classe: 'ok', dettaglio: `file creati: ${r.fileCreati.length}` };
  return { classe: 'invariato', dettaglio: r.stderr.trim() };
}

export async function lancia(ponte, file, argomenti, ingresso) {
  let timer;
  const scaduto = new Promise((ok) => { timer = setTimeout(() => ok('scaduto'), TEMPO_MASSIMO); });
  const r = await Promise.race([ponte.eseguiEstensione(file, { documento: '/documento/prova.svg', ...argomenti }, ingresso), scaduto]);
  clearTimeout(timer);
  if (r !== 'scaduto') return r;
  ponte.chiedi('memoria').catch(() => {});
  ponte.annulla();
  return { fuoriTempo: true, stderr: '', chiamate: [], fileCreati: [], argv: [], byteUscita: 0 };
}

const riga = ({ uscita, svgUscita, ...r }) => r; // per il registro: tutto tranne i dati

async function provaSu(ponte, file, nomeSvg, ingresso, argomenti) {
  const r = await lancia(ponte, file, argomenti, ingresso);
  r.modificato = r.byteUscita > 0 && !(await ponte.chiedi('uguali', { a: ingresso, b: r.uscita })).uguali;
  return { svg: nomeSvg, selezione: argomenti.selezione ?? [], ...esitoEffetto(r), r, ingresso };
}

const ORDINE = ['ok', 'invariato', 'messaggio', 'inkscape', 'programma', 'windows', 'dipendenza', 'errore'];

export async function provaEffetto(ponte, est, documenti, caso) {
  const prove = [], noti = new Set(est.parametri.map((p) => p.nome));
  const parametri = Object.fromEntries(Object.entries(est.preimpostazioni[0] ?? {}).filter(([k]) => noti.has(k)));
  for (const [nome, dati] of Object.entries(documenti)) {
    for (const selezione of est.tipo === 'template' ? [[]] : SELEZIONI[nome]) {
      const p = await provaSu(ponte, est.file, nome, dati, { selezione, parametri, seme: 1 });
      prove.push(p);
      if (p.classe === 'ok' || est.senzaDocumento) break;
    }
  }
  const migliore = (l) => l.reduce((a, b) => (ORDINE.indexOf(b.classe) < ORDINE.indexOf(a.classe) ? b : a));
  let scelta = migliore(prove), mirato = false;
  if (caso) {
    const file = Object.fromEntries(await Promise.all(Object.entries(caso.file ?? {}).map(async ([dove, da]) => [dove, await datiDi(da)])));
    const p = await provaSu(ponte, est.file, caso.svg, await datiDi(caso.svg), { selezione: caso.selezione, parametri: caso.parametri, file, seme: 1 });
    prove.push(p);
    if (p.classe !== 'errore' || scelta.classe !== 'ok') { scelta = p; mirato = true; }
  }
  return {
    file: est.file, id: est.id, nome: est.nome, tipo: est.tipo, script: est.script, classe: scelta.classe, dettaglio: scelta.dettaglio,
    svg: scelta.svg, selezione: scelta.selezione, mirato, parametri: mirato ? caso.parametri : undefined, tempoMs: scelta.r.tempoMs,
    // eccezioni viste in altri tentativi: restano visibili nella tabella
    altreEccezioni: [...new Set(prove.filter((p) => p !== scelta && p.classe === 'errore').map((p) => `${p.svg} [${p.selezione}]: ${p.dettaglio}`))],
    prove: prove.map(({ r, ingresso, ...p }) => ({ ...p, ...riga(r) })),
    confronto: perConfronto(scelta, scelta.ingresso, 'ink_ext_ingresso.svg'),
  };
}

// pHYs a 96 dpi: i PNG esportati da Inkscape lo hanno, quelli del canvas no
function conRisoluzione(png) {
  const pezzo = new Uint8Array(21), v = new DataView(pezzo.buffer);
  v.setUint32(0, 9); pezzo.set([0x70, 0x48, 0x59, 0x73], 4); v.setUint32(8, 3780); v.setUint32(12, 3780); pezzo[16] = 1;
  let crc = ~0;
  for (const b of pezzo.subarray(4, 17)) { crc ^= b; for (let k = 0; k < 8; k++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0); }
  v.setUint32(17, ~crc);
  const fine = 33, tutto = new Uint8Array(png.length + 21); // firma (8) + IHDR (25)
  tutto.set(png.subarray(0, fine)); tutto.set(pezzo, fine); tutto.set(png.subarray(fine), fine + 21);
  return tutto;
}

const firma = (b, ...v) => v.every((x, i) => b[i] === x);
const VERIFICHE = { // formato -> controllo del file prodotto
  '.dxf': (b) => /EOF\s*$/.test(testo(b)) && testo(b).includes('ENTITIES'),
  '.gpl': (b) => testo(b).startsWith('GIMP Palette'),
  '.hpgl': (b) => /IN;/.test(testo(b)) && /PD/.test(testo(b)),
  '.html': (b) => /<canvas/.test(testo(b)),
  '.zip': (b) => firma(b, 0x50, 0x4b, 3, 4),
  '.tar': (b) => testo(b.slice(257, 262)) === 'ustar',
  '.svg': (b) => xmlValido(testo(b), 'svg'),
  '.sif': (b) => xmlValido(testo(b), 'canvas'),
  '.jpg': (b) => firma(b, 0xff, 0xd8, 0xff),
  '.png': (b) => firma(b, 0x89, 0x50, 0x4e, 0x47),
  '.tiff': (b) => firma(b, 0x49, 0x49, 42) || firma(b, 0x4d, 0x4d, 0, 42),
  '.webp': (b) => firma(b, 0x52, 0x49, 0x46, 0x46),
};

async function pngDi(svg) { // quello che Inkscape passerebbe a un'estensione raster
  const img = new Image();
  img.src = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
  await img.decode();
  const c = new OffscreenCanvas(img.naturalWidth, img.naturalHeight);
  c.getContext('2d').drawImage(img, 0, 0);
  return conRisoluzione(new Uint8Array(await (await c.convertToBlob({ type: 'image/png' })).arrayBuffer()));
}

export async function provaConversione(ponte, est, documenti, ingressi, caso) {
  let lista;
  if (est.tipo === 'input') {
    lista = await Promise.all(ingressi[est.file].map(async (f) => [f, await byte(`runtime/dati-prova/${f}`), `ingresso${est.estensione}`]));
  } else if (est.raster && !est.file.includes('scour')) {
    lista = await Promise.all(Object.entries(documenti).map(async ([n, d]) => [`${n}.png`, await pngDi(d), 'ingresso.png']));
  } else {
    const base = caso ? [[caso.svg, await datiDi(caso.svg)]] : [...Object.entries(documenti), ['senza-testo', await datiDi('senza-testo.svg')]];
    lista = base.map(([n, d]) => [n, d, 'ink_ext_ingresso.svg']);
  }
  const prove = [], confronto = [];
  for (const [nome, dati, nomeIngresso] of lista) {
    const r = await lancia(ponte, est.file, { nomeIngresso, seme: 1 }, dati);
    r.modificato = true;
    let e = esitoEffetto({ ...r, byteUscita: 0 });
    if (e.classe === 'ok') {
      const buono = est.tipo === 'output' ? VERIFICHE[est.estensione]?.(r.uscita) : xmlValido(r.svgUscita, 'svg');
      e = buono ? { classe: 'ok', dettaglio: `${r.byteUscita} byte${r.stderr ? `; messaggio: ${r.stderr.trim().split('\n')[0]}` : ''}` }
        : { classe: 'errore', dettaglio: `uscita di ${r.byteUscita} byte non riconosciuta` };
    }
    const p = { svg: nome, selezione: [], ...e, r };
    prove.push(p);
    confronto.push(...perConfronto(p, dati, nomeIngresso));
  }
  // qui conta il caso peggiore: un convertitore che riesce su un file solo non e' a posto
  const scelta = prove.reduce((a, b) => (ORDINE.indexOf(b.classe) > ORDINE.indexOf(a.classe) ? b : a));
  const riuscite = prove.filter((p) => p.classe === 'ok').length;
  return {
    file: est.file, id: est.id, nome: est.nome, tipo: est.tipo, script: est.script, classe: scelta.classe, dettaglio: scelta.dettaglio,
    svg: prove.map((p) => p.svg).join(', '), selezione: [], riuscite: `${riuscite}/${prove.length}`, tempoMs: scelta.r.tempoMs, altreEccezioni: [],
    prove: prove.map(({ r, ...p }) => ({ ...p, ...riga(r) })), confronto,
  };
}

export async function provaTutte(ponte, { casi, ingressi }, avanza = () => {}) {
  const documenti = { semplice: await byte('svg/semplice.svg'), composto: await byte('svg/composto.svg') };
  const risultati = [];
  for (const est of await ponte.catalogo()) {
    avanza(est.file);
    if (est.interprete !== 'python') {
      risultati.push({ file: est.file, id: est.id, nome: est.nome, tipo: est.tipo, script: est.script, classe: 'xslt', dettaglio: 'la esegue Inkscape con libxslt', svg: '', selezione: [], altreEccezioni: [], prove: [], confronto: [] });
    } else if (est.tipo === 'effect' || est.tipo === 'template') {
      risultati.push(await provaEffetto(ponte, est, documenti, casi[est.file]));
    } else risultati.push(await provaConversione(ponte, est, documenti, ingressi, casi[est.file]));
  }
  return risultati;
}
