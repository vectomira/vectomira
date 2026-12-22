// Server di prova: come demo/serve.mjs, ma prende /demo/estensioni-prova/runtime/ da PYO_DIR, fuori dal repository
// (demo/serve.mjs serve una sola radice).
// Uso: node demo/estensioni-prova/servi.mjs [--port 8080] [--coop]
import { createServer } from 'node:http';
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import { extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const RADICE = resolve(fileURLToPath(new URL('../..', import.meta.url)));
export const RUNTIME = join(process.env.PYO_DIR ?? join(homedir(), 'spike-tools/w/pyodide'), 'runtime');
export const PAGINA = '/demo/estensioni-prova/';
const TIPI = {
  '.html': 'text/html; charset=utf-8', '.mjs': 'text/javascript', '.js': 'text/javascript', '.py': 'text/plain; charset=utf-8',
  '.wasm': 'application/wasm', '.json': 'application/json', '.svg': 'image/svg+xml', '.zip': 'application/zip', '.css': 'text/css',
};

export function avviaServer({ port = 0, coop = false } = {}) {
  const server = createServer(async (req, res) => {
    const h = { 'Cache-Control': 'no-store' };
    if (coop) Object.assign(h, { 'Cross-Origin-Opener-Policy': 'same-origin', 'Cross-Origin-Embedder-Policy': 'require-corp' });
    try {
      const via = decodeURIComponent(new URL(req.url, 'http://x').pathname);
      const dentro = via.startsWith(`${PAGINA}runtime/`);
      const base = dentro ? RUNTIME : RADICE;
      let file = resolve(join(base, dentro ? via.slice(`${PAGINA}runtime/`.length) : via));
      if (file !== base && !file.startsWith(base + sep)) throw new Error('fuori dalla radice');
      if ((await stat(file)).isDirectory()) file = join(file, 'index.html');
      const { size } = await stat(file);
      res.writeHead(200, { ...h, 'Content-Type': TIPI[extname(file)] ?? 'application/octet-stream', 'Content-Length': size });
      createReadStream(file).on('error', () => res.destroy()).pipe(res);
    } catch { res.writeHead(404, h).end('non trovato'); }
  });
  return new Promise((ok, ko) => {
    server.once('error', ko);
    server.listen(port, '127.0.0.1', () => ok({ server, url: `http://127.0.0.1:${server.address().port}` }));
  });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const i = process.argv.indexOf('--port');
  const { url } = await avviaServer({ port: i < 0 ? 8080 : Number(process.argv[i + 1]), coop: process.argv.includes('--coop') });
  console.log(url + PAGINA);
}
