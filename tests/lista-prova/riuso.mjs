// Le texture vengono rispedite quando il loro contenuto non cambia? Conta contenuti diversi e spedizioni totali
// durante 60 scatti di rotella. Se il riuso dei nodi di gskbroadwayrenderer.c funziona, ogni testo parte una volta.
// Uso: node tests/lista-prova/riuso.mjs
import { chromium } from '@playwright/test';
import { startServer } from '../../demo/serve.mjs';
import { attesa } from '../misure/comune.mjs';

const srv = await startServer({ port: 0 });
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const pronto = page.waitForEvent('console', { predicate: (m) => m.text() === 'STATO pronto', timeout: 60_000 });
await page.goto(`${srv.url}/demo/lista-prova/`);
await pronto;
await attesa(1000);
await page.evaluate(() => {
  globalThis.viste = new Map();
  const Vera = PixelTexture;
  PixelTexture = function (id, data, w, h) {
    let k = `${w}x${h}:`;
    for (let i = 0; i < data.length; i += 8192) k += String.fromCharCode(...data.subarray(i, i + 8192));
    const v = viste.get(k) ?? { w, volte: 0 };
    v.volte++;
    viste.set(k, v);
    return new Vera(id, data, w, h);
  };
});
await page.mouse.move(640, 400);
for (let i = 0; i < 60; i++) { await page.mouse.wheel(0, 100); await attesa(100); }
console.log(await page.evaluate(() => {
  const conta = (l) => ({ contenutiDiversi: l.length, spedizioni: l.reduce((s, v) => s + v.volte, 0) });
  const v = [...viste.values()];
  return { testi: conta(v.filter((x) => x.w > 40)), iconeEPezzi: conta(v.filter((x) => x.w <= 40)) };
}));
await browser.close();
srv.server.closeAllConnections();
srv.server.close();
