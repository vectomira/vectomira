// Sessione automatica (criterio 3 del brief: 10 minuti senza crash ne' abort). Ripete il ciclo di azioni di un
// file JSON (formato in README.md) con mouse e tastiera veri di Playwright. Esito FAIL se:
//   - la pagina non arriva al segnale di pronto o il processo cade (`crash`);
//   - c'e' un'eccezione non gestita (`pageerror`, comprese le promesse rifiutate) o un alert(): broadway.js lo
//     usa per gli errori di protocollo;
//   - una riga di console corrisponde a uno schema di errore;
//   - un'azione non si chiude entro `timeoutAzioneMs` (thread principale bloccato);
//   - la sessione dura meno del richiesto o non completa neanche un ciclo;
//   - alla fine requestAnimationFrame e' fermo, o la verifica finale non produce l'effetto atteso (caso
//     "pagina viva ma GTK fermo", che rAF da solo non vede).
// Si ferma al primo errore, salvo `continua`. Limiti: PASS dice che nulla e' caduto e che l'app risponde alla fine,
// non che ogni azione abbia fatto la cosa giusta: per quello servono i test dei singoli criteri.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { apriIndirizzo, attesa, caricaEAspetta, entro, eseguitoDirettamente, lanciaBrowser, leggiArgomenti, mib, nuovaPagina } from './comune.mjs';
import { avviaCampionatore } from './memoria.mjs';

export const SCHEMI_ERRORE = ['\\babort(ed)?\\b', 'Aborted\\(', 'RuntimeError', 'unreachable', 'SuspendError',
  'table index is out of bounds', 'memory access out of bounds', 'indirect call', 'null function', 'signature mismatch',
  'Maximum call stack', 'out of memory'];
const SCHEMA_AVVISI = /CRITICAL|WARNING/;

export async function eseguiAzione(page, a) {
  const m = page.mouse;
  switch (a.tipo) {
    case 'click': return m.click(a.x, a.y, { button: a.tasto ?? 'left', clickCount: a.volte ?? 1, delay: a.durataMs ?? 40 });
    case 'muovi': return m.move(a.x, a.y, { steps: a.passi ?? 5 });
    case 'trascina':
      await m.move(a.x, a.y); await m.down();
      await m.move(a.x2, a.y2, { steps: a.passi ?? 15 });
      return m.up();
    case 'rotella':
      await m.move(a.x, a.y);
      for (let i = 0; i < (a.volte ?? 1); i++) { await m.wheel(a.dx ?? 0, a.dy ?? 100); await attesa(a.pausaMs ?? 30); }
      return undefined;
    case 'scrivi': return page.keyboard.type(a.testo, { delay: a.pausaMs ?? 40 });
    case 'tasto': // nome Playwright: "Escape", "Control+a"
      for (let i = 0; i < (a.volte ?? 1); i++) await page.keyboard.press(a.tasto, { delay: 30 });
      return undefined;
    case 'attesa': return attesa(a.ms);
    default: throw new Error(`azione sconosciuta: ${a.tipo}`);
  }
}

/**
 * Esegue `verifica.azioni` e controlla che producano un effetto. Modi, in ordine di affidabilita':
 *   console  una nuova riga di console corrisponde all'espressione regolare
 *   js       il valore dell'espressione cambia
 *   area     {x,y,width,height}: i pixel cambiano (scegliere un'area senza cursore lampeggiante)
 *   nessuno  il DOM delle superfici cambia piu' di quanto cambi da solo in un tempo uguale
 */
async function verificaEffetto(page, verifica, righe) {
  const azioni = verifica.azioni ?? [];
  const esegui = async () => { for (const a of azioni) await eseguiAzione(page, a); };
  const limite = verifica.timeoutMs ?? 5000;
  const finoA = async (f) => {
    for (const t = Date.now(); Date.now() - t < limite; await attesa(100)) if (await f()) return true;
    return false;
  };
  if (verifica.console) {
    const da = righe.length, re = new RegExp(verifica.console);
    await esegui();
    return { modo: 'console', ok: await finoA(() => righe.slice(da).some((r) => re.test(r))) };
  }
  if (verifica.js) {
    const leggi = () => page.evaluate(verifica.js).then((v) => JSON.stringify(v));
    const prima = await leggi();
    await esegui();
    return { modo: 'js', ok: await finoA(async () => (await leggi()) !== prima), prima, dopo: await leggi() };
  }
  if (verifica.area) {
    const foto = () => page.screenshot({ clip: verifica.area });
    const prima = await foto();
    await esegui();
    return { modo: 'area', ok: await finoA(async () => !(await foto()).equals(prima)) };
  }
  const conta = () => page.evaluate(() => {
    const n = globalThis.__effetto?.n ?? 0;
    globalThis.__effetto?.o.disconnect();
    const s = globalThis.__effetto = { n: 0 };
    s.o = new MutationObserver((l) => { s.n += l.length; });
    for (const d of __misure.superfici()) s.o.observe(d, { subtree: true, childList: true, attributes: true });
    return n;
  });
  await conta();
  const t = Date.now();
  await esegui();
  await attesa(1000);
  const durata = Date.now() - t, conAzione = await conta();
  await attesa(durata);
  const aRiposo = await conta();
  return { modo: 'mutazioni', ok: conAzione > aRiposo, conAzione, aRiposo };
}

