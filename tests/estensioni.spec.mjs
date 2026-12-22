// Estensioni Python di Inkscape con Pyodide in un Web Worker: prova sistematica, misure, pagina dimostrativa.
// Richiede: bash demo/estensioni-prova/prepara.sh   (con PROVE_UPSTREAM=1 per la suite di upstream)
// SUITE_UPSTREAM=1: esegue anche i test di inkscape/extensions dentro Pyodide.
// CONFRONTO=1: ripete le esecuzioni con il Python di sistema (confronto-nativo.py, pacchetti in PYO_DIR/nativo).
import { test, expect } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { brotliCompressSync, constants } from 'node:zlib';
import { avviaServer, PAGINA, RUNTIME } from '../demo/estensioni-prova/servi.mjs';

const prove = fileURLToPath(new URL('../prove/estensioni/', import.meta.url));
const demo = fileURLToPath(new URL('../demo/estensioni-prova/', import.meta.url));
const scrivi = (nome, dati) => writeFileSync(join(prove, nome), typeof dati === 'string' ? dati : `${JSON.stringify(dati, null, 1)}\n`);
let srv, esterne, errori;

test.describe.configure({ mode: 'serial' });
// headless completo: chromium-headless-shell non offre measureUserAgentSpecificMemory
test.use({ viewport: { width: 1280, height: 900 }, channel: 'chromium' });
test.beforeAll(async () => { mkdirSync(prove, { recursive: true }); srv = await avviaServer({ coop: true }); });
test.afterAll(() => srv?.server.close());
test.beforeEach(async ({ context, page }) => {
  esterne = []; errori = [];
  // vale anche per le richieste dei worker
  await context.route((u) => /^(https?|wss?):$/.test(u.protocol) && u.origin !== srv.url, (r) => { esterne.push(r.request().url()); return r.abort(); });
  page.on('pageerror', (e) => errori.push(String(e)));
  await page.goto(srv.url + PAGINA);
  await expect(page.locator('body[data-pronta]')).toBeVisible();
});
test.afterEach(() => { expect(esterne, 'richieste a domini esterni').toEqual([]); expect(errori).toEqual([]); });

const CLASSI = {
  ok: 'OK', invariato: 'OK senza modifiche', messaggio: 'chiede altro all\'utente', inkscape: 'richiede Inkscape', programma: 'richiede un programma esterno',
  windows: 'solo Windows', xslt: 'XSLT (non Python)', dipendenza: 'dipendenza mancante', errore: 'altro errore',
};
const cella = (s) => String(s ?? '').replaceAll('|', '\\|').replace(/\s+/g, ' ').slice(0, 160);

