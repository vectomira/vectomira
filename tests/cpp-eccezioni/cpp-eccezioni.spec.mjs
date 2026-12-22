// Esegue in Chromium il caso minimo. Prima: bash tests/cpp-eccezioni/build.sh
import { test, expect } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { startServer } from '../../demo/serve.mjs';

const proofs = fileURLToPath(new URL('../../prove/fase4/', import.meta.url));

test('eccezioni wasm + cast emulati + JSPI + longjmp wasm', async ({ page }) => {
  const srv = await startServer({ port: 0 });
  const log = [];
  page.on('console', (m) => log.push(m.type() === 'error' ? `[errore] ${m.text()}` : m.text()));
  page.on('pageerror', (e) => log.push(`[eccezione] ${e.stack ?? e}`));
  await page.goto(`${srv.url}/tests/cpp-eccezioni/`);
  await expect.poll(() => log.some((l) => /^FINE|^\[/.test(l)), { timeout: 20_000 }).toBe(true).catch(() => {});
  srv.server.close();
  mkdirSync(proofs, { recursive: true });
  writeFileSync(proofs + 'cpp-eccezioni.log', log.join('\n') + '\n');
  console.log(log.join('\n'));
  expect(log.filter((l) => /^FAIL|^\[/.test(l))).toEqual([]);
  expect(log.filter((l) => l.startsWith('OK ')).length).toBe(15);
  expect(log).toContain('FINE');
});
