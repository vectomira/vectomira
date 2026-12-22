// Inkscape usato da una persona: file del dispositivo, conservazione nel browser, appunti, finestre, nome.
// Richiede demo/inkscape/dist/ (bash build/libs/inkscape.sh && bash demo/inkscape/build.sh). Immagini: prove/inkscape-uso/.
//
// I selettori di file del sistema non si possono comandare da un test. showOpenFilePicker e showSaveFilePicker sono
// quindi sostituiti con funzioni che restituiscono handle veri del filesystem privato dell'origine (OPFS): scrittura,
// permessi e conservazione in IndexedDB sono quelli del browser. Scaricamenti e <input type=file> sono veri.
import { test, expect } from '@playwright/test';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { startServer } from '../demo/serve.mjs';

const proofs = fileURLToPath(new URL('../prove/inkscape-uso/', import.meta.url));
const sample = readFileSync(new URL('../demo/inkscape/dati/prova.svg', import.meta.url));
let srv;

test.use({ viewport: { width: 1280, height: 800 } });
test.setTimeout(90_000);
test.beforeAll(async () => { mkdirSync(proofs, { recursive: true }); srv = await startServer({ port: 0 }); });
test.afterAll(() => srv?.server.close());

const TOOL = { select: [18, 164], rect: [18, 263], ellipse: [18, 295], text: [18, 522] };
const EXPORT_CHOOSE = [1220, 661]; // pannello di esportazione, Choose...
const WHITE = [255, 255, 255], BLUE = [0, 0, 255], GREEN = [0, 170, 68];

/** Selettori finti con file veri. pickers.save e pickers.open: chiamate ricevute. */
const withPickers = (page) => page.addInitScript(() => {
  globalThis.pickers = { save: [], open: [] };
  const root = () => navigator.storage.getDirectory();
  globalThis.showSaveFilePicker = async (options) => {
    if (!navigator.userActivation.isActive) throw new DOMException('no user activation', 'SecurityError');
    pickers.save.push(JSON.parse(JSON.stringify(options)));
    return (await root()).getFileHandle(options.suggestedName, { create: true });
  };
  globalThis.showOpenFilePicker = async (options) => {
    pickers.open.push(JSON.parse(JSON.stringify(options)));
    return [await (await root()).getFileHandle(pickers.next)];
  };
});
/** Firefox e Safari: niente File System Access API. */
const withoutPickers = (page) => page.addInitScript(() => { delete globalThis.showSaveFilePicker; delete globalThis.showOpenFilePicker; });
const deviceFile = (page, name) => page.evaluate(async (n) => {
  try { return await (await (await (await navigator.storage.getDirectory()).getFileHandle(n)).getFile()).text(); } catch { return null; }
}, name);