/** `gancio(page)` serve a valida.mjs per provocare guasti dall'esterno. */
export async function eseguiSessione(url, config, {
  minuti = 10, cartella, continua = false, campioneMs = 30_000, fotoMs = 60_000, vista = config.vista, pronto, wasmJs, gancio, ...lancio
} = {}) {
  mkdirSync(cartella, { recursive: true });
  const schemi = (config.schemiErrore ?? SCHEMI_ERRORE).map((s) => new RegExp(s, 'i'));
  const ignora = (config.ignora ?? []).map((s) => new RegExp(s));
  const timeoutAzione = config.timeoutAzioneMs ?? 30_000;
  const errori = [], avvisi = [], righe = [], foto = [];
  const start = Date.now();
  const secondi = () => Math.round((Date.now() - start) / 100) / 10;
  const errore = (tipo, testo) => { if (!ignora.some((r) => r.test(testo))) errori.push({ secondi: secondi(), tipo, testo: testo.slice(0, 2000) }); };
  const fermarsi = () => errori.length > 0 && !continua;

  const browser = await lanciaBrowser(lancio);
  let cicli = 0, azioni = 0, durataMs = 0, memoria = [], reattivita = null, prontoMs = null, caduta = false;
  try {
    const page = await nuovaPagina(browser, { vista });
    page.on('console', (m) => {
      const t = m.text();
      righe.push(t);
      if (schemi.some((r) => r.test(t))) errore('console', t);
      else if (SCHEMA_AVVISI.test(t)) avvisi.push({ secondi: secondi(), testo: t.slice(0, 500) });
    });
    page.on('pageerror', (e) => errore('pageerror', String(e?.stack ?? e)));
    page.on('crash', () => { caduta = true; errore('crash', 'il processo di rendering e\' caduto'); });
    page.on('dialog', (d) => { errore('dialog', `${d.type()}: ${d.message()}`); d.dismiss().catch(() => {}); });
    browser.on('disconnected', () => { if (!durataMs) { caduta = true; errore('crash', 'il browser si e\' chiuso'); } });

    const scatta = async (nome) => {
      try {
        await page.screenshot({ path: join(cartella, nome), timeout: 30_000 });
        foto.push(nome);
      } catch (e) { avvisi.push({ secondi: secondi(), testo: `screenshot ${nome}: ${e.message.split('\n')[0]}` }); }
    };

    let sessione = 0;
    try {
      prontoMs = Math.round(await caricaEAspetta(page, url, { ...config.pronto, ...pulisci(pronto) }));
      sessione = Date.now();
    } catch (e) { errore('avvio', e.message); }

    if (sessione) {
      const campionatore = avviaCampionatore(page, join(cartella, 'memoria.csv'), { intervalloMs: campioneMs, wasmJs: wasmJs ?? config.wasmJs });
      gancio?.(page)?.catch(() => {}); // non attesa: dopo Page.crash la chiamata CDP puo' non chiudersi mai
      const fine = sessione + minuti * 60_000;
      let prossimaFoto = sessione, minuto = 0;
      const passo = async (a) => {
        try {
          await entro(eseguiAzione(page, a), timeoutAzione + (a.ms ?? 0), `azione ${JSON.stringify(a)}`);
          azioni++;
        } catch (e) { if (!caduta) errore('azione', e.message); throw e; }
      };
      try {
        for (const a of config.preparazione ?? []) await passo(a);
        esterno: while (Date.now() < fine) {
          for (const a of config.ciclo) {
            if (fermarsi() || caduta || Date.now() >= fine) break esterno;
            if (Date.now() >= prossimaFoto) {
              await scatta(`minuto-${String(minuto++).padStart(2, '0')}.png`);
              prossimaFoto += fotoMs;
            }
            await passo(a);
          }
          cicli++;
        }
      } catch { /* gia' registrato: dopo un'azione appesa la pagina non e' piu' affidabile */ }
      await attesa(500); // messaggi in arrivo dopo l'ultimo errore
      durataMs = Date.now() - sessione;

      const bloccata = errori.some((e) => e.tipo === 'azione');
      if (!caduta) {
        try {
          const raf = await entro(page.evaluate(() => new Promise((ok) => {
            let n = 0;
            const f = () => { n++; requestAnimationFrame(f); };
            requestAnimationFrame(f);
            setTimeout(() => ok(n), 1000);
          })), bloccata ? 5000 : 15_000, 'contatore rAF a fine sessione');
          if (raf === 0) errore('reattivita', 'requestAnimationFrame fermo');
          const effetto = config.verificaFinale ? await entro(verificaEffetto(page, config.verificaFinale, righe), 60_000, 'verifica finale') : null;
          if (effetto && !effetto.ok) errore('reattivita', `la verifica finale non ha avuto effetto: ${JSON.stringify(effetto)}`);
          if (!effetto) avvisi.push({ secondi: secondi(), testo: 'nessuna verificaFinale nella configurazione: la reattivita\' dell\'app non e\' provata' });
          reattivita = { rafInUnSecondo: raf, effetto };
          await scatta('fine.png');
        } catch (e) { errore('reattivita', e.message); }
      }
      if (!errori.length && durataMs < minuti * 60_000) errore('durata', `durata ${durataMs} ms, richiesti ${minuti * 60_000}`);
      if (!errori.length && cicli === 0) errore('durata', 'nessun ciclo completato: allungare la sessione o accorciare il ciclo');
      memoria = await campionatore.ferma({ ultimo: !caduta }).catch((e) => { avvisi.push({ secondi: secondi(), testo: `memoria: ${e.message}` }); return campionatore.campioni; });
    }
  } finally {
    durataMs ||= 1;
    // Una scheda in ciclo infinito puo' rallentare la chiusura: non deve bloccare il rapporto
    await entro(browser.close(), 20_000, 'chiusura del browser').catch((e) => avvisi.push({ secondi: secondi(), testo: e.message }));
  }

  const buoni = memoria.filter((c) => c.processo_privata != null);
  const r = {
    esito: errori.length ? 'FAIL' : 'PASS', url, minutiRichiesti: minuti, durataSecondi: Math.round(durataMs / 1000), prontoMs, cicli, azioni,
    errori, reattivita,
    memoria: buoni.length ? { campioni: buoni.length, primo: buoni[0], ultimo: buoni.at(-1), piccoProcesso: Math.max(...buoni.map((c) => c.processo_privata)) } : null,
    avvisi, foto,
  };
  writeFileSync(join(cartella, 'rapporto.json'), JSON.stringify(r, null, 2) + '\n');
  writeFileSync(join(cartella, 'rapporto.txt'), testoRapporto(r));
  writeFileSync(join(cartella, 'console.log'), righe.join('\n') + '\n');
  return r;
}

