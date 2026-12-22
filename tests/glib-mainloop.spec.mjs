// Compila ed esegue in Chromium la prova di GLib (tests/glib-mainloop/).
// SKIP_BUILD=1 usa i file gia' presenti in tests/glib-mainloop/dist/.
import { test, expect } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { startServer } from '../demo/serve.mjs';

const here = fileURLToPath(new URL('.', import.meta.url));
const proofs = fileURLToPath(new URL('../prove/fase1/', import.meta.url));
const NAMES = ['a timeout', 'b idle', 'b2 idle continuo', 'c segnale via ffi_call', 'd cast incompatibili',
  'e1 loop annidato', 'e2 loop annidato', 'e3 loop annidato', 'f GRegex', 'g GThreadPool', 'g GTask', 'h risveglio',
  'i tipi di ffi_call'];

let srv;

test.beforeAll(async () => {
  test.setTimeout(180_000);
  if (!process.env.SKIP_BUILD) {
    const win = process.platform === 'win32';
    const bash = win ? join(process.env.SPIKE_TOOLS ?? join(process.env.USERPROFILE, 'spike-tools'), 'msys64/usr/bin/bash.exe') : 'bash';
    execFileSync(bash, ['-lc', 'bash glib-mainloop/build.sh'], {
      cwd: here, stdio: 'inherit', env: { ...process.env, MSYSTEM: 'UCRT64', CHERE_INVOKING: '1' },
    });
  }
  srv = await startServer({ port: 0 });
});
test.afterAll(() => srv?.server.close());

test('GLib main loop con JSPI', async ({ page, browser }) => {
  const log = [`Chromium ${browser.version()}`];
  page.on('console', (m) => log.push(m.type() === 'error' ? `[errore] ${m.text()}` : m.text()));
  page.on('pageerror', (e) => log.push(`[eccezione] ${e.stack ?? e}`));
  await page.goto(`${srv.url}/tests/glib-mainloop/`);
  await expect.poll(() => log.some((l) => /^FINE|^\[eccezione\]|Aborted/.test(l)), { timeout: 20_000 }).toBe(true)
    .catch(() => log.push('[prova] tempo scaduto senza la riga FINE'));
  mkdirSync(proofs, { recursive: true });
  await page.screenshot({ path: join(proofs, 'glib-mainloop.png'), fullPage: true });
  writeFileSync(join(proofs, 'glib-mainloop.log'), log.join('\n') + '\n');
  console.log(log.join('\n'));

  for (const name of NAMES) expect.soft(log.some((l) => l.startsWith(`OK ${name}`)), name).toBe(true);
  expect(log.filter((l) => /^FAIL|^\[/.test(l))).toEqual([]);
});