async function open(page, name, query = '') {
  const log = [], bad = [];
  page.on('console', (m) => log.push(`${m.type() === 'error' ? '[err] ' : ''}${m.text().replace(/\x1b\[[\d;]*m/g, '')}`));
  page.on('pageerror', (e) => { bad.push(String(e)); log.push(`[eccezione] ${e.stack ?? e}`); });
  const app = {
    log, bad, page,
    shot: async (what) => { await page.waitForTimeout(500); await page.screenshot({ path: join(proofs, `${what}.png`) }); },
    until: (what, ok, timeout = 15_000) => expect.poll(async () => {
      if (bad.length || log.some((l) => /Aborted\(|unreachable/.test(l))) throw new Error(`programma caduto: ${bad[0] ?? 'abort'}`);
      return ok();
    }, { message: what, timeout }).toBeTruthy(),
    pixel: (x, y) => page.evaluate(([x, y]) => {
      for (const c of document.elementsFromPoint(x, y)) {
        if (c.tagName !== 'CANVAS') continue;
        const r = c.getBoundingClientRect();
        const p = c.getContext('2d').getImageData((x - r.x) * c.width / r.width, (y - r.y) * c.height / r.height, 1, 1).data;
        if (p[3] > 250) return [...p].slice(0, 3);
      }
      return null;
    }, [x, y]),
    color: (what, x, y, rgb, tolerance = 3) => app.until(`${what}: colore ${rgb} in ${x},${y}`, async () => {
      const p = await app.pixel(x, y);
      return p && p.every((v, i) => Math.abs(v - rgb[i]) <= tolerance);
    }),
    /** Finestre visibili, dalla piu' bassa alla piu' alta. */
    surfaces: () => page.evaluate(() => [...document.querySelectorAll('body > div')]
      .filter((d) => d.surface && d.style.visibility !== 'hidden')
      .sort((a, b) => a.style.zIndex - b.style.zIndex)
      .map((d) => { const r = d.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height, title: gtkBroadwayPage.titles.get(d.surface.id) ?? null }; })),
    click: async (point) => { await page.mouse.click(...point); await page.waitForTimeout(400); },
    drag: async (x0, y0, x1, y1, steps = 12) => {
      await page.mouse.move(x0, y0);
      await page.mouse.down();
      for (let i = 1; i <= steps; i++) await page.mouse.move(x0 + (x1 - x0) * i / steps, y0 + (y1 - y0) * i / steps);
      await page.mouse.up();
      await page.waitForTimeout(400);
    },
    async rectangle(x0 = 300, y0 = 220, x1 = 430, y1 = 320) {
      await app.click(TOOL.rect);
      await app.drag(x0, y0, x1, y1);
      await app.color('rettangolo', x0 + 20, y0 + 20, BLUE);
    },
    ready: () => app.until('prima finestra', () => log.some((l) => l.startsWith('STATO prima-finestra-ms=')), 60_000),
    async reload() { log.length = 0; await page.reload(); await app.ready(); },
    readFile: (path) => page.evaluate((p) => { try { return FS.readFile(p, { encoding: 'utf8' }); } catch { return null; } }, path),
    /** Percorsi nell'archivio del browser. */
    stored: () => page.evaluate(() => new Promise((ok) => {
      const r = indexedDB.open('editor-files');
      r.onsuccess = () => { const k = r.result.transaction('files').objectStore('files').getAllKeys(); k.onsuccess = () => { r.result.close(); ok(k.result); }; };
    })),
    toast: (text) => expect(page.locator('.toast')).toContainText(text),
    end() {
      writeFileSync(join(proofs, `${name}.log`), `${log.join('\n')}\n`);
      expect(bad).toEqual([]);
      expect(log.filter((l) => /CRITICAL|Aborted\(/.test(l) && !harmless.test(l))).toEqual([]);
    },
  };
  await page.goto(`${srv.url}/demo/inkscape/${query}`);
  await app.ready();
  return app;
}
/** Inkscape stesso, ObjectsPanel: chiama set_drag_dest_row con un percorso vuoto trascinando un livello. */
const harmless = /gtk_tree_row_reference_new_proxy: assertion 'path->depth > 0'/;
const rects = (svg) => svg?.match(/<rect/g)?.length ?? 0;

test('salva nel file scelto, Ctrl+S lo aggiorna, dopo la ricarica si riapre e si aggiorna ancora', async ({ page }) => {
  await withPickers(page);
  const app = await open(page, 'salva-fsa');
  await app.rectangle();
  await page.keyboard.press('Control+s');
  await app.until('file scritto sul dispositivo', async () => rects(await deviceFile(page, 'drawing.svg')) === 1);
  const [call] = await page.evaluate(() => pickers.save);
  expect(call.suggestedName).toBe('drawing.svg');
  expect(call.types[0].accept).toEqual({ 'image/svg+xml': ['.svg'] });
  await app.toast('drawing.svg saved on this device');
  await expect.poll(() => page.title()).toBe('drawing.svg - Vectomira');
  await app.shot('salvato');

  // Secondo salvataggio: nessuna domanda
  await app.rectangle(300, 400, 430, 500);
  await expect.poll(() => page.title()).toBe('*drawing.svg - Vectomira');
  await page.keyboard.press('Control+s');
  await app.until('file aggiornato', async () => rects(await deviceFile(page, 'drawing.svg')) === 2);
  expect(await page.evaluate(() => pickers.save.length)).toBe(1);

  await app.reload();
  expect(rects(await app.readFile('/home/web_user/drawing.svg')), 'il file e\' ancora nella cartella').toBe(2);
  await page.keyboard.press('Control+o');
  const file = page.getByRole('dialog').getByRole('button', { name: /^drawing\.svg/ });
  await expect(file).toBeVisible();
  await app.shot('apri');
  await file.click();
  await expect.poll(() => page.title()).toBe('drawing.svg - Vectomira');
  await app.rectangle(500, 220, 600, 320);
  await page.keyboard.press('Control+s');
  await app.until('stesso file, dopo la ricarica', async () => rects(await deviceFile(page, 'drawing.svg')) === 3);
  expect(await page.evaluate(() => pickers.save.length)).toBe(0);
  app.end();
});

test('senza selettore di salvataggio: nome e formato, poi si scarica; esportazione PNG', async ({ page }) => {
  await withoutPickers(page);
  const app = await open(page, 'scarica');
  await app.rectangle();
  await page.keyboard.press('Control+s');
  const panel = page.getByRole('dialog');
  await expect(panel.getByLabel('File name')).toBeFocused();
  await expect(panel.getByLabel('File name')).toHaveValue('drawing.svg');
  await panel.getByLabel('File name').fill('house plan');
  await app.shot('salva-con-nome');
  let wait = page.waitForEvent('download');
  await page.keyboard.press('Enter');
  let file = await wait;
  expect(file.suggestedFilename()).toBe('house plan.svg');
  expect(rects(readFileSync(await file.path(), 'utf8'))).toBe(1);
  await app.toast('house plan.svg downloaded');
  await app.until('conservato', async () => (await app.stored()).includes('/home/web_user/house plan.svg'));

  // Salva una copia in un altro formato: il formato segue la scelta
  await page.keyboard.press('Control+Shift+Alt+s');
  await expect(panel).toBeVisible();
  await panel.getByLabel('Format').selectOption('.pdf');
  await expect(panel.getByLabel('File name')).toHaveValue(/\.pdf$/);
  await page.keyboard.press('Escape');
  await expect(panel).toBeHidden();

  // Pannello di esportazione, pulsante Export
  await page.keyboard.press('Control+Shift+e');
  await page.waitForTimeout(2000);
  await app.shot('esporta');
  await app.click(EXPORT_CHOOSE);
  await expect(panel.getByLabel('File name')).toHaveValue(/\.png$/);
  await panel.getByLabel('File name').fill('house.png');
  // Inkscape esporta appena il file e' scelto
  wait = page.waitForEvent('download');
  await page.keyboard.press('Enter');
  file = await wait;
  expect(file.suggestedFilename()).toBe('house.png');
  const png = readFileSync(await file.path());
  expect(png.subarray(1, 4).toString()).toBe('PNG');
  expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([794, 1123]); // la pagina A4 a 96 DPI
  app.end();
});

test('apre un file del dispositivo e ne importa un altro, con il selettore e trascinandolo', async ({ page }) => {
  await withoutPickers(page);
  const app = await open(page, 'apri');
  await page.keyboard.press('Control+o');
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Choose from this device' }).click();
  await (await chooser).setFiles({ name: 'picture.svg', mimeType: 'image/svg+xml', buffer: sample });
  await expect.poll(() => page.title()).toBe('picture.svg - Vectomira');
  await app.color('sfondo del disegno', 120, 200, [232, 240, 255]);
  await app.color('cerchio', 609, 333, GREEN);
  await app.shot('aperto-dal-dispositivo');

  const drop = (name, type, base64) => page.evaluate(([name, type, base64]) => {
    const data = new DataTransfer();
    data.items.add(new File([Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))], name, { type }));
    for (const t of ['dragover', 'drop']) document.body.dispatchEvent(new DragEvent(t, { dataTransfer: data, bubbles: true, cancelable: true }));
  }, [name, type, base64]);
  // Un'immagine entra nel documento aperto. Il dialogo di Inkscape chiede come: vale la risposta predefinita
  const red = await page.evaluate(() => {
    const c = Object.assign(document.createElement('canvas'), { width: 300, height: 300 });
    const x = c.getContext('2d');
    x.fillStyle = '#ff0000';
    x.fillRect(0, 0, 300, 300);
    return c.toDataURL().split(',')[1];
  });
  await drop('red.png', 'image/png', red);
  await app.until('domanda sull\'importazione', async () => (await app.surfaces()).length === 2);
  await app.shot('importa-immagine');
  await page.keyboard.press('Enter');
  await app.until('immagine nel documento', async () => page.title().then((t) => t.startsWith('*')));
  await app.shot('immagine-importata');

  // Un disegno si apre in una finestra sua
  await drop('dropped.svg', 'image/svg+xml', sample.toString('base64'));
  await expect.poll(() => page.title()).toBe('dropped.svg - Vectomira');
  app.end();
});

