// Comprime un file grande e lo divide in parti sotto il limite di Cloudflare per file (25 MiB).
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { brotliCompress, constants, gzip } from 'node:zlib';

// 8 MiB: ben sotto il limite, piu' parti in parallelo, e un errore di rete costa poco
export const BYTE_PARTE = 8 * 1024 * 1024;
export const sha256 = (dati) => createHash('sha256').update(dati).digest('hex');

const COMPRESSORI = {
  br: (dati, qualita) => promisify(brotliCompress)(dati, { params: {
    [constants.BROTLI_PARAM_QUALITY]: qualita, [constants.BROTLI_PARAM_LGWIN]: 24, [constants.BROTLI_PARAM_SIZE_HINT]: dati.length,
  } }),
  gzip: (dati) => promisify(gzip)(dati, { level: 9 }),
};

// brotli 11 su un wasm intero dura minuti: il risultato si conserva fuori dal repository
async function comprimi(formato, dati, impronta, qualita, conserva) {
  if (!conserva) return COMPRESSORI[formato](dati, qualita);
  const cartella = join(tmpdir(), 'sito-compressi');
  const copia = join(cartella, `${impronta}-${formato}${formato === 'br' ? qualita : 9}`);
  if (existsSync(copia)) return readFileSync(copia);
  const compressi = await COMPRESSORI[formato](dati, qualita);
  mkdirSync(cartella, { recursive: true });
  writeFileSync(`${copia}.tmp`, compressi);
  renameSync(`${copia}.tmp`, copia); // un'interruzione non lascia una copia a meta'
  return compressi;
}

// Scrive le parti in CARTELLA e restituisce la voce che scarica.js sa leggere.
export async function dividi(dati, nome, { cartella, url, qualita = 11, byteParte = BYTE_PARTE, conserva = true }) {
  const impronta = sha256(dati);
  mkdirSync(cartella, { recursive: true });
  const formati = {};
  await Promise.all(Object.keys(COMPRESSORI).map(async (formato) => {
    const compressi = await comprimi(formato, dati, impronta, qualita, conserva);
    const parti = [];
    for (let i = 0; i < compressi.length; i += byteParte) {
      const parte = compressi.subarray(i, i + byteParte);
      const suo = sha256(parte);
      const file = `${nome}.${suo.slice(0, 16)}.${formato}.${parti.length}.part`;
      writeFileSync(join(cartella, file), parte);
      parti.push({ url: `${url}${file}`, byte: parte.length, sha256: suo });
    }
    formati[formato] = { byte: compressi.length, parti };
  }));
  return { byte: dati.length, sha256: impronta, formati };
}
