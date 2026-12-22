// L'assistente sul vero Inkscape in pagina (demo/inkscape/?assistente). Richiede build/libs/inkscape.sh e demo/inkscape/build.sh.
//   senza variabili          ponte e motore provati direttamente, poi le risposte del modello registrate per il motore SVG
//   ASSISTENTE_VERO=1        compiti con il modello vero tramite la CLI claude (consuma l'abbonamento del proprietario)
//   ASSISTENTE_LIVELLI, ASSISTENTE_COMPITI, ASSISTENTE_FORNITORE, ASSISTENTE_PROVE   come in assistente.spec.mjs
// Le verifiche non si fidano del motore: l'SVG esce da Inkscape e si misura in un'altra pagina, disegnato dal browser. I riquadri sono di Inkscape.
import { test, expect } from '@playwright/test';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { avvia, protocollo } from '../assistente/servizio/avvia-locale.mjs';
import { creaFornitore, nomeFornitore } from '../assistente/servizio/scegli.mjs';
import { fornitoreRegistrato } from '../assistente/servizio/registrato.mjs';
import { strumentiPer } from '../assistente/protocollo/strumenti.mjs';
import { COMPITI, lingua } from './assistente/compiti.mjs';
import { COMPITI_INKSCAPE } from './assistente/compiti-inkscape.mjs';

const qui = (p) => fileURLToPath(new URL(p, import.meta.url));
const prove = process.env.ASSISTENTE_PROVE ? join(process.env.ASSISTENTE_PROVE, '/') : qui('../prove/inkscape-assistente/'), registrazioni = qui('./assistente/registrazioni/');
const misura = readFileSync(qui('./assistente/misura.mjs'), 'utf8').replace('export async', 'window.fotografa = async');
const jsqr = readFileSync(qui('./assistente/node_modules/jsqr/dist/jsQR.js'), 'utf8');
const VERO = !!process.env.ASSISTENTE_VERO;
let srv, attuale, esterne, erroriPagina, registro;

