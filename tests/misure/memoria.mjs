// Memoria usata dalla scheda. Colonne del CSV (byte, vuote se non disponibili):
//
//   processo_privata  memoria privata del processo di rendering, letta dal sistema operativo sul PID dato da CDP
//                     SystemInfo.getProcessInfo: E' IL VALORE DA RIPORTARE. Windows: PrivateMemorySize64 (memoria
//                     impegnata). Linux: RssAnon. Comprende wasm, heap JS, DOM e immagini decodificate su CPU
//   processo_residente  WorkingSet64 su Windows, VmRSS su Linux (comprende pagine condivise)
//   gpu_privata       processo GPU, che tiene texture e tile
//   wasm              dimensione di WebAssembly.Memory: riservata, non per forza toccata; non diminuisce mai
//   js_usato, js_totale  heap V8 (CDP Runtime.getHeapUsage). NON comprende il wasm
//   array_buffer      backingStorageSize della stessa chiamata: ArrayBuffer di JS, non il wasm
//   performance_memory   performance.memory.usedJSHeapSize (arrotondata senza --enable-precise-memory-info)
//   ua_specifica      performance.measureUserAgentSpecificMemory(): solo con `uaSpecifica: true`; vuole COOP/COEP e
//                     il canale 'chromium' (non esiste in chromium-headless-shell). Puo' metterci fino a 20 s
//   nodi_dom          Memory.getDOMCounters: se cresce sempre, perdiamo nodi
//
// Limiti: l'heap JS oscilla con la garbage collection (forzaGc: true la chiede prima del campione). Il processo di
// rendering scelto e' quello con piu' memoria: usare un browser con una sola pagina.
// In Chromium 161 non esiste Memory.getProcessMemory.
import { execFile } from 'node:child_process';
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { apriIndirizzo, attesa, caricaEAspetta, entro, eseguitoDirettamente, lanciaBrowser, leggiArgomenti, mib, nuovaPagina } from './comune.mjs';

const esegui = promisify(execFile);
const COLONNE = ['ora', 'secondi', 'processo_privata', 'processo_residente', 'gpu_privata', 'wasm', 'js_usato', 'js_totale',
  'array_buffer', 'performance_memory', 'ua_specifica', 'nodi_dom', 'errore'];

/** pid -> { privata, residente } dal sistema operativo. */
async function memoriaProcessi(pids) {
  if (process.platform === 'win32') {
    const { stdout } = await esegui('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
      `Get-Process -Id ${pids.join(',')} -ErrorAction SilentlyContinue | ForEach-Object { "$($_.Id) $($_.PrivateMemorySize64) $($_.WorkingSet64)" }; exit 0`],
    { timeout: 60_000, windowsHide: true });
    return new Map(stdout.trim().split(/\r?\n/).filter(Boolean).map((l) => l.split(' ').map(Number)).map(([id, privata, residente]) => [id, { privata, residente }]));
  }
  if (process.platform !== 'linux') return new Map();
  return new Map(pids.flatMap((id) => {
    try {
      const s = readFileSync(`/proc/${id}/status`, 'utf8');
      const kb = (k) => Number(s.match(new RegExp(`^${k}:\\s+(\\d+)`, 'm'))?.[1] ?? NaN) * 1024;
      return [[id, { privata: kb('RssAnon'), residente: kb('VmRSS') }]];
    } catch { return []; }
  }));
}

/**
 * Un campione. wasmJs: espressione che da' i byte della memoria wasm; se manca si usano le WebAssembly.Memory
 * intercettate dalla sonda (esportate o importate dal modulo), senza che la pagina debba esporre nulla.
 */