test('tutte le estensioni', async ({ page, browser }) => {
  test.setTimeout(600_000);
  const casi = JSON.parse(readFileSync(join(demo, 'casi.json'), 'utf8'));
  const ris = await page.evaluate(async (c) => (await import('./prova.mjs')).provaTutte(ponte, c), casi);
  const testoTelaio = await page.evaluate(async () => { // l'unica estensione che chiama Inkscape solo con un testo selezionato
    const svg = await (await fetch('svg/semplice.svg')).text();
    const r = await eseguiEstensione('frame.inx', { selezione: ['testo'] }, svg);
    return { codice: r.codiceUscita, chiamate: r.chiamate };
  });
  expect(testoTelaio.chiamate[0]?.programma).toBe('inkscape');

  const lavoro = join(RUNTIME, '..', 'risultati.json');
  writeFileSync(lavoro, JSON.stringify(ris));
  scrivi('grezzi.json', ris.map(({ confronto, ...r }) => r));

  const conta = {};
  for (const r of ris) { conta[r.tipo] ??= {}; conta[r.tipo][r.classe] = (conta[r.tipo][r.classe] ?? 0) + 1; }
  scrivi('tabella.md', [
    '# Estensioni di Inkscape 1.5 alpha con Pyodide: una riga per estensione', '',
    'Generata da `tests/estensioni.spec.mjs`. "Caso": `predefiniti` = parametri del file .inx; `mirato` = documento o parametri scelti in `demo/estensioni-prova/casi.json`. Tempo: singola esecuzione, interprete già avviato. Tutti i tentativi sono in `grezzi.json`.', '',
    '| File .inx | Tipo | Esito | Dettaglio | Documento | Selezione | Caso | ms |', '|---|---|---|---|---|---|---|---|',
    ...ris.map((r) => `| ${r.file} | ${r.tipo} | ${CLASSI[r.classe]}${r.riuscite ? ` (${r.riuscite} documenti riusciti)` : ''} | ${cella(r.dettaglio)}${r.altreEccezioni.length ? ` _In altri tentativi: ${cella(r.altreEccezioni[0])}_` : ''} | ${cella(r.svg)} | ${cella(r.selezione.join(' '))} | ${r.classe === 'xslt' ? '' : r.mirato || casi.casi[r.file] ? 'mirato' : 'predefiniti'} | ${Math.round(r.tempoMs ?? 0)} |`), '',
  ].join('\n'));

  const nomi = (f) => ris.filter(f).map((r) => r.file.replace(/\.inx$/, '')).join(', ');
  const tipi = ['effect', 'input', 'output', 'template'];
  const chiamate = new Map();
  for (const r of ris) for (const p of r.prove) for (const c of p.chiamate ?? []) {
    const opzioni = c.argomenti.filter((a) => a.startsWith('-')).map((a) => a.split('=')[0]).join(' ');
    chiamate.set(`${r.file}|${c.programma.split('/').at(-1)}|${c.da.at(-1)}`, `| ${r.file} | ${c.programma} | ${cella(opzioni)} | ${cella(c.da.join(' > '))} |`);
  }
  const effetti = ris.filter((r) => r.tipo === 'effect');
  scrivi('riassunto.md', [
    '# Riassunto', '', `Chromium ${browser.version()}, Pyodide 314.0.8, ${ris.length} file .inx. Generato da \`tests/estensioni.spec.mjs\`.`, '',
    `| Esito | ${tipi.join(' | ')} | Totale |`, '|---|---|---|---|---|---|',
    ...Object.keys(CLASSI).map((c) => `| ${CLASSI[c]} | ${tipi.map((t) => conta[t]?.[c] ?? 0).join(' | ')} | ${ris.filter((r) => r.classe === c).length} |`),
    `| Totale | ${tipi.map((t) => ris.filter((r) => r.tipo === t).length).join(' | ')} | ${ris.length} |`, '',
    `Effetti OK con i parametri predefiniti: ${effetti.filter((r) => r.classe === 'ok' && !r.mirato).length}; con un caso mirato: ${effetti.filter((r) => r.classe === 'ok' && r.mirato).length}.`, '',
    ...Object.keys(CLASSI).filter((c) => c !== 'ok' && ris.some((r) => r.classe === c)).map((c) => `- **${CLASSI[c]}**: ${nomi((r) => r.classe === c)}`), '',
    '## Programmi chiamati durante le prove', '', '| Estensione | Programma | Opzioni | Da |', '|---|---|---|---|', ...[...chiamate.values()].sort(),
    '| frame.inx (solo con un testo selezionato) | inkscape | -X -Y -W -H --query-id | get_inkscape_bbox |', '',
  ].join('\n'));

  console.log(`\n${ris.length} estensioni`);
  for (const t of tipi) console.log(`  ${t}: ${Object.entries(conta[t]).map(([c, n]) => `${CLASSI[c]} ${n}`).join(', ')}`);

  // soglie: un peggioramento deve far fallire il test
  expect(ris).toHaveLength(161);
  expect(ris.filter((r) => r.classe === 'dipendenza')).toEqual([]);
  expect(conta.effect.ok).toBeGreaterThanOrEqual(123);
  expect(conta.template.ok).toBe(4);
  expect(ris.filter((r) => r.classe === 'errore').map((r) => r.file)).toEqual(['ink2canvas.inx']); // difetto di upstream, uguale in nativo

  if (process.env.CONFRONTO) {
    const pacchetti = join(RUNTIME, '..', 'nativo');
    const est = process.env.ESTENSIONI ?? join(homedir(), 'spike-tools/w/src/inkscape/share/extensions');
    const righe = execFileSync('python', [join(demo, 'confronto-nativo.py'), lavoro, est, pacchetti, join(prove, 'confronto-nativo.json')],
      { env: { ...process.env, PYTHONUTF8: '1' }, encoding: 'utf8' });
    console.log('  confronto con Python nativo:', righe.trim().split('\n').at(-1));
  }
});

