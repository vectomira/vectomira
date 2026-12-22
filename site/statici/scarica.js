// Scarica un file diviso in parti compresse e lo restituisce come flusso di byte decompressi.
//
// file (scritto da assembla.mjs): { byte, sha256, formati: { br|gzip: { byte, parti: [{ url, byte, sha256 }] } } }
// Le parti sono pezzi consecutivi di un solo flusso compresso. Ogni parte viene confrontata con il suo
// SHA-256 prima di entrare nella decompressione: un byte sbagliato non arriva mai al compilatore wasm.

export function scegliFormato() {
  try { new DecompressionStream('brotli'); return 'br'; } catch { return 'gzip'; } // Chromium 161: solo gzip
}

const TENTATIVI = 3;
const INSIEME = 3; // parti in volo (e quindi in memoria) nello stesso momento

export function scarica(file, { formato = scegliFormato(), avanzamento = () => {}, errore = () => {}, base = globalThis.location?.href } = {}) {
  const { parti, byte: totale } = file.formati[formato];
  let ricevuti = 0;
  const conta = (n) => { ricevuti += n; avanzamento(ricevuti, totale); };

  async function parte({ url, byte, sha256 }) {
    for (let tentativo = 1; ; tentativo++) {
      let letti = 0;
      try {
        // Dal secondo tentativo si salta la copia in cache, che potrebbe essere quella guasta
        const r = await fetch(new URL(url, base), { credentials: 'same-origin', cache: tentativo > 1 ? 'reload' : 'default' });
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        const dati = new Uint8Array(byte);
        for await (const pezzo of pezzi(r.body)) {
          if (letti + pezzo.length > byte) throw new Error('troppi byte');
          dati.set(pezzo, letti);
          letti += pezzo.length;
          conta(pezzo.length);
        }
        if (letti !== byte) throw new Error(`${letti} byte invece di ${byte}`);
        const impronta = await crypto.subtle.digest('SHA-256', dati);
        if (esadecimale(impronta) !== sha256) throw new Error('SHA-256 diverso');
        return dati;
      } catch (e) {
        conta(-letti);
        if (tentativo === TENTATIVI) throw new Error(`${url}: ${e.message}`, { cause: e });
        await new Promise((ok) => setTimeout(ok, 500 * tentativo));
      }
    }
  }

  const inCorso = [];
  let prossima = 0;
  const avvia = () => {
    while (inCorso.length < INSIEME && prossima < parti.length) {
      const p = parte(parti[prossima++]);
      p.catch(() => {}); // l'errore si legge quando tocca a questa parte
      inCorso.push(p);
    }
  };
  avanzamento(0, totale);
  return new ReadableStream({
    async pull(c) {
      avvia();
      if (!inCorso.length) return c.close();
      const dati = await inCorso[0].catch((e) => { errore(e); throw e; });
      inCorso.shift();
      avvia();
      c.enqueue(dati);
    },
  }, { highWaterMark: 0 }).pipeThrough(new DecompressionStream(formato === 'br' ? 'brotli' : 'gzip'));
}

async function* pezzi(flusso) { // ReadableStream non e' iterabile ovunque
  const lettore = flusso.getReader();
  try {
    for (let r; !(r = await lettore.read()).done;) yield r.value;
  } finally { lettore.cancel().catch(() => {}); }
}

export const esadecimale = (b) => Array.from(new Uint8Array(b), (x) => x.toString(16).padStart(2, '0')).join('');
