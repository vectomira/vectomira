// Esegue ogni prova in una pagina nuova, per una o piu' varianti di link in dist/.
// Uso: node varianti.mjs glib-mainloop ffi-originale senza-cast
import { chromium } from '@playwright/test';
import { startServer } from '../../demo/serve.mjs';

const { server, url } = await startServer({ port: 0 });
const browser = await chromium.launch();
{
  const page = await browser.newPage();
  await page.goto('about:blank');
  const fps = await page.evaluate(() => new Promise((ok) => {
    let n = 0; const t0 = performance.now();
    const f = () => { n++; performance.now() - t0 < 1000 ? requestAnimationFrame(f) : ok(n); };
    requestAnimationFrame(f);
  }));
  console.log(`Chromium ${browser.version()}, pagina vuota: ${fps} fotogrammi/s`);
  await page.close();
}
for (const build of process.argv.slice(2)) {
  console.log(`== ${build}`);
  for (const t of 'abcdeEFfghi') {
    const page = await browser.newPage();
    const log = [];
    page.on('console', (m) => log.push(m.text()));
    page.on('pageerror', (e) => log.push(`[eccezione] ${String(e.stack ?? e).split('\n').slice(0, 4).join(' | ')}`));
    await page.goto(`${url}/tests/glib-mainloop/?build=${build}&prove=${t}`);
    const end = Date.now() + 6000;
    while (Date.now() < end && !log.some((l) => /^FINE|eccezione/.test(l))) await page.waitForTimeout(50);
    if (!log.some((l) => /^FINE|eccezione/.test(l))) log.push('[tempo scaduto]');
    for (const l of log.filter((l) => !/^(GLib |FINE)/.test(l))) console.log(`${t}  ${l.slice(0, 600)}`);
    await page.close();
  }
}
await browser.close();
server.close();
