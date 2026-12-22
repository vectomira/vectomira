// Dimensione di cio' che il browser scarica in un caricamento a freddo, file per file.
//
//   grezzi    byte del corpo dopo l'eventuale decompressione HTTP
//   brotli    qualita' 11, finestra 2^24, calcolati qui con zlib di Node: e' quanto un server ben configurato
//             invierebbe. IL TOTALE BROTLI E' IL VALORE DA RIPORTARE. demo/serve.mjs non comprime.
//   gzip      livello 9, per confronto
//
// Si contano le risposte 2xx http(s), una volta per URL (`richieste` dice quante volte e' stato chiesto).
// Esclusi blob: e data: (i PNG che broadway.js crea in pagina non passano dalla rete) e le intestazioni HTTP.
// Font, icone e altri file virtuali non hanno una riga propria: con --embed-file stanno nel .wasm (o nel .js con
// SINGLE_FILE), con --preload-file nel .data. Per sapere quanto pesano bisogna guardare la build.
// I file chiesti dopo la fine dell'attesa (`attesaMs` dopo il pronto) non sono contati.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { brotliCompress, constants, gzip } from 'node:zlib';
import { apriIndirizzo, attesa, caricaEAspetta, eseguitoDirettamente, lanciaBrowser, leggiArgomenti, mib, nuovaPagina } from './comune.mjs';

const brotli = promisify(brotliCompress), gz = promisify(gzip);

export async function misuraDimensione(url, { pronto, vista, attesaMs = 3000, ...lancio } = {}) {
  const risposte = new Map();
  const falliti = [];
  const browser = await lanciaBrowser(lancio);
  try {
    const page = await nuovaPagina(browser, { vista });
    page.on('response', (r) => {
      const u = r.url();
      if (!/^https?:/.test(u)) return;
      if (!r.ok()) { if (r.status() >= 400) falliti.push(`${r.status()} ${u}`); return; }
      const voce = risposte.get(u) ?? { url: u, richieste: 0 };
      voce.richieste++;
      // Il corpo va chiesto subito: Chromium scarta i corpi grandi dalla sua cache di ispezione
      voce.corpo ??= r.body().catch(() => null);
      risposte.set(u, voce);
    });
    page.on('requestfailed', (r) => falliti.push(`${r.failure()?.errorText} ${r.url()}`));
    await caricaEAspetta(page, url, pronto);
    await attesa(attesaMs);

    const file = await Promise.all([...risposte.values()].map(async ({ url: u, richieste, corpo }) => {
      let body = await corpo, origine = 'browser';
      if (!body) { // scartato dal browser: lo si riprende da Node
        origine = 'riscaricato';
        const r = await fetch(u);
        if (!r.ok) throw new Error(`corpo non disponibile: ${u}`);
        body = Buffer.from(await r.arrayBuffer());
      }
      const [br, g] = await Promise.all([
        brotli(body, { params: { [constants.BROTLI_PARAM_QUALITY]: 11, [constants.BROTLI_PARAM_LGWIN]: 24, [constants.BROTLI_PARAM_SIZE_HINT]: body.length } }),
        gz(body, { level: 9 }),
      ]);
      return { url: u, richieste, grezzi: body.length, brotli: br.length, gzip: g.length, origine };
    }));
    file.sort((a, b) => b.brotli - a.brotli);
    const somma = (k) => file.reduce((t, f) => t + f[k], 0);
    return { file, totale: { file: file.length, grezzi: somma('grezzi'), brotli: somma('brotli'), gzip: somma('gzip') }, falliti };
  } finally {
    await browser.close();
  }
}

export function tabellaDimensione({ file, totale, falliti }) {
  const riga = (...c) => c.map((x, i) => (i < 3 ? String(x).padStart(12) : x)).join('  ');
  return [
    riga('grezzi', 'brotli 11', 'gzip 9', 'file'),
    ...file.map((f) => riga(f.grezzi, f.brotli, f.gzip, `${new URL(f.url).pathname}${f.richieste > 1 ? ` (x${f.richieste})` : ''}${f.origine === 'browser' ? '' : ` [${f.origine}]`}`)),
    riga(totale.grezzi, totale.brotli, totale.gzip, `TOTALE, ${totale.file} file (${mib(totale.grezzi)} grezzi, ${mib(totale.brotli)} brotli)`),
    ...falliti.map((f) => `richiesta fallita: ${f}`),
  ].join('\n');
}

if (eseguitoDirettamente(import.meta.url)) {
  const { indirizzo, opzioni } = leggiArgomenti({ attesa: { type: 'string', default: '3' } });
  const sito = await apriIndirizzo(indirizzo, opzioni);
  try {
    const r = await misuraDimensione(sito.url, { ...opzioni, attesaMs: Number(opzioni.attesa) * 1000 });
    writeFileSync(join(opzioni.uscita, 'dimensione.json'), JSON.stringify(r, null, 2) + '\n');
    writeFileSync(join(opzioni.uscita, 'dimensione.txt'), tabellaDimensione(r) + '\n');
    console.log(tabellaDimensione(r));
  } finally {
    sito.chiudi();
  }
}