test('chiudere la scheda con modifiche non salvate chiede conferma; le preferenze restano', async ({ page }) => {
  await withPickers(page);
  const app = await open(page, 'chiusura');
  const dialogs = [];
  page.on('dialog', async (d) => { dialogs.push(d.type()); await d.accept(); });
  // Senza modifiche si ricarica e basta
  await app.click(TOOL.select);
  await app.reload();
  expect(dialogs).toEqual([]);
  await app.rectangle();
  await app.reload();
  expect(dialogs).toEqual(['beforeunload']);
  await app.color('documento nuovo', 320, 240, WHITE);

  // Salvato: niente avviso
  await app.rectangle();
  await page.keyboard.press('Control+s');
  await app.toast('saved on this device');
  await page.waitForTimeout(500);
  await app.reload();
  expect(dialogs).toEqual(['beforeunload']);

  // Una preferenza cambiata (righelli) sopravvive: Inkscape le scrive ogni 10 secondi
  const rulers = async () => (await app.readFile('/home/web_user/inkscape/preferences.xml')).match(/id="rulers"[^>]*state="(\d)"/)?.[1];
  await page.keyboard.press('Control+r');
  await app.until('preferenze scritte', async () => await rulers() === '0', 20_000);
  await app.until('preferenze conservate', async () => (await app.stored()).includes('/home/web_user/inkscape/preferences.xml'));
  await page.waitForTimeout(500);
  await app.reload();
  expect(await rulers()).toBe('0');
  await app.shot('senza-righelli');

  // Il salvataggio automatico (ogni 2 minuti: qui se ne finge uno) si ritrova nel pannello Apri
  await page.evaluate((svg) => {
    FS.mkdirTree('/home/web_user/.cache/inkscape');
    FS.writeFile('/home/web_user/.cache/inkscape/autosave-2026_12_22_04_27_05-my-map-0-42-1.svg', svg);
  }, sample.toString());
  await app.until('conservato', async () => (await app.stored()).some((p) => p.includes('autosave-')));
  await app.reload();
  await page.keyboard.press('Control+o');
  await app.shot('salvataggio-automatico');
  await page.getByRole('button', { name: /^my-map/ }).click();
  await expect.poll(() => page.title()).toBe('my-map (recovered).svg - Vectomira');
  app.end();
});

