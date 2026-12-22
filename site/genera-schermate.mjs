// Fotografa l'editor vero, in inglese e in cinese, con aperto l'uccello del sito: statici/schermata-LINGUA.png, 1200x630, per Open Graph.
// Richiede npm install in tests/ e un sito gia' assemblato con --app demo/inkscape/dist. Uso: node site/genera-schermate.mjs [cartella del sito]
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { avviaServer } from './server-prova.mjs';

const qui = (f) => fileURLToPath(new URL(f, import.meta.url));
const { chromium } = createRequire(qui('../tests/package.json'))('@playwright/test');
const config = JSON.parse(readFileSync(qui('./config.json'), 'utf8'));
const { uccello, ala } = JSON.parse(readFileSync(qui('./disegno.json'), 'utf8'));
const SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="700" height="500" viewBox="0 0 700 500"><rect width="700" height="500" fill="#ffc61a"/><path fill="#2438d6" d="${uccello}"/><path fill="none" stroke="#17193a" stroke-width="5" stroke-linecap="round" d="${ala}"/><circle cx="176" cy="160" r="8" fill="#ffc61a"/></svg>`;
const DISPOSITIVO = { en: 'Choose from this device…', zh: '从此设备选择…' };
const W = 1500, H = 788; // stesse proporzioni di 1200x630

const srv = await avviaServer({ port: 0, radice: resolve(process.argv[2] ?? qui('./dist')) });
const browser = await chromium.launch();
try {
  for (const [codice, { percorso }] of Object.entries(config.lingue)) {
    const contesto = await browser.newContext({ viewport: { width: W, height: H } });
    const page = await contesto.newPage();
    await page.addInitScript(() => {
      globalThis.showOpenFilePicker = async () => [await (await navigator.storage.getDirectory()).getFileHandle('bird.svg')];
    });
    await page.goto(`${srv.url}${percorso}/app/`);
    await page.waitForFunction(() => globalThis.gtkFirstWindowMs > 0, null, { timeout: 90_000 });
    await page.waitForTimeout(3000);
    await page.evaluate(async (t) => { const w = await (await (await navigator.storage.getDirectory()).getFileHandle('bird.svg', { create: true })).createWritable(); await w.write(t); await w.close(); }, SVG);
    await page.mouse.move(600, 500); await page.keyboard.press('Control+o');
    await page.getByRole('button', { name: DISPOSITIVO[codice] }).click();
    await page.waitForFunction(() => document.title.startsWith('bird.svg'), null, { timeout: 30_000 });
    await page.waitForTimeout(1000);
    await page.keyboard.press('5'); // tutta la pagina nella finestra
    await page.waitForTimeout(1000);
    await page.mouse.click(500, 420); // seleziona l'uccello
    await page.waitForTimeout(1500);
    const foto = (await page.screenshot()).toString('base64');
    const riduci = await browser.newPage({ viewport: { width: 1200, height: 630 } });
    await riduci.setContent(`<style>*{margin:0}img{display:block;width:1200px;height:630px}</style><img src="data:image/png;base64,${foto}">`);
    await riduci.screenshot({ path: qui(`./statici/schermata-${codice}.png`) });
    await contesto.close();
  }
} finally { await browser.close(); srv.server.close(); }
