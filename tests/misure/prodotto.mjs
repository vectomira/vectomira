// Pesi e tempi del prodotto nel sito assemblato (site/dist), come arrivano a Chromium. Scrive prove/prodotto/misure.json.
//   freddo  processo e profilo nuovi: niente cache HTTP, niente wasm compilato
//   caldo   terza apertura nello stesso profilo su disco: cache HTTP e, se Chromium la usa, cache del codice
// I byte sono quelli compressi trasferiti (performance: encodedBodySize dei file; 0 se dalla cache).
import { chromium } from '@playwright/test';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { avviaServer } from '../../site/server-prova.mjs';
import { campionaMemoria } from './memoria.mjs';

const qui = (f) => fileURLToPath(new URL(f, import.meta.url));
const manifesto = JSON.parse(readFileSync(qui('../../site/dist/manifest.json'), 'utf8'));
const srv = await avviaServer({ port: 0 });
const mediana = (v) => [...v].sort((a, b) => a - b)[v.length >> 1];
const apri = async (contesto, percorso, memoria) => {
  const page = await contesto.newPage(); await page.setViewportSize({ width: 1320, height: 800 });
  let byte = 0;
  const cdp = await contesto.newCDPSession(page); await cdp.send('Network.enable');
  cdp.on('Network.loadingFinished', (e) => { byte += e.encodedDataLength; });
  const da = Date.now();
  await page.goto(`${srv.url}${percorso}`);
  await page.waitForFunction(() => globalThis.gtkFirstWindowMs, null, { timeout: 90_000, polling: 20 });
  const ms = Date.now() - da;
  await page.waitForTimeout(3000);
  const m = memoria ? await campionaMemoria(page, { wasmJs: 'HEAPU8.length', forzaGc: true }) : null;
  await page.close();
  return { ms, byte, ...(m && { memoria: { processo: m.processo_privata, gpu: m.gpu_privata, wasm: m.wasm, js: m.js_usato } }) };
};
const esito = { data: new Date().toISOString(), peso: manifesto.scaricoApp, python: manifesto.python, binari: manifesto.binari };
for (const [lingua, percorso] of [['en', '/app/'], ['zh', '/zh/app/']]) {
  const freddi = [], caldi = [];
  for (let i = 0; i < 3; i++) {
    const cartella = mkdtempSync(join(tmpdir(), 'misura-'));
    const c = await chromium.launchPersistentContext(cartella, {});
    freddi.push(await apri(c, percorso, true)); await apri(c, percorso); caldi.push(await apri(c, percorso));
    await c.close(); rmSync(cartella, { recursive: true, force: true, maxRetries: 5 });
  }
  esito[lingua] = { freddoMs: mediana(freddi.map((x) => x.ms)), caldoMs: mediana(caldi.map((x) => x.ms)), byteFreddo: freddi[0].byte, byteCaldo: caldi[0].byte, memoria: freddi[0].memoria, freddi: freddi.map((x) => x.ms), caldi: caldi.map((x) => x.ms) };
  console.log(lingua, JSON.stringify(esito[lingua]));
}
writeFileSync(qui('../../prove/prodotto/misure.json'), `${JSON.stringify(esito, null, 1)}\n`);
srv.server.close();
