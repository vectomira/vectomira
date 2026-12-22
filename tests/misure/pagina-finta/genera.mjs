// Scrive in dist/ (ignorata da git) i file binari della pagina finta. Contenuto sempre uguale.
import { mkdirSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';

export const WASM_BYTES = 160 * 65536;
export const RANDOM_BYTES = 1.5 * 2 ** 20;
export const DATA_BYTES = 2 * RANDOM_BYTES;

export function generaPaginaFinta() {
  const dist = new URL('./dist/', import.meta.url);
  mkdirSync(dist, { recursive: true });
  // (module (memory (export "memory") 160))
  writeFileSync(new URL('finto.wasm', dist), Buffer.from('0061736d0100000005040100a001070a01066d656d6f72790200', 'hex'));
  // Meta' incomprimibile, meta' zeri: brotli deve dare circa RANDOM_BYTES
  const data = Buffer.alloc(DATA_BYTES);
  for (let i = 0; i < RANDOM_BYTES; i += 32) createHash('sha256').update(String(i)).digest().copy(data, i);
  writeFileSync(new URL('dati.data', dist), data);
}
