// Esercita la prova gtkmm in Chromium con mouse e tastiera veri: segnali, eccezioni, canvas, dialoghi.
// Richiede demo/gtkmm-prova/dist/ (bash demo/gtkmm-prova/build.sh).
// PROVA_NOME: prefisso dei file in prove/fase4/ (predefinito "gtkmm-prova").
// PROFILO: file in cui salvare il profilo CPU del canvas (falsa le misure). MISURA_BROTLI: comprime anche il wasm.
import { test, expect } from '@playwright/test';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { brotliCompressSync, constants } from 'node:zlib';
import { startServer } from '../demo/serve.mjs';

const dist = fileURLToPath(new URL('../demo/gtkmm-prova/dist/', import.meta.url));
const proofs = fileURLToPath(new URL('../prove/fase4/', import.meta.url));
const NAME = process.env.PROVA_NOME ?? 'gtkmm-prova';
const EXCEPTIONS = ['eccezione-semplice', 'eccezione-distruttori', 'eccezione-dopo-sospensione',
  'eccezione-loop-annidato', 'eccezione-glib-keyfile', 'eccezione-gio-file', 'eccezione-sfuggita-a-un-segnale'];
let srv;

test.use({ viewport: { width: 1400, height: 960 } });
test.beforeAll(async () => { srv = await startServer({ port: 0 }); });
test.afterAll(() => srv?.server.close());

