// Esegue le estensioni vere di Inkscape (Pyodide, Chromium) sull'uccello della pagina iniziale e ne salva l'uscita
// in site/statici/esempi/. Le immagini della sezione "estensioni" sono queste uscite, non disegni fatti a mano.
// Richiede: bash demo/estensioni-prova/prepara.sh, e npm install in tests/. Uso: node site/genera-esempi.mjs
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { avviaServer, PAGINA } from '../demo/estensioni-prova/servi.mjs';

const qui = (f) => fileURLToPath(new URL(f, import.meta.url));
const { chromium } = createRequire(qui('../tests/package.json'))('@playwright/test');
const { uccello, ala } = JSON.parse(readFileSync(qui('./disegno.json'), 'utf8'));
const documento = (altro = '') => `<svg xmlns="http://www.w3.org/2000/svg" width="620" height="400" viewBox="40 60 620 400" id="svg1"><defs id="defs1"/><g id="strato"><path id="uccello" d="${uccello}" style="fill:#2438d6;stroke:none"/><path id="ala" d="${ala}" style="fill:none;stroke:#17193a;stroke-width:5;stroke-linecap:round"/>${altro}<circle id="occhio" cx="176" cy="160" r="8" style="fill:#ffc61a"/></g></svg>`;

// [file di uscita, estensione, selezione, parametri]
const CASI = [
  ['fractalize', 'fractalize.inx', ['uccello'], { subdivs: 6, smooth: 4 }],
  ['voronoi', 'voronoi_fill.inx', ['uccello'], { size: 34, border: 0 }],
  ['long-shadow', 'long_shadow.inx', ['uccello'], { magnitude: 40, angle: 45 }],
  ['negative', 'color_negative.inx', [], {}],
  ['number-nodes', 'path_number_nodes.inx', ['uccello'], {}],
  ['flatten', 'flatten.inx', ['uccello'], { flatness: 14 }],
  ['handles', 'handles.inx', ['uccello'], {}],
  ['pattern', 'patternalongpath.inx', ['seme', 'bordo'], { copymode: 'Repeated', space: 8 }, `<path id="bordo" d="${uccello}" style="fill:none;stroke:#17193a;stroke-width:2"/><path id="seme" d="M0 0 L14 -8 L28 0 L14 8 Z" style="fill:#c4104f;stroke:none"/>`],
];
const { server, url } = await avviaServer();
const browser = await chromium.launch();
const page = await browser.newPage();
await page.goto(url + PAGINA);
mkdirSync(qui('./statici/esempi'), { recursive: true });
const solo = process.argv.slice(2);
for (const [nome, est, selezione, parametri, altro] of CASI.filter(([n]) => !solo.length || solo.includes(n))) {
  const r = await page.evaluate(async ([est, selezione, parametri, svg]) => {
    globalThis.p ??= new (await import('./estensioni.mjs')).Ponte();
    const { uscita, ...r } = await p.eseguiEstensione(est, { selezione, parametri, seme: 7 }, svg);
    return r;
  }, [est, selezione, parametri, documento(altro)]);
  const uguale = r.svgUscita === documento(altro);
  console.log(nome, 'codice', r.codiceUscita, r.svgUscita.length, uguale ? 'INVARIATO' : '', r.stderr.slice(0, 200));
  if (r.codiceUscita !== 0 || uguale) { process.exitCode = 1; continue; }
  writeFileSync(join(qui('./statici/esempi'), `${nome}.svg`), r.svgUscita);
}
await browser.close();
server.close();