test.use({ viewport: { width: 1500, height: 860 }, channel: 'chromium' });
test.beforeAll(async () => { mkdirSync(prove, { recursive: true }); srv = await avvia({ fornitore: (r) => attuale(r) }); });
test.afterAll(() => srv?.chiudi());
test.beforeEach(async ({ context, page }) => {
  esterne = []; erroriPagina = []; registro = [];
  await context.route((u) => /^(https?|wss?):$/.test(u.protocol) && u.origin !== srv.url, (r) => { esterne.push(r.request().url()); return r.abort(); });
  await context.addInitScript(`${jsqr}\n;globalThis.jsQR = globalThis.jsQR ?? jsQR;\n${misura}`);
  page.on('pageerror', (e) => erroriPagina.push(String(e.stack ?? e)));
  page.on('console', (m) => registro.push(m.text().replace(/\x1b\[[\d;]*m/g, '')));
  attuale = async function* () { throw Object.assign(new Error('nessun modello in questa prova'), { codice: 'servizio' }); };
});
test.afterEach(({}, info) => {
  writeFileSync(join(prove, 'ultimo.log'), `${info.title}\n${registro.join('\n')}\n`);
  expect(esterne, 'richieste a domini esterni').toEqual([]); expect(erroriPagina).toEqual([]);
  expect(registro.filter((l) => /CRITICAL|Aborted\(|unreachable/.test(l))).toEqual([]);
});

async function apri(page, { documento = 'forme', lingua = 'en', livello = 'equilibrato' } = {}) {
  await page.goto(`${srv.url}/demo/inkscape/?assistente&file=/tmp/${documento}.svg=/tests/assistente/documenti/${documento}.svg&arg=/tmp/${documento}.svg&lang=${lingua}&livello=${livello}`);
  await expect(page.locator('body[data-assistente]')).toBeAttached({ timeout: 90_000 });
  await page.waitForTimeout(500); // la finestra si adatta al pannello appena aperto
}
const salvato = (page) => page.evaluate(async () => (await motore.esporta('svg')).text());
// Stesso documento a meno dell'ordine degli attributi, che annullando puo' cambiare
const canonico = (page, svg) => page.evaluate((t) => {
  const d = new DOMParser().parseFromString(t, 'image/svg+xml');
  d.documentElement.removeAttribute('inkscape:version'); // vedi il test "annullamento a mano"
  for (const e of d.querySelectorAll('*')) { const a = [...e.attributes].map((x) => [x.namespaceURI, x.name, x.value]).sort((x, y) => (x[1] < y[1] ? -1 : 1)); for (const x of [...e.attributes]) e.removeAttributeNode(x); for (const [n, k, v] of a) e.setAttributeNS(n, k, v); }
  return new XMLSerializer().serializeToString(d);
}, svg);
// Punti del colore dato fra quelli che Inkscape ha disegnato sul suo canvas
const puntiColore = (page, rgb) => page.evaluate(([r, g, b]) => {
  let n = 0;
  for (const c of document.querySelectorAll('body > div canvas')) {
    if (c.width < 300 || c.height < 300) continue;
    const p = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
    for (let i = 0; i < p.length; i += 4) if (p[i + 3] > 250 && Math.abs(p[i] - r) < 4 && Math.abs(p[i + 1] - g) < 4 && Math.abs(p[i + 2] - b) < 4) n++;
  }
  return n;
}, rgb);
const usa = (page, name, input) => page.evaluate(async ([name, input]) => { const { esegui } = await import('/assistente/pagina/strumenti.mjs'); const r = await esegui(motore, { id: 'x', name, input }); return { testo: r.risultato.content[0].text, errore: !!r.risultato.is_error, immagine: r.risultato.content[1]?.source.data }; }, [name, input]);
const bene = async (page, name, input) => { const r = await usa(page, name, input); expect(r.errore, `${name}: ${r.testo}`).toBe(false); return r.testo; };
const riquadro = (page, id) => page.evaluate((i) => motore.riquadro(i), id);
const elemento = async (page, sel) => page.evaluate(async ([t, s]) => { const e = new DOMParser().parseFromString(t, 'image/svg+xml').querySelector(s); return e && { tag: e.localName, id: e.id, attributi: Object.fromEntries([...e.attributes].map((a) => [a.name, a.value])), testo: e.textContent, figli: e.children.length, padre: e.parentElement.id, precedente: e.previousElementSibling?.id ?? null }; }, [await salvato(page), sel]);

// ---------------------------------------------------------------- misura indipendente
async function apriVerifica(context) { const v = await context.newPage(); await v.goto(`${srv.url}/assistente/prova/`); await expect(v.locator('body[data-pronta]')).toBeAttached(); return v; }
async function foto(page, verifica, { qr, confronta } = {}) {
  const svg = await salvato(page), riquadri = await page.evaluate(async () => { await motore.stato(); return Object.fromEntries([...motore.radice.querySelectorAll('[id]')].map((e) => [e.id, motore.riquadro(e.id)]).filter(([, b]) => b)); });
  const r = await verifica.evaluate(async ([svg, riquadri, qr, confronta]) => {
    motore.apri(svg); motore.riquadro = (id) => riquadri[id] ?? null;
    const f = await fotografa({ qr, pixelPrima: confronta ? window.pixelIniziali : undefined }); if (!confronta) window.pixelIniziali = window.pixelUltimi; return f;
  }, [svg, riquadri, qr, confronta]);
  return { ...r, svg, oggetti: new Map(r.oggetti.map((o) => [o.id, o])) };
}
async function eseguiCompito(page, c, { livello, cartella }) {
  await apri(page, { documento: c.documento, lingua: c.lingua, livello });
  const verifica = await apriVerifica(page.context()); await page.bringToFront();
  if (c.selezione) await page.evaluate((s) => motore.seleziona(s), c.selezione);
  const prima = await foto(page, verifica);
  if (cartella) await page.screenshot({ path: join(cartella, `${c.id}-prima.png`) });
  const zh = c.lingua === 'zh', campo = page.locator('#assistente textarea');
  await campo.click(); await campo.fill(c.testo);
  await page.getByRole('button', { name: zh ? '发送' : 'Send', exact: true }).click();
  await page.waitForFunction(() => assistente.turni.length && !assistente.occupato, null, { timeout: 280_000 });
  const turno = await page.evaluate(() => { const { testo, passi, uso, errore, dettaglio, ms, cambiato } = assistente.turni.at(-1); return { testo, passi, uso, errore, dettaglio, ms, cambiato }; });
  const dopo = await foto(page, verifica, { confronta: true, qr: c.id.startsWith('qr') });
  await page.locator('details.passi').last().evaluate((d) => { d.open = true; }).catch(() => {});
  await page.locator('.dialogo').evaluate((d) => { d.scrollTop = d.scrollHeight; }); await page.waitForTimeout(600);
  if (cartella) await page.screenshot({ path: join(cartella, `${c.id}-dopo.png`) });
  const difetti = [...(turno.errore ? [`errore: ${turno.errore} ${turno.dettaglio}`] : []), ...c.verifica(prima, dopo, turno), ...(turno.errore ? [] : lingua(c, turno))];
  const a = await canonico(page, prima.svg);
  if (turno.cambiato) {
    await page.getByRole('button', { name: zh ? '撤销这些修改' : 'Undo these changes' }).click();
    await page.waitForFunction(() => assistente.turni.at(-1).annullato || assistente.turni.at(-1).nonAnnullato, null, { timeout: 15_000 });
    if ((await canonico(page, await salvato(page))) !== a) difetti.push('annulla non ripristina il documento');
  } else if ((await canonico(page, dopo.svg)) !== a) difetti.push('documento cambiato senza possibilita\' di annullare');
  await verifica.close();
  return { difetti, turno, estensioneUsata: turno.passi.some((p) => p.strumento === 'run_extension' && p.ok), azioniUsate: turno.passi.filter((p) => p.strumento === 'run_action' && p.ok).map((p) => p.argomenti.name) };
}

if (!VERO) {
  test('ponte: lettura, selezione, elenco delle azioni', async ({ page }) => {
    test.setTimeout(150_000); await apri(page);
    await page.screenshot({ path: join(prove, 'pagina-en.png') });
    const s = await page.evaluate(() => motore.stato());
    expect(s.pagina).toMatchObject({ x: 0, y: 0 }); expect(s.tipi.circle).toBeGreaterThan(0);
    const originale = readFileSync(qui('./assistente/documenti/forme.svg'), 'utf8'), svg = await salvato(page);
    for (const [, id] of originale.matchAll(/ id="([^"]+)"/g)) expect(svg).toContain(`id="${id}"`);
    expect(await page.evaluate(() => motore.seleziona('#sun, #ball'))).toEqual(['sun', 'ball']);
    expect(await page.evaluate(() => motore.stato().then((x) => x.selezione))).toEqual(['sun', 'ball']);
    await expect(page.getByText('2 objects selected')).toBeVisible();
    await page.waitForTimeout(400); await page.screenshot({ path: join(prove, 'selezione.png') });
    expect((await page.locator('#assistente textarea').boundingBox()).width).toBeGreaterThan(180);
    // riquadri: quelli di Inkscape contro quelli che misura il browser sullo stesso file (niente testi qui)
    const v = await apriVerifica(page.context()); await v.evaluate((t) => motore.apri(t), svg);
    for (const id of ['sun', 'ball', 'crown', 'house', 'roof', 'tree']) { const a = await riquadro(page, id), b = await v.evaluate((i) => motore.riquadro(i), id); for (const k of ['x', 'y', 'larghezza', 'altezza']) expect(a[k], `${id}.${k}`).toBeCloseTo(b[k], 0); }
    await v.close(); await page.bringToFront();
    // elenco vero delle azioni, dal programma in esecuzione
    const azioni = await page.evaluate(() => motore.azioni()), permesse = await page.evaluate(() => motore.azioniPermesse());
    const semplici = azioni.filter((a) => !a.nome.includes('('));
    writeFileSync(qui('../assistente/strumenti/azioni-inkscape.json'), `${JSON.stringify({ generato: 'npx playwright test inkscape-assistente.spec.mjs', versione: 'Inkscape 1.5 alpha', azioni }, null, 1)}\n`);
    writeFileSync(join(prove, 'azioni.txt'), `${semplici.length} azioni: ${['app', 'win', 'doc'].map((g) => `${semplici.filter((a) => a.gruppo === g).length} ${g}`).join(', ')}; ${permesse.filter((a) => !a.nome.includes('(')).length} permesse al modello\n${permesse.map((a) => `${a.nome} : ${a.etichetta}`).join('\n')}\n`);
    for (const n of ['path-union', 'path-difference', 'object-to-path', 'object-align', 'object-distribute', 'selection-group', 'selection-ungroup', 'delete-selection', 'duplicate', 'selection-stack-up']) expect(semplici.some((a) => a.nome === n), n).toBe(true);
    // la descrizione di run_action non deve nominare azioni che non ci sono
    const d = strumentiPer(protocollo, 'inkscape').find((x) => x.name === 'run_action').description;
    for (const [n] of d.matchAll(/\b(object|path|selection)(-[a-z]+)+\b/g)) expect(permesse.some((a) => a.nome === n), n).toBe(true);
  });

  test('ponte: modifiche XML, canvas aggiornato, un solo passo di annullamento per turno', async ({ page }) => {
    test.setTimeout(150_000); await apri(page);
    const iniziale = await canonico(page, await salvato(page)), MAGENTA = [255, 0, 255];
    expect(await puntiColore(page, MAGENTA)).toBe(0);
    await page.evaluate(() => motore.inizioTurno());
    await bene(page, 'set_attributes', { target: '#sun', set: [{ name: 'fill', value: '#ff00ff' }] });
    await expect.poll(() => puntiColore(page, MAGENTA)).toBeGreaterThan(300);
    const uno = await puntiColore(page, MAGENTA);
    await bene(page, 'insert_svg', { svg: '<defs><linearGradient id="gr"><stop offset="0" stop-color="#ff00ff"/><stop offset="1" stop-color="#ff00ff"/></linearGradient></defs><g id="nuovo"><rect id="r1" x="330" y="60" width="60" height="40" fill="url(#gr)"/><text id="t1" x="330" y="130" font-size="20">Ciao 你好</text></g>' });
    await expect.poll(() => puntiColore(page, MAGENTA)).toBeGreaterThan(uno + 300);
    await bene(page, 'set_text', { target: '#t1', text: 'Prima riga\nSeconda' });
    expect((await elemento(page, '#t1')).testo.replace(/\s+/g, '')).toBe('PrimarigaSeconda');
    await bene(page, 'transform_objects', { target: '#nuovo', move_x: 30, move_y: 5 }); const r = await riquadro(page, 'r1');
    expect(r.x).toBeCloseTo(360, 1); expect(r.y).toBeCloseTo(65, 1);
    await bene(page, 'delete_objects', { target: '#ball' }); expect(await elemento(page, '#ball')).toBeNull();
    await page.waitForTimeout(500); await page.screenshot({ path: join(prove, 'modifiche.png') });
    expect(await page.evaluate(() => motore.fineTurno())).toBe(true);
    // un solo Ctrl+Z dell'utente, dentro Inkscape, annulla tutto il turno
    await page.mouse.move(400, 500); await page.keyboard.press('Control+z');
    await expect.poll(async () => canonico(page, await salvato(page))).toBe(iniziale);
    await expect.poll(() => puntiColore(page, MAGENTA)).toBe(0);
    await page.keyboard.press('Control+Shift+z'); await expect.poll(() => puntiColore(page, MAGENTA)).toBeGreaterThan(300);
    // dopo il ripristino il passo e' di nuovo l'ultimo: lo annulla anche il pannello
    expect(await page.evaluate(() => motore.annullaTurno())).toBe(true);
    expect(await canonico(page, await salvato(page))).toBe(iniziale);
    expect(await page.evaluate(() => motore.annullaTurno())).toBe(false);
    // un turno senza modifiche non lascia passi
    await page.evaluate(async () => { motore.inizioTurno(); await motore.stato(); }); expect(await page.evaluate(() => motore.fineTurno())).toBe(false);
  });

  test('annullamento a mano: Inkscape perde inkscape:version anche senza l\'assistente', async ({ page }) => {
    // lo scrive caricando il file e lo registra nel primo passo di chiunque: non dipende dal ponte, quindi canonico() lo ignora
    test.setTimeout(150_000); await apri(page); expect(await salvato(page)).toContain('inkscape:version=');
    await page.evaluate(() => motore.seleziona('#ball')); await page.mouse.move(400, 500); await page.keyboard.press('Delete');
    await expect.poll(() => elemento(page, '#ball')).toBeNull(); await page.keyboard.press('Control+z');
    await expect.poll(async () => !!(await elemento(page, '#ball'))).toBe(true); expect(await salvato(page)).not.toContain('inkscape:version=');
  });

  test('ponte: il lavoro dell\'utente non finisce nel passo dell\'assistente', async ({ page }) => {
    test.setTimeout(150_000); await apri(page);
    await page.evaluate(() => motore.inizioTurno()); await bene(page, 'set_attributes', { target: '#sun', set: [{ name: 'fill', value: '#ff00ff' }] });
    await page.evaluate(() => motore.fineTurno());
    // l'utente cancella un oggetto dopo il turno
    await page.evaluate(() => motore.seleziona('#ball')); await page.mouse.move(400, 500); await page.keyboard.press('Delete');
    await expect.poll(() => elemento(page, '#ball')).toBeNull();
    expect(await page.evaluate(() => motore.annullaTurno()), 'non e\' piu\' l\'ultima modifica').toBe(false);
    expect((await elemento(page, '#sun')).attributi.style ?? '').toContain('#ff00ff');
    await page.keyboard.press('Control+z'); await expect.poll(async () => !!(await elemento(page, '#ball'))).toBe(true);
    expect(await page.evaluate(() => motore.annullaTurno())).toBe(true);
    // un errore a meta' di una serie di modifiche non lascia nulla
    const prima = await salvato(page);
    const e = await page.evaluate(() => inkscapeAssistant.request('edit', '', '', '', 'set\x1esun\x1efill\x1e#123456', 'delete\x1enon-esiste').catch((x) => x.message));
    expect(e).toContain('non-esiste'); expect(await canonico(page, await salvato(page))).toBe(await canonico(page, prima));
  });

  test('motore: operazioni native', async ({ page }) => {
    test.setTimeout(180_000); await apri(page, { documento: 'poster' });
    const r = (id) => riquadro(page, id), iniziale = await canonico(page, await salvato(page)); await page.evaluate(() => motore.inizioTurno());
    await bene(page, 'align_distribute', { target: '#orange, #leaf, #berry', horizontal: 'none', vertical: 'top', distribute: 'horizontal_gaps', relative_to: 'bounds' });
    let b = (await Promise.all(['orange', 'leaf', 'berry'].map(r))).sort((p, q) => p.x - q.x);
    expect(b[1].y).toBeCloseTo(b[0].y, 2); expect(b[2].y).toBeCloseTo(b[0].y, 2); expect(b[1].x - b[0].x - b[0].larghezza).toBeCloseTo(b[2].x - b[1].x - b[1].larghezza, 2);
    await bene(page, 'align_distribute', { target: '#orange, #leaf, #berry', horizontal: 'none', vertical: 'none', distribute: 'horizontal_gaps', relative_to: 'bounds', gap: 25 });
    b = (await Promise.all(['orange', 'leaf', 'berry'].map(r))).sort((p, q) => p.x - q.x); expect(b[1].x - b[0].x - b[0].larghezza).toBeCloseTo(25, 2);
    await bene(page, 'align_distribute', { target: '#headline', horizontal: 'center', vertical: 'none', distribute: 'none', relative_to: 'page' });
    const h = await r('headline'), P = await page.evaluate(() => motore.stato().then((s) => s.pagina)); expect(h.x + h.larghezza / 2).toBeCloseTo(P.x + P.larghezza / 2, 1);
    await bene(page, 'transform_objects', { target: '#leaf', scale_x: 0.5, scale_y: 0.5, rotate: 30 });
    await bene(page, 'group_objects', { target: '#orange, #leaf', id: 'coppia' }); expect((await elemento(page, '#leaf')).padre).toBe('coppia');
    await bene(page, 'reorder_objects', { target: '#coppia', position: 'back' }); expect(await page.evaluate(() => [...motore.radice.querySelector('#coppia').parentElement.children].find((e) => !['defs', 'namedview', 'metadata', 'title'].includes(e.localName)).id)).toBe('coppia');
    await bene(page, 'run_action', { name: 'selection-ungroup', target: '#coppia' }); expect(await elemento(page, '#coppia')).toBeNull(); expect(await elemento(page, '#leaf')).not.toBeNull();
    const d = await bene(page, 'duplicate_objects', { target: '#berry', columns: 3, rows: 2, step_x: 70, step_y: 60 }); expect(d).toMatch(/5 copies/); expect(d).toMatch(/added 5/);
    await bene(page, 'delete_objects', { target: '#where' }); expect(await elemento(page, '#where')).toBeNull();
    await bene(page, 'set_page', { fit_drawing: true, margin: 10, x: 0, y: 0, width: 0, height: 0 });
    // testo in tracciato: contorni veri, nessun <text> rimasto
    const o = await bene(page, 'run_action', { name: 'object-to-path', target: '#headline' }); expect(o).toContain('#headline');
    const t = await elemento(page, '#headline'); expect(t.tag).not.toBe('text'); expect(await elemento(page, '#headline path, path#headline')).not.toBeNull();
    // unione e differenza esatte
    await bene(page, 'insert_svg', { svg: '<rect id="a" x="0" y="0" width="100" height="100" fill="#ff00ff"/><rect id="b" x="50" y="50" width="100" height="100" fill="#00ffff"/><rect id="c" x="300" y="0" width="100" height="100" fill="#ff00ff"/><circle id="e" cx="350" cy="50" r="20"/>' });
    const u = await bene(page, 'run_action', { name: 'path-union', target: '#a, #b' }); expect(u).toMatch(/removed 1/);
    await bene(page, 'run_action', { name: 'path-difference', target: '#c, #e' });
    const area = async (sel) => { const e = await elemento(page, sel); return page.evaluate((k) => { const v = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), s = document.createElementNS('http://www.w3.org/2000/svg', 'path'); s.setAttribute('d', k); v.append(s); document.body.append(v); let n = 0; for (let x = 0.5; x < 420; x += 2) for (let y = 0.5; y < 160; y += 2) if (s.isPointInFill(new DOMPoint(x, y))) n += 4; v.remove(); return n; }, e.attributi.d); };
    const uniti = (await elemento(page, 'path#a')) ? '#a' : '#b'; expect(Math.abs((await area(uniti)) - 17500)).toBeLessThan(500);
    await expect.poll(async () => (await elemento(page, '#c, #e'))?.tag).toBe('path');
    const bucato = (await elemento(page, 'path#c')) ? 'path#c' : 'path#e'; expect(await area(bucato)).toBeGreaterThan(8300); expect(await area(bucato)).toBeLessThan(9200);
    for (const e of [await elemento(page, uniti), await elemento(page, bucato)]) expect(e.attributi.style, 'il colore resta').toContain('fill:#ff00ff');
    await expect.poll(() => puntiColore(page, [255, 0, 255])).toBeGreaterThan(5000);
    await page.waitForTimeout(500); await page.screenshot({ path: join(prove, 'native.png') });
    // errori leggibili
    expect((await usa(page, 'run_action', { name: 'file-save', target: '#a' })).testo).toContain('unknown action'); expect((await usa(page, 'run_action', { name: 'path-difference', target: '#berry' })).errore).toBe(true);
    // un filtro interno, senza la finestra dei parametri
    await bene(page, 'run_action', { name: 'org.inkscape.effect.filter.f035.noprefs', target: '#berry' }); expect((await elemento(page, '#berry')).attributi.style).toContain('filter:url(');
    expect((await usa(page, 'run_action', { name: 'org.inkscape.effect.filter.Blur.noprefs', target: '#berry' })).testo, 'aprirebbe una finestra').toContain('unknown action');
    expect((await usa(page, 'ungroup', { target: '#layer1' })).testo).toContain('unknown tool');
    console.log((await bene(page, 'search_actions', { query: 'convert text to outlines' })).slice(0, 700)); expect(await bene(page, 'search_actions', { query: 'subtract one shape from another' })).toContain('path-difference');
    expect(await page.evaluate(() => motore.fineTurno())).toBe(true); expect(await page.evaluate(() => motore.annullaTurno())).toBe(true);
    expect(await canonico(page, await salvato(page)), 'un solo annullamento per tutto il turno').toBe(iniziale);
  });

  test('immagine, estensione, script, tasti separati fra pannello e Inkscape, cinese', async ({ page }) => {
    test.setTimeout(240_000); await apri(page, { lingua: 'zh' });
    const i = await usa(page, 'view_canvas', {}); writeFileSync(join(prove, 'view-canvas.png'), Buffer.from(i.immagine, 'base64')); expect(i.testo).toMatch(/768/);
    const sole = await page.evaluate(async (b64) => { const m = await createImageBitmap(await (await fetch(`data:image/png;base64,${b64}`)).blob()).catch(() => null); if (!m) return null; const c = new OffscreenCanvas(m.width, m.height).getContext('2d'); c.drawImage(m, 0, 0); return [...c.getImageData(m.width >> 1, m.height >> 1, 1, 1).data]; }, (await usa(page, 'view_canvas', { target: '#sun' })).immagine).catch(() => null);
    if (sole) expect(sole[3]).toBe(255);
    const iniziale = await canonico(page, await salvato(page)); await page.evaluate(() => motore.inizioTurno());
    await bene(page, 'run_extension', { id: 'render_gears', parameters: [{ name: 'teeth', value: '12' }] });
    await bene(page, 'run_python', { target: '#sun', code: "for el in selection:\n    el.style['fill'] = '#ff00ff'" });
    await expect.poll(() => puntiColore(page, [255, 0, 255])).toBeGreaterThan(300);
    await bene(page, 'insert_svg', { svg: '<text id="zh" x="60" y="60" font-size="40" font-family="sans-serif" fill="#0000f0">我的家</text>' });
    await expect.poll(() => puntiColore(page, [0, 0, 240]), 'testo cinese sulla tela').toBeGreaterThan(100);
    expect((await riquadro(page, 'zh')).larghezza).toBeGreaterThan(80);
    await page.waitForTimeout(500); await page.screenshot({ path: join(prove, 'pagina-zh.png') });
    await page.evaluate(() => motore.fineTurno()); expect(await page.evaluate(() => motore.annullaTurno())).toBe(true); expect(await canonico(page, await salvato(page))).toBe(iniziale);
    // i tasti del pannello non arrivano a GTK, quelli di Inkscape non arrivano al pannello
    await page.evaluate(() => motore.seleziona('#sun')); const campo = page.locator('#assistente textarea'); await campo.click();
    await page.keyboard.type('a b c 1 2'); await page.keyboard.press('Control+a'); await page.keyboard.press('Delete'); await page.waitForTimeout(400);
    expect(await campo.inputValue()).toBe(''); expect(await elemento(page, '#sun')).not.toBeNull(); expect(await canonico(page, await salvato(page))).toBe(iniziale);
    await page.evaluate(() => navigator.clipboard?.writeText).catch(() => {}); await campo.evaluate((c) => { const d = new DataTransfer(); d.setData('text/plain', 'incollato'); c.dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true })); }); expect(await elemento(page, '#sun')).not.toBeNull();
    await page.mouse.click(700, 760); await page.evaluate(() => motore.seleziona('#sun')); await page.keyboard.press('Delete'); await expect.poll(() => elemento(page, '#sun')).toBeNull(); expect(await campo.inputValue()).toBe('');
    // larghezza e chiusura: Inkscape riprende lo spazio
    const larga = () => page.evaluate(() => Math.max(...[...document.querySelectorAll('body > div')].filter((d) => d.surface).map((d) => d.getBoundingClientRect().width)));
    const prima = await larga(); await page.locator('#chiudi-assistente').click(); await expect.poll(larga).toBeGreaterThan(prima + 200);
    await page.locator('#apri-assistente').click(); await expect.poll(larga).toBe(prima);
  });

  test.describe('risposte registrate per il motore SVG, ora su Inkscape', () => {
    for (const f of readdirSync(registrazioni).filter((x) => x.endsWith('.json') && !x.startsWith('tracciato'))) {
      const reg = JSON.parse(readFileSync(join(registrazioni, f), 'utf8')), c = COMPITI.find((x) => x.id === reg.compito);
      test(reg.compito, async ({ page }) => { test.setTimeout(180_000); attuale = fornitoreRegistrato(reg); const { difetti } = await eseguiCompito(page, c, { livello: 'equilibrato' }); expect(difetti).toEqual([]); });
    }
  });
}

