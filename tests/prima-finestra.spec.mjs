// Apre la prima finestra GTK in Chromium, clicca il bottone e scrive nel campo con eventi veri.
// Richiede demo/prima-finestra/dist/ (bash demo/prima-finestra/build.sh).
import { test, expect } from '@playwright/test';
import { mkdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { startServer } from '../demo/serve.mjs';

const dist = fileURLToPath(new URL('../demo/prima-finestra/dist/', import.meta.url));
const proofs = fileURLToPath(new URL('../prove/fase2/', import.meta.url));
let srv;

test.beforeAll(async () => { srv = await startServer({ port: 0 }); });
test.afterAll(() => srv?.server.close());

test('prima finestra GTK: clic e tastiera', async ({ page, browser }) => {
  test.setTimeout(90_000);
  mkdirSync(proofs, { recursive: true });
  const log = [`Chromium ${browser.version()}`];
  const bad = [];
  page.on('console', (m) => log.push(m.type() === 'error' ? `[errore] ${m.text()}` : m.text()));
  page.on('pageerror', (e) => { bad.push(String(e)); log.push(`[eccezione] ${e.stack ?? e}`); });
  const seen = (line) => log.includes(line);
  // Aspetta una riga dell'app; si ferma subito se il wasm e' caduto
  const waitFor = (what, ok) => expect.poll(() => {
    if (bad.length || log.some((l) => l.includes('Aborted('))) throw new Error(`programma caduto: ${bad[0] ?? 'abort'}`);
    return ok();
  }, { message: what, timeout: 40_000 }).toBeTruthy();
  const center = (name) => {
    const [x, y, w, h] = log.map((l) => l.match(`^STATO posizione ${name}=(.*)$`)).find(Boolean)[1].split(',').map(Number);
    return [x + w / 2, y + h / 2];
  };

  try {
    await page.goto(`${srv.url}/demo/prima-finestra/`);
    await waitFor('finestra', () => log.some((l) => l.startsWith('STATO prima-finestra-ms='))
      && log.some((l) => l.startsWith('STATO finestra=')));
    const { width, height } = page.viewportSize();
    expect(seen(`STATO finestra=${width}x${height}`), 'la finestra riempie la pagina').toBe(true);
    await page.waitForTimeout(500);
    await page.screenshot({ path: join(proofs, 'prima-finestra-prima.png') });

    await page.mouse.click(...center('bottone'));
    await waitFor('contatore 1', () => seen('STATO contatore=1'));
    await page.mouse.click(...center('bottone'));
    await waitFor('contatore 2', () => seen('STATO contatore=2'));

    await page.mouse.click(...center('campo'));
    await page.keyboard.type('ciao', { delay: 60 });
    await waitFor('testo', () => seen('STATO testo=ciao'));
    await page.waitForTimeout(500);
    await page.screenshot({ path: join(proofs, 'prima-finestra.png') });

    const heap = await page.evaluate(() => HEAPU8.length);
    log.push(`MISURA memoria wasm: ${(heap / 2 ** 20).toFixed(1)} MiB`);
    log.push(`MISURA wasm grezzo: ${(statSync(join(dist, 'prima-finestra.wasm')).size / 2 ** 20).toFixed(1)} MiB`);
  } catch (e) {
    await page.screenshot({ path: join(proofs, 'prima-finestra-errore.png') }).catch(() => {});
    throw e;
  } finally {
    writeFileSync(join(proofs, 'prima-finestra.log'), log.join('\n') + '\n');
    console.log(log.join('\n'));
  }
  expect(bad).toEqual([]);
  expect(log.filter((l) => l.includes('CRITICAL'))).toEqual([]);
});
