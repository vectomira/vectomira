// Il sito statico assemblato, servito come farebbe Cloudflare (site/server-prova.mjs).
// Richiede site/dist: node site/assembla.mjs --app demo/inkscape/dist. Il prodotto dentro il sito lo prova prodotto.spec.mjs.
// SITO_DIST=cartella prova un altro assemblaggio. Con GTK Demo, che e' piccola, si provano anche barra e pannello punto per punto:
//   node site/assembla.mjs --app demo/gtk4-demo/dist --stato tests/sito-anteprima.json --dist work/sito-demo
// Per provare un altro server (es. wrangler dev): SITO_URL=http://127.0.0.1:8787 (salta i file grandi e la rete lenta)
import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { spawnSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { tmpdir } from 'node:os';
import { join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { avviaServer } from '../site/server-prova.mjs';
import { dividi } from '../site/dividi.mjs';
import { scarica } from '../site/statici/scarica.js';

const radice = fileURLToPath(new URL('..', import.meta.url));
const prove = join(radice, 'prove/sito');
const grandi = join(tmpdir(), 'sito-grandi');
const config = JSON.parse(readFileSync(join(radice, 'site/config.json'), 'utf8'));
const DIST = resolve(radice, process.env.SITO_DIST ?? 'site/dist');
const manifesto = JSON.parse(readFileSync(join(DIST, 'manifest.json'), 'utf8'));
const estensioni = JSON.parse(readFileSync(join(radice, 'site/estensioni.json'), 'utf8'));
// Come in assembla.mjs: i testi che valgono nello stato con cui e' stato assemblato site/dist
const TESTO = JSON.parse(readFileSync(join(radice, 'site/testi.json'), 'utf8')
  .replace(/\{\{#([\w-]+)=([\w-]+)\}\}([\s\S]*?)\{\{\/\}\}/g, (_, parte, valore, dentro) => (manifesto.stato[parte] === valore ? dentro : '')));
const PAGINE = ['', 'extensions/', 'assistant/', 'pricing/', 'faq/', 'browsers/', 'licenses/', 'privacy/'];
const nomePagina = (slug) => slug.replace('/', '') || 'home';
const BARRA = 40; // barra a destra dell'app: site/statici/lato.js
const wasm = Object.entries(manifesto.binari).find(([k]) => k.endsWith('.wasm'))[1];

test.use({ viewport: { width: 1280, height: 800 }, locale: 'en-US' });
test.setTimeout(120_000);

let srv, richieste, esterne, errori, attesi, nostre;
test.beforeAll(async () => {
  mkdirSync(prove, { recursive: true });
  srv = process.env.SITO_URL ? { url: process.env.SITO_URL } : await avviaServer({ port: 0, radice: DIST, extra: { '/prova-grandi/': grandi } });
});
test.afterAll(() => { srv?.server?.close(); rmSync(grandi, { recursive: true, force: true }); });

test.beforeEach(async ({ context, page }) => {
  nostre = [srv.url]; richieste = []; esterne = []; errori = []; attesi = [];
  if (srv.opzioni) srv.opzioni.velocita = 0;
  // Si guarda ogni richiesta del contesto: qualunque altro dominio fa fallire la prova
  context.on('request', (r) => {
    richieste.push(r.url());
    if (!nostre.some((u) => r.url().startsWith(u)) && !/^(blob|data):/.test(r.url())) esterne.push(r.url());
  });
  page.on('console', (m) => { if (m.type() === 'error' || /Aborted\(/.test(m.text())) errori.push(m.text().replace(/\x1b\[[0-9;]*m/g, '')); });
  page.on('pageerror', (e) => errori.push(String(e)));
});
test.afterEach(() => {
  expect(esterne, 'nessuna richiesta verso altri domini').toEqual([]);
  // Il programma scrive su stderr, che la pagina passa a console.error, anche messaggi e avvisi di GLib e GTK
  expect(errori.filter((e) => e.trim() && !/\*\* Message: |WARNING/.test(e) && !attesi.some((a) => a.test(e))), 'nessun errore in console').toEqual([]);
});

const relativo = (cartella) => relative(radice, cartella);
const foto = (page, nome, opzioni) => page.screenshot({ path: join(prove, `${nome}.png`), ...opzioni });
const caricaImmagini = (page) => page.evaluate(() => Promise.all([...document.images].map((i) => { i.loading = 'eager'; return i.decode(); })));
const riquadri = (page) => page.evaluate(() => [...document.querySelectorAll('body > div')]
  .filter((d) => d.surface && d.style.visibility !== 'hidden' && d.querySelector('div, img')).map(({ surface: s }) => ({ x: s.x, y: s.y, w: s.width, h: s.height })));
const superfici = (page) => page.evaluate(() => [...document.querySelectorAll('body > div')]
  .filter((d) => d.surface && d.style.visibility !== 'hidden' && d.querySelector('div, img')).length);

for (const [codice, { percorso, hreflang }] of Object.entries(config.lingue)) test.describe(codice, () => {
  test.use({ locale: codice === 'zh' ? 'zh-CN' : 'en-US' }); // stessa lingua della pagina: niente suggerimento
  test(`pagine in ${codice}: lingua, alternate, titoli, nessuno scorrimento laterale`, async ({ page }) => {
    for (const slug of PAGINE) {
      await page.setViewportSize({ width: 390, height: 844 });
      const r = await page.goto(`${srv.url}${percorso}/${slug}`);
      expect(r.status()).toBe(200);
      expect(await page.locator('html').getAttribute('lang')).toBe(hreflang);
      await expect(page.locator('h1')).toHaveCount(1);
      const alternate = await page.locator('link[rel=alternate]').evaluateAll((l) => l.map((e) => [e.hreflang, e.href]));
      expect(alternate).toEqual([
        ['en', `https://${config.dominio}/${slug}`], ['zh-Hans', `https://${config.dominio}/zh/${slug}`], ['x-default', `https://${config.dominio}/${slug}`]]);
      await expect(page.locator('.testata')).toContainText(config.nome);
      expect(await page.content()).not.toMatch(/\{\{|\{nome|undefined|powered by|Draw Freely/i);
      // Marchio (docs/nome-e-marchio.md): avviso in ogni pagina, "Inkscape" mai nel titolo
      await expect(page.locator('.piede')).toContainText('Software Freedom Conservancy');
      expect(await page.title()).not.toContain('Inkscape');
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), `${slug}: scorrimento laterale a 390 px`).toBeLessThanOrEqual(0);
      await caricaImmagini(page);
      await foto(page, `pagina-${nomePagina(slug)}-${codice}-light-390`, { fullPage: true });
    }
    // Tutti i collegamenti interni portano a una pagina che esiste
    const visti = new Set();
    for (const slug of PAGINE) {
      await page.goto(`${srv.url}${percorso}/${slug}`);
      for (const h of await page.locator('a[href^="/"]').evaluateAll((l) => l.map((a) => a.href))) visti.add(h);
    }
    for (const h of visti) expect((await page.request.get(h)).status(), h).toBe(200);
  });

  for (const tema of ['light', 'dark']) {
    test(`home in ${codice}, tema ${tema}`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: tema });
      for (const larghezza of [1280, 390]) {
        await page.setViewportSize({ width: larghezza, height: larghezza === 390 ? 844 : 800 });
        await page.goto(`${srv.url}${percorso}/`);
        await expect(page.locator('.maniglie rect.punto')).toHaveCount(6);
        await foto(page, `home-${codice}-${tema}-${larghezza}`);
        if (larghezza === 1280) { await caricaImmagini(page); await foto(page, `home-${codice}-${tema}-intera`, { fullPage: true }); }
      }
      for (const slug of PAGINE) for (const larghezza of [1280, 390]) {
        if (larghezza === 390 && tema === 'light') continue; // gia' nella prova precedente
        await page.setViewportSize({ width: larghezza, height: 844 });
        await page.goto(`${srv.url}${percorso}/${slug}`);
        await caricaImmagini(page);
        await foto(page, `pagina-${nomePagina(slug)}-${codice}-${tema}-${larghezza}`, { fullPage: true });
      }
      // I colori vengono davvero dal tema
      const [r, g, b] = await page.evaluate(() => getComputedStyle(document.body).backgroundColor.match(/\d+/g).map(Number));
      expect((r + g + b) / 3 > 128).toBe(tema === 'light');
    });
  }
});

test('cinese: i caratteri sono disegnati da un font CJK, non rettangoli', async ({ page }) => {
  await page.goto(`${srv.url}/zh/`);
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('DOM.enable'); await cdp.send('CSS.enable');
  const { root } = await cdp.send('DOM.getDocument');
  for (const selettore of ['h1', '.apertura p', '.riga p', '.voci dt', '.esempi span']) {
    const { nodeId } = await cdp.send('DOM.querySelector', { nodeId: root.nodeId, selector: selettore });
    const { fonts } = await cdp.send('CSS.getPlatformFontsForNode', { nodeId });
    expect(fonts.map((f) => f.familyName).join(), selettore).toMatch(/YaHei|PingFang|Noto Sans (CJK )?SC|Source Han Sans/);
  }
  // Due caratteri diversi danno disegni diversi: con un font senza glifi sarebbero due rettangoli uguali
  const uguali = await page.evaluate(() => {
    const disegno = (c) => {
      const k = Object.assign(document.createElement('canvas'), { width: 40, height: 40 }).getContext('2d');
      k.font = `30px ${getComputedStyle(document.body).fontFamily}`;
      k.fillText(c, 4, 32);
      return k.canvas.toDataURL();
    };
    return disegno('矢') === disegno('量');
  });
  expect(uguali).toBe(false);
  expect(await page.evaluate(() => [...document.querySelectorAll('body *')].filter((e) => getComputedStyle(e).fontStyle === 'italic').length)).toBe(0);
});

test('lingua: suggerimento non forzato, scelta ricordata', async ({ browser }) => {
  const contesto = await browser.newContext({ locale: 'zh-CN' });
  const page = await contesto.newPage();
  await page.goto(`${srv.url}/`);
  expect(new URL(page.url()).pathname).toBe('/'); // nessun rinvio automatico
  await expect(page.locator('#suggerimento')).toBeVisible();
  await foto(page, 'suggerimento-lingua');
  await page.locator('#suggerimento a').click();
  await expect(page.locator('html')).toHaveAttribute('lang', 'zh-Hans');
  await expect(page.locator('#suggerimento')).toBeHidden();
  // Chi torna sull'indirizzo inglese ritrova la lingua scelta
  const nuova = await contesto.newPage();
  await nuova.goto(`${srv.url}/privacy/`);
  await expect(nuova).toHaveURL(`${srv.url}/zh/privacy/`);
  // e dal selettore puo' cambiarla
  await nuova.locator('.lingue a[lang=en]').click();
  await expect(nuova).toHaveURL(`${srv.url}/privacy/`);
  await contesto.close();

  const inglese = await browser.newPage({ locale: 'en-US' });
  await inglese.goto(`${srv.url}/`);
  await expect(inglese.locator('.maniglie rect.punto')).toHaveCount(6);
  await expect(inglese.locator('#suggerimento')).toBeHidden();
  await inglese.close();
});

test('uccello: i nodi si spostano con il mouse e la tastiera, e il file salvato e\' quello mostrato', async ({ page }) => {
  await page.goto(`${srv.url}/`);
  const forma = page.locator('.forma');
  const prima = await forma.getAttribute('d');
  const nodo = page.locator('.maniglie rect.punto').nth(3);
  const { x, y } = await nodo.boundingBox();
  await page.mouse.move(x + 5, y + 5);
  await page.mouse.down();
  await page.mouse.move(x - 45, y - 65, { steps: 5 });
  await page.mouse.up();
  const dopo = await forma.getAttribute('d');
  expect(dopo).not.toBe(prima);
  await page.locator('.maniglie g').first().focus();
  await page.keyboard.press('ArrowUp');
  expect(await forma.getAttribute('d')).not.toBe(dopo);
  await foto(page, 'home-uccello-modificato');
  const [scaricato] = await Promise.all([page.waitForEvent('download'), page.locator('[data-azione=salva]').click()]);
  expect(readFileSync(await scaricato.path(), 'utf8')).toContain(await forma.getAttribute('d'));
  await page.locator('[data-azione=ripristina]').click();
  expect(await forma.getAttribute('d')).toBe(prima);
});

test('intestazioni: tipi, cache, compressione', async ({ request }) => {
  const leggi = async (p) => { const r = await request.get(srv.url + p); return [r.status(), r.headers()]; };
  const [, home] = await leggi('/');
  expect(home['content-type']).toMatch(/^text\/html/);
  expect(home['cache-control']).toBe('public, max-age=0, must-revalidate');
  expect(home['content-security-policy']).toContain("default-src 'none'");
  const parte = manifesto.voci.find((v) => v.nome.includes('.gzip.0.part'));
  const [stato, h] = await leggi(`/${parte.nome}`);
  expect(stato).toBe(200);
  expect(h['content-type']).toBe('application/octet-stream');
  expect(h['cache-control']).toBe('public, max-age=31536000, immutable, no-transform');
  expect(h['content-encoding']).toBeUndefined();
  expect((await leggi('/non-esiste/'))[0]).toBe(404);
  expect((await leggi('/_headers'))[0]).toBe(404);
});

for (const [codice, { percorso }] of Object.entries(config.lingue)) {
  test(`app in ${codice}: scarica le parti, avanza, apre GTK Demo e il suo menu`, async ({ page }) => {
    test.skip(manifesto.app !== 'gtk4-demo', 'il clic sul menu vale per gtk4-demo');
    if (srv.opzioni) srv.opzioni.velocita = 5e6; // 5 MB/s per parte: l'avanzamento si deve vedere
    await page.addInitScript(() => {
      globalThis.valori = [];
      new MutationObserver(() => {
        const b = document.getElementById('barra');
        if (b && valori.at(-1) !== b.value) valori.push(b.value);
      }).observe(document, { subtree: true, childList: true, attributes: true, characterData: true });
    });
    await page.goto(`${srv.url}${percorso}/`);
    await page.locator('.campo .bottone').click();
    await expect(page).toHaveURL(`${srv.url}${percorso}/app/`);
    if (srv.opzioni) { // senza rallentamento lo scaricamento finisce prima che lo si possa guardare
      await expect.poll(() => page.evaluate(() => valori.at(-1) ?? 0), { timeout: 30_000, intervals: [50] }).toBeGreaterThan(0.35);
      await expect(page.locator('#stato')).toHaveText(TESTO[codice].app.scarico);
      expect(await page.evaluate(() => [...document.body.querySelectorAll('*')].filter((e) => !e.closest('#lato') && getComputedStyle(e).position === 'absolute').length), 'niente di assoluto prima di GTK').toBe(0);
      await foto(page, `app-caricamento-${codice}`);
    }

    await expect.poll(() => superfici(page), { timeout: 60_000 }).toBe(1);
    const valori = await page.evaluate(() => globalThis.valori);
    expect(valori.length, 'passi della barra').toBeGreaterThan(10);
    expect(valori.at(-1)).toBe(1);
    expect(valori.every((v, i) => !i || v >= valori[i - 1]), 'la barra non torna indietro').toBe(true);
    expect(await page.locator('#gtk-loading').count()).toBe(0);
    const parti = new Set(richieste.filter((u) => u.endsWith('.part')));
    expect(parti.size).toBe(wasm.partiGzip);
    expect(richieste.filter((u) => u.endsWith('.wasm')), 'il wasm intero non viene mai chiesto').toEqual([]);

    await page.waitForTimeout(1500);
    await foto(page, `app-avviata-${codice}`);
    await page.mouse.click(1116 - BARRA, 23); // menu principale, come in gtk4-demo.spec.mjs, meno la barra a destra
    await expect.poll(() => superfici(page), { timeout: 20_000 }).toBe(2);
    await page.waitForTimeout(700);
    await foto(page, `app-menu-${codice}`);
    console.log(`MISURA prima finestra ${await page.evaluate(() => gtkFirstWindowMs)} ms a 5 MB/s per parte`);
  });

  test(`app in ${codice}: browser senza JSPI`, async ({ page }) => {
    await page.addInitScript(() => { delete WebAssembly.Suspending; });
    await page.goto(`${srv.url}${percorso}/app/`);
    await expect(page.locator('#stato')).toHaveText(TESTO[codice].app.noJspiTitolo);
    await expect(page.locator('#testo')).toContainText('137');
    await expect(page.locator('progress')).toBeHidden();
    await foto(page, `app-non-supportato-${codice}`);
    await page.setViewportSize({ width: 390, height: 844 });
    await foto(page, `app-non-supportato-${codice}-390`);
    expect(richieste.filter((u) => /\/(app-files|parts)\//.test(u)), 'non scarica niente').toEqual([]);
  });

  test(`app in ${codice}: una parte guasta viene richiesta di nuovo, poi l'errore e' chiaro`, async ({ page }) => {
    attesi = [/Failed to load resource/, /\/parts\//, /streaming compile failed/, /falling back/, /failed to asynchronously prepare wasm/, /avvio interrotto/, /Aborted/];
    let volte = 0;
    await page.route('**/*.gzip.1.part', async (route) => { volte++; await route.fulfill({ status: 200, body: Buffer.alloc(manifesto.voci.find((v) => v.nome.endsWith('.gzip.1.part')).byte) }); });
    await page.goto(`${srv.url}${percorso}/app/`);
    await expect(page.locator('#stato')).toHaveText(TESTO[codice].app.erroreReteTitolo, { timeout: 30_000 });
    expect(volte).toBe(3);
    await expect(page.locator('#dettagli')).toContainText('SHA-256');
    await foto(page, `app-errore-${codice}`);
    // Ricaricando con la rete a posto l'app parte
    await page.unroute('**/*.gzip.1.part');
    await page.locator('#azioni button').click();
    await expect.poll(() => superfici(page), { timeout: 60_000 }).toBe(1);
  });
}

test('app: pannello laterale, l\'app resta ancorata in 0,0 e i clic cadono al posto giusto', async ({ page, context }) => {
  test.skip(manifesto.app !== 'gtk4-demo', 'le coordinate valgono per gtk4-demo');
  await page.goto(`${srv.url}/app/`);
  await expect(page.locator('#lato')).toBeVisible({ timeout: 60_000 });
  const larghezzaApp = async (w) => expect.poll(async () => (await riquadri(page))[0], { timeout: 15_000 }).toEqual({ x: 0, y: 0, w, h: 800 });
  const menuAllineato = async (w) => {
    await page.waitForTimeout(700);
    await page.mouse.click(w - 164, 23);
    await expect.poll(() => superfici(page), { timeout: 15_000 }).toBe(2);
    const m = (await riquadri(page))[1];
    expect(Math.abs(m.x + m.w / 2 - (w - 164)), 'il menu e\' centrato sul punto cliccato').toBeLessThanOrEqual(2);
    expect(m.x + m.w).toBeLessThanOrEqual(w);
    // il riquadro disegnato nella pagina coincide con le coordinate di GTK
    const dom = await page.evaluate(() => { const r = [...document.querySelectorAll('body > div')].filter((d) => d.surface && d.style.visibility !== 'hidden').at(-1).getBoundingClientRect(); return [r.left + scrollX, r.top + scrollY]; });
    expect(dom).toEqual([m.x, m.y]);
  };
  const chiudiMenu = async () => { await page.keyboard.press('Escape'); await expect.poll(() => superfici(page), { timeout: 15_000 }).toBe(1); };

  await larghezzaApp(1280 - BARRA);
  await menuAllineato(1280 - BARRA);
  await chiudiMenu();

  await page.locator('#apri-assistente').click();
  await expect(page.locator('#pannello')).toBeVisible();
  await expect(page.locator('#assistente')).toContainText(TESTO.en.app.assistenteTesto);
  await larghezzaApp(1280 - BARRA - 340);
  await menuAllineato(1280 - BARRA - 340);
  await foto(page, 'app-pannello-aperto');
  await chiudiMenu();

  // Ridimensionare con il mouse e con la tastiera
  await page.mouse.move(900, 400); await page.mouse.down(); await page.mouse.move(800, 400, { steps: 5 }); await page.mouse.up();
  await larghezzaApp(800);
  await page.locator('#bordo').press('ArrowRight');
  await larghezzaApp(820);
  await menuAllineato(820);
  await chiudiMenu();

  // I tasti battuti nel pannello restano nel pannello, quelli battuti nell'app vanno all'app
  await page.evaluate(() => {
    globalThis.spediti = 0;
    const vera = inputSocket.send; inputSocket.send = (b) => { if (new DataView(b).getInt32(0) === BROADWAY_EVENT_KEY_PRESS) spediti++; return vera(b); };
    document.getElementById('assistente').innerHTML = '<textarea id="prova"></textarea>';
  });
  await page.locator('#prova').click();
  await page.keyboard.type('Ciao, 1 2');
  await page.keyboard.press('Backspace');
  await expect(page.locator('#prova')).toHaveValue('Ciao, 1 ');
  expect(await page.evaluate(() => spediti), 'nessun tasto a GTK').toBe(0);
  await page.mouse.click(400, 500);
  await page.keyboard.press('a');
  await expect(page.locator('#prova')).toHaveValue('Ciao, 1 ');
  expect(await page.evaluate(() => spediti)).toBeGreaterThan(0);

  // Scorciatoia, chiusura, dimensione che torna quella di prima
  await page.keyboard.press('Control+Shift+F6');
  await expect(page.locator('#apri-assistente')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('#pannello')).toBeHidden();
  await larghezzaApp(1280 - BARRA);

  // Informazioni e sorgenti sempre a portata di mano, senza lasciare l'app
  await page.locator('#apri-info').click();
  const sorgenti = page.locator('#info a', { hasText: TESTO.en.app.infoSorgenti }).first();
  await expect(sorgenti).toHaveAttribute('href', config.repository);
  await expect(sorgenti).toHaveAttribute('target', '_blank');
  await foto(page, 'app-informazioni');
  const [licenze] = await Promise.all([context.waitForEvent('page'), page.locator('#info a[href="/licenses/"]').click()]);
  await expect(licenze.locator('h1')).toHaveText('Source and licences');
  await licenze.close();
  const axe = await new AxeBuilder({ page }).include('#lato').analyze();
  expect(axe.violations.map((v) => [v.id, v.nodes.map((n) => n.html)])).toEqual([]);
  await page.keyboard.press('Escape');
  await expect(page.locator('#info')).toBeHidden();

  // FAQ: "Once the app has started, it keeps running without a connection"
  await context.setOffline(true);
  await menuAllineato(1280 - BARRA);
  await chiudiMenu();
  await context.setOffline(false);

  // Finestra stretta: il pannello copre l'app invece di stringerla
  await page.setViewportSize({ width: 700, height: 800 });
  await larghezzaApp(660);
  await page.locator('#apri-assistente').click();
  await expect(page.locator('#pannello')).toHaveCSS('width', '660px');
  await expect(page.locator('#bordo')).toBeHidden();
  await larghezzaApp(660);
});

// --- Assemblaggi in una cartella temporanea: stato di lancio, stati impossibili, pacchetto dati
function assembla(cartella, { stato, configura = () => {}, app } = {}) {
  const c = structuredClone(config);
  configura(c);
  writeFileSync(join(cartella, 'config.json'), JSON.stringify(c));
  const argomenti = [join(radice, 'site/assembla.mjs'), '--app', app ?? join(radice, 'demo/gtk4-demo/dist'), '--config', join(cartella, 'config.json'), '--dist', join(cartella, 'dist')];
  if (stato) { writeFileSync(join(cartella, 'stato.json'), JSON.stringify(stato)); argomenti.push('--stato', join(cartella, 'stato.json')); }
  const r = spawnSync(process.execPath, argomenti, { encoding: 'utf8', timeout: 100_000 });
  return { esito: r.status, testo: r.stdout + r.stderr, dist: join(cartella, 'dist') };
}
// App finta: broadway.js e gtk-shell.js veri, un wasm valido, un .data piu' grande di una parte, un caricatore e un file su richiesta
function appFinta(cartella) {
  const app = join(cartella, 'app');
  mkdirSync(app, { recursive: true });
  copyFileSync(join(radice, 'demo/gtk4-demo/dist/broadway.js'), join(app, 'broadway.js'));
  const dati = { 'dati.data': randomBytes(9_000_000), 'extra.bin': randomBytes(50_000) };
  const zavorra = randomBytes(200_000); // sezione "custom" di nome "z": un modulo valido che non fa niente
  const lunghezza = zavorra.length + 2;
  const leb = [lunghezza & 0x7f | 0x80, lunghezza >> 7 & 0x7f | 0x80, lunghezza >> 14];
  dati['app-finta.wasm'] = Buffer.concat([Buffer.from([0, 0x61, 0x73, 0x6d, 1, 0, 0, 0, 0, ...leb, 1, 0x7a]), zavorra]);
  for (const [f, b] of Object.entries(dati)) writeFileSync(join(app, f), b);
  // come il codice di file_packager: fetch(locateFile(nome)), prima che parta il programma
  writeFileSync(join(app, 'dati.js'), `Module.datiPronti = fetch(Module.locateFile('dati.data', '')).then((r) => { if (!r.ok) throw new Error(r.status); return r.arrayBuffer(); });`);
  writeFileSync(join(app, 'app-finta.js'), `(async () => {
    globalThis.ENV = {}; for (const f of Module.preRun) f();
    const impronta = async (b) => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', b)), (x) => x.toString(16).padStart(2, '0')).join('');
    const { module } = await WebAssembly.instantiateStreaming(fetch(Module.locateFile('app-finta.wasm', '')), {});
    globalThis.risultato = { dati: await impronta(await Module.datiPronti), wasm: WebAssembly.Module.customSections(module, 'z')[0].byteLength, env: ENV.PROVA };
    const d = document.body.appendChild(document.createElement('div')); d.surface = {}; d.append(document.createElement('div'));
    globalThis.extra = () => fetch(Module.locateFile('extra.bin', '')).then((r) => r.arrayBuffer()).then(impronta);
  })();`);
  return { app, impronte: Object.fromEntries(Object.entries(dati).map(([k, b]) => [k, createHash('sha256').update(b).digest('hex')])) };
}
const conAppFinta = (editor) => (c) => {
  c.app['app-finta'] = { editor, estensioni: true, gruppi: ['base', 'gtkmm', 'inkscape'], env: { PROVA: 'si' }, titolo: { en: 'Editor', zh: '编辑器' }, descrizione: { en: 'the vector editor', zh: '矢量图形编辑器' } };
};
const conAssistente = (c) => {
  conAppFinta(true)(c);
  c.assistente = { cartella: 'tests/fissa-assente', includi: [], modulo: null, url: 'https://assistente.example', fornitore: 'PROVA-FORNITORE', conservazione: { en: 'PROVA-TEMPI.', zh: 'PROVA-TEMPI。' }, pagamento: { en: 'PROVA-PAGAMENTO.', zh: 'PROVA-PAGAMENTO。' } };
  c.piani = [{ nome: { en: 'PROVA-PIANO', zh: 'PROVA-PIANO' }, prezzo: { en: 'PROVA-PREZZO', zh: 'PROVA-PREZZO' }, note: { en: null, zh: null } }];
};
const ANTEPRIMA = JSON.parse(readFileSync(join(radice, 'tests/sito-anteprima.json'), 'utf8'));
const TUTTO = { editor: 'disponibile', estensioni: 'disponibile', assistente: 'disponibile' };

test('stato del prodotto: cambiando stato-prodotto.json cambiano testi, bottoni e avvisi in tutte e due le lingue', async ({ page }) => {
  test.skip(!srv.opzioni, 'solo con il server di prova');
  const cartella = mkdtempSync(join(tmpdir(), 'sito-stato-'));
  try {
    const { app } = appFinta(cartella);
    // Un modulo finto per l'assistente, con un import relativo
    const modulo = join(cartella, 'assistente');
    mkdirSync(join(modulo, 'pagina'), { recursive: true });
    writeFileSync(join(modulo, 'pagina/testo.mjs'), "export const testo = 'assistente montato';");
    writeFileSync(join(modulo, 'pagina/pannello.mjs'), "import { testo } from './testo.mjs'; export function monta({ contenitore, lang }) { contenitore.textContent = testo + ' ' + lang; }");
    const configura = (c) => { conAssistente(c); Object.assign(c.assistente, { cartella: relativo(modulo), includi: ['pagina'], modulo: 'pagina/pannello.mjs' }); };
    const lancio = assembla(cartella, { stato: TUTTO, app, configura });
    expect(lancio.esito, lancio.testo).toBe(0);
    const csp = (dist) => readFileSync(join(dist, '_headers'), 'utf8').match(/connect-src ([^;]*);/)[1];
    expect(csp(lancio.dist)).toBe("'self' https://assistente.example");
    const nuovo = await avviaServer({ port: 0, radice: lancio.dist });
    mkdirSync(join(cartella, 'prima'));
    const anteprima = assembla(join(cartella, 'prima'), { stato: ANTEPRIMA });
    expect(anteprima.esito, anteprima.testo).toBe(0); expect(csp(anteprima.dist)).toBe("'self'");
    const vecchio = await avviaServer({ port: 0, radice: anteprima.dist });
    nostre.push(nuovo.url, vecchio.url);
    try {
      const ATTESE = {
        en: { oggi: /isn.t ready yet|technical preview|to be announced|not available yet|in development|coming to/i, bottone: ['Try the preview', 'Open the editor'], h1: ['A full vector editor, coming to a browser tab', 'A full vector editor in a browser tab'] },
        zh: { oggi: /尚未(开放|完成|运行|接入|包含|公布)|预览版|即将公布|正在开发|正在移植/, bottone: ['试用预览版', '打开编辑器'], h1: ['把完整的矢量编辑器搬进浏览器', '完整的矢量编辑器，就在浏览器里'] },
      };
      for (const [codice, { percorso }] of Object.entries(config.lingue)) {
        const a = ATTESE[codice];
        for (const [i, base] of [vecchio.url, nuovo.url].entries()) {
          await page.goto(`${base}${percorso}/`);
          await expect(page.locator('h1')).toHaveText(a.h1[i]);
          await expect(page.locator('.campo .bottone')).toHaveText(a.bottone[i]);
          let tutto = '';
          for (const slug of PAGINE) { await page.goto(`${base}${percorso}/${slug}`); tutto += await page.locator('body').innerText(); }
          expect(tutto).not.toMatch(/\{\{|\}\}|\bnull\b|undefined/);
          if (i) { expect(tutto).not.toMatch(a.oggi); expect(tutto).toContain('PROVA-FORNITORE'); expect(tutto).toContain('PROVA-TEMPI'); expect(tutto).toContain('PROVA-PREZZO'); } else expect(tutto).toMatch(a.oggi);
        }
        await page.goto(`${nuovo.url}${percorso}/app/`);
        await expect(page.locator('#lato')).toBeVisible({ timeout: 30_000 });
        expect(await page.evaluate(() => performance.getEntriesByType('resource').some((r) => r.name.includes('/assistant-files/'))), 'il modulo non parte da solo').toBe(false);
        await page.locator('#apri-assistente').click();
        await expect(page.locator('#assistente')).toHaveText(`assistente montato ${config.lingue[codice].hreflang}`);
      }
    } finally { nuovo.server.close(); vecchio.server.close(); }

    // Stati che farebbero dire il falso al sito: l'assemblaggio si ferma
    const rifiutati = [
      [{ stato: TUTTO }, /non e' l'editor/],
      [{ stato: { ...TUTTO, assistente: 'in-arrivo' }, app, configura: conAppFinta(false) }, /non e' l'editor/],
      [{ stato: { editor: 'anteprima-tecnica', estensioni: 'disponibile', assistente: 'in-arrivo' } }, /senza l'editor/],
      [{ stato: TUTTO, app, configura: (c) => { conAppFinta(true)(c); c.assistente.fornitore = c.assistente.url = c.piani[0].prezzo.zh = null; } }, /mancano fornitore[\s\S]*assistente\.url[\s\S]*nome e prezzo/],
      [{ stato: { ...TUTTO, assistente: 'in-arrivo' }, app, configura: (c) => { conAppFinta(true)(c); c.app['app-finta'].estensioni = false; } }, /non le ha/],
      [{ stato: { ...TUTTO, editor: 'quasi' } }, /ammessi: anteprima-tecnica, disponibile/],
    ];
    for (const [opzioni, motivo] of rifiutati) {
      const r = assembla(cartella, opzioni);
      expect(r.esito).not.toBe(0);
      expect(r.testo).toMatch(motivo);
    }
  } finally { rmSync(cartella, { recursive: true, force: true }); }
});

test('pacchetto dati: un\'app con .data, caricatore e file su richiesta', async ({ page }) => {
  test.skip(!srv.opzioni, 'solo con il server di prova');
  const cartella = mkdtempSync(join(tmpdir(), 'sito-dati-'));
  try {
    const { app, impronte } = appFinta(cartella);
    const r = assembla(cartella, { stato: { ...TUTTO, estensioni: 'dimostrazione', assistente: 'in-arrivo' }, app, configura: conAppFinta(true) });
    expect(r.esito, r.testo).toBe(0);
    const m = JSON.parse(readFileSync(join(r.dist, 'manifest.json'), 'utf8'));
    expect(m.binari['dati.data']).toMatchObject({ partiGzip: 2, avvio: true, sha256: impronte['dati.data'] });
    expect(m.binari['extra.bin'].avvio).toBe(false);
    const nuovo = await avviaServer({ port: 0, radice: r.dist });
    nostre.push(nuovo.url);
    try {
      await page.addInitScript(() => {
        globalThis.valori = [];
        new MutationObserver(() => { const b = document.getElementById('barra'); if (b && valori.at(-1) !== b.value) valori.push(b.value); }).observe(document, { subtree: true, childList: true, attributes: true, characterData: true });
      });
      await page.goto(`${nuovo.url}/app/`);
      await expect(page.locator('#lato')).toBeVisible({ timeout: 30_000 });
      expect(await page.evaluate(() => risultato)).toEqual({ dati: impronte['dati.data'], wasm: 200_000, env: 'si' });
      const valori = await page.evaluate(() => globalThis.valori);
      expect(valori.at(-1), 'la barra conta wasm e dati').toBe(1);
      expect(valori.every((v, i) => !i || v >= valori[i - 1])).toBe(true);
      expect(richieste.filter((u) => u.includes('extra.bin')), 'il file su richiesta non parte all\'avvio').toEqual([]);
      expect(await page.evaluate(() => extra())).toBe(impronte['extra.bin']);
      expect(richieste.filter((u) => /virtual|\.data$|\.wasm$/.test(u)), 'solo parti con hash').toEqual([]);

      // Una parte dei dati guasta: errore chiaro, come per il wasm
      attesi = [/Failed to load resource/, /\/parts\//, /avvio interrotto/, /Failed to fetch/];
      await page.route('**/dati.data.*.gzip.1.part', (route) => route.fulfill({ status: 500 }));
      await page.goto('about:blank');
      await page.goto(`${nuovo.url}/app/`);
      await expect(page.locator('#stato')).toHaveText(TESTO.en.app.erroreReteTitolo, { timeout: 30_000 });
    } finally { nuovo.server.close(); }
  } finally { rmSync(cartella, { recursive: true, force: true }); }
});

test('motori di ricerca: sitemap, robots, hreflang, Open Graph, dati strutturati, manifest', async ({ page, request }) => {
  const sito = `https://${config.dominio}`;
  const mappa = await (await request.get(`${srv.url}/sitemap.xml`)).text();
  const voci = [...mappa.matchAll(/<url><loc>(.*?)<\/loc>(.*?)<\/url>/g)].map(([, loc, resto]) => [loc, [...resto.matchAll(/hreflang="(.*?)" href="(.*?)"/g)].map(([, h, u]) => [h, u])]);
  // Anche l'editor, se e' l'app assemblata, e' nella mappa
  const editor = config.app[manifesto.app].editor;
  expect(voci.length).toBe((PAGINE.length + (editor ? 1 : 0)) * 2);
  expect(await page.evaluate((x) => new DOMParser().parseFromString(x, 'application/xml').querySelector('parsererror')?.textContent ?? 'ben formato', mappa)).toBe('ben formato');
  const giorni = [...mappa.matchAll(/<lastmod>(\d{4}-\d\d-\d\d)<\/lastmod>/g)].map(([, g]) => g);
  expect(giorni.length).toBe(voci.length);
  for (const g of giorni) expect(Date.parse(g)).toBeLessThanOrEqual(Date.now());
  expect(await (await request.get(`${srv.url}/robots.txt`)).text()).toContain(`Sitemap: ${sito}/sitemap.xml`);
  const titoli = new Set(), descrizioni = new Set();
  // Reciproci: ogni pagina citata come alternativa e' nella mappa e cita le stesse
  const perIndirizzo = new Map(voci);
  for (const [loc, alternate] of voci) for (const [, u] of alternate) { expect(perIndirizzo.get(u), `${loc} -> ${u}`).toEqual(alternate); expect(alternate.map(([, x]) => x)).toContain(loc); }
  for (const [loc, alternate] of voci) {
    if (loc.endsWith('/app/')) await page.route(/\/assets\/app\..*\.js$/, (x) => x.fulfill({ contentType: 'text/javascript', body: '' })); // non serve avviare l'editor
    const r = await page.goto(loc.replace(sito, srv.url));
    expect(r.status(), loc).toBe(200);
    expect(await page.locator('html').getAttribute('lang')).toBe(loc.startsWith(`${sito}/zh/`) ? 'zh-Hans' : 'en');
    await expect(page.locator('meta[name=robots]')).toHaveCount(0);
    expect(await page.locator('link[rel=canonical]').getAttribute('href')).toBe(loc);
    expect(await page.locator('link[rel=alternate]').evaluateAll((l) => l.map((e) => [e.hreflang, e.href]))).toEqual(alternate);
    const meta = (n) => page.locator(`meta[property="og:${n}"]`).getAttribute('content');
    titoli.add(await page.title()); descrizioni.add(await page.locator('meta[name=description]').getAttribute('content'));
    const larga = (await page.title()).replace(/[\u3000-\u9fff\uff00-\uffef]/g, 'xx').length, desc = (await page.locator('meta[name=description]').getAttribute('content')).replace(/[\u3000-\u9fff\uff00-\uffef]/g, 'xx').length;
    expect(larga, `titolo di ${loc}`).toBeLessThanOrEqual(65);
    expect(desc, `descrizione di ${loc}`).toBeGreaterThanOrEqual(50); expect(desc, `descrizione di ${loc}`).toBeLessThanOrEqual(170);
    expect(await page.title()).not.toContain('Inkscape');
    expect(await meta('title')).toBe(await page.title());
    expect(await meta('url')).toBe(loc);
    const immagine = await request.get((await meta('image')).replace(sito, srv.url));
    expect(immagine.headers()['content-type']).toBe('image/png');
    expect((await immagine.body()).readUInt32BE(16)).toBe(1200);
  }
  expect(titoli.size, 'titoli tutti diversi').toBe(voci.length);
  expect(descrizioni.size, 'descrizioni tutte diverse').toBe(voci.length);
  for (const { percorso, hreflang } of Object.values(config.lingue)) {
    await page.goto(`${srv.url}${percorso}/`);
    const dati = JSON.parse(await page.locator('script[type="application/ld+json"]').textContent());
    expect(dati['@graph'].map((x) => [x['@type']].flat()[0])).toEqual(['Organization', 'WebSite', 'SoftwareApplication']);
    expect(dati['@graph'][2]).toMatchObject({ applicationCategory: 'DesignApplication', operatingSystem: 'Web browser', offers: { price: 0 }, license: expect.stringContaining('gpl-3.0') });
    expect(JSON.stringify(dati)).not.toMatch(/"(aggregateRating|review)"/i);
    const r = await request.get(new URL(await page.locator('link[rel=manifest]').getAttribute('href'), srv.url).href);
    const manifest = await r.json();
    expect(manifest).toMatchObject({ lang: hreflang, start_url: `${percorso}/app/` });
    for (const i of manifest.icons) expect((await (await request.get(srv.url + i.src)).body()).readUInt32BE(16)).toBe(Number(i.sizes.split('x')[0]));
  }
  expect((await (await request.get(`${srv.url}/${config.indexnow}.txt`)).text())).toBe(config.indexnow);
  if (editor) for (const { percorso } of Object.values(config.lingue)) expect(await (await request.get(`${srv.url}${percorso}/app/`)).text(), 'testo utile senza JavaScript').toMatch(/<p class="nota">Vectomira .*SVG.*<\/p>/);
});

test('indicizzazione: noindex finche\' il dominio non e\' attivo, poi no; IndexNow parte solo allora e una volta sola', async ({ request }) => {
  test.skip(!srv.opzioni, 'solo con il server di prova');
  const cartella = mkdtempSync(join(tmpdir(), 'sito-indici-'));
  try {
    const { app } = appFinta(cartella);
    for (const attivo of [false, true]) {
      const { esito, testo, dist } = assembla(cartella, { stato: { ...TUTTO, assistente: 'in-arrivo' }, app, configura: (c) => { conAppFinta(true)(c); c.dominioAttivo = attivo; c.verifiche = { 'prova-verifica': 'abc' }; } });
      expect(esito, testo).toBe(0);
      const s = await avviaServer({ port: 0, radice: dist });
      try {
        for (const u of ['/', '/zh/', '/app/', '/zh/app/', '/faq/', '/sitemap.xml', '/licenses/gpl-3.txt']) {
          const r = await request.get(s.url + u);
          expect(r.status(), u).toBe(200);
          expect(r.headers()['x-robots-tag'], `${u}, dominioAttivo ${attivo}`).toBe(attivo ? undefined : 'noindex');
          if (u.endsWith('/')) {
            const pagina = await r.text();
            expect(pagina).toContain(`<link rel="canonical" href="https://${config.dominio}${u}">`);
            expect(pagina).not.toContain('name="robots"');
            expect(pagina.includes('<meta name="prova-verifica" content="abc">')).toBe(['/', '/zh/'].includes(u));
          }
        }
        // I crawler devono poter leggere il noindex: robots.txt non blocca mai
        expect(await (await request.get(`${s.url}/robots.txt`)).text()).toBe(`User-agent: *\nAllow: /\n\nSitemap: https://${config.dominio}/sitemap.xml\n`);
      } finally { s.server.close(); }
      // Rete finta: annota ogni richiesta e risponde come il sito in linea o come IndexNow
      const finta = join(cartella, 'rete.mjs');
      writeFileSync(finta, `globalThis.fetch = async (u, o) => { console.log('RETE ' + (o?.method ?? 'GET') + ' ' + u); return new Response(String(u).endsWith('.txt') ? '${config.indexnow}' : '', { status: 200 }); };`);
      const indicizza = (...altro) => { const r = spawnSync(process.execPath, ['--import', pathToFileURL(finta).href, join(radice, 'site/indicizza.mjs'), '--dist', dist, '--config', join(cartella, 'config.json'), ...altro], { encoding: 'utf8' }); return { rc: r.status, testo: r.stdout + r.stderr }; };
      const prova = indicizza('--prova');
      expect(prova.rc, prova.testo).toBe(0);
      const corpo = JSON.parse(prova.testo); // solo il corpo: nessuna riga RETE
      expect(corpo).toMatchObject({ host: config.dominio, key: config.indexnow, keyLocation: `https://${config.dominio}/${config.indexnow}.txt` });
      expect(corpo.urlList.length).toBe(18);
      const vero = indicizza();
      const rete = vero.testo.split('\n').filter((l) => l.startsWith('RETE'));
      if (attivo) {
        expect(vero.rc, vero.testo).toBe(0);
        expect(rete.filter((l) => l.includes('POST'))).toEqual(['RETE POST https://api.indexnow.org/indexnow']);
      } else { expect(vero.rc).toBe(1); expect(rete).toEqual([]); expect(vero.testo).toContain('dominioAttivo'); }
    }
  } finally { rmSync(cartella, { recursive: true, force: true }); }
});

test('estensioni: l\'elenco del sito coincide con la prova sistematica', async ({ page }) => {
  const righe = readFileSync(join(radice, 'prove/estensioni/tabella.md'), 'utf8').split('\n').map((r) => r.split(' | ')).filter((r) => /^\| \S+\.inx$/.test(r[0]));
  const ok = righe.filter((r) => /^OK(?! senza)/.test(r[2])).map((r) => r[0].slice(2)).sort();
  expect(estensioni.filter((e) => e.stato === 'ok').map((e) => e.file).sort()).toEqual(ok);
  expect(estensioni.length).toBe(righe.length);
  for (const { percorso } of Object.values(config.lingue)) {
    await page.goto(`${srv.url}${percorso}/extensions/`);
    await expect(page.locator('.categorie li')).toHaveCount(ok.length);
    await expect(page.locator('.guida')).toContainText(String(ok.length));
    const altre = (await page.locator('.motivi td:last-child').allInnerTexts()).join(', ').split(', ');
    expect(altre.length).toBe(righe.length - ok.length);
  }
});

test('accessibilita\' (axe-core), peso delle pagine, nessuno spostamento, movimento ridotto', async ({ browser }) => {
  test.setTimeout(300_000);
  const misure = [];
  for (const [codice, { percorso }] of Object.entries(config.lingue)) for (const tema of ['light', 'dark']) for (const larghezza of [1280, 390]) {
    // lingua diversa dalla pagina: anche il suggerimento entra nel controllo, e non deve spostare niente
    const contesto = await browser.newContext({ colorScheme: tema, reducedMotion: 'reduce', viewport: { width: larghezza, height: 844 }, locale: codice === 'zh' ? 'en-US' : 'zh-CN' });
    await contesto.addInitScript(() => { globalThis.cls = 0; new PerformanceObserver((l) => { for (const e of l.getEntries()) cls += e.value; }).observe({ type: 'layout-shift', buffered: true }); });
    for (const slug of [...PAGINE, 'non-esiste/']) {
      const page = await contesto.newPage();
      let byte = 0; const corpi = [];
      page.on('response', (r) => corpi.push(r.body().then((b) => { byte += /\.png$/.test(r.url()) ? b.length : gzipSync(b).length; }).catch(() => {})));
      await page.goto(`${srv.url}${percorso}/${slug}`, { waitUntil: 'networkidle' });
      if (PAGINE.includes(slug)) await expect(page.locator('#suggerimento')).toBeVisible();
      await caricaImmagini(page);
      await Promise.all(corpi);
      const { violations } = await new AxeBuilder({ page }).analyze();
      expect(violations.map((v) => [v.id, v.nodes.map((n) => `${n.html} ${n.failureSummary}`)]), `${codice} ${tema} ${larghezza} /${slug}`).toEqual([]);
      const cls = await page.evaluate(() => globalThis.cls);
      expect(cls, `spostamenti in /${slug}`).toBe(0);
      expect(byte, `peso di /${slug}`).toBeLessThan(60_000);
      expect(await page.evaluate(() => [...document.querySelectorAll('*')].filter((e) => parseFloat(getComputedStyle(e).transitionDuration) || getComputedStyle(e).animationName !== 'none').length), 'niente animazioni').toBe(0);
      if (tema === 'light' && larghezza === 1280) misure.push({ lingua: codice, pagina: nomePagina(slug), kB: Math.round(byte / 100) / 10 });
      if (slug === 'non-esiste/' && codice === 'en') await foto(page, `pagina-404-${tema}-${larghezza}`, { fullPage: true });
      await page.close();
    }
    await contesto.close();
  }
  console.table(misure);
  writeFileSync(join(prove, 'peso-pagine.json'), `${JSON.stringify(misure, null, 1)}\n`);
});

test('tastiera: salto al contenuto, ordine e fuoco visibile', async ({ page }) => {
  await page.goto(`${srv.url}/`);
  await page.keyboard.press('Tab');
  await expect(page.locator('.salta')).toBeFocused();
  await expect(page.locator('.salta')).toBeInViewport();
  await page.keyboard.press('Enter');
  await page.keyboard.press('Tab');
  await expect(page.locator('.campo .bottone')).toBeFocused();
  for (let i = 0; i < 45; i++) { // ogni elemento raggiunto si vede e ha un contorno, o il bordo spesso dei nodi
    const e = await page.evaluate(() => {
      const a = document.activeElement; if (a === document.body) return null;
      const r = a.getBoundingClientRect(), c = getComputedStyle(a), nodo = a.querySelector?.('rect.punto');
      return { nome: a.outerHTML.slice(0, 60), dentro: r.bottom > 0 && r.top < innerHeight && r.right > 0, fuoco: (c.outlineStyle !== 'none' && parseFloat(c.outlineWidth) >= 2) || (nodo && parseFloat(getComputedStyle(nodo).strokeWidth) >= 5) };
    });
    if (!e) break;
    expect(e, e.nome).toMatchObject({ dentro: true, fuoco: true });
    await page.keyboard.press('Tab');
  }
});

// Byte che si comprimono circa come il wasm vero: ritagli del wasm in ordine sparso, con byte cambiati
function finto(byte, seme) {
  const modello = readFileSync(join(radice, 'demo/gtk4-demo/dist/gtk4-demo.wasm'));
  let s = seme;
  const caso = () => (s = Math.imul(s ^ (s >>> 15), 0x2c1b3c6d) + 0x9e3779b9 | 0) >>> 0;
  const b = Buffer.alloc(byte);
  for (let i = 0; i < byte;) {
    const n = 1024 + (caso() % 16384), da = caso() % (modello.length - n);
    i += modello.copy(b, i, da, Math.min(da + n, da + byte - i));
  }
  for (let i = caso() % 100; i < byte; i += 1 + (caso() % 100)) b[i] = caso();
  return b;
}

test('file grandi: 60 e 110 MB, scaricamento, ricomposizione e SHA-256 in pagina', async ({ page }) => {
  test.skip(!srv.opzioni, 'solo con il server di prova');
  test.setTimeout(600_000);
  const modulo = manifesto.voci.find((v) => /scarica\..*js$/.test(v.nome)).nome;
  const misure = [];
  for (const megabyte of [60, 110]) {
    const dati = finto(megabyte * 1e6, megabyte);
    // brotli 5: qui conta la catena, non la compressione migliore
    const file = await dividi(dati, `finto-${megabyte}`, { cartella: grandi, url: '/prova-grandi/', qualita: 5, conserva: false });
    expect(Math.max(...Object.values(file.formati).flatMap((f) => f.parti.map((p) => p.byte)))).toBeLessThanOrEqual(25 * 1024 * 1024);
    for (const velocita of [0, 12.5e6]) { // senza limite, e circa 100 Mbit/s divisi fra le 3 parti in volo
      srv.opzioni.velocita = velocita / 3;
      await page.goto(`${srv.url}/privacy/`);
      const m = await page.evaluate(async ([url, file]) => {
        const { scarica, scegliFormato, esadecimale } = await import(url);
        const inizio = performance.now();
        let ultimi, primoByte;
        const r = new Response(scarica(file, { avanzamento: (n, t) => { ultimi = [n, t]; if (n && !primoByte) primoByte = performance.now(); } }));
        const b = await r.arrayBuffer();
        const fine = performance.now();
        const sha256 = esadecimale(await crypto.subtle.digest('SHA-256', b));
        return { formato: scegliFormato(), byte: b.byteLength, ultimi, sha256, ms: Math.round(fine - inizio), hashMs: Math.round(performance.now() - fine) };
      }, [`/${modulo}`, file]);
      expect(m.sha256).toBe(createHash('sha256').update(dati).digest('hex'));
      expect(m.ultimi).toEqual([file.formati.gzip.byte, file.formati.gzip.byte]);
      misure.push({ megabyte, rete: velocita ? '100 Mbit/s' : 'locale', formato: m.formato, compressi: file.formati.gzip.byte, parti: file.formati.gzip.parti.length, ms: m.ms, hashMs: m.hashMs });
    }
    // Il ramo brotli (Firefox, Safari) usa lo stesso modulo: Chromium non lo sa leggere, Node si'
    const node = await new Response(scarica(file, { formato: 'br', base: srv.url })).arrayBuffer();
    expect(createHash('sha256').update(new Uint8Array(node)).digest('hex')).toBe(file.sha256);
  }
  console.table(misure);
  writeFileSync(join(prove, 'file-grandi.json'), JSON.stringify(misure, null, 1) + '\n');
});