if (VERO) {
  test.describe('modello vero su Inkscape', () => {
    let fornitore; const righe = [], tutti = [...COMPITI.filter((c) => c.id !== 'tracciato-en'), ...COMPITI_INKSCAPE], soli = process.env.ASSISTENTE_COMPITI?.split(',');
    test.beforeAll(async () => { fornitore = await creaFornitore(nomeFornitore([]), { protocollo }); });
    test.afterAll(() => {
      fornitore?.chiudi?.();
      const file = join(prove, 'esiti.json'), vecchi = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : [];
      if (righe.length) writeFileSync(file, `${JSON.stringify([...vecchi, ...righe], null, 1)}\n`);
    });
    for (const livello of (process.env.ASSISTENTE_LIVELLI ?? 'equilibrato').split(',')) for (const c of tutti.filter((x) => !soli || soli.includes(x.id))) {
      test(`${livello}: ${c.id}`, async ({ page }) => {
        test.setTimeout(400_000);
        const risposte = []; let settimana;
        attuale = async function* (r) { for await (const e of fornitore(r)) { if (e.tipo === 'fine') { settimana = e.abbonamento?.settimana; risposte.push({ uso: e.uso, modello: e.modello }); } yield e; } };
        const cartella = join(prove, livello); mkdirSync(cartella, { recursive: true });
        const { difetti, turno, estensioneUsata, azioniUsate } = await eseguiCompito(page, c, { livello, cartella });
        righe.push({ compito: c.id, lingua: c.lingua, tipo: c.tipo, livello, modello: risposte[0]?.modello, quando: new Date().toISOString(), riuscito: !difetti.length, difetti, estensioneUsata, azioniUsate, passi: turno.passi.map((p) => ({ strumento: p.strumento, ok: p.ok, ms: p.ms, ...(p.ok ? {} : { argomenti: JSON.stringify(p.argomenti).slice(0, 300), messaggio: p.messaggio.slice(0, 300) }) })), ms: turno.ms, uso: risposte.map((r) => r.uso), risposta: turno.testo, errore: turno.errore, settimana });
        console.log(`${difetti.length ? 'KO' : 'ok'} ${livello} ${c.id}: ${turno.passi.map((p) => p.strumento + (p.argomenti.name ? `(${p.argomenti.name})` : '') + (p.ok ? '' : '!')).join(' ')}, ${(turno.ms / 1000).toFixed(1)} s${difetti.length ? `\n   ${difetti.join('\n   ')}` : ''}`);
        expect.soft(difetti).toEqual([]);
      });
    }
  });
}