test('uscire da Inkscape offre di ricominciare', async ({ page }) => {
  const app = await open(page, 'uscita');
  await app.click(TOOL.select);
  await page.keyboard.press('Control+q');
  await expect(page.getByRole('dialog')).toContainText('You have quit Vectomira.');
  await app.shot('uscita');
  await page.getByRole('button', { name: 'Start again' }).click();
  await expect.poll(() => page.title(), { timeout: 30_000 }).toBe('New document 1 - Vectomira');
  app.end();
});

test.describe('appunti', () => {
  test.use({ permissions: ['clipboard-read', 'clipboard-write'] });
  // {} se gli appunti cambiano durante la lettura: si riprova con expect.poll
  const read = (page) => page.evaluate(async () => {
    const out = {};
    try {
      for (const item of await navigator.clipboard.read()) for (const type of item.types) out[type] = await (await item.getType(type)).text();
      return out;
    } catch { return {}; }
  });

  test('testo e SVG da altri programmi, testo verso altri programmi', async ({ page }) => {
    const app = await open(page, 'appunti-esterni');
    // Testo in un oggetto testo
    await page.evaluate(() => navigator.clipboard.writeText('Pasted: città 漢字'));
    await app.click(TOOL.text);
    await app.click([330, 300]);
    await page.keyboard.press('Control+v');
    await page.waitForTimeout(800);
    await app.shot('testo-incollato');
    // Testo in un campo: la larghezza nella barra della selezione
    await app.click(TOOL.select);
    await app.click([330, 295]);
    await page.evaluate(() => navigator.clipboard.writeText('123'));
    await app.click([710, 125]);
    await page.keyboard.press('Control+a');
    await page.keyboard.press('Control+v');
    await page.keyboard.press('Enter');
    await page.waitForTimeout(800);
    await app.shot('numero-incollato');
    await page.keyboard.press('Control+a');
    await page.keyboard.press('Control+c');
    await expect.poll(async () => (await read(page))['text/plain'] ?? '').toMatch(/^123(\.0+)?$/);

    // SVG copiato come testo da un altro programma: diventa un oggetto
    await page.evaluate(() => navigator.clipboard.writeText('<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200"><circle cx="100" cy="100" r="90" fill="#00aa44"/></svg>'));
    await page.mouse.move(450, 550);
    await app.click([450, 550]);
    await page.keyboard.press('Control+v');
    // Un SVG di altri non dice dov'era: Inkscape mette sotto il puntatore il suo angolo, non il centro
    await app.color('cerchio incollato', 490, 590, GREEN);
    await app.shot('svg-incollato');

    // Un'immagine, per esempio una schermata
    await page.evaluate(async () => {
      const c = Object.assign(document.createElement('canvas'), { width: 200, height: 200 });
      const x = c.getContext('2d');
      x.fillStyle = '#ff0000';
      x.fillRect(0, 0, 200, 200);
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': await new Promise((ok) => c.toBlob(ok)) })]);
    });
    await page.keyboard.press('Escape');
    await page.mouse.move(350, 450);
    await page.keyboard.press('Control+v');
    await app.until('immagine nel documento', async () => {
      for (const [x, y] of [[340, 440], [360, 470], [390, 490]]) if (String(await app.pixel(x, y)) === '255,0,0') return true;
      return false;
    });
    await app.shot('immagine-incollata');
    app.end();
  });

  test('copia un oggetto e lo incolla in un\'altra scheda', async ({ page, context }) => {
    const app = await open(page, 'appunti-schede');
    await app.rectangle();
    await page.keyboard.press('Control+c');
    await expect.poll(async () => (await read(page))['text/plain'] ?? '').toContain('<rect');
    const other = await open(await context.newPage(), 'appunti-schede-2');
    await other.page.bringToFront();
    await other.page.mouse.move(450, 450);
    await other.page.keyboard.press('Control+v');
    await other.color('rettangolo incollato', 440, 440, BLUE);
    await other.shot('incollato-in-altra-scheda');
    app.end();
    other.end();
  });
});