const mediana = (l) => [...l].sort((a, b) => a - b)[Math.floor(l.length / 2)];

test('misure', async ({ page }) => {
  test.setTimeout(300_000);
  const m = await page.evaluate(async () => {
    const svg = await (await fetch('svg/semplice.svg')).text();
    const avvii = [];
    for (let i = 0; i < 5; i++) { const p = new Ponte(); avvii.push((await p.avvia()).tempi); p.annulla(); }

    const campione = [['color_negative.inx', []], ['fractalize.inx', ['aperto']], ['render_barcode_qrcode.inx', []], ['patternalongpath.inx', ['stella', 'aperto']], ['voronoi_fill.inx', ['rettangolo']]];
    const estensioni = [];
    for (const [file, selezione] of campione) {
      const p = new Ponte();
      const t0 = performance.now();
      const prima = await p.eseguiEstensione(file, { selezione }, svg);
      const compresoAvvio = performance.now() - t0;
      const misura = async (modo, n) => {
        const l = [];
        for (let i = 0; i < n; i++) { const t = performance.now(); await p.eseguiEstensione(file, { selezione, modo }, svg); l.push(performance.now() - t); }
        return l;
      };
      estensioni.push({ file, codice: prima.codiceUscita, compresoAvvio, primaMs: prima.tempoTotaleMs, riusa: await misura('riusa', 15), purga: await misura('purga', 5) });
      p.annulla();
    }

    // documento grande: 5000 rettangoli
    const grande = `<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="1000" viewBox="0 0 1000 1000">${Array.from({ length: 5000 }, (_, i) => `<rect id="r${i}" x="${i % 100 * 10}" y="${Math.floor(i / 100) * 10}" width="8" height="8" style="fill:#${(i * 3331 % 0xffffff).toString(16).padStart(6, '0')};stroke:#000000"/>`).join('')}</svg>`;
    const p = new Ponte();
    const avvio = await p.avvia();
    const g = [];
    for (let i = 0; i < 3; i++) g.push((await p.eseguiEstensione('color_negative.inx', {}, grande)).tempoTotaleMs);

    // memoria: heap wasm dell'interprete e memoria totale vista dal browser (serve COOP/COEP)
    const ripetute = [];
    for (let i = 0; i < 100; i++) ripetute.push((await p.eseguiEstensione('fractalize.inx', { selezione: ['aperto'] }, svg)).memoria);
    const agente = await performance.measureUserAgentSpecificMemory();
    const worker = agente.breakdown.filter((b) => b.attribution.some((a) => a.scope.includes('Worker'))).reduce((s, b) => s + b.bytes, 0);

    // annullamento a meta' di un lavoro lungo, poi nuovo uso
    const lunga = p.eseguiEstensione('color_negative.inx', {}, grande).catch((e) => e.annullata === true);
    await new Promise((ok) => setTimeout(ok, 200));
    let t = performance.now();
    p.annulla();
    const annullata = await lunga, tempoAnnulla = performance.now() - t;
    t = performance.now();
    await p.eseguiEstensione('fractalize.inx', { selezione: ['aperto'] }, svg);
    const dopoAnnulla = performance.now() - t;
    p.annulla();
    return { avvii, estensioni, grande: { byte: grande.length, ms: g }, memoria: { wasmDopoAvvio: avvio.memoria, wasmDopo100: ripetute.at(-1), workerTotale: worker, paginaTotale: agente.bytes }, annullata, tempoAnnulla, dopoAnnulla };
  });
  expect(m.annullata).toBe(true);
  for (const e of m.estensioni) expect(e.codice, e.file).toBe(0);

  const base = ['pyodide.mjs', 'pyodide.asm.mjs', 'pyodide.asm.wasm', 'python_stdlib.zip', 'pyodide-lock.json'];
  const sempre = /^(lxml|numpy|tinycss2|webencodings|cssselect)-/, richiesta = /^(pillow|pyparsing|packaging|scour|six|pyserial)-/;
  const gruppi = { 'Pyodide (interprete e libreria standard)': (f) => base.includes(f), 'Pacchetti sempre caricati': (f) => sempre.test(f), 'Estensioni e inkex': (f) => f === 'estensioni.zip', 'Pacchetti su richiesta': (f) => richiesta.test(f) };
  const dimensioni = Object.entries(gruppi).map(([nome, f]) => {
    const file = readdirSync(RUNTIME).filter(f).map((n) => {
      const b = readFileSync(join(RUNTIME, n));
      return { n, grezzi: b.length, brotli: brotliCompressSync(b, { params: { [constants.BROTLI_PARAM_QUALITY]: 11, [constants.BROTLI_PARAM_LGWIN]: 24, [constants.BROTLI_PARAM_SIZE_HINT]: b.length } }).length };
    });
    return { nome, file, grezzi: file.reduce((s, x) => s + x.grezzi, 0), brotli: file.reduce((s, x) => s + Math.min(x.grezzi, x.brotli), 0) };
  });
  scrivi('misure.json', { ...m, dimensioni });
  const MB = (b) => (b / 1e6).toFixed(2), r = Math.round;
  const iniziale = dimensioni.slice(0, 3);
  const righe = [
    '# Misure', '', 'Generate da `tests/estensioni.spec.mjs`, tutto servito da 127.0.0.1: i tempi di rete non ci sono. Macchina carica per altre build: i tempi sono indicativi.', '',
    '## Dimensioni', '', '| Gruppo | MB grezzi | MB brotli 11 |', '|---|---|---|',
    ...dimensioni.map((d) => `| ${d.nome} | ${MB(d.grezzi)} | ${MB(d.brotli)} |`),
    `| **Primo uso (primi tre gruppi)** | **${MB(iniziale.reduce((s, d) => s + d.grezzi, 0))}** | **${MB(iniziale.reduce((s, d) => s + d.brotli, 0))}** |`, '',
    '## Avvio a freddo del worker (mediana di 5)', '', `| ${Object.keys(m.avvii[0]).join(' | ')} |`, `|${'---|'.repeat(Object.keys(m.avvii[0]).length)}`,
    `| ${Object.keys(m.avvii[0]).map((k) => `${mediana(m.avvii.map((a) => a[k]))} ms`).join(' | ')} |`, '',
    '## Esecuzione, dalla pagina alla pagina', '', '| Estensione | Worker nuovo (avvio compreso) | Prima, interprete pronto | Successive, interprete riusato | Successive, moduli inkex ricaricati |', '|---|---|---|---|---|',
    ...m.estensioni.map((e) => `| ${e.file} | ${r(e.compresoAvvio)} ms | ${r(e.primaMs)} ms | ${r(mediana(e.riusa))} ms | ${r(mediana(e.purga))} ms |`), '',
    `Documento di 5000 rettangoli (${MB(m.grande.byte)} MB), color_negative: ${m.grande.ms.map(r).join(', ')} ms.`, '',
    `Annullamento: ${r(m.tempoAnnulla)} ms per fermare; ${r(m.dopoAnnulla)} ms per l'esecuzione seguente, che riavvia l'interprete.`, '',
    '## Memoria', '', `- heap WebAssembly dopo l'avvio: ${MB(m.memoria.wasmDopoAvvio)} MB; dopo il documento grande e 100 esecuzioni: ${MB(m.memoria.wasmDopo100)} MB`,
    `- worker intero secondo \`measureUserAgentSpecificMemory\`: ${MB(m.memoria.workerTotale)} MB (pagina e worker: ${MB(m.memoria.paginaTotale)} MB). È meno del solo heap: il browser conta la memoria in altro modo, quindi come stima vale lo heap`, '',
  ];
  scrivi('misure.md', righe.join('\n'));
  console.log(righe.slice(4).join('\n'));
});