test('gtkmm: segnali, eccezioni, canvas, dialoghi', async ({ page, browser }) => {
  test.setTimeout(150_000);
  mkdirSync(proofs, { recursive: true });
  const log = [`Chromium ${browser.version()}`];
  const bad = [];
  page.on('console', (m) => log.push(m.type() === 'error' ? `[errore] ${m.text()}` : m.text()));
  page.on('pageerror', (e) => { bad.push(String(e)); log.push(`[eccezione] ${e.stack ?? e}`); });
  const waitFor = (what, ok, timeout = 20_000) => expect.poll(() => {
    if (bad.length || log.some((l) => l.includes('Aborted('))) throw new Error(`programma caduto: ${bad[0] ?? 'abort'}`);
    return ok();
  }, { message: what, timeout }).toBeTruthy();
  const line = (text) => () => log.includes(text);
  const shot = (name) => page.screenshot({ path: join(proofs, `${NAME}-${name}.png`) });

  // "POSIZIONE finestra|testo|x,y,w,h": coordinate nella superficie. La superficie in cima e' la finestra attiva.
  const position = (window, text) => log.findLast((l) => l.startsWith(`POSIZIONE ${window}|${text}|`));
  const topSurface = () => page.evaluate(() => {
    const all = [...document.querySelectorAll('body > div')].filter((d) => d.surface && d.style.visibility !== 'hidden');
    const top = all.sort((a, b) => a.style.zIndex - b.style.zIndex).at(-1).getBoundingClientRect();
    return { x: top.x, y: top.y, count: all.length };
  });
  const box = async (window, text) => {
    await waitFor(`posizione di ${window}|${text}`, () => position(window, text));
    await page.waitForTimeout(400); // la finestra puo' ancora assestarsi
    const [x, y, w, h] = position(window, text).split('|').at(-1).split(',').map(Number);
    const top = await topSurface();
    return { x: x + top.x, y: y + top.y, w, h };
  };
  const click = async (window, text, options) => {
    const b = await box(window, text);
    log.push(`[test] clic su ${window}|${text} a ${b.x + b.w / 2},${b.y + b.h / 2}`);
    await page.mouse.click(b.x + b.w / 2, b.y + b.h / 2, options);
  };
  const MAIN = 'Prova gtkmm';

  // Quante texture arrivano alla pagina e quanto pesano. broadway.js crea un blob PNG per texture,
  // oppure un canvas se libgtk ha la patch 0012 (pixel grezzi).
  await page.addInitScript(() => {
    globalThis.blobLog = [];
    const create = URL.createObjectURL;
    URL.createObjectURL = (blob) => { blobLog.push([performance.now(), blob.size]); return create.call(URL, blob); };
    const context = CanvasRenderingContext2D.prototype, put = context.putImageData;
    context.putImageData = function (image, ...rest) {
      blobLog.push([performance.now(), image.data.length]);
      return put.call(this, image, ...rest);
    };
  });

  try {
    await page.goto(`${srv.url}/demo/gtkmm-prova/`);
    await waitFor('finestra', () => log.some((l) => l.startsWith('STATO prima-finestra-ms=')), 40_000);
    await box(MAIN, 'Conta');
    await shot('prima');

    // a. segnale clicked verso una lambda
    await click(MAIN, 'Conta');
    await waitFor('click 1', line('STATO click=1'));
    await click(MAIN, 'Conta');
    await waitFor('click 2', line('STATO click=2'));

    // b. campo di testo
    await click(MAIN, '[campo]');
    await page.keyboard.type('ciao', { delay: 60 });
    await waitFor('testo', line('STATO testo=ciao'));

    // c. eccezioni
    await click(MAIN, 'Eccezioni');
    await waitFor('eccezioni', line('STATO eccezioni=fine'));
    for (const name of EXCEPTIONS) expect.soft(log, name).toContain(`OK ${name}`);
    await click(MAIN, 'Conta');
    await waitFor('il main loop continua dopo le eccezioni', line('STATO click=3'));

    // d. canvas: 5 secondi di mouse in movimento
    const area = await box(MAIN, '[canvas]');
    await page.evaluate(() => { blobLog.length = 0; });
    // Un movimento ogni 8 ms senza attendere che la pagina lo gestisca (al massimo 4 in volo), come un
    // mouse vero: aspettando ogni risposta, il ritmo lo deciderebbe il test.
    const circle = async (ms) => {
      const start = Date.now();
      const flying = new Set();
      for (let a = 0; Date.now() - start < ms; a += 0.03) {
        const move = page.mouse.move(area.x + area.w * (0.5 + 0.4 * Math.cos(a)), area.y + area.h * (0.5 + 0.4 * Math.sin(a)))
          .finally(() => flying.delete(move));
        flying.add(move);
        if (flying.size >= 4) await Promise.race(flying);
        await new Promise((ok) => setTimeout(ok, 8));
      }
      await Promise.all(flying);
    };
    const cdp = process.env.PROFILO ? await page.context().newCDPSession(page) : null;
    if (cdp) { await cdp.send('Profiler.enable'); await cdp.send('Profiler.start'); }
    await circle(5500);
    if (cdp) writeFileSync(process.env.PROFILO, JSON.stringify((await cdp.send('Profiler.stop')).profile));
    await waitFor('misure del canvas', () => log.filter((l) => l.startsWith('STATO canvas_ms_medio=')).length >= 3);
    const textures = await page.evaluate(() => globalThis.blobLog.filter(([, size]) => size > 100_000));
    if (textures.length > 1) {
      const span = textures.at(-1)[0] - textures[0][0];
      log.push(`MISURA texture grandi nella pagina: ${textures.length}, una ogni ${(span / (textures.length - 1)).toFixed(1)} ms, `
        + `media ${(textures.reduce((s, t) => s + t[1], 0) / textures.length / 1024).toFixed(0)} KiB`);
    }

    // A misure finite: lo screenshot rallenta la pagina
    await circle(700);
    await shot('canvas');

    // e. dialogo modale, poi scelta del file
    await click(MAIN, 'Apri dialogo');
    await box('Dialogo modale', 'Apri file');
    expect((await topSurface()).count).toBe(2);
    await shot('dialogo');
    await click('Dialogo modale', 'Apri file');
    await box('Scegli un file', 'uno.txt');
    await shot('selettore');
    await click('Scegli un file', 'uno.txt');
    await click('Scegli un file', 'Open');
    await waitFor('file scelto', line('STATO file=/home/web_user/uno.txt'));
    await waitFor('contenuto', line('STATO contenuto=primo file'));
    await page.waitForTimeout(800);
    expect((await topSurface()).count, 'i dialoghi si sono chiusi').toBe(1);
    await click(MAIN, 'Conta');
    await waitFor('la finestra principale risponde ancora', line('STATO click=4'));
    await page.waitForTimeout(500);
    await shot('fine');

    log.push(`MISURA memoria wasm: ${(await page.evaluate(() => HEAPU8.length) / 2 ** 20).toFixed(1)} MiB`);
    if (process.env.MISURA_BROTLI) {
      const wasm = readFileSync(join(dist, 'gtkmm-prova.wasm'));
      const small = brotliCompressSync(wasm, { params: { [constants.BROTLI_PARAM_QUALITY]: 9 } });
      log.push(`MISURA wasm: ${(wasm.length / 2 ** 20).toFixed(1)} MiB, brotli -9 ${(small.length / 2 ** 20).toFixed(1)} MiB`);
    }
  } catch (e) {
    await shot('errore').catch(() => {});
    throw e;
  } finally {
    writeFileSync(join(proofs, `${NAME}.log`), log.join('\n') + '\n');
    console.log(log.join('\n'));
  }
  expect(bad).toEqual([]);
  expect(log.filter((l) => /CRITICAL|^FAIL/.test(l))).toEqual([]);
});