test('nome del prodotto, finestra Informazioni, finestre centrate e trascinabili', async ({ page }) => {
  const app = await open(page, 'finestre');
  expect(await page.title()).toBe('New document 1 - Vectomira');
  const centred = async (title) => {
    await app.until(`finestra ${title}`, async () => (await app.surfaces()).at(-1).title?.startsWith(title));
    await page.waitForTimeout(600);
    const w = (await app.surfaces()).at(-1);
    expect(Math.abs(w.x + w.w / 2 - 640), `${title}: centrata`).toBeLessThanOrEqual(1);
    expect(Math.abs(w.y + w.h / 2 - 400), `${title}: centrata`).toBeLessThanOrEqual(1);
    expect(w.x >= 0 && w.y >= 0 && w.x + w.w <= 1280 && w.y + w.h <= 800, `${title}: dentro la pagina`).toBe(true);
    return w;
  };
  await page.keyboard.press('Control+Shift+p');
  const w = await centred('Preferences');
  await app.shot('preferenze');
  // Trascinata per la barra del titolo, e non oltre il bordo
  await app.drag(w.x + 200, w.y + 28, w.x + 80, w.y + 108, 30);
  let moved = (await app.surfaces()).at(-1);
  expect([moved.x - w.x, moved.y - w.y]).toEqual([-120, 80]);
  await app.drag(moved.x + 200, moved.y + 28, 10, 795, 40);
  moved = (await app.surfaces()).at(-1);
  expect(moved.x + moved.w).toBeGreaterThan(80);
  expect(moved.y).toBeLessThan(800 - 32);
  await app.shot('preferenze-trascinate');

  // Aiuto > About: sopra le altre, con l'origine del programma
  await app.click([500, 51]);
  await app.click([560, 248]);
  await centred('About Vectomira');
  await page.waitForTimeout(1500);
  await app.shot('informazioni');
  app.end();
});

