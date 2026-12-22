// Compila ed esegue in Chromium la prova Cairo + Pango (tests/cairo-pango/).
// SKIP_BUILD=1 usa i file gia' presenti in tests/cairo-pango/dist/.
import { test, expect } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { startServer } from '../demo/serve.mjs';

const here = fileURLToPath(new URL('.', import.meta.url));
const proofs = fileURLToPath(new URL('../prove/fase1/', import.meta.url));

let srv;

test.beforeAll(async () => {
  test.setTimeout(180_000);
  if (!process.env.SKIP_BUILD) {
    const win = process.platform === 'win32';
    const bash = win ? join(process.env.SPIKE_TOOLS ?? join(process.env.USERPROFILE, 'spike-tools'), 'msys64/usr/bin/bash.exe') : 'bash';
    execFileSync(bash, ['-lc', 'bash cairo-pango/build.sh'], {
      cwd: here, stdio: 'inherit', env: { ...process.env, MSYSTEM: 'UCRT64', CHERE_INVOKING: '1' },
    });
  }
  srv = await startServer({ port: 0 });
});
test.afterAll(() => srv?.server.close());

test('Cairo e Pango su canvas', async ({ page, browser }) => {
  const log = [`Chromium ${browser.version()}`];
  page.on('console', (m) => log.push(m.type() === 'error' ? `[errore] ${m.text()}` : m.text()));
  page.on('pageerror', (e) => log.push(`[eccezione] ${e.stack ?? e}`));
  await page.goto(`${srv.url}/tests/cairo-pango/`);
  await expect.poll(() => log.some((l) => /^FINE|^\[eccezione\]|Aborted/.test(l)), { timeout: 20_000 }).toBe(true)
    .catch(() => log.push('[prova] tempo scaduto senza la riga FINE'));

  const pixels = await page.evaluate(() => {
    const canvas = document.getElementById('canvas');
    const ctx = canvas.getContext('2d');
    const at = (x, y) => [...ctx.getImageData(x, y, 1, 1).data];
    // Quota di pixel scuri in un'area
    const dark = (x, y, w, h) => {
      const { data } = ctx.getImageData(x, y, w, h);
      let n = 0;
      for (let i = 0; i < data.length; i += 4) if (data[i] < 90 && data[i + 1] < 90 && data[i + 2] < 90 && data[i + 3] === 255) n++;
      return n / (w * h);
    };
    return {
      size: [canvas.width, canvas.height],
      background: at(10, 10), rectLeft: at(50, 100), rectRight: at(250, 100), circle: at(380, 105),
      title: dark(40, 200, 460, 50), paragraph: dark(40, 262, 720, 100), mono: dark(40, 420, 500, 24),
      empty: dark(0, 460, 800, 40),
    };
  });
  log.push(`pixel ${JSON.stringify(pixels)}`);
  mkdirSync(proofs, { recursive: true });
  await page.screenshot({ path: join(proofs, 'cairo-pango.png'), fullPage: true });
  writeFileSync(join(proofs, 'cairo-pango.log'), log.join('\n') + '\n');
  console.log(log.join('\n'));

  expect(log.filter((l) => /^FAIL|^\[/.test(l))).toEqual([]);
  expect(log.some((l) => /^OK cairo-pango 800x500 font=DejaVu Sans$/.test(l))).toBe(true);
  expect(pixels.size).toEqual([800, 500]);
  expect(pixels.background).toEqual([255, 255, 255, 255]);
  // Gradiente: blu a sinistra, verde a destra
  expect(pixels.rectLeft[2]).toBeGreaterThan(pixels.rectLeft[1]);
  expect(pixels.rectRight[1]).toBeGreaterThan(pixels.rectRight[2]);
  // Arancione: canali R e B non scambiati
  expect(pixels.circle[0]).toBeGreaterThan(200);
  expect(pixels.circle[2]).toBeLessThan(80);
  for (const area of ['title', 'paragraph', 'mono']) {
    expect(pixels[area], area).toBeGreaterThan(0.02);
    expect(pixels[area], area).toBeLessThan(0.5);
  }
  expect(pixels.empty).toBe(0);
});
