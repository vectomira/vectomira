// Inkscape in Chromium: avvio, disegno, menu, apertura e salvataggio di un SVG, zoom, dialoghi, link.
// Richiede demo/inkscape/dist/ (bash build/libs/inkscape.sh && bash demo/inkscape/build.sh).
// I colori si leggono dai pixel che Inkscape ha disegnato, non dagli screenshot. Log e immagini: prove/inkscape/.
import { test, expect } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { startServer } from '../demo/serve.mjs';

const proofs = fileURLToPath(new URL('../prove/inkscape/', import.meta.url));
let srv;

test.use({ viewport: { width: 1280, height: 800 } });
test.beforeAll(async () => { mkdirSync(proofs, { recursive: true }); srv = await startServer({ port: 0 }); });
test.afterAll(() => srv?.server.close());

// Coordinate a 1280x800 (vedi avvio.png)
const TOOL = { select: [18, 164], rect: [18, 263], ellipse: [18, 295], text: [18, 522] };
const MENU_FILE = [18, 51];
const CANVAS = { x: 61, y: 166, w: 782, h: 545 };
const WHITE = [255, 255, 255], BLUE = [0, 0, 255], RED = [255, 0, 0];

async function open(page, name, query = '') {
  const log = [], bad = [];
  page.on('console', (m) => log.push(`${m.type() === 'error' ? '[err] ' : ''}${m.text().replace(/\x1b\[[\d;]*m/g, '')}`));
  page.on('pageerror', (e) => { bad.push(String(e)); log.push(`[eccezione] ${e.stack ?? e}`); });
  // Istante e misura di ogni blocco di pixel che arriva alla pagina
  await page.addInitScript(() => {
    globalThis.pixelLog = [];
    const proto = CanvasRenderingContext2D.prototype, put = proto.putImageData;
    proto.putImageData = function (image, ...rest) {
      pixelLog.push([performance.now(), image.data.length]);
      return put.call(this, image, ...rest);
    };
  });
  await page.goto(`${srv.url}/demo/inkscape/${query}`);
  const app = {
    log, bad,
    shot: (what) => page.screenshot({ path: join(proofs, `${what}.png`) }),
    alive() {
      if (bad.length || log.some((l) => /Aborted\(|unreachable/.test(l))) throw new Error(`programma caduto: ${bad[0] ?? 'abort'}`);
    },
    until: (what, ok, timeout = 15_000) => expect.poll(async () => { app.alive(); return ok(); }, { message: what, timeout }).toBeTruthy(),
    // Colore disegnato nel punto x,y della pagina: il <canvas> piu' in alto con un pixel opaco
    pixel: (x, y) => page.evaluate(([x, y]) => {
      for (const c of document.elementsFromPoint(x, y)) {
        if (c.tagName !== 'CANVAS') continue;
        const r = c.getBoundingClientRect();
        const p = c.getContext('2d').getImageData((x - r.x) * c.width / r.width, (y - r.y) * c.height / r.height, 1, 1).data;
        if (p[3] > 250) return [...p].slice(0, 3);
      }
      return null;
    }, [x, y]),
    color: (what, x, y, rgb, tolerance = 3) => app.until(`${what}: colore ${rgb} in ${x},${y}`, async () => {
      const p = await app.pixel(x, y);
      return p && p.every((v, i) => Math.abs(v - rgb[i]) <= tolerance);
    }),
    surfaces: () => page.evaluate(() => [...document.querySelectorAll('body > div')]
      .filter((d) => d.surface && d.style.visibility !== 'hidden')
      .map((d) => { const r = d.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; })),
    click: async (point) => { await page.mouse.click(...point); await page.waitForTimeout(400); },
    drag: async (x0, y0, x1, y1, steps = 12) => {
      await page.mouse.move(x0, y0);
      await page.mouse.down();
      for (let i = 1; i <= steps; i++) await page.mouse.move(x0 + (x1 - x0) * i / steps, y0 + (y1 - y0) * i / steps);
      await page.mouse.up();
      await page.waitForTimeout(400);
    },
    readFile: (path) => page.evaluate((p) => { try { return FS.readFile(p, { encoding: 'utf8' }); } catch { return null; } }, path),
  };
  app.end = () => {
    writeFileSync(join(proofs, `${name}.log`), log.join('\n') + '\n');
    expect(bad).toEqual([]);
    expect(log.filter((l) => /CRITICAL|Aborted\(/.test(l))).toEqual([]);
  };
  await app.until('prima finestra', () => log.some((l) => l.startsWith('STATO prima-finestra-ms=')), 60_000);
  return app;
}

test('avvio con un documento nuovo, rettangolo, menu', async ({ page, browser }) => {
  test.setTimeout(120_000);
  const app = await open(page, 'avvio');
  app.log.push(`Chromium ${browser.version()}`);
  // Il foglio bianco e' disegnato, e la finestra copre la scheda
  await app.color('foglio', 450, 450, WHITE);
  expect(await app.surfaces()).toEqual([{ x: 0, y: 0, w: 1280, h: 800 }]);
  await page.waitForTimeout(500);
  await app.shot('avvio');
  app.log.push(`MISURA memoria wasm dopo l'avvio: ${await page.evaluate(() => HEAPU8.length / 2 ** 20)} MiB riservati`);

  await app.click(TOOL.rect);
  await page.mouse.move(320, 250);
  await page.mouse.down();
  await page.mouse.move(420, 320, { steps: 5 });
  await app.color('rettangolo durante il trascinamento', 400, 300, BLUE);
  expect(await app.pixel(500, 350)).toEqual(WHITE);

  // Tempo fra due ridisegni trascinando per 5 secondi, un movimento ogni 8 ms
  await page.evaluate(() => { pixelLog.length = 0; });
  const flying = new Set();
  for (let a = 0, start = Date.now(); Date.now() - start < 5000; a += 0.05) {
    const m = page.mouse.move(500 + 60 * Math.cos(a), 360 + 60 * Math.sin(a)).finally(() => flying.delete(m));
    flying.add(m);
    if (flying.size >= 4) await Promise.race(flying);
    await new Promise((ok) => setTimeout(ok, 8));
  }
  await Promise.all(flying);
  // Il canvas intero: 782x545 punti, 4 byte l'uno
  const times = await page.evaluate((min) => pixelLog.filter(([, size]) => size >= min).map(([t]) => t), CANVAS.w * CANVAS.h * 4);
  const gaps = times.slice(1).map((t, i) => t - times[i]).sort((a, b) => a - b);
  app.log.push(`MISURA trascinamento: ${times.length} ridisegni del canvas in 5 s, mediana ${gaps[gaps.length >> 1]?.toFixed(1)} ms, `
    + `p95 ${gaps[Math.floor(gaps.length * 0.95)]?.toFixed(1)} ms, massimo ${gaps.at(-1)?.toFixed(1)} ms`);
  expect(times.length).toBeGreaterThan(10);

  await page.mouse.move(520, 370);
  await page.mouse.up();
  await app.color('rettangolo finito', 500, 350, BLUE);
  await page.waitForTimeout(800);
  await app.shot('rettangolo');

  await app.click(MENU_FILE);
  await app.until('menu aperto', async () => (await app.surfaces()).length === 2);
  await page.waitForTimeout(500);
  await app.shot('menu');
  await page.keyboard.press('Escape');
  await app.until('menu chiuso', async () => (await app.surfaces()).length === 1);

  // Annulla: il rettangolo sparisce
  await page.keyboard.press('Control+z');
  await app.color('annulla', 500, 350, WHITE);
  app.end();
});

test('apre un SVG passato come argomento e ingrandisce con la rotella', async ({ page }) => {
  test.setTimeout(90_000);
  const app = await open(page, 'svg', '?arg=/prova.svg');
  // demo/inkscape/dati/prova.svg al 175%
  await app.color('sfondo', 120, 200, [232, 240, 255]);
  await app.color('cerchio', 609, 333, [0, 170, 68]);
  await app.color('sfumatura, a sinistra', 158, 320, [253, 135, 3], 4);
  await app.color('sfumatura, a destra', 396, 320, [138, 1, 252], 4);
  expect((await app.pixel(280, 410)).every((v) => v < 200), 'ombra sfocata').toBe(true);
  await page.waitForTimeout(500);
  await app.shot('svg');

  await page.mouse.move(609, 333);
  await page.keyboard.down('Control');
  for (let i = 0; i < 4; i++) { await page.mouse.wheel(0, -100); await page.waitForTimeout(150); }
  await page.keyboard.up('Control');
  // Il centro del cerchio resta sotto il puntatore, il cerchio ora copre anche un punto che era sfondo
  await app.color('ingrandito', 500, 210, [0, 170, 68]);
  await app.color('centro fermo', 609, 333, [0, 170, 68]);
  await page.waitForTimeout(500);
  await app.shot('zoom');
  app.end();
});

test('testo, unione di tracciati, salvataggio, dialoghi, link', async ({ page }) => {
  test.setTimeout(150_000);
  const app = await open(page, 'editor', '?selettore=gtk');
  await app.color('foglio', 450, 450, WHITE);
  await app.click(TOOL.rect);
  await app.drag(300, 220, 430, 320);
  await app.click(TOOL.ellipse);
  await app.drag(380, 270, 540, 400);
  await app.click(TOOL.select);
  await app.click([700, 600]);
  await page.keyboard.press('Control+a');
  await page.waitForTimeout(400);
  await page.keyboard.press('Control+Shift+Equal');
  await app.color('rettangolo unito', 320, 240, BLUE);
  await app.color('ellisse unita', 500, 330, BLUE);
  await app.click(TOOL.text);
  await app.click([330, 500]);
  await page.keyboard.type('Hello wasm', { delay: 60 });
  await page.waitForTimeout(600);
  await app.shot('testo-unione');
  await app.click(TOOL.select);

  // Salva con nome: selettore di file di GTK (loop annidato), poi il file nel filesystem virtuale
  await page.keyboard.press('Control+Shift+s');
  await app.until('selettore di file', async () => (await app.surfaces()).length >= 2);
  await page.waitForTimeout(1200);
  await app.shot('salva');
  await page.keyboard.press('Enter');
  await app.until('file salvato', () => app.readFile('/home/web_user/drawing.svg'));
  const svg = await app.readFile('/home/web_user/drawing.svg');
  expect(svg).toContain('Hello wasm');
  expect(svg.match(/<path/g)?.length, 'un solo tracciato dopo l\'unione').toBe(1);
  expect(svg).not.toMatch(/<rect|<ellipse/);
  await app.until('selettore chiuso', async () => (await app.surfaces()).length === 1);

  // Pannelli con lavoro in sottofondo o caricamento di immagini
  await page.keyboard.press('Control+Shift+e');
  await page.waitForTimeout(2500);
  await app.shot('esporta');
  await page.keyboard.press('Control+Shift+t');
  await page.waitForTimeout(2500);
  await app.shot('font');

  // Aiuto > Inkscape Manual: una scheda nuova. La richiesta non esce dalla macchina.
  await page.context().route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.fulfill({ body: 'finta pagina' }));
  await app.click([500, 51]);
  await page.waitForTimeout(600);
  await app.shot('aiuto');
  const popup = page.context().waitForEvent('page', { timeout: 10_000 });
  await app.click([573, 85]);
  const tab = await popup;
  await expect.poll(() => tab.url()).toMatch(/^https:\/\/([a-z-]+\.)?inkscape\.org\//);
  app.log.push(`scheda aperta: ${tab.url()}`);
  await tab.close();
  app.end();
});

test('copia bitmap, ricalco, ridimensionamento della scheda, chiusura con modifiche', async ({ page }) => {
  test.setTimeout(120_000);
  const app = await open(page, 'ricalco');
  await app.color('foglio', 450, 450, WHITE);
  await page.setViewportSize({ width: 1500, height: 900 });
  await app.until('la finestra segue la scheda', async () => {
    const [s] = await app.surfaces();
    return s.w === 1500 && s.h === 900;
  });
  await app.click(TOOL.ellipse);
  await app.drag(420, 250, 620, 400);
  await app.color('ellisse', 480, 300, RED); // non al centro: c'e' la crocetta
  await app.click(TOOL.select);
  await app.click([520, 325]);
  await page.keyboard.press('Alt+b');
  await page.waitForTimeout(2000);
  await page.keyboard.press('Shift+Alt+b');
  await page.waitForTimeout(2500);
  await app.shot('ricalco-anteprima');
  await app.click([1325, 802]); // Apply
  // Il tracciato ricavato e' nero e sta sopra la copia bitmap
  await app.color('tracciato', 520, 290, [0, 0, 0]);
  await page.waitForTimeout(500);
  await app.shot('ricalco');
  await page.keyboard.press('Control+w');
  await app.until('avviso di modifiche non salvate', async () => (await app.surfaces()).length === 2);
  await page.waitForTimeout(500);
  await app.shot('chiusura');
  await page.keyboard.press('Escape');
  await app.until('avviso chiuso', async () => (await app.surfaces()).length === 1);
  app.end();
});
