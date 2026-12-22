// Apre una volta ogni demo di gtk4-demo (--run=NOME), con errori di console e uno screenshot.
// Scrive prove/fase3/demo/NOME.png, prove/fase3/demo-per-demo.json e la tabella demo-per-demo.md.
// Le note scritte a mano stanno in tests/gtk4-demo-note.json, che la tabella riporta.
// Variabili: DEMO=nome,nome limita le demo provate (e non riscrive la tabella).
import { test, expect, chromium } from '@playwright/test';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { startServer } from '../demo/serve.mjs';

const proofs = fileURLToPath(new URL('../prove/fase3/', import.meta.url));
const notesFile = new URL('./gtk4-demo-note.json', import.meta.url);
const only = process.env.DEMO?.split(',');
const PARALLEL = Number(process.env.PARALLEL ?? 4);

const timeout = (ms, what) => new Promise((_, ko) => setTimeout(() => ko(new Error(`${what}: nessuna risposta in ${ms / 1000} s`)), ms));
const within = (promise, ms, what) => Promise.race([promise, timeout(ms, what)]);

async function open(url, args) {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  const log = [], crashes = [];
  page.on('console', (m) => {
    const text = m.text().replace(/\x1b\[[0-9;]*m/g, '');
    log.push(text);
    if (text.includes('Aborted(')) crashes.push(text);
  });
  page.on('pageerror', (e) => crashes.push(String(e.stack ?? e)));
  page.on('crash', () => crashes.push('la scheda e\' caduta'));
  await page.goto(`${url}/demo/gtk4-demo/?${args.map((a) => `arg=${encodeURIComponent(a)}`).join('&')}`);
  return { browser, page, log, crashes };
}

// Superfici visibili di broadway.js: posizione e misura
const surfaces = (page) => page.evaluate(() => [...document.querySelectorAll('body > div')]
  .filter((d) => d.surface && d.style.visibility !== 'hidden' && d.querySelector('div, img'))
  .map((d) => { const r = d.getBoundingClientRect(); return [r.x, r.y, r.width, r.height].map(Math.round); }));

// Messaggi di GLib senza ora, senza ripetizioni e senza quello, atteso, di highlight
const messages = (log) => [...new Set(log.map((l) => l.replace(/\d\d:\d\d:\d\d\.\d+: /, '').trim())
  .filter((l) => /CRITICAL|WARNING|ERROR|Message/.test(l) && !l.includes('g_spawn_async_with_pipes_and_fds')))];

async function tryDemo(url, name) {
  const r = { name, opens: false, crash: null, crashOnUse: null, messages: [] };
  const { browser, page, log, crashes } = await open(url, [`--run=${name}`]);
  try {
    const end = Date.now() + 15_000;
    while (!crashes.length && Date.now() < end) {
      if ((await within(surfaces(page), 10_000, 'pagina')).length) break;
      await page.waitForTimeout(200);
    }
    await page.waitForTimeout(2000);
    r.windows = await within(surfaces(page), 10_000, 'pagina');
    r.opens = r.windows.length > 0 && !crashes.length;
    r.crash = crashes[0] ?? null;
    await within(page.screenshot({ path: join(proofs, 'demo', `${name}.png`) }), 20_000, 'screenshot');
    if (r.opens) { // un clic al centro e un tasto: la demo resta viva?
      const [x, y, w, h] = r.windows.at(-1);
      await within((async () => {
        await page.mouse.click(x + w / 2, y + h / 2);
        await page.keyboard.press('Tab');
        await page.waitForTimeout(1200);
        await surfaces(page);
      })(), 15_000, 'clic');
      r.crashOnUse = crashes[0] ?? null;
    }
  } catch (e) {
    if (r.opens) r.crashOnUse = crashes[0] ?? String(e); else r.crash = crashes[0] ?? String(e);
  }
  r.messages = messages(log);
  await within(browser.close(), 10_000, 'chiusura').catch(() => {});
  return r;
}

test('ogni demo di gtk4-demo, una volta', async () => {
  test.setTimeout(20 * 60_000);
  mkdirSync(join(proofs, 'demo'), { recursive: true });
  const srv = await startServer({ port: 0 });
  try {
    // L'elenco vero lo stampa il programma
    const list = await open(srv.url, ['--list']);
    await expect.poll(() => list.log.includes('video_player'), { timeout: 30_000 }).toBe(true);
    const names = list.log.filter((l) => /^[a-z0-9_]+$/.test(l) && (!only || only.includes(l)));
    await list.browser.close();

    const results = [], queue = [...names];
    await Promise.all(Array.from({ length: PARALLEL }, async () => {
      for (let n; (n = queue.shift());) {
        const r = await tryDemo(srv.url, n);
        results.push(r);
        console.log(`${r.opens ? 'ok ' : 'NO '} ${n}${r.crashOnUse ? ' [cade al clic]' : ''} ${(r.crash ?? r.crashOnUse ?? '').slice(0, 300)} ${r.messages.join(' | ').slice(0, 300)}`);
      }
    }));
    results.sort((a, b) => names.indexOf(a.name) - names.indexOf(b.name));
    if (only) { console.log(JSON.stringify(results, null, 1)); return; }

    writeFileSync(join(proofs, 'demo-per-demo.json'), JSON.stringify(results, null, 1) + '\n');
    let notes = {};
    try { notes = JSON.parse(readFileSync(notesFile, 'utf8')); } catch {}
    const cell = (s) => s.replace(/\|/g, '\\|').replace(/\s*\n\s*/g, ' ');
    const rows = results.map((r) => {
      const auto = [r.crash && `ERRORE: ${r.crash.slice(0, 160)}`, r.crashOnUse && `CADE AL CLIC: ${r.crashOnUse.slice(0, 160)}`,
        r.messages.length && `console: ${r.messages[0].slice(0, 160)}${r.messages.length > 1 ? ` (+${r.messages.length - 1})` : ''}`];
      return `| ${r.name} | ${r.opens ? 'sì' : 'no'} | ${[notes[r.name], ...auto].filter(Boolean).map(cell).join('. ')} |`;
    });
    writeFileSync(join(proofs, 'demo-per-demo.md'), `# Demo di gtk4-demo nel browser

Tabella generata da \`tests/gtk4-demo-elenco.spec.mjs\`. "Si apre": la finestra compare con un contenuto, senza eccezioni né abort.
Dopo lo screenshot (\`demo/NOME.png\`) il test fa un clic al centro e preme Tab. Le note vengono da \`tests/gtk4-demo-note.json\`.

Si aprono ${results.filter((r) => r.opens).length} demo su ${results.length}; cadono al clic ${results.filter((r) => r.crashOnUse).length}.

| Demo | Si apre | Nota |
|---|---|---|
${rows.join('\n')}
`);
    // Nessuna demo deve far cadere l'applicazione
    expect(results.filter((r) => r.crash || r.crashOnUse).map((r) => r.name)).toEqual([]);
  } finally {
    srv.server.close();
  }
});
