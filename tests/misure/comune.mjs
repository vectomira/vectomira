// Parti condivise dagli strumenti: browser, server, sonda nella pagina, segnale di pronto.
import { chromium } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { startServer } from '../../demo/serve.mjs';

export const VISTA = { width: 1280, height: 800 };
export const mediana = (v) => percentile(v, 50);
export const mib = (b) => (b == null ? 'n.d.' : `${(b / 2 ** 20).toFixed(1)} MiB`);
export const attesa = (ms) => new Promise((r) => setTimeout(r, ms));

/** Percentile con interpolazione lineare; null se non ci sono valori. */
export function percentile(values, p) {
  const v = values.filter((x) => x != null).sort((a, b) => a - b);
  if (!v.length) return null;
  const k = ((v.length - 1) * p) / 100, i = Math.floor(k);
  return v[i] + (v[Math.min(i + 1, v.length - 1)] - v[i]) * (k - i);
}

/** Rifiuta se `promise` non si chiude in tempo: una pagina bloccata lascia appese le chiamate di Playwright. */
export async function entro(promise, ms, what) {
  let timer;
  const limit = new Promise((_, ko) => { timer = setTimeout(() => ko(new Error(`tempo scaduto (${ms} ms): ${what}`)), ms); });
  try { return await Promise.race([promise, limit]); } finally { clearTimeout(timer); }
}

export const OPZIONI = {
  coop: { type: 'boolean', default: false }, // COOP/COEP quando il server lo avvia lo strumento
  headed: { type: 'boolean', default: false },
  canale: { type: 'string' }, // 'chromium' = headless nuovo, 'chrome' = Chrome installato
  larghezza: { type: 'string', default: String(VISTA.width) },
  altezza: { type: 'string', default: String(VISTA.height) },
  'pronto-js': { type: 'string' },
  'pronto-console': { type: 'string' },
  'timeout-pronto': { type: 'string', default: '120000' },
  uscita: { type: 'string', default: 'work/misure' },
};

/** Riga di comando: un indirizzo (http://... oppure un percorso relativo alla radice del repository) piu' opzioni. */
export function leggiArgomenti(extra = {}) {
  const { values, positionals } = parseArgs({ options: { ...OPZIONI, ...extra }, allowPositionals: true });
  const opzioni = {
    ...values,
    vista: { width: Number(values.larghezza), height: Number(values.altezza) },
    pronto: { js: values['pronto-js'], console: values['pronto-console'], timeoutMs: Number(values['timeout-pronto']) },
    uscita: resolve(values.uscita),
  };
  mkdirSync(opzioni.uscita, { recursive: true });
  return { indirizzo: positionals[0], opzioni };
}

/** Se `indirizzo` e' un percorso, avvia demo/serve.mjs su una porta libera. */
export async function apriIndirizzo(indirizzo, { coop = false } = {}) {
  if (!indirizzo) throw new Error('manca l\'indirizzo della pagina');
  if (/^https?:/.test(indirizzo)) return { url: indirizzo, chiudi() {} };
  const { server, url } = await startServer({ port: 0, coop });
  return { url: `${url}/${indirizzo.replace(/^\/+/, '')}`, chiudi() { server.closeAllConnections(); server.close(); } };
}

export function lanciaBrowser({ headed = false, canale, coop = false } = {}) {
  // --site-per-process: senza, measureUserAgentSpecificMemory rifiuta anche con COOP/COEP
  const args = ['--enable-precise-memory-info', ...(coop ? ['--site-per-process'] : [])];
  return chromium.launch({ headless: !headed, channel: canale, args });
}

/** Pagina in un contesto nuovo (cache vuota) con la sonda gia' installata. */
export async function nuovaPagina(browser, { vista = VISTA } = {}) {
  const context = await browser.newContext({ viewport: vista, bypassCSP: true }); // gli strumenti valutano stringhe: vedi --pronto-js, --wasm-js
  const page = await context.newPage();
  await page.addInitScript(sonda);
  return page;
}