test('pagina dimostrativa: Pyodide parte solo al primo uso', async ({ page }) => {
  test.setTimeout(90_000);
  const scaricati = [];
  page.context().on('request', (r) => { if (r.url().includes('/runtime/')) scaricati.push(r.url()); });
  await page.waitForTimeout(500);
  expect(scaricati, 'nessun file di Pyodide prima del primo uso').toEqual([]);
  await page.locator('#estensione').dispatchEvent('pointerdown');
  await expect(page.locator('#estensione option')).toHaveCount(132, { timeout: 60_000 });
  await page.selectOption('#estensione', 'fractalize.inx');
  await page.fill('#selezione', 'aperto chiuso');
  await page.fill('#parametri [name=smooth]', '3');
  await page.click('text=Esegui');
  await expect(page.locator('#stato')).toContainText('codice 0');
  await page.screenshot({ path: join(prove, 'pagina.png') });
});

test('galleria prima e dopo', async ({ page }) => {
  test.setTimeout(90_000);
  await page.evaluate(async () => {
    const svg = await (await fetch('svg/semplice.svg')).text();
    const lista = [['', []], ['color_negative', []], ['fractalize', ['aperto', 'chiuso']], ['render_barcode_qrcode', []], ['patternalongpath', ['stella', 'aperto']], ['voronoi_fill', ['rettangolo']], ['text_uppercase', []], ['render_gears', []], ['convert2dashes', []], ['long_shadow', ['chiuso']], ['frame', ['cerchio']], ['hershey', ['testo']]];
    document.body.innerHTML = '<main id="g" style="grid-template-columns:repeat(4,1fr)"></main>';
    for (const [nome, selezione] of lista) {
      const r = nome ? await eseguiEstensione(nome, { selezione }, svg) : { svgUscita: svg, codiceUscita: 0 };
      const f = document.createElement('figure'), i = new Image();
      i.src = URL.createObjectURL(new Blob([r.svgUscita || svg], { type: 'image/svg+xml' }));
      f.append(i, `${nome || 'originale'} (codice ${r.codiceUscita}${r.svgUscita ? '' : ', invariato'})`);
      document.getElementById('g').append(f);
      await i.decode();
    }
  });
  await page.screenshot({ path: join(prove, 'galleria.png'), fullPage: true });
});

