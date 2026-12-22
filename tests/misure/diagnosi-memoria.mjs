// Da dove viene la memoria di Inkscape in pagina: ripete il ciclo di azioni/inkscape.json e a ogni campione separa
//   processo (sistema operativo), heap JS dopo una raccolta, malloc in uso e heap di Boehm GC (inkscape_page_get_memory), canvas, nodi DOM.
// Uso: node tests/misure/diagnosi-memoria.mjs [minuti] [etichetta] [parametri della pagina, es. env=_INKSCAPE_GC=disable] [DA-A]
// "DA-A": solo quelle azioni del ciclo (17-21 zoom, 21-29 finestre di dialogo, 29-32 menu), per trovare chi fa crescere la memoria.
// Scrive prove/prodotto/memoria-ETICHETTA.csv e la pendenza di ogni voce, scartato il primo terzo (caricamenti una tantum).
import { chromium } from '@playwright/test';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { avviaServer } from '../../demo/estensioni-prova/servi.mjs';
import { campionaMemoria } from './memoria.mjs';
import { eseguiAzione } from './sessione.mjs';

const [minuti = '5', etichetta = 'prova', parametri = '', guarda] = process.argv.slice(2);
const azioni = JSON.parse(readFileSync(new URL('./azioni/inkscape.json', import.meta.url), 'utf8'));
if (guarda) azioni.ciclo = Array(4).fill(azioni.ciclo.slice(...guarda.split('-').map(Number))).flat();
const srv = await avviaServer(), browser = await chromium.launch(), page = await browser.newPage({ viewport: azioni.vista });
const guasti = []; page.on('pageerror', (e) => guasti.push(String(e)));
await page.goto(`${srv.url}/demo/inkscape/?${parametri}`);
await page.waitForFunction(() => globalThis.gtkFirstWindowMs, null, { timeout: 90_000 }); await page.waitForTimeout(3000);
const righe = [], inizio = Date.now(); let cicli = 0;
const campione = async () => {
  await page.waitForTimeout(2500);
  const m = await campionaMemoria(page, { wasmJs: 'HEAPU8.length', forzaGc: true });
  const p = await page.evaluate(() => {
    const c = [...document.querySelectorAll('canvas')], g = JSON.parse(Module.UTF8ToString(Module._inkscape_page_get_memory()));
    return { malloc: g.malloc, gc: g.gc, gcLiberi: g.gcFree, raccolte: g.collections, rinviate: g.postponed, ultimaMs: g.lastMs, massimaMs: g.longestMs, canvas: c.length, byteCanvas: c.reduce((n, x) => n + x.width * x.height * 4, 0), immagini: document.images.length };
  });
  righe.push({ s: Math.round((Date.now() - inizio) / 1000), cicli, processo: m.processo_privata, gpu: m.gpu_privata, js: m.js_usato, buffer: m.array_buffer, wasm: m.wasm, nodi: m.nodi_dom, ...p });
  console.log(Object.entries(righe.at(-1)).map(([k, v]) => `${k}=${v > 1e6 ? `${(v / 2 ** 20).toFixed(1)}M` : v}`).join(' '));
};
await campione();
while (Date.now() - inizio < minuti * 60_000 && !guasti.length) {
  for (let i = 0; i < 2; i++, cicli++) for (const a of azioni.ciclo) await eseguiAzione(page, a);
  await campione();
}
mkdirSync(new URL('../../prove/prodotto/', import.meta.url), { recursive: true });
const chiavi = Object.keys(righe[0]);
writeFileSync(fileURLToPath(new URL(`../../prove/prodotto/memoria-${etichetta}.csv`, import.meta.url)), `${[chiavi, ...righe.map((r) => chiavi.map((k) => r[k]))].map((r) => r.join(',')).join('\n')}\n`);
const dopo = righe.slice(Math.ceil(righe.length / 3));
const pendenza = (k) => { const n = dopo.length, mx = dopo.reduce((a, r) => a + r.s, 0) / n, my = dopo.reduce((a, r) => a + r[k], 0) / n; return dopo.reduce((a, r) => a + (r.s - mx) * (r[k] - my), 0) / dopo.reduce((a, r) => a + (r.s - mx) ** 2, 0) * 60 / 2 ** 20; };
console.log(`${etichetta}: ${cicli} cicli, guasti ${JSON.stringify(guasti)}. MiB al minuto a regime: ${['processo', 'malloc', 'gc', 'js', 'buffer', 'byteCanvas'].map((k) => `${k} ${pendenza(k).toFixed(2)}`).join(', ')}; nodi/min ${(pendenza('nodi') * 2 ** 20).toFixed(1)}`);
await browser.close(); srv.server.close();
