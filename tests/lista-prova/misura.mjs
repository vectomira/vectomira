// Misura lo scorrimento di demo/lista-prova. Usato da ../lista-prova.spec.mjs e da riga di comando:
//   node tests/lista-prova/misura.mjs ETICHETTA [--larghezza 1280 --altezza 720] [--headed]
//        [--senza-limite] [--profilo] [--giri N] [--secondi 10] [--varianti CARTELLA,CARTELLA...]
// --varianti serve per confrontare build diverse a parita' di carico della macchina: a ogni giro le misura
// una dopo l'altra. Ogni cartella sostituisce demo/lista-prova/dist/ e contiene anche gtk-shell.js.
// I tre ritmi (contenuto, disegnati, raf) vengono da tests/misure/fps.mjs; qui si aggiungono il
// ritmo di GTK, il traffico verso broadway.js e il carico della macchina.
import { chromium } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { cpus } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { startServer } from '../../demo/serve.mjs';
import { attesa, nuovaPagina } from '../misure/comune.mjs';
import { misuraFps } from '../misure/fps.mjs';
import { analizza } from './profilo.mjs';

export const PROVE = fileURLToPath(new URL('../../prove/fase3/scorrimento/', import.meta.url));
const r1 = (x) => Math.round(x * 10) / 10;
const cpuMacchina = () => cpus().reduce((s, c) => {
  const t = Object.values(c.times).reduce((a, b) => a + b, 0);
  return { fermo: s.fermo + c.times.idle, totale: s.totale + t };
}, { fermo: 0, totale: 0 });

// Contatori nella pagina, attorno alle funzioni di gtk-shell.js e broadway.js
function contatori() {
  const c = globalThis.__lista = { messaggi: 0, byte: 0, texture: 0, byteTexture: 0, ricezioneMs: 0, applicazioneMs: 0, rotella: 0 };
  addEventListener('wheel', () => c.rotella++, { capture: true, passive: true });
  globalThis.__applicazioni = [];
  const page = globalThis.gtkBroadwayPage, receive = page.receive;
  page.receive = function (buffer) {
    c.messaggi++;
    c.byte += buffer.byteLength;
    const t = performance.now();
    receive.call(page, buffer);
    c.ricezioneMs += performance.now() - t;
  };
  for (const nome of ['Texture', 'PixelTexture']) { // PNG prima della patch 0012 di GTK, pixel dopo
    const Vera = globalThis[nome];
    if (Vera) globalThis[nome] = function (id, data, ...altro) {
      c.texture++;
      c.byteTexture += data.byteLength;
      return new Vera(id, data, ...altro);
    };
  }
  const applica = globalThis.handleDisplayCommands;
  globalThis.handleDisplayCommands = function (cmds) {
    const t = performance.now();
    __applicazioni.push(t);
    applica(cmds);
    c.applicazioneMs += performance.now() - t;
  };
}

/** Ritmo sullo schermo mentre la lista si muove: le pause fra una raffica e l'altra (oltre 150 ms) non contano. */
function fpsInMoto(istanti) {
  const v = istanti.slice(1).map((t, i) => t - istanti[i]).filter((x) => x <= 150);
  return v.length ? r1((v.length * 1000) / v.reduce((a, b) => a + b, 0)) : 0;
}

/** Un evento di rotella ogni 16 ms, senza attendere ciascuno (attenderlo li ridurrebbe a circa 20 al secondo). */
function costante(page) {
  let prossimo = performance.now();
  return async () => {
    page.mouse.wheel(0, 100).catch(() => {});
    prossimo += 16;
    await attesa(Math.max(0, prossimo - performance.now()));
  };
}

/** Dieci eventi quasi insieme, poi 400 ms di pausa. */
function raffiche(page) {
  return async () => {
    for (let i = 0; i < 10; i++) page.mouse.wheel(0, 100).catch(() => {});
    await attesa(400);
  };
}