test('uno script fermo in inkex.command puo\' aspettare una risposta asincrona', async ({ page }) => {
  test.setTimeout(90_000);
  // Finto Inkscape che risponde dopo 150 ms con un riquadro: dimostra il meccanismo per i 12 script che lo richiamano.
  const r = await page.evaluate(async () => (await ponte.chiedi('python', { codice: `
import json, ponte, inkex.command as c
from pyodide.ffi import run_sync
from pyodide.code import run_js
def finto(program, *a, **k):
    run_sync(run_js("new Promise((ok) => setTimeout(ok, 150))"))
    return b"10\\n20\\n30\\n8\\n"
finto._spia = True
c._call = finto
svg = b'<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"><text id="t" x="1" y="9">a</text></svg>'
r = json.loads(ponte.esegui(json.dumps({"estensione": "frame.inx", "selezione": ["t"]}), svg))
json.dumps([r["codiceUscita"], r["tempoMs"], open("/tmp/uscita").read()])` })).risultato);
  const [codice, ms, svg] = JSON.parse(r);
  expect(codice).toBe(0);
  expect(ms).toBeGreaterThan(149);
  expect(svg).toMatch(/width="30\.(6|59)/); // 30 + 2% di margine predefinito: il riquadro finto e' arrivato allo script
});

test('suite di test di upstream dentro Pyodide', async ({ page }) => {
  test.skip(!process.env.SUITE_UPSTREAM, 'SUITE_UPSTREAM=1 per eseguirla');
  test.setTimeout(400_000);
  expect(existsSync(join(RUNTIME, 'prove-upstream.zip')), 'PROVE_UPSTREAM=1 bash prepara.sh').toBe(true);
  const uscita = await page.evaluate(async () => (await ponte.chiedi('python', {
    pacchetti: ['pytest', 'pygments', 'pillow', 'packaging', 'pyparsing', 'scour', 'pyserial'], archivi: [['prove-upstream.zip', '/estensioni']],
    codice: `
import contextlib, io, os, pytest
os.chdir('/estensioni')
b = io.StringIO()
with contextlib.redirect_stdout(b), contextlib.redirect_stderr(b):
    pytest.main(['tests', '-q', '-p', 'no:cacheprovider', '--tb=line', '-rfE', '--disable-warnings', '--show-capture=no',
                 *('--ignore=tests/test_inkex_gui%s.py' % s for s in ('', '_asyncme', '_listview', '_pixmaps'))])
b.getvalue()`,
  })).risultato);
  scrivi('suite-upstream.log', uscita);
  const [, falliti, passati] = /(\d+) failed, (\d+) passed/.exec(uscita);
  console.log(`  suite di upstream: ${passati} passati, ${falliti} falliti`);
  expect(Number(passati)).toBeGreaterThanOrEqual(1410);
});
