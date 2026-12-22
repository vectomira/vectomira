// Il prodotto intero nel sito assemblato, servito come farebbe Cloudflare (site/server-prova.mjs), in inglese e in cinese.
// Richiede:  RILASCIO=1 bash demo/inkscape/build.sh
//            node site/assembla.mjs --app demo/inkscape/dist                      -> site/dist, quello da pubblicare
//            ASSISTENTE_PROVA=1 node site/assembla.mjs --app demo/inkscape/dist   -> site/dist-prova, con il pannello attivo
// Altre cartelle: SITO_DIST e SITO_DIST_PROVA. Con l'assistente acceso (stato "disponibile") si prova anche la beta, dal sito al Worker in
// workerd con un finto DeepSeek:
//   node site/assembla.mjs --app demo/inkscape/dist --stato tests/sito-beta.json --dist work/sito-beta;  SITO_DIST=work/sito-beta
// ASSISTENTE_VERO=1: solo cinque compiti con il modello vero, tramite la CLI claude (consuma l'abbonamento del proprietario).
// ASSISTENTE_VERO=asciutto: gli stessi compiti con le risposte registrate, per controllare la prova prima di spendere.
// Immagini, log e misure: prove/prodotto/.
import { test, expect } from '@playwright/test';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { avviaServer } from '../site/server-prova.mjs';
import { avvia as avviaVerifica, protocollo } from '../assistente/servizio/avvia-locale.mjs';
import { fornitoreRegistrato } from '../assistente/servizio/registrato.mjs';
import { daRegistrazione, fintoDeepseek } from './assistente/finto-deepseek.mjs';
import { configurazione, wranglerDev } from './assistente/wrangler-dev.mjs';
import { COMPITI, lingua as linguaGiusta } from './assistente/compiti.mjs';
import { COMPITI_INKSCAPE } from './assistente/compiti-inkscape.mjs';

const qui = (f) => fileURLToPath(new URL(f, import.meta.url));
const prove = qui('../prove/prodotto/');
const VERO = !!process.env.ASSISTENTE_VERO;
const DIST = resolve(qui('..'), process.env.SITO_DIST ?? 'site/dist'), DIST_PROVA = resolve(qui('..'), process.env.SITO_DIST_PROVA ?? 'site/dist-prova');
const manifesto = JSON.parse(readFileSync(join(DIST, 'manifest.json'), 'utf8')), BETA = manifesto.stato.assistente === 'disponibile';
const config = JSON.parse(readFileSync(qui('../site/config.json'), 'utf8'));
const BARRA = 40; // barra a destra (site/statici/lato.js): con 1320 punti l'app ne ha 1280, come negli altri test
const LINGUE = {
  en: { percorso: '', html: 'en', file: 'File', estensioniX: 432, estensioni: 'Extensions', render: 'Render', nuovo: 'New document 1', dispositivo: 'Choose from this device…', salvato: 'saved on this device', assistente: 'Send', accetta: 'I agree, turn on the assistant', limite: /Daily free limit reached\. Come back tomorrow/, annulla: 'Undo these changes', compito: 'cerchi-rossi-en', qr: 'Barcode / QR Code' },
  zh: { percorso: '/zh', html: 'zh-Hans', file: '文件', estensioniX: 517, estensioni: '扩展', render: '渲染', nuovo: '新建文档 1', dispositivo: '从此设备选择…', salvato: '已保存到此设备', assistente: '发送', accetta: '我同意，启用助手', limite: /今天的免费次数已用完，请明天再来/, annulla: '撤销这些修改', compito: 'cerchi-rossi-zh' },
};
let srv, srvProva, attuale, ammessa, esterne, richieste, guasti, registro;

