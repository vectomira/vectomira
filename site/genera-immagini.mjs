// Disegna in locale le icone e l'immagine di anteprima per i social (statici/*.png), da segno.svg e disegno.json.
// Senza nome ne' testo: valgono per tutte e due le lingue, e non vanno rifatte se cambiano nome o stato.
// Richiede npm install in tests/. Uso: node site/genera-immagini.mjs
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const qui = (f) => fileURLToPath(new URL(f, import.meta.url));
const { chromium } = createRequire(qui('../tests/package.json'))('@playwright/test');
const { uccello, ala } = JSON.parse(readFileSync(qui('./disegno.json'), 'utf8'));
const segno = readFileSync(qui('./statici/segno.svg'), 'utf8');
const pieno = segno.replace(' rx="7"', ''); // iOS e Android arrotondano da soli
const nodi = [[96, 190], [206, 108], [612, 306], [412, 366], [158, 300]].map(([x, y]) => `<rect x="${x - 7}" y="${y - 7}" width="14" height="14"/>`).join('');

const browser = await chromium.launch();
async function disegna(nome, larghezza, altezza, corpo) {
  const page = await browser.newPage({ viewport: { width: larghezza, height: altezza } });
  await page.setContent(`<style>*{margin:0}body{width:${larghezza}px;height:${altezza}px;overflow:hidden}svg{display:block}</style>${corpo}`);
  await page.screenshot({ path: join(qui('./statici'), nome), omitBackground: true });
  await page.close();
}
for (const [nome, lato, svg] of [['icona-180.png', 180, pieno], ['icona-192.png', 192, segno], ['icona-512.png', 512, segno]]) {
  await disegna(nome, lato, lato, svg.replace('<svg ', `<svg width="${lato}" height="${lato}" `));
}
// Mascherabile: il disegno sta nel cerchio centrale (80%), il fondo arriva ai bordi
await disegna('icona-maschera-512.png', 512, 512, pieno.replace('<svg ', '<svg width="512" height="512" ').replace('viewBox="0 0 32 32"', 'viewBox="-5 -5 42 42"').replace('<rect width="32" height="32"', '<rect x="-5" y="-5" width="42" height="42"'));
await disegna('anteprima.png', 1200, 630, `<svg width="1200" height="630" viewBox="0 0 1200 630">
<defs><pattern id="g" width="42" height="42" patternUnits="userSpaceOnUse"><path d="M42 0H0V42" fill="none" stroke="#17193a" stroke-opacity=".1"/></pattern></defs>
<rect width="1200" height="630" fill="#ffc61a"/><rect width="1200" height="630" fill="url(#g)"/>
<g transform="translate(20 -95) scale(1.68)"><path d="${uccello}" fill="#2438d6"/><path d="${ala}" fill="none" stroke="#17193a" stroke-width="5" stroke-linecap="round" opacity=".55"/><circle cx="176" cy="160" r="8" fill="#ffc61a"/>
<path d="M316 176 468 252" stroke="#c4104f" stroke-width="1.5"/><g fill="#c4104f"><circle cx="316" cy="176" r="6"/><circle cx="468" cy="252" r="6"/></g>
<g fill="#fff" stroke="#c4104f" stroke-width="2.5">${nodi}</g><rect x="385" y="207" width="14" height="14" fill="#c4104f" stroke="#fff" stroke-width="2.5"/></g></svg>`);
await browser.close();
