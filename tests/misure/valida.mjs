// Controlla ogni strumento contro la pagina finta, dove i valori giusti si conoscono, compresi i casi in cui la
// sessione deve dare FAIL. Uso: node tests/misure/valida.mjs [--minuti 1]. Uscita in prove/fase3-strumenti/.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { cpus, loadavg } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { misuraAvvio, rigaAvvio } from './avvio.mjs';
import { apriIndirizzo, attesa, caricaEAspetta, lanciaBrowser, mib, nuovaPagina } from './comune.mjs';
import { misuraDimensione, tabellaDimensione } from './dimensione.mjs';
import { misuraFps, rigaFps, rotella } from './fps.mjs';
import { avviaCampionatore, campionaMemoria, rigaMemoria } from './memoria.mjs';
import { DATA_BYTES, generaPaginaFinta, RANDOM_BYTES, WASM_BYTES } from './pagina-finta/genera.mjs';
import { eseguiSessione } from './sessione.mjs';

const minuti = Number(parseArgs({ options: { minuti: { type: 'string', default: '1' } } }).values.minuti);
const uscita = fileURLToPath(new URL('../../prove/fase3-strumenti/', import.meta.url));
const config = JSON.parse(readFileSync(new URL('./azioni/pagina-finta.json', import.meta.url), 'utf8'));
mkdirSync(uscita, { recursive: true });
generaPaginaFinta();

const log = [];
const scrivi = (r) => { log.push(r); console.log(r); };
const salva = (nome, x) => writeFileSync(join(uscita, nome), typeof x === 'string' ? x + '\n' : JSON.stringify(x, null, 2) + '\n');
let falliti = 0;

/** `f` restituisce [riga con i valori, { controllo: vero/falso }]. */
async function strumento(nome, f) {
  let esito = 'OK', testo;
  try {
    const [riga, controlli] = await f();
    const no = Object.entries(controlli).filter(([, v]) => !v).map(([k]) => k);
    testo = riga;
    if (no.length) { esito = 'FAIL'; testo += ` | NON VERIFICATO: ${no.join('; ')}`; }
  } catch (e) { esito = 'FAIL'; testo = e.stack ?? String(e); }
  if (esito === 'FAIL') falliti++;
  scrivi(`${esito.padEnd(4)} ${nome}: ${testo}`);
}

async function conPagina(url, f, lancio) {
  const browser = await lanciaBrowser(lancio);
  try {
    const page = await nuovaPagina(browser);
    await caricaEAspetta(page, url);
    return await f(page);
  } finally { await browser.close(); }
}