test.use({ viewport: { width: 1280 + BARRA, height: 800 }, permissions: ['clipboard-read', 'clipboard-write'] });
test.setTimeout(180_000);
test.beforeAll(async () => {
  mkdirSync(prove, { recursive: true });
  srv = await avviaServer({ port: 0, radice: DIST });
  srvProva = await avviaServer({ port: 0, radice: DIST_PROVA, assistente: (r) => attuale(r) });
});
test.afterAll(() => { srv?.server.close(); srvProva?.server.close(); });
test.beforeEach(async ({ context, page }) => {
  ammessa = null; esterne = []; richieste = []; guasti = []; registro = [];
  srv.opzioni.velocita = 0;
  context.on('request', (r) => { richieste.push(r.url()); if (!/^(blob|data):/.test(r.url()) && new URL(r.url()).hostname !== '127.0.0.1' && r.url() !== ammessa) esterne.push(r.url()); });
  page.on('console', (m) => registro.push(m.text().replace(/\x1b\[[\d;]*m/g, '')));
  page.on('pageerror', (e) => { guasti.push(String(e.stack ?? e)); registro.push(`[eccezione] ${e.stack ?? e}`); });
  // Selettori di file finti con file veri nel filesystem privato dell'origine: vedi inkscape-uso.spec.mjs
  await page.addInitScript(() => {
    globalThis.pickers = { save: [], prossimo: null };
    const radice = () => navigator.storage.getDirectory();
    globalThis.showSaveFilePicker = async (o) => { pickers.save.push(o.suggestedName); return (await radice()).getFileHandle(o.suggestedName, { create: true }); };
    globalThis.showOpenFilePicker = async () => [await (await radice()).getFileHandle(pickers.prossimo)];
    addEventListener('assistente-pronto', ({ detail }) => Object.assign(globalThis, { motore: detail.motore, assistente: detail.assistente }));
  });
});
test.afterEach(({}, info) => {
  writeFileSync(join(prove, `${info.title.replace(/[^\w]+/g, '-').slice(0, 60)}.log`), `${registro.join('\n')}\n`);
  expect(esterne, 'richieste a domini esterni').toEqual([]);
  expect(guasti).toEqual([]);
  expect(registro.filter((l) => /CRITICAL|Aborted\(|unreachable|Content Security Policy/.test(l) && !/gtk_tree_row_reference_new_proxy/.test(l))).toEqual([]);
});

const foto = async (page, nome) => { await page.waitForTimeout(500); await page.screenshot({ path: join(prove, `${nome}.png`) }); };
const documento = (page) => page.evaluate(() => Module.UTF8ToString(Module._inkscape_page_get_document()));
const menu = async (page) => (await page.evaluate(() => Module.UTF8ToString(Module._inkscape_page_get_menu()))).trim().split('\n').map((r) => { const [voce, azione, attiva] = r.split('\t'); return { voce: voce.replaceAll('_', '').replace(/\([A-Z]\)/g, ''), azione, attiva: attiva === '1' }; });
const finestre = (page) => page.evaluate(() => [...document.querySelectorAll('body > div')].filter((d) => d.surface && d.style.visibility !== 'hidden').map((d) => { const r = d.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; }));
const sulDispositivo = (page, nome) => page.evaluate(async (n) => { try { return await (await (await (await navigator.storage.getDirectory()).getFileHandle(n)).getFile()).text(); } catch { return null; } }, nome);
const rettangoli = (svg) => svg?.match(/<rect/g)?.length ?? 0;
const punto = (page, x, y) => page.evaluate(([x, y]) => {
  for (const c of document.elementsFromPoint(x, y)) {
    if (c.tagName !== 'CANVAS') continue;
    const r = c.getBoundingClientRect(), p = c.getContext('2d').getImageData((x - r.x) * c.width / r.width, (y - r.y) * c.height / r.height, 1, 1).data;
    if (p[3] > 250) return [...p].slice(0, 3).join();
  }
  return null;
}, [x, y]);
// Punti scuri disegnati in una zona della tela: { n, firma } dove la firma distingue due disegni
const zona = (page, x, y, w, h) => page.evaluate(([x, y, w, h]) => {
  const t = document.elementsFromPoint(x + 1, y + 1).find((c) => c.tagName === 'CANVAS'), r = t.getBoundingClientRect();
  const p = t.getContext('2d').getImageData((x - r.x) * t.width / r.width, (y - r.y) * t.height / r.height, w, h).data;
  let n = 0, firma = '';
  for (let i = 0; i < p.length; i += 4) { const scuro = p[i] + p[i + 1] + p[i + 2] < 384; n += scuro; firma += scuro ? '#' : '.'; }
  return { n, firma };
}, [x, y, w, h]);
const trascina = async (page, x0, y0, x1, y1) => { await page.mouse.move(x0, y0); await page.mouse.down(); await page.mouse.move(x1, y1, { steps: 12 }); await page.mouse.up(); await page.waitForTimeout(400); };
const strumento = async (page, y) => { await page.mouse.click(18, y); await page.waitForTimeout(400); };
const pronta = async (page) => {
  await expect.poll(() => page.evaluate(() => globalThis.gtkFirstWindowMs ?? 0), { timeout: 90_000 }).toBeGreaterThan(0);
  await expect(page.locator('#lato')).toBeVisible();
  await expect.poll(() => documento(page), { timeout: 30_000 }).toContain('<svg');
  await page.waitForTimeout(1500);
};
const apriFile = async (page, L, nome, testo) => { // Ctrl+O, "Scegli da questo dispositivo"
  await page.evaluate(async ([n, t]) => { const w = await (await (await navigator.storage.getDirectory()).getFileHandle(n, { create: true })).createWritable(); await w.write(t); await w.close(); pickers.prossimo = n; }, [nome, testo]);
  await page.mouse.move(600, 500); await page.keyboard.press('Control+o');
  await page.getByRole('button', { name: L.dispositivo }).click();
  await expect.poll(() => page.title(), { timeout: 30_000 }).toBe(`${nome} - ${config.nome}`);
  await page.waitForTimeout(800);
};

if (!VERO) for (const [lang, L] of Object.entries(LINGUE)) test.describe(lang, () => {
  test(`${lang}: dalla home al disegno, file, appunti, estensione dal menu, ricarica`, async ({ page }) => {
    srv.opzioni.velocita = 6e6; // per parte: l'avanzamento si deve vedere
    await page.addInitScript(() => {
      globalThis.valori = [];
      new MutationObserver(() => { const b = document.getElementById('barra'); if (b && valori.at(-1) !== b.value) valori.push(b.value); }).observe(document, { subtree: true, childList: true, attributes: true, characterData: true });
    });
    await page.goto(`${srv.url}${L.percorso}/`);
    await foto(page, `home-${lang}`);
    expect(await page.locator('body').innerText()).not.toMatch(/GTK Demo|preview|预览版/i);
    await page.locator('.campo .bottone').click();
    await expect(page).toHaveURL(`${srv.url}${L.percorso}/app/`);
    await expect(page.locator('html')).toHaveAttribute('lang', L.html);
    await expect.poll(() => page.evaluate(() => valori.at(-1) ?? 0), { timeout: 60_000, intervals: [50] }).toBeGreaterThan(0.3);
    await foto(page, `caricamento-${lang}`);
    await pronta(page);
    const valori = await page.evaluate(() => globalThis.valori);
    expect(valori.length).toBeGreaterThan(20); expect(valori.at(-1)).toBe(1);
    expect(valori.every((v, i) => !i || v >= valori[i - 1]), 'la barra non torna indietro').toBe(true);
    const attese = Object.entries(manifesto.binari).filter(([k, b]) => b.avvio || (lang === 'zh' && /^(cjk\.otf|zh_CN)/.test(k)));
    expect(new Set(richieste.filter((u) => u.endsWith('.part'))).size, 'solo le parti necessarie').toBe(attese.reduce((n, [, b]) => n + b.partiGzip, 0));
    expect(richieste.filter((u) => /\.wasm$|\.data$|runtime\//.test(u)), 'niente file interi, niente Python').toEqual([]);
    srv.opzioni.velocita = 0;

    // Lingua dell'interfaccia: un'etichetta nota, letta dal programma
    const voci = await menu(page);
    expect(voci[0].voce.split('/')[1]).toBe(L.file);
    expect(await page.title()).toContain(L.nuovo);

    // Disegno, Ctrl+S su un file, secondo salvataggio senza domande
    await strumento(page, 263); await trascina(page, 300, 220, 430, 320);
    await expect.poll(() => punto(page, 320, 240)).toBe('0,0,255');
    await foto(page, `disegno-${lang}`);
    await page.keyboard.press('Control+s');
    await expect.poll(() => page.evaluate(() => pickers.save.length)).toBe(1);
    const nome = await page.evaluate(() => pickers.save[0]); // il nome proposto segue la lingua
    expect(nome).toMatch(lang === 'en' ? /^drawing\.svg$/ : /^[\u4e00-\u9fff]+\.svg$/);
    await expect.poll(async () => rettangoli(await sulDispositivo(page, nome))).toBe(1);
    await expect(page.locator('.toast')).toContainText(L.salvato);
    // Copia e incolla
    await page.keyboard.press('Control+c'); await page.waitForTimeout(500);
    await page.mouse.move(500, 550); await page.keyboard.press('Control+v');
    await expect.poll(async () => rettangoli(await documento(page))).toBe(2);
    await page.keyboard.press('Control+s');
    await expect.poll(async () => rettangoli(await sulDispositivo(page, nome))).toBe(2);
    expect(await page.evaluate(() => pickers.save.length)).toBe(1);
    await expect.poll(() => page.title()).toBe(`${nome} - ${config.nome}`);

    // FAQ: avviata l'app, si disegna anche senza rete
    await page.context().setOffline(true);
    await strumento(page, 295); await trascina(page, 550, 220, 650, 300);
    await expect.poll(async () => /<(circle|ellipse|path)[^>]*sodipodi:type="arc"|<(circle|ellipse)/.test(await documento(page))).toBe(true);
    await page.context().setOffline(false);

    // Un'estensione dal menu, con il suo dialogo: Python arriva adesso, dal sito
    await page.keyboard.press('Escape');
    const est = (await menu(page)).filter((v) => v.voce.startsWith(`/${L.estensioni}/`) && /^app\./.test(v.azione));
    const gear = est.find((v) => /filter[._]gears$/.test(v.azione));
    expect(gear, 'voce Gear').toBeTruthy();
    const rami = [...new Set(est.map((v) => v.voce.split('/')[2]))].filter((r) => est.filter((v) => v.voce.startsWith(`/${L.estensioni}/${r}/`)).length);
    const percorso = gear.voce.split('/').slice(2);
    await page.mouse.click(L.estensioniX, 52);
    await expect.poll(async () => (await finestre(page)).length).toBe(2);
    await page.waitForTimeout(300);
    const primo = (await finestre(page)).at(-1);
    await page.mouse.click(primo.x + 80, primo.y + 122 + 30 * rami.indexOf(percorso[0]));
    for (const [i, nome] of percorso.slice(1).entries()) {
      await expect.poll(async () => (await finestre(page)).length).toBe(3 + i);
      await page.waitForTimeout(350);
      const f = (await finestre(page)).at(-1), sopra = `/${L.estensioni}/${percorso.slice(0, i + 1).join('/')}/`;
      const figli = [...new Set(est.filter((v) => v.voce.startsWith(sopra)).map((v) => v.voce.slice(sopra.length).split(/\/(?! )/)[0]))];
      if (i === percorso.length - 2) await foto(page, `menu-estensioni-${lang}`);
      await page.mouse.click(f.x + 60, f.y + 21 + 30 * figli.indexOf(nome));
    }
    await expect.poll(async () => { return (await finestre(page)).slice(1).some((f) => f.h > 150 && f.h < 400) && (await finestre(page)).length < 4; }, { timeout: 15_000 }).toBe(true);
    await foto(page, `estensione-dialogo-${lang}`);
    const d = (await finestre(page)).slice(1).sort((a, b) => b.h - a.h)[0], prima = await documento(page);
    await page.mouse.click(d.x + d.w - 51, d.y + d.h - 35);
    await expect.poll(() => page.evaluate(() => inkscapeExtensions.registro.at(-1)?.totaleMs ?? 0), { timeout: 60_000 }).toBeGreaterThan(0);
    const voce = await page.evaluate(() => inkscapeExtensions.registro.at(-1));
    expect(voce).toMatchObject({ codice: 0, stderr: '' });
    await expect.poll(async () => (await documento(page)).match(/<path/g)?.length ?? 0).toBeGreaterThan(prima.match(/<path/g)?.length ?? 0);
    await page.mouse.click(d.x + d.w - 122, d.y + d.h - 35);
    await expect.poll(async () => (await finestre(page)).length).toBe(1);
    await foto(page, `estensione-esito-${lang}`);
    expect(richieste.some((u) => /\/extension-files\/.*lxml/.test(u))).toBe(true);
    expect(richieste.some((u) => /\/parts\/pyodide\.asm\.wasm/.test(u))).toBe(true);
    await page.keyboard.press('Control+s'); await page.waitForTimeout(1200);
    const finale = await sulDispositivo(page, nome);

    // Ricarica: il file e' ancora nel browser
    await page.reload(); await pronta(page);
    await page.mouse.move(600, 500); await page.keyboard.press('Control+o');
    await foto(page, `apri-${lang}`);
    await page.getByRole('dialog').getByRole('button', { name: new RegExp(`^${nome}`) }).click();
    await expect.poll(() => page.title()).toBe(`${nome} - ${config.nome}`);
    expect((await documento(page)).match(/<path/g).length).toBe(finale.match(/<path/g).length);
    await foto(page, `riaperto-${lang}`);
  });

  test(`${lang}: testo cinese nei file, incollato e scritto con un metodo di input`, async ({ page }) => {
    await page.goto(`${srv.url}${L.percorso}/app/`); await pronta(page);
    const font = () => new Set(richieste.map((u) => /\/parts\/(cjk[\w-]*)\.otf/.exec(u)?.[1]).filter(Boolean));
    expect([...font()]).toEqual(lang === 'zh' ? ['cjk'] : []);
    // Pagina di 200x150 unita': due caratteri comuni, uno che il font piccolo non ha
    const testo = (x, c) => `<text x="${x}" y="80" font-family="sans-serif" font-size="40">${c}</text>`;
    await apriFile(page, L, 'zh.svg', `<svg xmlns="http://www.w3.org/2000/svg" width="200mm" height="150mm" viewBox="0 0 200 150">${testo(5, '中')}${testo(55, '国')}${testo(105, '&#x9F98;')}</svg>`);
    await page.keyboard.press('5'); await page.waitForTimeout(1500);
    await foto(page, `testo-cinese-file-${lang}`);
    // Ogni glifo ridotto a 24x24 e confrontato con lo stesso carattere disegnato dal browser e con un riquadro vuoto
    const carattere = Object.keys(manifesto.binari).includes('cjk-tutti.otf') && readFileSync(qui('../demo/inkscape/dist/cjk-tutti.otf')).toString('base64');
    const glifi = await page.evaluate(async (base64) => {
      const k = 24;
      const pezzi = (p, w, h) => { // colonne scure contigue -> griglia
        const scuro = (x, y) => { const i = 4 * (y * w + x); return p[i + 3] > 250 && p[i] + p[i + 1] + p[i + 2] < 384; };
        const zone = []; let da = -1, vuote = 0;
        for (let x = 0; x <= w; x++) {
          let c = false;
          for (let y = 0; x < w && y < h && !c; y++) c = scuro(x, y);
          if (c) { if (da < 0) da = x; vuote = 0; } else if (da >= 0 && (++vuote > 25 || x === w)) { zone.push([da, x - vuote]); da = -1; }
        }
        return zone.filter(([a, b]) => b - a > 20).map(([a, b]) => {
          let su = h, giu = 0;
          for (let y = 0; y < h; y++) for (let x = a; x <= b; x++) if (scuro(x, y)) { su = Math.min(su, y); giu = Math.max(giu, y); }
          return Array.from({ length: k * k }, (_, n) => scuro(Math.round(a + (n % k + 0.5) / k * (b - a)), Math.round(su + (Math.floor(n / k) + 0.5) / k * (giu - su))));
        });
      };
      const t = document.elementsFromPoint(450, 400).find((c) => c.tagName === 'CANVAS'), r = t.getBoundingClientRect();
      const visti = pezzi(t.getContext('2d').getImageData(Math.round(120 - r.x), Math.round(200 - r.y), 660, 400).data, 660, 400);
      await new FontFace('Riferimento', Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))).load().then((f) => document.fonts.add(f));
      const c = Object.assign(document.createElement('canvas'), { width: 1000, height: 300 }), x = c.getContext('2d', { willReadFrequently: true });
      x.fillStyle = '#fff'; x.fillRect(0, 0, 1000, 300); x.fillStyle = '#000'; x.font = '140px Riferimento';
      ['中', '国', '\u9f98'].forEach((g, n) => x.fillText(g, 20 + 220 * n, 200));
      x.lineWidth = 8; x.strokeRect(720, 80, 110, 130);
      const attesi = pezzi(x.getImageData(0, 0, 1000, 300).data, 1000, 300), vuoto = attesi.pop();
      const diversi = (a, b) => +(a.filter((v, i) => v !== b[i]).length / a.length).toFixed(3);
      return { visti: visti.length, attesi: attesi.length, dalVero: visti.map((g, i) => diversi(g, attesi[i])), dalRiquadro: visti.map((g) => diversi(g, vuoto)) };
    }, carattere);
    writeFileSync(join(prove, `glifi-${lang}.json`), `${JSON.stringify(glifi)}\n`);
    expect(glifi).toMatchObject({ visti: 3, attesi: 3 });
    for (const d of glifi.dalVero) expect(d, 'il glifo giusto').toBeLessThan(0.12);
    for (const d of glifi.dalRiquadro) expect(d, 'non il riquadro vuoto').toBeGreaterThan(0.2);
    expect([...font()].sort(), 'il font intero solo per il carattere raro').toEqual(['cjk', 'cjk-tutti']);

    // Incollare in un oggetto testo
    await strumento(page, 522); await page.mouse.click(300, 560); await page.waitForTimeout(500);
    await page.evaluate(() => navigator.clipboard.writeText('矢量图形'));
    await page.keyboard.press('Control+v');
    await expect.poll(() => documento(page)).toContain('矢量图形');
    // Metodo di input: composizione simulata con gli stessi eventi che manda il browser
    const cdp = await page.context().newCDPSession(page);
    const componi = async (bozza, finale) => {
      await cdp.send('Input.imeSetComposition', { text: bozza, selectionStart: bozza.length, selectionEnd: bozza.length });
      await expect(page.locator('#gtk-input-method')).toHaveCSS('opacity', '1');
      return async () => { await cdp.send('Input.insertText', { text: finale }); };
    };
    const conferma = await componi('ni hao', '你好');
    await foto(page, `metodo-di-input-${lang}`);
    expect(await documento(page), 'la bozza non entra nel disegno').not.toContain('ni hao');
    await conferma();
    await expect.poll(() => documento(page)).toContain('矢量图形你好');
    await page.keyboard.type(' ok'); // i tasti normali continuano a funzionare
    await expect.poll(() => documento(page)).toContain('你好 ok');
    await foto(page, `testo-cinese-scritto-${lang}`);
    // Con lo strumento di selezione una lettera resta una scorciatoia: il campo non ha il fuoco
    await page.keyboard.press('Escape'); await strumento(page, 166); await page.mouse.click(700, 640); await page.waitForTimeout(300);
    expect(await page.evaluate(() => document.activeElement.id)).not.toBe('gtk-input-method');
    // In un campo dell'interfaccia: Ctrl+F, Trova
    await page.keyboard.press('Control+f'); await page.waitForTimeout(1500); await page.mouse.click(1120, lang === 'en' ? 212 : 216); await page.waitForTimeout(500);
    expect(await page.evaluate(() => document.activeElement.id), 'il campo Trova aspetta testo').toBe('gtk-input-method');
    await (await componi('zhong', '中文'))(); await page.waitForTimeout(800);
    await foto(page, `campo-cinese-${lang}`);
  });

  test(`${lang}: assistente con risposte registrate, modifica e annulla`, async ({ page }) => {
    const c = COMPITI.find((x) => x.id === L.compito);
    attuale = fornitoreRegistrato(JSON.parse(readFileSync(qui(`./assistente/registrazioni/${c.id}.json`), 'utf8')));
    await page.setViewportSize({ width: 1500, height: 860 });
    await page.goto(`${srvProva.url}${L.percorso}/app/`); await pronta(page);
    await apriFile(page, L, 'forme.svg', readFileSync(qui('./assistente/documenti/forme.svg'), 'utf8'));
    expect(richieste.filter((u) => u.includes('/assistant-files/')), 'il modulo aspetta l\'apertura del pannello').toEqual([]);
    await page.locator('#apri-assistente').click();
    await page.getByRole('button', { name: L.accetta }).click({ timeout: 30_000 });
    await expect(page.locator('#assistente textarea')).toBeVisible();
    await page.waitForTimeout(800);
    const cerchi = (svg) => page.evaluate((t) => [...new DOMParser().parseFromString(t, 'image/svg+xml').querySelectorAll('circle')].map((e) => (e.style.fill || e.getAttribute('fill'))), svg);
    const prima = await cerchi(await documento(page));
    await page.locator('#assistente textarea').fill(c.testo);
    await page.getByRole('button', { name: L.assistente, exact: true }).click();
    await page.waitForFunction(() => assistente.turni.length && !assistente.occupato, null, { timeout: 60_000 });
    const turno = await page.evaluate(() => { const { errore, cambiato } = assistente.turni.at(-1); return { errore, cambiato }; });
    expect(turno).toMatchObject({ cambiato: true }); expect(turno.errore ?? null).toBeNull();
    const dopo = await cerchi(await documento(page));
    expect(dopo).not.toEqual(prima); expect(new Set(dopo).size, `tutti dello stesso colore: ${dopo}`).toBe(1);
    await foto(page, `assistente-${lang}`);
    await page.getByRole('button', { name: L.annulla }).click();
    await expect.poll(async () => cerchi(await documento(page))).toEqual(prima);
    await foto(page, `assistente-annullato-${lang}`);
    // script del modello ed estensioni: Pyodide del sito, anche nel worker isolato
    const usa = (name, input) => page.evaluate(async ([n, i]) => { const m = performance.getEntriesByType('resource').find((r) => r.name.includes('/assistant-files/') && r.name.endsWith('/pagina/strumenti.mjs')).name; const { esegui } = await import(m); motore.inizioTurno(); const r = await esegui(motore, { id: 'x', name: n, input: i }); await motore.fineTurno(); return { testo: r.risultato.content[0].text, errore: !!r.risultato.is_error }; }, [name, input]);
    const p = await usa('run_python', { target: '#sun', code: "for el in selection:\n    el.style['fill'] = '#ff00ff'" });
    expect(p.errore, p.testo).toBe(false); expect(await documento(page)).toContain('#ff00ff');
    const e = await usa('run_extension', { id: 'render_gears', parameters: [{ name: 'teeth', value: '12' }] });
    expect(e.errore, e.testo).toBe(false);
  });

  test(`${lang}: nel sito da pubblicare l'assistente non e' attivo, e le pagine lo dicono`, async ({ page }) => {
    test.skip(BETA, 'l\'assistente e\' acceso');
    expect(manifesto.stato).toEqual({ editor: 'disponibile', estensioni: 'disponibile', assistente: 'in-arrivo' });
    expect(manifesto.provaAssistente).toBeUndefined(); expect(existsSync(join(DIST, 'assistant-files'))).toBe(false);
    await page.goto(`${srv.url}${L.percorso}/app/`); await pronta(page);
    await page.locator('#apri-assistente').click();
    await expect(page.locator('#assistente')).toContainText(lang === 'en' ? 'isn’t available yet' : '尚未开放');
    await expect(page.locator('#assistente textarea')).toHaveCount(0);
    expect(readFileSync(join(DIST, '_headers'), 'utf8')).toContain("connect-src 'self';");
    await foto(page, `pannello-non-attivo-${lang}`);
    expect(await page.evaluate(() => ENV.INKSCAPE_PRODUCT_SOURCE)).toBe(config.repository);
    for (const slug of ['', 'extensions/', 'assistant/', 'pricing/', 'faq/', 'browsers/', 'licenses/', 'privacy/']) {
      await page.goto(`${srv.url}${L.percorso}/${slug}`);
      expect(await page.locator('body').innerText(), slug).not.toMatch(/GTK Demo|technical preview|预览版|\{\{|undefined/i);
    }
    await foto(page, `privacy-${lang}`);
  });

  test(`${lang}: beta accesa: consenso, richiesta al Worker vero, limite giornaliero, pagine`, async ({ page }) => {
    test.skip(!BETA, 'l\'assistente e\' in arrivo');
    ammessa = `${config.assistente.url}/assistente/v1/turno`;
    expect(readFileSync(join(DIST, '_headers'), 'utf8')).toContain(`connect-src 'self' ${config.assistente.url};`);
    const c = COMPITI.find((x) => x.id === L.compito), risposte = JSON.parse(readFileSync(qui(`./assistente/registrazioni/${c.id}.json`), 'utf8')).risposte;
    const finto = await fintoDeepseek(risposte.map(daRegistrazione));
    let w;
    try {
      w = await wranglerDev({ DEEPSEEK_API_KEY: 'sk-chiave-finta', DEEPSEEK_URL: finto.url, QUOTA_IP_GIORNO: String(risposte.length) });
      // L'indirizzo e' quello vero e la CSP lo deve ammettere; solo il trasporto va al Worker locale, con l'origine del sito pubblicato
      await page.route(ammessa, async (r) => {
        const h = await r.request().allHeaders(), risposta = await r.fetch({ url: `${w.url}/assistente/v1/turno`, headers: { ...h, origin: configurazione().vars.ORIGINI.split(',')[0] } });
        await r.fulfill({ response: risposta, headers: { ...risposta.headers(), 'access-control-allow-origin': srv.url } });
      });
      const inviate = () => richieste.filter((u) => u === ammessa).length;
      await page.setViewportSize({ width: 1500, height: 860 });
      await page.goto(`${srv.url}${L.percorso}/app/`); await pronta(page);
      await apriFile(page, L, 'forme.svg', readFileSync(qui('./assistente/documenti/forme.svg'), 'utf8'));
      expect(richieste.filter((u) => u.includes('/assistant-files/'))).toEqual([]);
      await page.locator('#apri-assistente').click();
      await expect(page.getByRole('button', { name: L.accetta })).toBeVisible({ timeout: 30_000 });
      await expect(page.locator('#assistente textarea')).toBeHidden(); await expect(page.locator('#assistente .consenso')).toContainText('DeepSeek');
      await expect(page.locator('#assistente .consenso a')).toHaveAttribute('href', `${L.percorso}/privacy/`);
      await foto(page, `beta-consenso-${lang}`); expect(inviate(), 'niente parte prima del consenso').toBe(0);
      await page.getByRole('button', { name: L.accetta }).click(); await page.waitForTimeout(800); expect(inviate()).toBe(0);
      const cerchi = (svg) => page.evaluate((t) => [...new DOMParser().parseFromString(t, 'image/svg+xml').querySelectorAll('circle')].map((e) => (e.style.fill || e.getAttribute('fill'))), svg);
      const prima = await cerchi(await documento(page));
      const chiedi = async (t) => { await page.locator('#assistente textarea').fill(t); await page.getByRole('button', { name: L.assistente, exact: true }).click(); };
      await chiedi(c.testo); await page.waitForFunction(() => assistente.turni.length && !assistente.occupato, null, { timeout: 60_000 });
      expect(await page.evaluate(() => assistente.turni.at(-1).errore ?? null)).toBeNull();
      const dopo = await cerchi(await documento(page)); expect(dopo).not.toEqual(prima); expect(new Set(dopo).size).toBe(1);
      expect(inviate()).toBe(risposte.length); expect(finto.richieste.length).toBe(risposte.length);
      await foto(page, `beta-fatto-${lang}`);
      await chiedi('x'); await expect(page.locator('#assistente').getByText(L.limite)).toBeVisible(); expect(finto.richieste.length).toBe(risposte.length);
      await foto(page, `beta-limite-${lang}`);
      await page.reload(); await pronta(page); await page.locator('#apri-assistente').click();
      await expect(page.locator('#assistente textarea'), 'consenso ricordato').toBeVisible({ timeout: 30_000 });
    } finally { w?.chiudi(); finto.chiudi(); }
    const pagine = {};
    for (const slug of ['', 'extensions/', 'assistant/', 'pricing/', 'faq/', 'browsers/', 'licenses/', 'privacy/']) {
      await page.goto(`${srv.url}${L.percorso}/${slug}`); pagine[slug] = await page.locator('main').innerText();
      expect(await page.locator('body').innerText(), slug).not.toMatch(/\{\{|undefined|\bnull\b|not available yet|assistant isn’t|尚未开放|Anthropic|Claude|30 days|30 天/i);
      if (['assistant/', 'pricing/', 'privacy/'].includes(slug)) await page.screenshot({ path: join(prove, `beta-${slug.replace('/', '')}-${lang}.png`), fullPage: true });
    }
    for (const slug of ['assistant/', 'pricing/']) expect(pagine[slug]).toMatch(lang === 'en' ? /free during the beta, with a daily limit; paid plans will come later/ : /测试期间(也)?免费，每天有次数限制；之后会推出付费方案/);
    for (const parola of ['DeepSeek', 'Cloudflare', lang === 'en' ? 'China' : '中国', 'assistente-consenso']) expect(pagine['privacy/']).toContain(parola);
  });
});

if (VERO) test.describe('modello vero nel sito', () => {
  let fornitore, verifica; const righe = [];
  const misura = readFileSync(qui('./assistente/misura.mjs'), 'utf8').replace('export async', 'window.fotografa = async');
  const jsqr = readFileSync(qui('./assistente/node_modules/jsqr/dist/jsQR.js'), 'utf8');
  test.beforeAll(async () => {
    if (process.env.ASSISTENTE_VERO !== 'asciutto') fornitore = await (await import('../assistente/servizio/locale-abbonamento.mjs')).fornitoreLocale({ protocollo });
    verifica = await avviaVerifica({ fornitore: async function* () { throw new Error('non serve'); } }); // solo la pagina che misura
  });
  test.afterAll(() => { fornitore?.chiudi?.(); verifica?.chiudi(); if (fornitore && righe.length) writeFileSync(join(prove, 'compiti-veri.json'), `${JSON.stringify(righe, null, 1)}\n`); });
  for (const id of ['titolo-en', 'griglia-en', 'qr-en', 'cerchi-rossi-zh', 'ingranaggio-zh']) test(id, async ({ page, context }) => {
    test.setTimeout(400_000);
    const c = [...COMPITI, ...COMPITI_INKSCAPE].find((x) => x.id === id), L = LINGUE[c.lingua], risposte = [];
    const sorgente = fornitore ?? fornitoreRegistrato(JSON.parse(readFileSync(qui(`./assistente/registrazioni/${id}.json`), 'utf8')));
    attuale = async function* (r) { for await (const e of sorgente(r)) { if (e.tipo === 'fine') risposte.push({ uso: e.uso, modello: e.modello, settimana: e.abbonamento?.settimana }); yield e; } };
    const v = await context.newPage(); await v.addInitScript(`${jsqr}\n;globalThis.jsQR = globalThis.jsQR ?? jsQR;\n${misura}`);
    await v.goto(`${verifica.url}/assistente/prova/`); await expect(v.locator('body[data-pronta]')).toBeAttached(); await page.bringToFront();
    const stato = async (confronta) => {
      const svg = await page.evaluate(async () => (await motore.esporta('svg')).text());
      const riquadri = await page.evaluate(async () => { await motore.stato(); return Object.fromEntries([...motore.radice.querySelectorAll('[id]')].map((e) => [e.id, motore.riquadro(e.id)]).filter(([, b]) => b)); });
      const r = await v.evaluate(async ([svg, riquadri, qr, confronta]) => { motore.apri(svg); motore.riquadro = (i) => riquadri[i] ?? null; const f = await fotografa({ qr, pixelPrima: confronta ? window.pixelIniziali : undefined }); if (!confronta) window.pixelIniziali = window.pixelUltimi; return f; }, [svg, riquadri, confronta && id.startsWith('qr'), confronta]);
      return { ...r, svg, oggetti: new Map(r.oggetti.map((o) => [o.id, o])) };
    };
    await page.setViewportSize({ width: 1500, height: 860 });
    await page.goto(`${srvProva.url}${L.percorso}/app/`); await pronta(page);
    await apriFile(page, L, `${c.documento}.svg`, readFileSync(qui(`./assistente/documenti/${c.documento}.svg`), 'utf8'));
    await page.locator('#apri-assistente').click(); await page.getByRole('button', { name: L.accetta }).click({ timeout: 30_000 }); await expect(page.locator('#assistente textarea')).toBeVisible(); await page.waitForTimeout(800);
    if (c.selezione) await page.evaluate((s) => motore.seleziona(s), c.selezione);
    const prima = await stato(false);
    await page.locator('#assistente textarea').fill(c.testo);
    await page.getByRole('button', { name: L.assistente, exact: true }).click();
    await page.waitForFunction(() => assistente.turni.length && !assistente.occupato, null, { timeout: 280_000 });
    const turno = await page.evaluate(() => { const { testo, passi, uso, errore, dettaglio, ms, cambiato } = assistente.turni.at(-1); return { testo, passi, uso, errore, dettaglio, ms, cambiato }; });
    const dopo = await stato(true); await foto(page, `vero-${id}`);
    const difetti = [...(turno.errore ? [`errore: ${turno.errore} ${turno.dettaglio}`] : [...c.verifica(prima, dopo, turno), ...linguaGiusta(c, turno)])];
    righe.push({ compito: id, riuscito: !difetti.length, difetti, ms: turno.ms, strumenti: turno.passi.map((p) => `${p.strumento}${p.ok ? '' : '!'}`), risposta: turno.testo, risposte });
    console.log(`${difetti.length ? 'KO' : 'ok'} ${id}: ${turno.passi.map((p) => p.strumento).join(' ')} ${(turno.ms / 1000).toFixed(1)} s ${difetti.join('; ')}`);
    expect(difetti).toEqual([]);
  });
});