const pulisci = (o) => Object.fromEntries(Object.entries(o ?? {}).filter(([, v]) => v != null));

export function testoRapporto(r) {
  const m = r.memoria, elenco = (v) => v.slice(0, 20).map((e) => `  ${e.secondi} s${e.tipo ? ` [${e.tipo}]` : ''} ${e.testo}`);
  return [
    `ESITO: ${r.esito}`, `Pagina: ${r.url}`,
    `Durata: ${r.durataSecondi} s su ${r.minutiRichiesti * 60} richiesti; pronto dopo ${r.prontoMs ?? 'n.d.'} ms; ${r.cicli} cicli, ${r.azioni} azioni`,
    `Reattivita' finale: ${r.reattivita ? `${r.reattivita.rafInUnSecondo} rAF in 1 s, effetto ${r.reattivita.effetto ? `${r.reattivita.effetto.ok ? 'visto' : 'ASSENTE'} (${r.reattivita.effetto.modo})` : 'non verificato'}` : 'non misurata'}`,
    m ? `Memoria del processo: ${mib(m.primo.processo_privata)} all'inizio, ${mib(m.ultimo.processo_privata)} alla fine, picco ${mib(m.piccoProcesso)}; wasm ${mib(m.primo.wasm)} -> ${mib(m.ultimo.wasm)} (${m.campioni} campioni)` : 'Memoria: n.d.',
    `Errori: ${r.errori.length}`, ...elenco(r.errori),
    `Avvisi: ${r.avvisi.length}`, ...elenco(r.avvisi), '',
  ].join('\n');
}

if (eseguitoDirettamente(import.meta.url)) {
  const { indirizzo, opzioni } = leggiArgomenti({
    azioni: { type: 'string' }, minuti: { type: 'string', default: '10' }, continua: { type: 'boolean', default: false },
    'wasm-js': { type: 'string' },
  });
  if (!opzioni.azioni) throw new Error('manca --azioni file.json');
  const config = JSON.parse(readFileSync(opzioni.azioni, 'utf8'));
  const sito = await apriIndirizzo(indirizzo ?? config.indirizzo, opzioni);
  try {
    const r = await eseguiSessione(sito.url, config, {
      ...opzioni, vista: config.vista ?? opzioni.vista, minuti: Number(opzioni.minuti), wasmJs: opzioni['wasm-js'], cartella: join(opzioni.uscita, 'sessione'),
    });
    console.log(testoRapporto(r));
    process.exitCode = r.esito === 'PASS' ? 0 : 1;
  } finally {
    sito.chiudi();
  }
}
