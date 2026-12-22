// Fluidita' durante un'azione (per esempio lo scorrimento di una lista). Tre misure indipendenti:
//
//   raf        Ritmo di requestAnimationFrame: quanto e' libero il thread principale. NON e' il ritmo di GTK:
//              una pagina ferma segna 60. Utile per gli scatti (fotogrammi oltre 50 e 100 ms), perche' il
//              wasm gira sullo stesso thread.
//   contenuto  Fotogrammi in cui il DOM dentro le superfici e' cambiato (MutationObserver raggruppato con
//              document.timeline.currentTime, che e' costante dentro un fotogramma). broadway.js applica ogni
//              aggiornamento in una sola callback rAF, quindi con GTK un gruppo = un aggiornamento.
//              E' LA MISURA DA RIPORTARE per l'obiettivo dei 20 fps. Conta anche cambiamenti non dovuti
//              all'azione (cursore lampeggiante, animazioni). Non vede chi disegna su <canvas>.
//   disegnati  Eventi DrawFrame del compositor (tracing CDP): fotogrammi con pixel cambiati davvero.
//              Vale anche per <canvas>. Dovrebbe essere vicino a `contenuto`.
//
// Limiti: headless non ha uno schermo; il vsync e' simulato a 60 Hz e la GPU e' SwiftShader (CPU), quindi il
// tetto e' 60 e la composizione costa piu' che su un PC con GPU. Il ritmo di ingresso limita quello di uscita:
// GTK si ridisegna solo se riceve eventi. `ingressiAlSecondo` conta quelli arrivati alla pagina; se
// `limitatoDagliIngressi` e' vero il valore di `contenuto` e' solo un minimo. Playwright spegne il rallentamento
// delle schede in secondo piano. Una macchina carica abbassa tutto.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { apriIndirizzo, attesa, caricaEAspetta, eseguitoDirettamente, lanciaBrowser, leggiArgomenti, mediana, nuovaPagina, percentile } from './comune.mjs';

const r1 = (x) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 10) / 10);

/** Statistiche da istanti (ms) dentro [inizio, fine]; i vuoti iniziale e finale contano come intervalli se superano 50 ms. */
export function riassumi(istanti, inizio, fine) {
  const t = istanti.filter((x) => x >= inizio && x <= fine);
  const gaps = t.slice(1).map((x, i) => x - t[i]);
  const bordi = t.length ? [t[0] - inizio, fine - t.at(-1)] : [fine - inizio];
  gaps.push(...bordi.filter((g) => g > 50));
  return {
    fotogrammi: t.length,
    fpsMedi: r1((t.length * 1000) / (fine - inizio)),
    fpsP5: r1(1000 / percentile(gaps, 95)), // il 5% dei fotogrammi e' piu' lento di cosi'
    intervalloMedianoMs: r1(mediana(gaps)),
    intervalloMaxMs: r1(Math.max(...gaps)),
    oltre50ms: gaps.filter((g) => g > 50).length,
    oltre100ms: gaps.filter((g) => g > 100).length,
  };
}

/**
 * Ripete `azione(i)` finche' non passano `durataMs`. La pagina deve venire da nuovaPagina().
 * traccia: false spegne la terza misura (serve anche se un altro tracing e' gia' attivo).
 */