// Eseguita nella pagina prima di ogni altro script. Non tocca il DOM.
function sonda() {
  if (globalThis.__misure) return;
  const m = globalThis.__misure = { wasm: [], memorie: [], tappe: {} };

  // Una superficie e' un <div> figlio diretto di body: con broadway.js ha la proprieta' `surface`.
  m.superfici = () => [...(document.body?.children ?? [])].filter((d) => d.tagName === 'DIV'
    && (d.surface || d.style.position === 'absolute') && d.offsetWidth > 0 && d.offsetHeight > 0);
  m.visibile = (d) => getComputedStyle(d).visibility !== 'hidden';
  // Contenuto = almeno un'immagine decodificata (con Broadway ogni testo e' un <img>) o un canvas.
  m.conContenuto = (d) => [...d.querySelectorAll('img, canvas')].some((e) => e.tagName === 'CANVAS' || (e.complete && e.naturalWidth > 0));

  const guarda = () => {
    const t = m.tappe, s = m.superfici(), now = performance.now();
    if (s.length) t.creata ??= now;
    const v = s.filter(m.visibile);
    if (v.length) t.visibile ??= now;
    if (v.some(m.conContenuto)) t.contenuto ??= now;
    if (t.contenuto == null) requestAnimationFrame(guarda);
  };
  requestAnimationFrame(guarda);

  // Tempi di WebAssembly e riferimento alla memoria, senza chiedere nulla alla pagina
  const registra = (importi, r) => {
    const exp = (r?.instance ?? r)?.exports;
    for (const o of [exp, ...Object.values(importi ?? {})]) {
      if (!o || typeof o !== 'object') continue;
      for (const k of Object.keys(o)) {
        if (o[k] instanceof WebAssembly.Memory && !m.memorie.includes(o[k])) m.memorie.push(o[k]);
      }
    }
  };
  for (const nome of ['compile', 'compileStreaming', 'instantiate', 'instantiateStreaming']) {
    const vera = WebAssembly[nome];
    WebAssembly[nome] = async function (...args) {
      const voce = { nome, inizio: performance.now(), fine: null };
      m.wasm.push(voce);
      const r = await vera.apply(WebAssembly, args);
      voce.fine = performance.now();
      if (nome.startsWith('instantiate')) registra(args[1], r);
      return r;
    };
  }
}

/**
 * Carica l'indirizzo e aspetta il segnale di pronto:
 *   pronto.console  espressione regolare su una riga di console
 *   pronto.js       espressione JS che diventa vera
 *   altrimenti      prima superficie visibile, di dimensione non nulla, con contenuto
 * Restituisce i millisecondi da page.goto, misurati da Node.
 */
export async function caricaEAspetta(page, url, pronto = {}) {
  const ms = pronto.timeoutMs ?? 120_000;
  let ko;
  const caduta = new Promise((_, r) => { ko = r; });
  const suErrore = (e) => ko(new Error(`errore prima del segnale di pronto: ${e.message ?? e}`));
  const suCrash = () => ko(new Error('pagina caduta prima del segnale di pronto'));
  page.on('pageerror', suErrore);
  page.on('crash', suCrash);
  let suConsole;
  const start = performance.now();
  try {
    const segnale = pronto.console
      ? new Promise((ok) => {
        const re = new RegExp(pronto.console);
        suConsole = (msg) => { if (re.test(msg.text())) ok(performance.now() - start); };
        page.on('console', suConsole);
      })
      : null;
    const lavoro = (async () => {
      await page.goto(url, { waitUntil: 'commit', timeout: ms });
      if (segnale) return segnale;
      await page.waitForFunction(pronto.js ?? '__misure.tappe.contenuto != null', null, { timeout: ms, polling: 'raf' });
      return performance.now() - start;
    })();
    lavoro.catch(() => {}); // puo' fallire dopo che ha vinto `caduta`
    return await entro(Promise.race([lavoro, caduta]), ms, 'segnale di pronto');
  } finally {
    page.off('pageerror', suErrore);
    page.off('crash', suCrash);
    if (suConsole) page.off('console', suConsole);
  }
}

export const eseguitoDirettamente = (url) => !!process.argv[1] && resolve(process.argv[1]) === fileURLToPath(url);
