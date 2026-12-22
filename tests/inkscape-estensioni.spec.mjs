// Estensioni Python di Inkscape dentro Inkscape in pagina: menu, dialoghi nativi, anteprima, annullamento, errori,
// poi tutte le estensioni tramite le azioni. Immagini, log e tabella: prove/inkscape-estensioni/.
// Richiede: bash demo/estensioni-prova/prepara.sh, bash build/libs/inkscape.sh, bash demo/inkscape/build.sh
import { test, expect } from '@playwright/test';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { avviaServer } from '../demo/estensioni-prova/servi.mjs';

const qui = (p) => fileURLToPath(new URL(p, import.meta.url));
const prove = qui('../prove/inkscape-estensioni/');
const DEMO = '/demo/estensioni-prova/', DOC = '/home/web_user/prova.svg';
let srv;

test.use({ viewport: { width: 1280, height: 800 } });
test.beforeAll(async () => { mkdirSync(prove, { recursive: true }); srv = await avviaServer(); });
test.afterAll(() => srv?.server.close());

// file: { percorso nel filesystem virtuale: indirizzo sul server }; arg: file da aprire
async function apri(page, nome, { file = {}, arg, dopoFinestra } = {}) {
  const log = [], guasti = [], esterne = [];
  page.on('console', (m) => log.push(`${m.type() === 'error' ? '[err] ' : ''}${m.text().replace(/\x1b\[[\d;]*m/g, '')}`));
  page.on('pageerror', (e) => { guasti.push(String(e)); log.push(`[eccezione] ${e.stack ?? e}`); });
  await page.context().route((u) => /^(https?|wss?):$/.test(u.protocol) && u.origin !== srv.url, (r) => { esterne.push(r.request().url()); return r.abort(); });
  const q = new URLSearchParams();
  for (const [dove, da] of Object.entries(file)) q.append('file', `${dove}=${da}`);
  if (arg) q.append('arg', arg);
  await page.goto(`${srv.url}/demo/inkscape/?${q}`);
  const app = {
    log, guasti, esterne,
    foto: (cosa) => page.screenshot({ path: join(prove, `${cosa}.png`) }),
    viva() {
      if (guasti.length || log.some((l) => /Aborted\(|unreachable/.test(l))) throw new Error(`programma caduto: ${guasti[0] ?? 'abort'}`);
    },
    finche: (cosa, ok, timeout = 15_000) => expect.poll(async () => { app.viva(); return ok(); }, { message: cosa, timeout, intervals: [50, 100, 100, 200] }).toBeTruthy(),
    finestre: () => page.evaluate(() => [...document.querySelectorAll('body > div')]
      .filter((d) => d.surface && d.style.visibility !== 'hidden')
      .map((d) => { const r = d.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; })),
    // Accoda un'azione nel ciclo principale di Inkscape; parametro in formato testuale GVariant
    azione: (a, parametro = '') => page.evaluate(([a, p]) => {
      const ptr = [a, p].map((s) => Module.stringToNewUTF8(s));
      Module._inkscape_page_activate_action(...ptr);
      ptr.forEach((x) => Module._free(x));
    }, [a, parametro]),
    documento: () => page.evaluate(() => Module.UTF8ToString(Module._inkscape_page_get_document())),
    menu: async () => (await page.evaluate(() => Module.UTF8ToString(Module._inkscape_page_get_menu()))).trim().split('\n')
      .map((r) => { const [voce, azione, attiva] = r.split('\t'); return { voce, azione, attiva: attiva === '1' }; }),
    registro: () => page.evaluate(() => inkscapeExtensions.registro),
    file: (via) => page.evaluate((v) => { try { return FS.readFile(v, { encoding: 'utf8' }); } catch { return null; } }, via),
    fine() {
      writeFileSync(join(prove, `${nome}.log`), `${log.join('\n')}\n`);
      app.viva();
      expect(esterne, 'richieste a domini esterni').toEqual([]);
    },
  };
  await app.finche('prima finestra', () => page.evaluate(() => globalThis.gtkFirstWindowMs), 60_000);
  await dopoFinestra?.(app);
  await app.finche('documento aperto', async () => (await app.documento()).includes('<svg'), 30_000);
  return app;
}

const gv = (v) => JSON.stringify(v); // le stringhe JSON sono valide anche in formato testuale GVariant
// Salvare il documento per lo script basta a cambiare la vista registrata in namedview: non conta come modifica.
const senzaVista = (svg) => svg.replace(/\s+inkscape:(?:zoom|cx|cy|window-\w+|current-layer)="[^"]*"/g, '');

const SEMPLICE = { file: { [DOC]: `${DEMO}svg/semplice.svg` }, arg: DOC };
const pulita = (v) => v.replaceAll('_', '');

// Apre Extensions e scende nei sottomenu con il mouse. Le righe del menu sono alte 30 punti; quali siano lo dice Inkscape.
async function scegli(page, app, ...percorso) {
  const voci = (await app.menu()).map((v) => ({ ...v, voce: pulita(v.voce) }));
  const dove = `/Extensions/${percorso.join('/')}`;
  expect(voci.map((v) => v.voce), 'voce di menu').toContain(dove);
  const sottomenu = [...new Set(voci.filter((v) => /^app\./.test(v.azione) && v.voce.startsWith('/Extensions/')).map((v) => v.voce.split('/')[2]))]
    .filter((v) => !/^(Previous|Manage)/.test(v));
  await app.finche('menu chiuso', async () => (await app.finestre()).length === 1);
  // Quando un dialogo si chiude il fuoco torna alla finestra un attimo dopo, e GTK chiude il menu aperto nel frattempo
  await page.waitForTimeout(400);
  await page.mouse.click(432, 51);
  await app.finche('menu Extensions', async () => (await app.finestre()).length === 2);
  await page.waitForTimeout(300);
  await page.mouse.click(470, 188 + 30 * sottomenu.indexOf(percorso[0]));
  let sopra = `/Extensions/${percorso[0]}`;
  for (const [livello, nome] of percorso.slice(1).entries()) {
    await app.finche(`sottomenu ${sopra}`, async () => (await app.finestre()).length === 3 + livello);
    await page.waitForTimeout(350);
    const f = (await app.finestre()).at(-1);
    // Una voce puo' contenere "/" (Barcode / QR Code): si taglia sul nome cercato
    const figli = [...new Set(voci.filter((v) => v.voce.startsWith(`${sopra}/`)).map((v) => v.voce.slice(sopra.length + 1)).map((v) => (v.startsWith(nome) && (v === nome || v[nome.length] === '/') ? nome : v.split(/\/(?! )/)[0])))];
    if (percorso.length === livello + 2 && process.env.FOTO_MENU) await app.foto(`menu-${nome.replace(/\W+/g, '-')}`);
    await page.mouse.click(f.x + 60, f.y + 21 + 30 * figli.indexOf(nome));
    sopra += `/${nome}`;
  }
}

// Il dialogo dei parametri: posizioni dei pulsanti misurate dal bordo in basso a destra della finestra
async function dialogo(page, app) {
  await app.finche('dialogo dei parametri', async () => { const f = await app.finestre(); return f.length === 2 && f[1].w > 200; });
  await page.waitForTimeout(400);
  const f = (await app.finestre()).at(-1);
  const clic = (dx, dy) => page.mouse.click(f.x + f.w - dx, f.y + f.h - dy);
  return {
    f,
    applica: () => clic(51, 35),
    chiudi: () => clic(122, 35),
    anteprima: () => page.mouse.click(f.x + 36, f.y + f.h - 74),
    campo: async (y, testo) => { await page.mouse.click(f.x + f.w - 54, f.y + y, { clickCount: 3 }); await page.keyboard.press('Control+a'); await page.keyboard.type(testo); await page.keyboard.press('Tab'); },
  };
}

const ultima = async (app) => (await app.registro()).at(-1);
const eseguite = async (app, n) => { const r = await app.registro(); return r.length >= n && r.every((v) => v.totaleMs !== undefined); };
const conta = (svg, re) => svg.match(re)?.length ?? 0;
const oggetto = (svg, id) => new RegExp(`<[a-z:]+\\s[^>]*?id="${id}"[^>]*>`).exec(svg)?.[0] ?? '';

test('menu: le voci sono quelle dei file .inx', async ({ page }) => {
  test.setTimeout(120_000);
  const app = await apri(page, 'menu', SEMPLICE);
  const voci = (await app.menu()).filter((v) => pulita(v.voce).startsWith('/Extensions/') && v.azione.startsWith('app.')).map((v) => ({ ...v, voce: pulita(v.voce) }));
  await page.goto(`${srv.url}${DEMO}`);
  const cat = await page.evaluate(async () => { const { Ponte } = await import('./estensioni.mjs'); const p = new Ponte(); const c = await p.catalogo(); p.annulla(); return c; });
  const attese = cat.filter((e) => e.tipo === 'effect' && !e.menuNascosto && !e.id.includes('win32'));
  const id = (e) => `app.${e.id.replaceAll('_', '-')}`;
  const presenti = new Set(voci.map((v) => v.azione));
  expect(attese.filter((e) => !presenti.has(id(e))).map((e) => e.file), 'mancano dal menu').toEqual([]);
  const interne = voci.filter((v) => !attese.some((e) => id(e) === v.azione) && !/last-effect|extension\.manager/.test(v.azione)).map((v) => v.voce);
  const spente = voci.filter((v) => !v.attiva && attese.some((e) => id(e) === v.azione)).map((v) => v.voce);
  const rami = [...new Set(voci.map((v) => v.voce.split('/')[2]))].filter((r) => !/^(Previous|Manage)/.test(r));
  writeFileSync(join(prove, 'menu.json'), `${JSON.stringify({ daiFileInx: attese.length, trovate: attese.length, interne, spente, rami, voci }, null, 1)}\n`);
  console.log(`menu: ${attese.length} estensioni Python attese e trovate, ${interne.length} interne, spente: ${spente.join(', ')}; rami: ${rami.join(', ')}`);
  expect(rami).toEqual(['Arrange', 'Color', 'Document', 'Export', 'Generate from Path', 'Images', 'JessyInk', 'Modify Path', 'Render', 'Styles', 'Text', 'Typography', 'Visualize Path', 'Web']);
  expect(spente.sort()).toEqual(['/Extensions/Text/Formula (pdflatex)...', '/Extensions/Text/Formula (typst)...']);
});

// percorso nel menu, selezione, ritocchi nel dialogo, controllo sul file salvato (prima, dopo)
const CASI = [
  { nome: 'negative', menu: ['Color', 'Negative'], ok: (a, b) => /fill:#3366cc/.test(oggetto(a, 'rettangolo')) && /fill:#cc9933/.test(oggetto(b, 'rettangolo')) },
  { nome: 'gear', menu: ['Render', 'Gear', 'Gear...'], tocca: (d) => d.campo(74, '12'), args: /--teeth=12/, ok: (a, b) => conta(b, /<path/g) > conta(a, /<path/g) },
  { nome: 'qrcode', menu: ['Render', 'Barcode / QR Code', 'QR Code...'], ok: (a, b) => conta(b, /<path|<g|<rect/g) > conta(a, /<path|<g|<rect/g) },
  { nome: 'add-nodes', menu: ['Modify Path', 'Add Nodes...'], sel: 'aperto', ok: (a, b) => oggetto(b, 'aperto').length > oggetto(a, 'aperto').length + 100 },
  { nome: 'interpolate', menu: ['Generate from Path', 'Interpolate Between Paths...'], sel: 'chiuso,aperto', ok: (a, b) => conta(b, /<path/g) >= conta(a, /<path/g) + 5 },
  { nome: 'lorem-ipsum', menu: ['Text', 'Lorem Ipsum...'], ok: (a, b) => /lorem ipsum/i.test(b) && !/lorem ipsum/i.test(a) },
  { nome: 'restack', menu: ['Arrange', 'Restack...'], sel: 'rettangolo,chiuso,aperto', ok: (a, b) => { const o = (s) => [...s.matchAll(/id="(rettangolo|chiuso|aperto)"/g)].map((m) => m[1]).join(); return o(a) !== o(b) && o(b).split(',').length === 3; } },
  { nome: 'merge-styles', menu: ['Styles', 'Merge Styles into CSS...'], sel: 'rettangolo,chiuso', ok: (a, b) => /<style/.test(b) && /class="[^"]*class1/.test(oggetto(b, 'rettangolo')) },
  { nome: 'guides', menu: ['Document', 'Guides Creator...'], ok: (a, b) => conta(b, /<sodipodi:guide/g) >= 3 },
  { nome: 'number-nodes', menu: ['Visualize Path', 'Number Nodes...'], sel: 'aperto', ok: (a, b) => conta(b, /<text/g) > conta(a, /<text/g) },
];

test('dieci estensioni dal menu: dialogo nativo, Apply, file salvato, annulla', async ({ page }) => {
  test.setTimeout(300_000);
  const app = await apri(page, 'interfaccia', SEMPLICE);
  const misure = [];
  for (const [i, c] of CASI.entries()) {
    await app.azione('app.select-clear');
    if (c.sel) await app.azione('app.select-by-id', gv(c.sel));
    await page.waitForTimeout(150);
    const prima = senzaVista(await app.documento());
    await scegli(page, app, ...c.menu);
    if (c.menu.at(-1).endsWith('...')) {
      const d = await dialogo(page, app);
      await c.tocca?.(d);
      await app.foto(`dialogo-${c.nome}`);
      await d.applica();
      await app.finche(`${c.nome}: eseguita`, () => eseguite(app, i + 1), 60_000);
      await page.waitForTimeout(500);
      await d.chiudi();
    } else {
      if (i === 0) { await page.waitForTimeout(700); await app.foto('caricamento'); }
      await app.finche(`${c.nome}: eseguita`, () => eseguite(app, i + 1), 60_000);
    }
    await app.finche(`${c.nome}: dialogo chiuso`, async () => (await app.finestre()).length === 1);
    const v = await ultima(app);
    expect(v, c.nome).toMatchObject({ codice: 0, stderr: '', conAvvio: i === 0 });
    if (c.args) expect(v.args.join(' ')).toMatch(c.args);
    const visto = senzaVista(await app.documento());
    await page.keyboard.press('Control+s');
    await app.finche(`${c.nome}: salvato con la modifica`, async () => c.ok(prima, await app.file(DOC)));
    await page.waitForTimeout(400);
    await app.foto(`esito-${c.nome}`);
    misure.push(`${c.nome}: ${v.totaleMs} ms (python ${Math.round(v.pythonMs)} ms${v.conAvvio ? `, avvio di Pyodide ${v.avvioMs} ms` : ''})`);
    expect(visto).not.toBe(prima);
    await page.keyboard.press('Control+z');
    await app.finche(`${c.nome}: annullata`, async () => conta(senzaVista(await app.documento()), /<(path|text|rect|g|sodipodi:guide)\b/g) === conta(prima, /<(path|text|rect|g|sodipodi:guide)\b/g));
  }
  app.log.push(...misure.map((m) => `MISURA ${m}`), `MISURA memoria wasm di Inkscape ${await page.evaluate(() => HEAPU8.length / 2 ** 20)} MiB, di Pyodide ${Math.round((await ultima(app)).memoria / 2 ** 20)} MiB`);
  console.log(misure.join('\n'));
  app.fine();
});

test('anteprima dal vivo: segue i ritocchi senza riavviare Python', async ({ page }) => {
  test.setTimeout(150_000);
  const app = await apri(page, 'anteprima', SEMPLICE);
  const partenza = senzaVista(await app.documento());
  await scegli(page, app, 'Render', 'Gear', 'Gear...');
  const d = await dialogo(page, app);
  await d.anteprima();
  await app.finche('prima anteprima', async () => (await eseguite(app, 1)) && conta(await app.documento(), /<path/g) > conta(partenza, /<path/g), 60_000);
  await app.foto('anteprima-1');
  const tempi = [];
  for (const denti of ['8', '40', '13', '30']) {
    const prima = await app.documento(), n = (await app.registro()).length, t = Date.now();
    await d.campo(74, denti);
    await app.finche(`anteprima con ${denti} denti`, async () => (await eseguite(app, n + 1)) && (await ultima(app)).args.includes(`--teeth=${denti}`) && (await app.documento()) !== prima);
    tempi.push(Date.now() - t);
  }
  await page.waitForTimeout(400);
  await app.foto('anteprima-2');
  const r = await app.registro();
  expect(r.filter((v) => v.conAvvio), 'un solo avvio di Pyodide').toHaveLength(1);
  app.log.push(`MISURA anteprima: dal ritocco al documento aggiornato ${tempi.join(', ')} ms (250 di attesa voluta da Inkscape)`);
  console.log(app.log.at(-1));
  // Chiudere senza Apply rimette il documento com'era
  await d.chiudi();
  await app.finche('documento di partenza', async () => conta(await app.documento(), /<path/g) === conta(partenza, /<path/g));
  app.fine();
});

// 5000 rettangoli: color_negative impiega qualche secondo
const GRANDE = `<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="1000" viewBox="0 0 1000 1000">${Array.from({ length: 5000 }, (_, i) => `<rect id="r${i}" x="${i % 100 * 10}" y="${Math.floor(i / 100) * 10}" width="8" height="8" style="fill:#3366cc"/>`).join('')}</svg>`;

test('annullamento a meta\' di un lavoro lungo', async ({ page }) => {
  test.setTimeout(180_000);
  await page.route('**/grande.svg', (r) => r.fulfill({ body: GRANDE, contentType: 'image/svg+xml' }));
  const app = await apri(page, 'annullamento', { file: { [DOC]: '/grande.svg' }, arg: DOC });
  await app.azione('app.org.inkscape.color.list-colours'); // porta Pyodide in memoria; il suo messaggio si chiude
  await app.finche('Pyodide pronto', () => eseguite(app, 1), 90_000);
  await page.waitForTimeout(1000);
  for (let i = 0; i < 4 && (await app.finestre()).length > 1; i++) { await page.keyboard.press('Escape'); await page.waitForTimeout(400); }
  await app.finche('messaggio chiuso', async () => (await app.finestre()).length === 1);
  await scegli(page, app, 'Color', 'Negative');
  await app.finche('dialogo di attesa', async () => (await app.finestre()).length === 2 && (await app.registro()).length === 2, 30_000);
  await page.waitForTimeout(1200);
  await app.foto('annulla-durante');
  const f = (await app.finestre())[1];
  const t = Date.now();
  await page.mouse.click(f.x + f.w / 2, f.y + f.h - 35);
  await app.finche('interfaccia di nuovo libera', async () => (await app.finestre()).length === 1);
  const ms = Date.now() - t;
  expect(ms).toBeLessThan(1500);
  await app.finche('richiesta annullata', async () => (await ultima(app)).annullata === true);
  await page.waitForTimeout(500);
  expect(await app.documento()).not.toContain('#cc9933');
  // L'interprete e' stato terminato: la prossima esecuzione funziona lo stesso
  await scegli(page, app, 'Color', 'Negative');
  await app.finche('seconda esecuzione', async () => (await eseguite(app, 3)) && (await app.documento()).includes('#cc9933'), 90_000);
  await page.waitForTimeout(6000); // ridisegnare 5000 oggetti cambiati richiede qualche secondo
  await app.foto('annulla-dopo');
  const v = await ultima(app);
  app.log.push(`MISURA annullamento: interfaccia libera dopo ${ms} ms; esecuzione seguente su 5000 rettangoli ${v.totaleMs} ms, di cui ${v.avvioMs} di riavvio`);
  console.log(app.log.at(-1));
  app.fine();
});

test('errori: messaggio dell\'estensione, eccezione Python, Pyodide irraggiungibile', async ({ page }) => {
  test.setTimeout(180_000);
  let rotto = true;
  await page.context().route('**/pyodide.asm.wasm', (r) => (rotto ? r.abort() : r.continue()));
  const app = await apri(page, 'errori', SEMPLICE);
  const chiudiErrore = async () => {
    await page.keyboard.press('Escape');
    await app.finche('dialogo chiuso', async () => (await app.finestre()).length === 1);
  };
  await scegli(page, app, 'Color', 'Negative');
  await app.finche('errore di rete segnalato', async () => (await eseguite(app, 1)) && (await app.finestre()).length === 3 /* con quella di attesa */, 60_000);
  await page.waitForTimeout(500);
  await app.foto('errore-rete');
  expect((await ultima(app)).stderr).toContain('could not be started');
  await chiudiErrore();
  rotto = false;

  // Interpolate senza selezione: l'estensione spiega che cosa manca
  await app.azione('app.select-clear');
  await scegli(page, app, 'Generate from Path', 'Interpolate Between Paths...');
  const d = await dialogo(page, app);
  await d.applica();
  await app.finche('messaggio dell\'estensione', async () => (await eseguite(app, 2)) && (await app.finestre()).length === 4, 60_000);
  await page.waitForTimeout(500);
  await app.foto('errore-messaggio');
  expect((await ultima(app)).stderr).toMatch(/select/i);
  await page.keyboard.press('Escape');
  await app.finche('messaggio chiuso', async () => (await app.finestre()).length === 2);
  await page.waitForTimeout(300);
  await d.chiudi();
  await app.finche('dialogo chiuso', async () => (await app.finestre()).length === 1);

  // Una formula sbagliata: eccezione vera dentro lo script
  const prima = senzaVista(await app.documento());
  await app.azione('app.select-by-id', gv('rettangolo'));
  await app.azione('app.org.inkscape.effect.param-curves.prefs', gv({ fofx: 'inesistente(t)' }));
  await app.finche('errore Python', async () => (await eseguite(app, 3)) && (await app.finestre()).length === 3, 30_000);
  await page.waitForTimeout(500);
  await app.foto('errore-python');
  expect((await ultima(app)).stderr).toMatch(/Traceback[^]*inesistente|NameError/);
  await chiudiErrore();
  expect(senzaVista(await app.documento())).toBe(prima);
  app.fine();
});

const cella = (s) => String(s ?? '').replaceAll('|', '\\|').replace(/\s+/g, ' ').slice(0, 160);
const CLASSI = {
  ok: 'OK', invariato: 'OK senza modifiche', inkscape: 'richiede Inkscape', programma: 'richiede un programma esterno',
  disattivata: 'disattivata: manca una dipendenza', errore: 'altro errore',
};

test('ingresso e uscita: apre un DXF, esporta con gli script', async ({ page }) => {
  test.setTimeout(240_000);
  let app = await apri(page, 'uscita', SEMPLICE);
  const esiti = [];
  const formati = { dxf: 'SECTION', hpgl: 'IN', sif: '<canvas', zip: 'PK', html: '<canvas', gpl: 'GIMP Palette', fxg: '<Graphic', tar: '' };
  for (const [est, firma] of Object.entries(formati)) {
    const via = `/home/web_user/uscita.${est}`, n = (await app.registro()).length;
    await app.azione('app.export-filename', gv(via));
    await app.azione('app.export-do');
    const leggi = () => page.evaluate((v) => { try { return [...FS.readFile(v)].map((b) => String.fromCharCode(b)).join(''); } catch { return null; } }, via);
    const fatto = await app.finche(est, async () => !!(await leggi()) || (await app.finestre()).length > 1, 60_000).then(() => true, () => false);
    await page.waitForTimeout(400);
    const testo = await leggi(), v = (await app.registro()).slice(n);
    esiti.push({ est, ok: !!testo && testo.includes(firma), byte: testo?.length ?? 0, script: v.map((x) => `${x.script.split('/').at(-1)}: ${x.codice} ${(x.stderr ?? '').trim().split('\n').at(-1)}`), programmi: v.flatMap((x) => x.programmi ?? []), fatto });
    if ((await app.finestre()).length > 1) { await app.foto(`uscita-${est}`); app = await apri(page, 'uscita', SEMPLICE); }
  }
  writeFileSync(join(prove, 'uscita.json'), `${JSON.stringify(esiti, null, 1)}\n`);
  esiti.forEach((e) => console.log(JSON.stringify(e)));
  app.fine();
  for (const est of Object.keys(formati)) expect(esiti.find((e) => e.est === est), est).toMatchObject({ ok: true });

  // JPEG, TIFF e WebP partono dal PNG di Inkscape: solo il dialogo Export li fa (l'azione export-do no, nemmeno su desktop)
  const conNome = (await (await page.request.get(`${srv.url}${DEMO}svg/semplice.svg`)).text()).replace(/<svg\b/, '<svg inkscape:export-filename="/home/web_user/uscita.png"');
  await page.route('**/con-nome.svg', (r) => r.fulfill({ body: conNome, contentType: 'image/svg+xml' }));
  app = await apri(page, 'raster', { file: { [DOC]: '/con-nome.svg' }, arg: DOC });
  await app.azione('win.dialog-open', gv('Export'));
  await page.waitForTimeout(1500);
  for (const [i, [est, firma]] of [['jpg', '\xff\xd8\xff'], ['tiff', 'II*'], ['webp', 'RIFF']].entries()) {
    await page.mouse.click(1050, 624);
    await app.finche('elenco dei formati', async () => (await app.finestre()).length === 2);
    await page.waitForTimeout(400);
    await page.mouse.click(1000, 522 + 30 * i);
    await app.finche('elenco chiuso', async () => (await app.finestre()).length === 1);
    await page.waitForTimeout(400);
    await page.mouse.click(1055, 701);
    const testa = () => page.evaluate((v) => { try { return String.fromCharCode(...FS.readFile(v).slice(0, 12)); } catch { return ''; } }, `/home/web_user/uscita.${est}`);
    await app.finche(`${est} dal dialogo Export`, async () => (await testa()).startsWith(firma), 60_000).catch(async (e) => { await app.foto(`raster-errore-${est}`); console.log(await app.registro(), await page.evaluate(() => FS.readdir('/home/web_user'))); throw e; });
    await page.waitForTimeout(500);
    if (!i) await app.foto('uscita-jpg');
    for (let k = 0; k < 3 && (await app.finestre()).length > 1; k++) { await page.keyboard.press('Escape'); await page.waitForTimeout(300); }
  }
  app.fine();

  app = await apri(page, 'ingresso', { file: { '/home/web_user/d.dxf': `${DEMO}runtime/dati-prova/io/dxf_polylines.dxf` }, arg: '/home/web_user/d.dxf',
    dopoFinestra: async (a) => { // il dialogo "DXF Input", prima della finestra principale
      await page.waitForTimeout(700);
      await a.foto('ingresso-dialogo');
      const f = (await a.finestre()).at(-1);
      await page.mouse.click(f.x + f.w - 40, f.y + f.h - 30);
    } });
  await page.waitForTimeout(1500);
  await app.foto('ingresso-dxf');
  expect((await ultima(app)).script).toContain('dxf_input.py');
  expect(conta(await app.documento(), /<(svg:)?path/g)).toBeGreaterThan(0);
  app.fine();
});

// Lancia un effetto tramite la sua azione, senza dialogo, e aspetta che sia finito. Chiude il messaggio dell'estensione.
async function lancia(page, app, id, parametri) {
  const n = (await app.registro()).at(-1)?.id ?? 0;
  const azione = `app.${id.replaceAll('_', '-')}`;
  // Un programma manca: la voce e' spenta e l'azione non parte
  if ((await app.menu()).some((v) => v.azione === azione && !v.attiva)) return;
  await app.azione(...(Object.keys(parametri).length ? [`${azione}.prefs`, gv(parametri)] : [`${azione}.noprefs`]));
  let voce, aperte = 1, calma = 0;
  await app.finche(`fine di ${id}`, async () => {
    voce = (await app.registro()).at(-1);
    const partita = voce?.id > n;
    voce = partita && voce.totaleMs !== undefined ? voce : undefined;
    aperte = (await app.finestre()).length;
    if (!partita && aperte > 1) calma++;
    if (!voce) { // senza parametri da dare si apre il dialogo, che ha solo testo: si preme Apply
      if (calma === 5 && !partita) await (await dialogo(page, app)).applica();
      return false;
    }
    return aperte === 1 || calma >= 5 || voce.stderr;
  }, 90_000);
  await page.waitForTimeout(voce.stderr || calma ? 400 : 60);
  for (let i = 0; i < 5 && (await app.finestre()).length > 1; i++) { await page.keyboard.press('Escape'); await page.waitForTimeout(250); }
  return voce;
}

test('tutte le estensioni effect tramite le azioni', async ({ page, browser }) => {
  test.setTimeout(1_800_000);
  const isolate = JSON.parse(readFileSync(qui('../prove/estensioni/grezzi.json'), 'utf8')).filter((r) => r.tipo === 'effect' && r.file !== 'print_win32_vector.inx');
  const casi = JSON.parse(readFileSync(qui('../demo/estensioni-prova/casi.json'), 'utf8')).casi;
  await page.goto(`${srv.url}${DEMO}`);
  const catalogo = await page.evaluate(async () => { const { Ponte } = await import('./estensioni.mjs'); const p = new Ponte(); const c = await p.catalogo(); p.annulla(); return c; });
  const via = (n) => (n.startsWith('upstream/') ? `${DEMO}runtime/dati-prova/${n.slice(9)}` : `${DEMO}svg/${n.endsWith('.svg') ? n : `${n}.svg`}`);

  const gruppi = new Map();
  for (const r of isolate) {
    const chiave = JSON.stringify([r.svg, r.mirato ? casi[r.file]?.file ?? {} : {}]);
    if (!gruppi.has(chiave)) gruppi.set(chiave, []);
    gruppi.get(chiave).push(r);
  }
  const solo = process.env.SOLO?.split(','); // SOLO=file.inx,...: prova ridotta, senza tabella
  const righe = [], log = [];
  for (const [chiave, lista] of gruppi) {
    const [svg, extra] = JSON.parse(chiave);
    let app;
    for (const r of lista) {
      if (solo && !solo.includes(r.file)) continue;
      const est = catalogo.find((e) => e.file === r.file);
      if (!app) {
        page.removeAllListeners('console'); page.removeAllListeners('pageerror');
        app = await apri(page, 'sistematica', { arg: '/documento/prova.svg', file: { '/documento/prova.svg': via(svg), ...Object.fromEntries(Object.entries(extra).map(([a, b]) => [a, via(b)])) } });
      }
      let parametri = r.mirato ? { ...casi[r.file].parametri } : {};
      if (r.file === 'nicechart.inx') parametri = { filename: parametri.file }; // "file" e' una pagina del notebook
      // .prefs vuole almeno un valore, altrimenti si apre il dialogo: basta un parametro qualsiasi al suo predefinito
      const primo = est.parametri.find((p) => p.nome && p.tipo !== 'path' && p.tipo !== 'color' && p.tipo !== 'notebook' && p.valore !== '');
      if (!Object.keys(parametri).length && primo) parametri = { [primo.nome]: primo.valore };
      const riga = { file: r.file, id: r.id, isolata: r.classe, svg, selezione: r.selezione };
      try {
        await app.azione('app.select-clear');
        if (r.selezione.length) await app.azione('app.select-by-id', gv(r.selezione.join(',')));
        await page.waitForTimeout(60);
        const prima = senzaVista(await app.documento());
        const voce = await lancia(page, app, r.id, parametri);
        const dopo = senzaVista(await app.documento());
        const programma = voce?.programmi?.at(-1)?.split('/').at(-1);
        riga.ms = voce?.totaleMs; riga.pythonMs = voce?.pythonMs; riga.memoria = voce?.memoria;
        if (!voce) Object.assign(riga, { classe: 'disattivata', dettaglio: est.dipendenze.filter((d) => d.tipo !== 'file').map((d) => d.nome).join(', ') });
        else if (voce.eccezione || voce.codice || voce.codice === undefined) Object.assign(riga, { classe: programma ? (programma === 'inkscape' ? 'inkscape' : 'programma') : 'errore', dettaglio: programma ?? voce.stderr?.trim().split('\n').at(-1) });
        else if (programma && programma !== 'inkscape') Object.assign(riga, { classe: 'programma', dettaglio: programma });
        else if (dopo !== prima) Object.assign(riga, { classe: 'ok', dettaglio: [programma && 'azioni eseguite in Inkscape', voce.stderr?.trim()].filter(Boolean).join('; ') });
        else if (voce.collegamenti.length) Object.assign(riga, { classe: 'ok', dettaglio: `pagina da aprire: ${voce.collegamenti[0]}` });
        else if (voce.fileCreati.length) Object.assign(riga, { classe: 'ok', dettaglio: `file creati: ${voce.fileCreati.length}` });
        else Object.assign(riga, { classe: 'invariato', dettaglio: voce.stderr?.trim() });
        if (dopo !== prima) {
          await app.azione('doc.undo');
          await app.finche('annulla', async () => senzaVista(await app.documento()) !== dopo, 5000).catch(() => { riga.annulla = 'non annullato'; app = null; });
        }
        if (app && (await app.finestre()).length > 1) app = null;
      } catch (e) {
        Object.assign(riga, { classe: 'errore', dettaglio: String(e.message).split('\n')[0] });
        app?.log.slice(-15).forEach((l) => log.push(`${r.file}: ${l}`));
        app = null;
      }
      righe.push(riga);
      log.push(`${r.file}\t${riga.classe}\t${riga.dettaglio ?? ''}`);
      if (solo) console.log(riga);
    }
  }
  writeFileSync(join(prove, 'sistematica.log'), `${log.join('\n')}\n`);
  if (solo) return;
  righe.sort((a, b) => a.file.localeCompare(b.file));
  const conta = {};
  for (const r of righe) conta[r.classe] = (conta[r.classe] ?? 0) + 1;
  const okPrima = righe.filter((r) => ['ok', 'invariato'].includes(r.isolata)), persi = okPrima.filter((r) => !['ok', 'invariato'].includes(r.classe));
  const tempi = righe.filter((r) => r.classe === 'ok').map((r) => r.ms).sort((a, b) => a - b);
  writeFileSync(join(prove, 'tabella.json'), `${JSON.stringify(righe, null, 1)}\n`);
  writeFileSync(join(prove, 'tabella.md'), [
    '# Estensioni effect eseguite da Inkscape in pagina', '',
    `Generata da \`tests/inkscape-estensioni.spec.mjs\`, Chromium ${browser.version()}. Ogni riga: azione \`app.<id>\` sul documento aperto, stessi documenti e parametri della prova isolata (\`prove/estensioni/tabella.md\`). Il documento si legge prima e dopo, poi si annulla.`, '',
    '| Esito | Effetti |', '|---|---|', ...Object.keys(CLASSI).map((c) => `| ${CLASSI[c]} | ${conta[c] ?? 0} |`), `| Totale | ${righe.length} |`, '',
    `Riuscite nella prova isolata: ${okPrima.length}; riuscite anche qui: ${okPrima.length - persi.length}. Tempo per esecuzione, da Inkscape alla risposta: mediana ${tempi[tempi.length >> 1]} ms, massimo ${tempi.at(-1)} ms.`, '',
    '| File .inx | Esito | Prova isolata | Dettaglio | Documento | Selezione | ms |', '|---|---|---|---|---|---|---|',
    ...righe.map((r) => `| ${r.file} | ${CLASSI[r.classe]} | ${CLASSI[r.isolata] ?? r.isolata} | ${cella(r.dettaglio)}${r.annulla ? ` (${r.annulla})` : ''} | ${r.svg} | ${r.selezione.join(' ')} | ${r.ms ?? ''} |`), '',
  ].join('\n'));
  console.log(conta, 'persi:', persi.map((r) => `${r.file}: ${r.classe} ${r.dettaglio}`));
});