export async function misura({ larghezza = 1280, altezza = 720, headed = false, senzaLimite = false, profilo = false, secondi = 10, serie = ['costante', 'raffiche'], schermata, dist } = {}) {
  const srv = await startServer({ port: 0 });
  const args = senzaLimite ? ['--disable-frame-rate-limit', '--disable-gpu-vsync'] : [];
  const browser = await chromium.launch({ headless: !headed, args });
  const log = [], errori = [], esiti = [];
  try {
    const page = await nuovaPagina(browser, { vista: { width: larghezza, height: altezza } });
    page.on('console', (m) => log.push(m.text()));
    page.on('pageerror', (e) => errori.push(String(e)));
    if (dist) {
      await page.route('**/lista-prova/dist/*', (r) => r.fulfill({ path: join(dist, basename(new URL(r.request().url()).pathname)) }));
      await page.route('**/gtk-shell.js', (r) => r.fulfill({ path: join(dist, 'gtk-shell.js') }));
    }
    await page.goto(`${srv.url}/demo/lista-prova/`);
    for (const fine = performance.now() + 60_000; !log.includes('STATO pronto');) {
      if (errori.length || log.some((l) => l.includes('Aborted(')) || performance.now() > fine) throw new Error(`lista non pronta: ${errori[0] ?? log.at(-1)}`);
      await attesa(50);
    }
    await page.evaluate(contatori);
    await page.mouse.move(larghezza / 2, altezza / 2);
    await attesa(2000);
    const cdp = await page.context().newCDPSession(page);

    for (const nome of serie) {
      const da = log.length;
      const prima = await page.evaluate(() => { __applicazioni.length = 0; return { ...__lista }; });
      const cpu0 = cpuMacchina();
      if (profilo) {
        await cdp.send('Profiler.enable');
        await cdp.send('Profiler.setSamplingInterval', { interval: 500 });
        await cdp.send('Profiler.start');
      }
      const scatto = (nome === 'costante' ? costante : raffiche)(page);
      // Le righe di GTK valgono fino all'ultimo scatto: chiudere il tracing puo' durare secondi, a lista ferma
      let a = da;
      const f = await misuraFps(page, async (i) => { await scatto(i); a = log.length; }, secondi * 1000, { traccia: !profilo });
      const dati = profilo ? (await cdp.send('Profiler.stop')).profile : null;
      const cpu1 = cpuMacchina();
      const dopo = await page.evaluate(() => ({ ...__lista }));
      const vive = await page.evaluate(() => ({ texture: Object.keys(textures).length, wasm: HEAPU8.length }));
      const istanti = await page.evaluate(() => __applicazioni);
      const d = Object.fromEntries(Object.keys(dopo).map((k) => [k, dopo[k] - prima[k]]));
      const s = f.durataMs / 1000;
      // La prima riga copre anche il tempo prima dello scorrimento
      const gtk = log.slice(da, a).map((l) => l.match(/^STATO fps_gtk=([\d.]+) scostamento=(\d+)/)).filter(Boolean).slice(1);
      const fps = gtk.map((m) => Number(m[1]));
      esiti.push({
        variante: dist ? basename(dist) : 'dist', serie: nome, larghezza, altezza, headed, senzaLimite,
        gtkMedi: r1(fps.reduce((a, b) => a + b, 0) / fps.length), gtkMin: Math.min(...fps),
        inMoto: fpsInMoto(istanti), rotellaAlSecondo: r1(d.rotella / s),
        pixelAlSecondo: Math.round((gtk.at(-1)[2] - gtk[0][2]) / (gtk.length - 1)),
        messaggiAlSecondo: r1(d.messaggi / s), kBAlSecondo: r1(d.byte / s / 1024),
        textureAlSecondo: r1(d.texture / s), byteMedioTexture: Math.round(d.byteTexture / (d.texture || 1)),
        ricezioneMsAlSecondo: r1(d.ricezioneMs / s), applicazioneMsAlSecondo: r1(d.applicazioneMs / s),
        textureVive: vive.texture, MiBWasm: vive.wasm / 2 ** 20,
        cpuMacchina: r1(100 * (1 - (cpu1.fermo - cpu0.fermo) / (cpu1.totale - cpu0.totale))),
        fps: f, profilo: dati && analizza(dati),
      });
      if (nome === 'costante' && schermata) await page.screenshot({ path: schermata });
      await attesa(1500);
    }
  } finally {
    await browser.close();
    srv.server.closeAllConnections();
    srv.server.close();
  }
  return { esiti, log, errori };
}

export function riga(e) {
  const f = e.fps;
  return [e.variante, `${e.serie}${e.headed ? ' con finestra' : ''}${e.senzaLimite ? ' senza limite' : ''}`, `${e.larghezza}x${e.altezza}`,
    e.gtkMedi, e.gtkMin, e.inMoto, f.contenuto.fpsMedi, f.contenuto.fpsP5, f.raf.fpsMedi, `${f.raf.oltre50ms}/${f.raf.oltre100ms}`,
    e.pixelAlSecondo, e.messaggiAlSecondo, e.kBAlSecondo, e.textureAlSecondo, e.byteMedioTexture,
    `${f.threadPrincipale.occupato}%`, e.rotellaAlSecondo, `${e.cpuMacchina}%`].join(' | ');
}
export const TESTATA = 'variante | serie | vista | GTK medi | GTK min | in moto | schermo medi | schermo p5 | rAF | rAF >50/>100 ms | px/s | msg/s | kB/s | texture/s | byte/texture | thread princ. | rotella/s | CPU macchina';

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { values: v, positionals } = parseArgs({ allowPositionals: true, options: {
    larghezza: { type: 'string', default: '1280' }, altezza: { type: 'string', default: '720' }, secondi: { type: 'string', default: '10' },
    giri: { type: 'string', default: '1' }, headed: { type: 'boolean' }, 'senza-limite': { type: 'boolean' }, profilo: { type: 'boolean' }, varianti: { type: 'string' },
  } });
  const nome = positionals[0] ?? 'prova';
  mkdirSync(PROVE, { recursive: true });
  const tutti = [];
  console.log(TESTATA);
  for (let i = 0; i < Number(v.giri); i++) {
   for (const dist of v.varianti?.split(',') ?? [undefined]) {
    const { esiti, log, errori } = await misura({ dist, larghezza: Number(v.larghezza), altezza: Number(v.altezza), secondi: Number(v.secondi),
      headed: v.headed, senzaLimite: v['senza-limite'], profilo: v.profilo });
    tutti.push(...esiti);
    for (const e of esiti) console.log(riga(e));
    const strane = log.filter((l) => !l.startsWith('STATO'));
    if (errori.length || strane.length) console.log('ALTRE RIGHE', errori, strane.slice(0, 5));
   }
  }
  writeFileSync(join(PROVE, `${nome}.json`), JSON.stringify(tutti, null, 1) + '\n');
  if (v.profilo) for (const e of tutti) console.log(`\n${e.variante} ${e.serie}\n${e.profilo.testo}`);
}