test('nome e sorgenti si cambiano dalla pagina', async ({ page }) => {
  const app = await open(page, 'nome', '?env=INKSCAPE_PRODUCT_NAME=Curveworks');
  expect(await page.title()).toBe('New document 1 - Curveworks');
  app.end();
});

test('i dialoghi modali di Inkscape restano sopra e centrati: chiusura con modifiche', async ({ page }) => {
  await withoutPickers(page);
  const app = await open(page, 'modale');
  await app.rectangle();
  await page.keyboard.press('Control+w');
  await app.until('avviso', async () => (await app.surfaces()).length === 2);
  await page.waitForTimeout(500);
  const w = (await app.surfaces()).at(-1);
  expect(Math.abs(w.x + w.w / 2 - 640)).toBeLessThanOrEqual(1);
  await app.shot('avviso-modifiche');
  // Save: passa dal salvataggio della pagina
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog').getByLabel('File name')).toBeVisible();
  await page.keyboard.press('Escape');
  app.end();
});

test('trascinare: colore su un oggetto, livelli, linguette dei pannelli; Esc e il vuoto annullano', async ({ page }) => {
  const app = await open(page, 'trascinare');
  const YELLOW = [255, 255, 0], RED = [255, 0, 0], yellow = [427, 739], red = [387, 739];
  /** GTK fa partire il trascinamento solo 100 ms dopo la pressione. */
  const dnd = async ([x0, y0], [x1, y1], { esc = false, during } = {}) => {
    await page.mouse.move(x0, y0);
    await page.mouse.down();
    await page.waitForTimeout(200);
    await page.mouse.move(x1, y1, { steps: 6 }); // il primo passo esce gia' dal campione
    await page.waitForTimeout(300);
    await during?.();
    if (esc) await page.keyboard.press('Escape');
    await page.mouse.up();
    await page.waitForTimeout(500);
  };
  await app.rectangle(300, 340, 400, 420);
  await app.drag(480, 420, 380, 340); // sopra il primo, fra 380 e 400
  await dnd(yellow, [460, 400], { during: async () => { expect((await app.surfaces()).length, 'icona sotto il puntatore').toBe(2); await app.shot('trascina-colore'); } });
  await app.color('giallo sul destro', 460, 365, YELLOW);
  await app.color('il sinistro non cambia', 320, 400, BLUE);
  await dnd(red, [460, 400], { esc: true });
  await dnd(red, [700, 300]);
  await app.color('annullato', 460, 365, YELLOW);
  expect((await app.surfaces()).length, 'nessuna icona rimasta').toBe(1);

  // Livelli: il rettangolo in cima all'elenco va sotto l'altro
  await app.click([960, 168]);
  await app.color('prima il giallo copre il blu', 392, 400, YELLOW);
  await dnd([1000, 263], [1000, 291]);
  await app.color('poi il blu copre il giallo', 392, 400, BLUE);
  await app.shot('trascina-livelli');

  // Linguette: scambiate, poi una nel vuoto. Contava solo il rilascio: qui il programma cadeva.
  await dnd([960, 168], [1150, 172]);
  await app.shot('trascina-linguette');
  await dnd([960, 168], [400, 600]);
  await app.until('pannello staccato', async () => (await app.surfaces()).at(-1).title?.startsWith('Fill and Stroke'));
  await app.shot('trascina-linguetta-fuori');
  await app.rectangle(290, 200, 370, 280); // il programma risponde ancora
  app.end();
});

test('Document Properties si apre e cambia la pagina', async ({ page }) => {
  const app = await open(page, 'proprieta');
  await page.keyboard.press('Control+Shift+d');
  await app.until('finestra', async () => (await app.surfaces()).at(-1).title?.startsWith('Document Properties'));
  await app.shot('proprieta-documento');
  const DESK = [209, 209, 209];
  await app.color('pagina verticale', 300, 680, WHITE);
  await app.click([527, 396]); // orizzontale
  await app.click([915, 156]); // chiude la finestra
  await app.color('sotto la pagina', 300, 680, DESK, 6);
  await app.color('la pagina e\' piu\' larga', 760, 300, WHITE);
  await app.shot('pagina-orizzontale');
  app.end();
});