export async function campionaMemoria(page, { wasmJs, uaSpecifica = false, forzaGc = false, limiteMs = 30_000 } = {}) {
  const c = {}, errori = [];
  const prova = async (nome, f) => { try { await entro(f(), limiteMs, nome); } catch (e) { errori.push(`${nome}: ${e.message.split('\n')[0]}`); } };
  // Il sistema operativo risponde anche se la pagina e' bloccata: per primo, cosi' il dato c'e' sempre
  await prova('processo', async () => {
    const cdp = await page.context().browser().newBrowserCDPSession();
    const { processInfo } = await cdp.send('SystemInfo.getProcessInfo');
    await cdp.detach();
    const mem = await memoriaProcessi(processInfo.map((p) => p.id));
    const piuGrande = (tipo) => processInfo.filter((p) => p.type === tipo).map((p) => mem.get(p.id)).filter(Boolean)
      .sort((a, b) => b.privata - a.privata)[0];
    c.processo_privata = piuGrande('renderer')?.privata;
    c.processo_residente = piuGrande('renderer')?.residente;
    c.gpu_privata = piuGrande('GPU')?.privata;
    if (c.processo_privata == null) throw new Error('processo di rendering non trovato');
  });
  await prova('pagina', async () => {
    const cdp = await page.context().newCDPSession(page);
    if (forzaGc) await cdp.send('HeapProfiler.collectGarbage');
    const h = await cdp.send('Runtime.getHeapUsage');
    c.js_usato = h.usedSize; c.js_totale = h.totalSize; c.array_buffer = h.backingStorageSize;
    c.nodi_dom = (await cdp.send('Memory.getDOMCounters')).nodes;
    await cdp.detach();
    c.performance_memory = await page.evaluate(() => performance.memory?.usedJSHeapSize);
    c.wasm = await page.evaluate(wasmJs ?? '__misure.memorie.reduce((t, m) => t + m.buffer.byteLength, 0) || null');
  });
  if (uaSpecifica) {
    await prova('ua_specifica', async () => {
      c.ua_specifica = await page.evaluate(async () => (await performance.measureUserAgentSpecificMemory()).bytes);
    });
  }
  c.errore = errori.join('; ');
  return c;
}

/** Campiona ogni `intervalloMs` e scrive il CSV riga per riga. `ferma()` prende l'ultimo campione e li restituisce tutti. */
export function avviaCampionatore(page, csv, { intervalloMs = 30_000, ...opzioni } = {}) {
  const campioni = [], start = Date.now();
  let vivo = true, sveglia;
  writeFileSync(csv, COLONNE.join(',') + '\n');
  const uno = async () => {
    const secondi = Math.round((Date.now() - start) / 1000);
    const c = { ora: new Date().toISOString(), secondi, ...(await campionaMemoria(page, opzioni)) };
    campioni.push(c);
    appendFileSync(csv, COLONNE.map((k) => (k === 'errore' ? JSON.stringify(c[k]) : c[k] ?? '')).join(',') + '\n');
  };
  const giro = (async () => {
    while (vivo) {
      await uno();
      if (vivo) await new Promise((ok) => { const t = setTimeout(ok, intervalloMs); sveglia = () => { clearTimeout(t); ok(); }; });
    }
  })();
  giro.catch(() => {}); // l'errore riemerge in ferma()
  return {
    campioni,
    async ferma({ ultimo = true } = {}) {
      vivo = false;
      sveglia?.();
      await giro;
      if (ultimo) await uno();
      return campioni;
    },
  };
}

export const rigaMemoria = (c) => `processo ${mib(c.processo_privata)} (residente ${mib(c.processo_residente)}), GPU ${mib(c.gpu_privata)}, `
  + `wasm ${mib(c.wasm)}, heap JS ${mib(c.js_usato)}, nodi DOM ${c.nodi_dom ?? 'n.d.'}`
  + `${c.ua_specifica == null ? '' : `, measureUserAgentSpecificMemory ${mib(c.ua_specifica)}`}${c.errore ? ` [${c.errore}]` : ''}`;

if (eseguitoDirettamente(import.meta.url)) {
  const { indirizzo, opzioni } = leggiArgomenti({
    durata: { type: 'string', default: '60' }, intervallo: { type: 'string', default: '10' },
    'wasm-js': { type: 'string' }, 'ua-specifica': { type: 'boolean', default: false }, gc: { type: 'boolean', default: false },
  });
  const sito = await apriIndirizzo(indirizzo, opzioni);
  const browser = await lanciaBrowser(opzioni);
  try {
    const page = await nuovaPagina(browser, opzioni);
    await caricaEAspetta(page, sito.url, opzioni.pronto);
    const camp = avviaCampionatore(page, join(opzioni.uscita, 'memoria.csv'), {
      intervalloMs: Number(opzioni.intervallo) * 1000, wasmJs: opzioni['wasm-js'], uaSpecifica: opzioni['ua-specifica'], forzaGc: opzioni.gc,
    });
    await attesa(Number(opzioni.durata) * 1000);
    for (const c of await camp.ferma()) console.log(`${String(c.secondi).padStart(5)} s  ${rigaMemoria(c)}`);
  } finally {
    await browser.close();
    sito.chiudi();
  }
}
