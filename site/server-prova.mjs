// Imita Workers static assets per le prove locali: _headers, compressione al volo dei tipi elencati
// nella documentazione, 404.html, barra finale, nessuna risposta parziale alle richieste Range.
// Uso: node site/server-prova.mjs [--port 8788] [--radice site/dist-prova] [--assistente [--fornitore deepseek]]
// --assistente: anche il servizio dell'assistente, con l'abbonamento Claude di chi e' autenticato nella CLI oppure con il fornitore
// indicato da --fornitore o ASSISTENTE_FORNITORE (vedi assistente/servizio/scegli.mjs). Vuole un sito assemblato con
// ASSISTENTE_PROVA=1 (vedi assembla.mjs).
import { createServer } from 'node:http';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { extname, join, resolve, sep } from 'node:path';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { brotliCompressSync, constants } from 'node:zlib';

const TIPI = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.png': 'image/png', '.xml': 'application/xml', '.webmanifest': 'application/manifest+json', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.txt': 'text/plain; charset=utf-8', '.wasm': 'application/wasm', '.py': 'text/x-python; charset=utf-8' };
const COMPRESSI = /^(text\/|application\/(json|wasm|javascript|xml|manifest\+json)|image\/svg)/;

export function leggiHeaders(testo) {
  const regole = [];
  for (const riga of testo.split(/\r?\n/)) {
    if (!riga.trim() || riga.startsWith('#')) continue;
    if (/^\S/.test(riga)) regole.push({ schema: new RegExp(`^${riga.trim().split('*').map((s) => s.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*')}$`), righe: [] });
    else { const i = riga.indexOf(':'); regole.at(-1).righe.push([riga.slice(0, i).trim(), riga.slice(i + 1).trim()]); }
  }
  return regole;
}

// extra: { '/percorso': cartella } per servire file di prova che non fanno parte del sito
// assistente: fornitore per assistente/servizio/nucleo.mjs; serve /assistente/v1/ sulla stessa origine
export function avviaServer({ port = 8788, radice = fileURLToPath(new URL('./dist', import.meta.url)), extra = {}, assistente } = {}) {
  const opzioni = { velocita: 0 }; // byte al secondo, 0 = senza limite; si puo' cambiare a server acceso
  const regole = leggiHeaders(readFileSync(join(radice, '_headers'), 'utf8'));
  const compressi = new Map();
  let gestisci;

  const server = createServer(async (req, res) => {
    const percorso = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (gestisci && percorso.startsWith('/assistente/v1/')) {
      const ac = new AbortController(); res.on('close', () => ac.abort());
      const r = await gestisci(new Request(`http://${req.headers.host}${req.url}`, { method: req.method, headers: req.headers, signal: ac.signal, ...(req.method === 'POST' ? { body: Readable.toWeb(req), duplex: 'half' } : {}) }));
      res.writeHead(r.status, Object.fromEntries(r.headers));
      if (r.body) Readable.fromWeb(r.body).on('error', () => res.destroy()).pipe(res); else res.end();
      return;
    }
    const [prefisso, cartella] = Object.entries(extra).find(([p]) => percorso.startsWith(p)) ?? ['', radice];
    const base = resolve(cartella);
    let file = resolve(join(base, percorso.slice(prefisso.length)));
    if (file !== base && !file.startsWith(base + sep)) { res.writeHead(400).end(); return; }
    if (existsSync(file) && statSync(file).isDirectory()) {
      if (!percorso.endsWith('/')) { res.writeHead(307, { Location: `${percorso}/` }).end(); return; }
      file = join(file, 'index.html');
    }
    let stato = 200;
    if (!existsSync(file) || percorso === '/_headers') { stato = 404; file = join(radice, '404.html'); }
    let dati = readFileSync(file);
    const h = { 'Content-Type': TIPI[extname(file)] ?? 'application/octet-stream', 'Cache-Control': 'public, max-age=0, must-revalidate' };
    const nostre = {};
    for (const r of regole.filter((r) => r.schema.test(percorso))) {
      for (const [k, v] of r.righe) nostre[k] = k in nostre ? `${nostre[k]}, ${v}` : v;
    }
    Object.assign(h, nostre);
    if (COMPRESSI.test(h['Content-Type']) && /\bbr\b/.test(req.headers['accept-encoding'] ?? '')) {
      if (!compressi.has(file)) compressi.set(file, brotliCompressSync(dati, { params: { [constants.BROTLI_PARAM_QUALITY]: 4 } }));
      dati = compressi.get(file);
      h['Content-Encoding'] = 'br'; // e, come Cloudflare, senza Content-Length
    } else h['Content-Length'] = dati.length;
    res.writeHead(stato, h);
    if (req.method === 'HEAD') return res.end();
    if (!opzioni.velocita || !file.endsWith('.part')) return res.end(dati);
    const passo = 64 * 1024;
    for (let i = 0; i < dati.length && !res.destroyed; i += passo) {
      res.write(dati.subarray(i, i + passo));
      await new Promise((ok) => setTimeout(ok, opzioni.velocita ? (1000 * passo) / opzioni.velocita : 0));
    }
    res.end();
  });
  return new Promise((ok, ko) => {
    server.once('error', ko);
    server.listen(port, '127.0.0.1', async () => {
      const url = `http://127.0.0.1:${server.address().port}`;
      if (assistente) {
        const { creaServizio } = await import('../assistente/servizio/nucleo.mjs');
        const protocollo = JSON.parse(readFileSync(new URL('../assistente/protocollo/strumenti.json', import.meta.url), 'utf8'));
        gestisci = creaServizio({ fornitore: (r) => assistente(r), protocollo, origini: [url] });
      }
      ok({ server, opzioni, url });
    });
  });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const valore = (nome) => { const i = process.argv.indexOf(nome); return i < 0 ? undefined : process.argv[i + 1]; };
  const conAssistente = process.argv.includes('--assistente');
  let assistente;
  if (conAssistente) {
    const protocollo = JSON.parse(readFileSync(new URL('../assistente/protocollo/strumenti.json', import.meta.url), 'utf8'));
    const { creaFornitore, nomeFornitore } = await import('../assistente/servizio/scegli.mjs');
    assistente = await creaFornitore(nomeFornitore(), { protocollo });
    process.on('SIGINT', () => { assistente.chiudi?.(); process.exit(); });
  }
  const radice = valore('--radice') ?? (conAssistente ? fileURLToPath(new URL('./dist-prova', import.meta.url)) : undefined);
  console.log((await avviaServer({ port: Number(valore('--port') ?? 8788), radice: radice && resolve(radice), assistente })).url);
}
