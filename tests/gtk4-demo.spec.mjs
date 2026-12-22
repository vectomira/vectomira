// Criteri obbligatori 1 e 2 del brief su gtk4-demo vero, osservato solo dall'esterno:
// superfici create da broadway.js e pixel degli screenshot. Le prove vanno in prove/fase3/.
// Richiede demo/gtk4-demo/dist/ (bash demo/gtk4-demo/build.sh).
import { test, expect } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { startServer } from '../demo/serve.mjs';

const proofs = fileURLToPath(new URL('../prove/fase3/', import.meta.url));
test.use({ viewport: { width: 1280, height: 720 } });
test.setTimeout(90_000);

let srv, log, bad;
test.beforeAll(async () => { mkdirSync(proofs, { recursive: true }); srv = await startServer({ port: 0 }); });
test.afterAll(() => srv?.server.close());

test.beforeEach(({ page }) => {
  log = [];
  bad = [];
  page.on('console', (m) => {
    const text = m.text().replace(/\x1b\[[0-9;]*m/g, '');
    log.push(text);
    if (/Aborted\(|CRITICAL|ERROR/.test(text)) bad.push(text);
  });
  page.on('pageerror', (e) => bad.push(String(e.stack ?? e)));
  page.on('crash', () => bad.push('la scheda e\' caduta'));
});
// Vale per ogni criterio: nessuna eccezione, abort o critical di GLib
test.afterEach(({}, info) => {
  writeFileSync(join(proofs, `${info.title.split(':')[0]}.log`), log.join('\n') + '\n');
  expect(bad).toEqual([]);
});

// Superfici visibili e con un contenuto, dal basso verso l'alto: [x, y, larghezza, altezza]
const surfaces = (page) => page.evaluate(() => [...document.querySelectorAll('body > div')]
  .filter((d) => d.surface && d.style.visibility !== 'hidden' && d.querySelector('div, img'))
  .sort((a, b) => a.style.zIndex - b.style.zIndex)
  .map((d) => { const r = d.getBoundingClientRect(); return [r.x, r.y, r.width, r.height].map(Math.round); }));
const count = (page, n) => expect.poll(async () => (await surfaces(page)).length, { timeout: 20_000 }).toBe(n);
const shot = (page, name, clip) => page.screenshot({ path: join(proofs, `${name}.png`), clip });

// Pixel diversi fra due screenshot della stessa misura; con uno solo, pixel scuri
const pixels = (page, a, b) => page.evaluate(async (images) => {
  const [p, q] = await Promise.all(images.map(async (src) => {
    const bmp = await createImageBitmap(await (await fetch(`data:image/png;base64,${src}`)).blob());
    const c = new OffscreenCanvas(bmp.width, bmp.height).getContext('2d');
    c.drawImage(bmp, 0, 0);
    return c.getImageData(0, 0, bmp.width, bmp.height).data;
  }));
  let n = 0;
  for (let i = 0; i < p.length; i += 4) {
    const d = q ? Math.abs(p[i] - q[i]) + Math.abs(p[i + 1] - q[i + 1]) + Math.abs(p[i + 2] - q[i + 2]) : 765 - p[i] - p[i + 1] - p[i + 2];
    if (d > (q ? 30 : 380)) n++;
  }
  return n;
}, [a, b].filter(Boolean).map((x) => x.toString('base64')));

// Aspetta che la zona non cambi piu' (animazioni finite) e la restituisce
async function settled(page, clip) {
  let last = await page.screenshot({ clip });
  for (let i = 0; i < 30; i++) {
    await page.waitForTimeout(250);
    const now = await page.screenshot({ clip });
    if (now.equals(last)) return now;
    last = now;
  }
  throw new Error('la zona continua a cambiare');
}

async function start(page, ...args) {
  await page.goto(`${srv.url}/demo/gtk4-demo/?${args.map((a) => `arg=${encodeURIComponent(a)}`).join('&')}`);
  await count(page, 1);
}

// Le finestre che non riempiono la scheda sono centrate: angolo di quella piu' in alto
const corner = async (page) => (await surfaces(page)).at(-1).slice(0, 2);

const RUN = [35, 23], SEARCH = [90, 23], MENU = [1116, 23];
// Sotto il campo di ricerca, dove lampeggia il cursore
const SIDEBAR = { x: 0, y: 95, width: 236, height: 625 };

test('avvio: la finestra di gtk4-demo riempie la scheda', async ({ page, browser }) => {
  await start(page);
  expect(await surfaces(page)).toEqual([[0, 0, 1280, 720]]);
  await settled(page);
  await shot(page, 'avvio');
  // Il pannello della documentazione contiene del testo, non e' vuoto
  expect(await pixels(page, await page.screenshot({ clip: { x: 260, y: 100, width: 1000, height: 150 } }))).toBeGreaterThan(1500);
  await page.setViewportSize({ width: 1000, height: 600 });
  await expect.poll(() => surfaces(page), { message: 'segue la misura della scheda' }).toEqual([[0, 0, 1000, 600]]);
  await settled(page);
  await shot(page, 'avvio-ridimensionata');
  const m = await page.evaluate(() => ({ ms: globalThis.gtkFirstWindowMs, heap: HEAPU8.length }));
  log.push(`MISURA Chromium ${browser.version()}; prima finestra ${m.ms} ms; memoria wasm ${(m.heap / 2 ** 20).toFixed(1)} MiB`);
  console.log(log.at(-1));
});

test('click: selezione di una demo, Run e doppio clic', async ({ page }) => {
  await start(page);
  const text = { x: 260, y: 50, width: 1000, height: 300 };
  const before = await settled(page, text);
  await shot(page, 'click-prima');
  await page.mouse.click(70, 140); // "Aspect Frame"
  await expect.poll(async () => pixels(page, before, await page.screenshot({ clip: text })), { message: 'cambia la descrizione' }).toBeGreaterThan(1000);
  await settled(page);
  await shot(page, 'click-selezione');

  await page.mouse.click(...RUN);
  await count(page, 2);
  await settled(page);
  await shot(page, 'click-run');
  // Il bottone di chiusura della demo la fa sparire; la finestra principale resta
  const [x, y, w] = (await surfaces(page))[1];
  await page.mouse.click(x + w - 34, y + 31);
  await count(page, 1);

  await page.mouse.dblclick(70, 178); // "Assistant"
  await count(page, 2);
  // La finestra nuova ha il fuoco e nel suo campo lampeggia il cursore: si guarda l'elenco a sinistra
  const [ax, ay] = await corner(page);
  await settled(page, { x: ax + 10, y: ay + 60, width: 150, height: 200 });
  await shot(page, 'click-doppio-clic');
});

test('testo: la ricerca filtra l\'elenco e un GtkEntry riceve i tasti', async ({ page }) => {
  await start(page);
  await settled(page);
  await shot(page, 'testo-ricerca-prima');
  await page.mouse.click(...SEARCH);
  await page.waitForTimeout(500);
  await page.keyboard.type('drawing', { delay: 60 });
  const rest = { x: 5, y: 170, width: 230, height: 540 }; // sotto i due risultati attesi
  await expect.poll(async () => pixels(page, await page.screenshot({ clip: rest })), { message: 'restano due risultati' }).toBe(0);
  await settled(page, SIDEBAR);
  await shot(page, 'testo-ricerca');
  // Il primo risultato e' davvero "Drawing Area": Run apre la stessa finestra di --run=drawingarea
  await page.mouse.click(...RUN);
  await count(page, 2);
  const [, , w, h] = (await surfaces(page))[1];
  expect([w, h]).toEqual([278, 364]);

  await start(page, '--run=entry_undo');
  const [fx, fy] = await corner(page);
  const field = { x: fx + 44, y: fy + 102, width: 200, height: 24 };
  // Il cursore lampeggia: si contano i pixel scuri, che con il testo sono molti di piu'
  await page.mouse.click(fx + 130, fy + 114);
  await page.waitForTimeout(500);
  await shot(page, 'testo-campo-prima');
  const dark = async () => pixels(page, await page.screenshot({ clip: field }));
  const empty = await dark();
  await page.keyboard.type('Ciao GTK 4', { delay: 60 });
  await expect.poll(dark, { message: 'il testo compare' }).toBeGreaterThan(empty + 150);
  await shot(page, 'testo-campo');
  for (let i = 0; i < 10; i++) await page.keyboard.press('Backspace');
  await expect.poll(dark, { message: 'dieci Backspace svuotano il campo' }).toBeLessThan(40);
});

test('lista: la rotella scorre l\'elenco e listview_ucd', async ({ page }) => {
  await start(page);
  for (const [name, clip] of [['elenco', { x: 5, y: 50, width: 225, height: 660 }], ['ucd', { x: 30, y: 90, width: 680, height: 290 }]]) {
    if (name === 'ucd') {
      await start(page, '--run=listview_ucd');
      const [x, y] = await corner(page);
      clip.x += x;
      clip.y += y;
    }
    await page.mouse.move(clip.x + 100, clip.y + 150);
    const top = await settled(page, clip);
    await shot(page, `lista-${name}-prima`);
    for (let i = 0; i < 10; i++) { await page.mouse.wheel(0, 100); await page.waitForTimeout(40); }
    const down = await settled(page, clip);
    await shot(page, `lista-${name}-dopo`);
    expect(await pixels(page, top, down), `${name}: il contenuto cambia`).toBeGreaterThan(3000);
    for (let i = 0; i < 15; i++) { await page.mouse.wheel(0, -100); await page.waitForTimeout(40); }
    const back = await settled(page, clip);
    // Torna uguale, salvo la riga sotto il puntatore e la barra di scorrimento
    expect(await pixels(page, top, back), `${name}: tornando in cima si rivede l'inizio`).toBeLessThan((await pixels(page, top, down)) / 4);
  }
});

test('menu: il menu principale si apre e la voce About apre la finestra', async ({ page }) => {
  await start(page);
  await settled(page);
  await shot(page, 'menu-prima');
  await page.mouse.click(...MENU);
  await count(page, 2);
  const menu = (await surfaces(page))[1];
  await settled(page);
  await shot(page, 'menu-aperto');
  await page.mouse.click(1090, 132); // "About GTK Demo"
  await expect.poll(async () => (await surfaces(page))[1]?.[2] ?? 0, { message: 'finestra About' }).toBeGreaterThan(menu[2] + 100);
  await count(page, 2); // il popover si e' chiuso
  await settled(page);
  await shot(page, 'menu-about');
});

test('drawingarea: un tratto disegnato con il mouse', async ({ page }) => {
  await start(page, '--run=drawingarea');
  const [x, y] = await corner(page);
  const area = { x: x + 34, y: y + 234, width: 210, height: 92 };
  const before = await settled(page, area);
  expect(await pixels(page, before), 'area bianca').toBe(0);
  await shot(page, 'drawingarea-prima');
  await page.mouse.move(x + 60, y + 300);
  await page.mouse.down();
  await page.mouse.move(x + 130, y + 250, { steps: 12 });
  await page.mouse.move(x + 210, y + 305, { steps: 12 });
  await page.mouse.up();
  const after = await settled(page, area);
  await shot(page, 'drawingarea');
  // Due segmenti, 183 px in tutto, con un pennello largo 6: circa 1100 pixel
  const drawn = await pixels(page, after);
  log.push(`MISURA pixel del tratto: ${drawn}`);
  expect(drawn).toBeGreaterThan(700);
  // Con il bottone rilasciato non si disegna piu'
  await page.mouse.move(x + 60, y + 245, { steps: 8 });
  expect(await pixels(page, after, await settled(page, area))).toBe(0);
});