const sito = await apriIndirizzo('tests/misure/pagina-finta/');
const isolato = await apriIndirizzo('tests/misure/pagina-finta/', { coop: true });
try {
  const b = await lanciaBrowser();
  scrivi(`Chromium ${b.version()} headless, Node ${process.version}, ${process.platform}, ${cpus().length} CPU${process.platform === 'win32' ? '' : `, carico ${loadavg()[0].toFixed(1)}`}`);
  await b.close();

  await strumento('fps', () => conPagina(sito.url, async (page) => {
    const r = await misuraFps(page, rotella(page, 200, 300), 5000);
    await page.screenshot({ path: join(uscita, 'pagina-finta.png') });
    salva('fps.json', r);
    return [rigaFps(r), {
      'la pagina ridisegna al massimo ogni 33 ms: contenuto fra 8 e 31 fps': r.contenuto.fpsMedi >= 8 && r.contenuto.fpsMedi <= 31,
      'la rotella non fa da limite': !r.limitatoDagliIngressi,
      'rAF piu\' alto del contenuto': r.raf.fpsMedi > r.contenuto.fpsMedi,
      'disegnati entro il 15% del contenuto': Math.abs(r.disegnati?.fpsMedi - r.contenuto.fpsMedi) <= 0.15 * r.contenuto.fpsMedi,
    }];
  }));
  await strumento('fps a riposo', () => conPagina(sito.url, async (page) => {
    const r = await misuraFps(page, () => attesa(100), 2000);
    return [rigaFps(r), { 'nessun fotogramma di contenuto': r.contenuto.fotogrammi === 0, 'rAF continua': r.raf.fotogrammi > 10 }];
  }));
  await strumento('fps con scatti da 200 ms', () => conPagina(`${sito.url}?scatti=200`, async (page) => {
    const r = await misuraFps(page, rotella(page, 200, 300), 5000);
    return [rigaFps(r), { 'almeno 2 fotogrammi rAF oltre 100 ms': r.raf.oltre100ms >= 2, 'intervallo massimo almeno 190 ms': r.raf.intervalloMaxMs >= 190 }];
  }));

  await strumento('avvio', async () => {
    const r = await misuraAvvio(sito.url, { ripetizioni: 3 });
    salva('avvio.json', r);
    return [rigaAvvio(r), {
      'tre prove': r.prove.length === 3,
      'pronto dopo il ritardo di 800 ms e in meno di 20 s': r.mediana.prontoMs >= 800 && r.mediana.prontoMs < 20_000,
      'programma almeno 750 ms': r.mediana.programmaMs >= 750,
      'tempi wasm presenti': r.mediana.wasmMs != null && r.mediana.wasmDopoReteMs != null,
    }];
  });
  await strumento('avvio con segnale di console', async () => {
    const r = await misuraAvvio(sito.url, { ripetizioni: 1, pronto: { console: '^STATO finestra=' } });
    return [`pronto ${r.mediana.prontoMs} ms`, { 'dopo il ritardo': r.mediana.prontoMs >= 800 }];
  });

  await strumento('dimensione', async () => {
    const r = await misuraDimensione(sito.url, { attesaMs: 500 });
    salva('dimensione.txt', tabellaDimensione(r));
    const dati = r.file.find((f) => f.url.endsWith('dati.data'));
    return [`${r.totale.file} file, ${mib(r.totale.grezzi)} grezzi, ${mib(r.totale.brotli)} brotli, ${mib(r.totale.gzip)} gzip`, {
      '4 file (html, js, wasm, data)': r.totale.file === 4,
      'byte grezzi esatti': dati?.grezzi === DATA_BYTES,
      'brotli vicino alla meta\' incomprimibile': dati?.brotli >= RANDOM_BYTES && dati.brotli < RANDOM_BYTES * 1.01,
    }];
  });

  await strumento('memoria', () => conPagina(sito.url, async (page) => {
    const camp = avviaCampionatore(page, join(uscita, 'memoria.csv'), { intervalloMs: 2000 });
    await attesa(5000);
    const c = await camp.ferma();
    const conJs = await campionaMemoria(page, { wasmJs: '12345' });
    return [`${c.length} campioni; ${rigaMemoria(c.at(-1))}`, {
      'almeno 2 campioni senza errori': c.length >= 2 && c.every((x) => !x.errore),
      'memoria wasm esatta senza aiuto della pagina': c.at(-1).wasm === WASM_BYTES,
      'processo piu\' grande del wasm': c.at(-1).processo_privata > WASM_BYTES,
      'heap JS presente': c.at(-1).js_usato > 0,
      'espressione wasm configurabile': conJs.wasm === 12345,
    }];
  }));
  await strumento('memoria con COOP/COEP', () => conPagina(isolato.url, async (page) => {
    const c = await campionaMemoria(page, { uaSpecifica: true });
    return [rigaMemoria(c), { 'measureUserAgentSpecificMemory risponde': c.ua_specifica > 0 }];
  }, { canale: 'chromium', coop: true }));

  const sessione = (nome, c, opzioni) => eseguiSessione(sito.url, { ...config, ...c }, { cartella: join(uscita, nome), minuti: 0.3, ...opzioni });
  const primo = (r) => (r.errori[0] ? `, primo errore a ${r.errori[0].secondi} s [${r.errori[0].tipo}] ${r.errori[0].testo.split('\n')[0].slice(0, 120)}` : '');
  await strumento('sessione regolare', async () => {
    const r = await sessione('sessione-regolare', {}, { minuti });
    return [`${r.esito}, ${r.durataSecondi} s, ${r.cicli} cicli, ${r.azioni} azioni, ${r.memoria?.campioni} campioni di memoria, ${r.foto.length} screenshot${primo(r)}`, {
      'esito PASS': r.esito === 'PASS', 'durata piena': r.durataSecondi >= minuti * 60, 'memoria campionata': r.memoria?.campioni >= 2,
    }];
  });

  // Casi negativi: qui OK vuol dire che la sessione ha dato FAIL per il motivo giusto
  const negativo = (nome, atteso, c, opzioni) => strumento(`caso negativo, ${nome}`, async () => {
    const r = await sessione(`negativo-${nome.replaceAll(' ', '-')}`, c, opzioni);
    return [`la sessione da' ${r.esito}${primo(r)}`, {
      'esito FAIL': r.esito === 'FAIL',
      [`errore di tipo ${atteso.join(' e ')}`]: atteso.every((t) => r.errori.some((e) => e.tipo === t)),
    }];
  });
  const clic = (i) => ({ ciclo: [...config.ciclo.slice(2, 4), { tipo: 'click', x: 560, y: 156 + i * 40 }, { tipo: 'attesa', ms: 200 }] });
  await negativo('abort e trap', ['console', 'pageerror'], clic(1));
  await negativo('promessa rifiutata', ['pageerror'], clic(2));
  await negativo('thread bloccato', ['azione', 'reattivita'], { ...clic(3), timeoutAzioneMs: 5000 });
  await negativo('app ferma con pagina viva', ['reattivita'], clic(4), { minuti: 0.1 });
  await negativo('app ferma con verifica per area', ['reattivita'],
    { ...clic(4), verificaFinale: { azioni: [{ tipo: 'scrivi', testo: 'x' }], area: { x: 460, y: 50, width: 300, height: 32 } } }, { minuti: 0.1 });
  await negativo('processo caduto', ['crash'], {}, {
    gancio: async (page) => { await attesa(3000); await (await page.context().newCDPSession(page)).send('Page.crash').catch(() => {}); },
  });
} finally {
  sito.chiudi();
  isolato.chiudi();
}
scrivi(falliti ? `${falliti} CONTROLLI FALLITI` : 'TUTTO OK');
salva('valida.log', log.join('\n'));
process.exit(falliti ? 1 : 0);