export async function misuraFps(page, azione, durataMs = 5000, { traccia = true } = {}) {
  const browser = page.context().browser();
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Performance.enable');
  const contatori = async () => Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map((m) => [m.name, m.value]));
  if (traccia) await browser.startTracing(page, { categories: ['disabled-by-default-devtools.timeline.frame', 'blink.user_timing'] });
  const prima = await contatori();

  await page.evaluate(() => {
    const s = { raf: [], contenuto: [], mutazioni: 0, eventi: 0, attivo: true };
    globalThis.__fps = s;
    const passo = (t) => { if (s.attivo) { s.raf.push(t); requestAnimationFrame(passo); } };
    const dentro = (n) => {
      while (n && n.parentNode !== document.body) n = n.parentNode;
      return n?.tagName === 'DIV';
    };
    s.osservatore = new MutationObserver((lista) => {
      const utili = lista.filter((m) => dentro(m.target)
        || (m.target === document.body && [...m.addedNodes, ...m.removedNodes].some((n) => n.tagName === 'DIV'))).length;
      if (!utili) return;
      s.mutazioni += utili;
      const t = document.timeline.currentTime;
      if (s.contenuto.at(-1) !== t) s.contenuto.push(t);
    });
    s.osservatore.observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true });
    // Solo ascolto: quanti eventi di ingresso arrivano davvero (Chromium ne fonde alcuni)
    s.conta = () => { s.eventi++; };
    for (const t of ['wheel', 'keydown', 'mousedown', 'mousemove']) addEventListener(t, s.conta, { capture: true, passive: true });
    requestAnimationFrame(passo);
    performance.mark('misura-inizio');
    s.inizio = performance.now();
  });

  let azioni = 0;
  const start = performance.now();
  while (performance.now() - start < durataMs) await azione(azioni++);

  const d = await page.evaluate(() => {
    const s = globalThis.__fps;
    s.attivo = false;
    s.osservatore.disconnect();
    for (const t of ['wheel', 'keydown', 'mousedown', 'mousemove']) removeEventListener(t, s.conta, { capture: true });
    performance.mark('misura-fine');
    return { raf: s.raf, contenuto: s.contenuto, mutazioni: s.mutazioni, eventi: s.eventi, inizio: s.inizio, fine: performance.now() };
  });
  const dopo = await contatori();
  const durata = d.fine - d.inizio;
  await azione.concludi?.();

  const contenuto = { ...riassumi(d.contenuto, d.inizio, d.fine), mutazioni: d.mutazioni };
  const ingressiAlSecondo = r1((d.eventi * 1000) / durata);

  let disegnati = null;
  if (traccia) {
    const eventi = JSON.parse((await browser.stopTracing()).toString()).traceEvents;
    const marca = (nome) => eventi.find((e) => e.name === nome)?.ts;
    const [a, b] = [marca('misura-inizio'), marca('misura-fine')];
    if (a && b) disegnati = riassumi(eventi.filter((e) => e.name === 'DrawFrame').map((e) => e.ts / 1000).sort((x, y) => x - y), a / 1000, b / 1000);
  }
  await cdp.detach();
  return {
    durataMs: Math.round(durata),
    azioni,
    ingressiAlSecondo,
    // Vero se la pagina ha risposto a quasi ogni evento: il suo ritmo massimo puo' essere piu' alto
    limitatoDagliIngressi: contenuto.fotogrammi > 0 && contenuto.fpsMedi > 0.85 * ingressiAlSecondo,
    raf: riassumi(d.raf, d.inizio, d.fine),
    contenuto,
    disegnati,
    // Quota di tempo in cui il thread principale lavorava, e quota spesa in JS e wasm
    threadPrincipale: {
      occupato: r1(((dopo.TaskDuration - prima.TaskDuration) * 1e5) / durata),
      script: r1(((dopo.ScriptDuration - prima.ScriptDuration) * 1e5) / durata),
      unita: '%',
    },
  };
}

/**
 * Azione pronta: rotella su un punto, `alSecondo` scatti. Ogni `inverti` scatti cambia verso, per non fermarsi in
 * fondo alla lista. page.mouse.wheel ritorna solo dopo circa due fotogrammi: aspettandola si resta a 20 scatti al
 * secondo e si misura Playwright, non la pagina. Percio' si spedisce a cadenza fissa, con al piu' 6 scatti in volo.
 */
export function rotella(page, x, y, { dy = 100, alSecondo = 60, inverti = Infinity } = {}) {
  const inVolo = new Set();
  let prossimo;
  const azione = async (i) => {
    if (i === 0) { await page.mouse.move(x, y); prossimo = performance.now(); }
    if (inVolo.size >= 6) await Promise.race(inVolo);
    const p = page.mouse.wheel(0, Math.floor(i / inverti) % 2 ? -dy : dy);
    inVolo.add(p);
    p.catch(() => {}).finally(() => inVolo.delete(p));
    prossimo = Math.max(prossimo + 1000 / alSecondo, performance.now() - 50); // recupera i ritardi brevi dei timer
    await attesa(Math.max(0, prossimo - performance.now()));
  };
  azione.concludi = () => Promise.all(inVolo);
  return azione;
}

export function rigaFps(r) {
  const f = (nome, m) => (m ? `${nome} ${m.fpsMedi} fps (p5 ${m.fpsP5}, >50ms ${m.oltre50ms}, >100ms ${m.oltre100ms})` : `${nome} n.d.`);
  return `${f('contenuto', r.contenuto)}; ${f('disegnati', r.disegnati)}; ${f('rAF', r.raf)}; ingressi ricevuti ${r.ingressiAlSecondo}/s${r.limitatoDagliIngressi ? ' (LIMITE)' : ''}; thread occupato ${r.threadPrincipale.occupato}%`;
}

if (eseguitoDirettamente(import.meta.url)) {
  const { indirizzo, opzioni } = leggiArgomenti({
    x: { type: 'string', default: '200' }, y: { type: 'string', default: '300' }, dy: { type: 'string', default: '100' },
    'al-secondo': { type: 'string', default: '60' }, inverti: { type: 'string', default: 'Infinity' }, durata: { type: 'string', default: '10' },
  });
  const sito = await apriIndirizzo(indirizzo, opzioni);
  const browser = await lanciaBrowser(opzioni);
  try {
    const page = await nuovaPagina(browser, opzioni);
    await caricaEAspetta(page, sito.url, opzioni.pronto);
    await attesa(1000);
    const azione = rotella(page, Number(opzioni.x), Number(opzioni.y), { dy: Number(opzioni.dy), alSecondo: Number(opzioni['al-secondo']), inverti: Number(opzioni.inverti) });
    const r = await misuraFps(page, azione, Number(opzioni.durata) * 1000);
    await page.screenshot({ path: join(opzioni.uscita, 'fps.png') });
    writeFileSync(join(opzioni.uscita, 'fps.json'), JSON.stringify(r, null, 2) + '\n');
    console.log(rigaFps(r));
  } finally {
    await browser.close();
    sito.chiudi();
  }
}
