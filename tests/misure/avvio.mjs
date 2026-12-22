// Tempo di avvio a freddo. Ogni ripetizione usa un processo di browser nuovo: niente cache HTTP, niente cache
// del wasm compilato, niente processi gia' caldi. L'avvio del browser stesso NON e' compreso.
//
//   prontoMs          da page.goto al segnale di pronto, misurato da Node: E' IL VALORE DA RIPORTARE
//   superficieCreataMs / superficieVisibileMs / contenutoMs
//                     prima superficie nel DOM / visibile / con un'immagine decodificata (dall'inizio della
//                     navigazione, visto da requestAnimationFrame: precisione di un fotogramma, ~16 ms)
//   scaricamentoMs    dalla prima richiesta all'ultimo byte dei file arrivati prima del pronto
//   wasmMs            dalla chiamata a WebAssembly.instantiate* alla sua risoluzione. Con instantiateStreaming
//                     la compilazione procede durante lo scaricamento, quindi lo comprende
//   wasmDopoReteMs    quota di wasmMs dopo l'ultimo byte del .wasm: compilazione e istanziazione residue
//   programmaMs       dalla fine dell'istanziazione al contenuto: main() di GTK fino alla prima finestra
//
// Limiti: su localhost la rete non pesa; la compilazione ottimizzata (TurboFan) continua dopo il pronto. La cache
// dei file del sistema operativo resta calda dopo la prima ripetizione.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { apriIndirizzo, caricaEAspetta, eseguitoDirettamente, lanciaBrowser, leggiArgomenti, mediana, nuovaPagina } from './comune.mjs';

const r0 = (x) => (x == null ? null : Math.round(x));

export async function misuraAvvio(url, { ripetizioni = 3, pronto, vista, screenshot, ...lancio } = {}) {
  const prove = [];
  for (let i = 0; i < ripetizioni; i++) {
    const browser = await lanciaBrowser(lancio);
    try {
      const page = await nuovaPagina(browser, { vista });
      const prontoMs = await caricaEAspetta(page, url, pronto);
      const d = await page.evaluate(() => ({
        tappe: __misure.tappe,
        wasm: __misure.wasm,
        pagina: performance.getEntriesByType('navigation')[0].responseEnd,
        ora: performance.now(),
        file: performance.getEntriesByType('resource').filter((e) => /^https?:/.test(e.name))
          .map((e) => ({ url: e.name, inizio: e.startTime, fine: e.responseEnd, byte: e.encodedBodySize })),
      }));
      const prima = d.file.filter((f) => f.fine > 0 && f.fine <= d.ora);
      const chiamate = d.wasm.filter((w) => w.fine != null);
      const wasmInizio = chiamate.length ? Math.min(...chiamate.map((w) => w.inizio)) : null;
      const wasmFine = chiamate.length ? Math.max(...chiamate.map((w) => w.fine)) : null;
      const reteWasm = prima.filter((f) => /\.wasm(\?|$)/.test(f.url)).map((f) => f.fine);
      const ultimoWasm = reteWasm.length ? Math.max(...reteWasm) : null;
      prove.push({
        prontoMs: r0(prontoMs),
        superficieCreataMs: r0(d.tappe.creata),
        superficieVisibileMs: r0(d.tappe.visibile),
        contenutoMs: r0(d.tappe.contenuto),
        scaricamentoMs: r0(Math.max(d.pagina, ...prima.map((f) => f.fine))),
        wasmMs: wasmFine == null ? null : r0(wasmFine - wasmInizio),
        wasmDopoReteMs: wasmFine == null || ultimoWasm == null ? null : r0(wasmFine - Math.max(wasmInizio, ultimoWasm)),
        programmaMs: wasmFine == null || d.tappe.contenuto == null ? null : r0(d.tappe.contenuto - wasmFine),
        file: prima.map((f) => ({ ...f, inizio: r0(f.inizio), fine: r0(f.fine) })),
      });
      if (screenshot && i === 0) await page.screenshot({ path: screenshot });
    } finally {
      await browser.close();
    }
  }
  const campi = Object.keys(prove[0]).filter((k) => k !== 'file');
  return { mediana: Object.fromEntries(campi.map((k) => [k, r0(mediana(prove.map((p) => p[k])))])), prove };
}

export const rigaAvvio = ({ mediana: m, prove }) => `pronto ${m.prontoMs} ms (mediana di ${prove.map((p) => p.prontoMs).join(', ')}); `
  + `scaricamento ${m.scaricamentoMs}, wasm ${m.wasmMs} (dopo la rete ${m.wasmDopoReteMs}), programma ${m.programmaMs}, contenuto a ${m.contenutoMs}`;

if (eseguitoDirettamente(import.meta.url)) {
  const { indirizzo, opzioni } = leggiArgomenti({ ripetizioni: { type: 'string', default: '3' } });
  const sito = await apriIndirizzo(indirizzo, opzioni);
  try {
    const r = await misuraAvvio(sito.url, { ...opzioni, ripetizioni: Number(opzioni.ripetizioni), screenshot: join(opzioni.uscita, 'avvio.png') });
    writeFileSync(join(opzioni.uscita, 'avvio.json'), JSON.stringify(r, null, 2) + '\n');
    console.log(rigaAvvio(r));
  } finally {
    sito.chiudi();
  }
}
