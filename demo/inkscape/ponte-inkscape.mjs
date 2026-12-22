// Collega Inkscape (page-process.cpp) al worker Pyodide di demo/estensioni-prova ("estensioni": la cartella, relativa a questo file).
// Contratto in src/extension/implementation/page-process.h. Il worker e Pyodide si scaricano alla prima estensione.
const TESTI = { en: {
  carico: 'Preparing Python extensions (first use only)…',
  fallito: 'The Python runtime for extensions could not be started. Check your connection and try again.',
  interrotto: 'The Python runtime stopped unexpectedly. Try again.',
  file: 'Files created by the extension:',
  pagina: 'The extension wants to open a page:',
  chiudi: 'Close',
}, zh: {
  carico: '正在准备 Python 扩展（仅首次使用时需要）…',
  fallito: '无法启动扩展所需的 Python 运行环境。请检查网络，然后重试。',
  interrotto: 'Python 运行环境意外停止，请重试。',
  file: '扩展创建的文件：',
  pagina: '扩展想打开一个网页：',
  chiudi: '关闭',
} };
const DATI = '/usr/share/inkscape/extensions', SCRIPT = '/estensioni'; // la stessa cartella nei due filesystem
const PAZIENZA_MS = 1000; // un'esecuzione annullata puo' finire da sola entro questo tempo, poi si termina il worker
const codifica = new TextEncoder(), decodifica = new TextDecoder();

export function installaPonte(Module, { lingua = document.documentElement.lang, estensioni = '../estensioni-prova/', radice = document.body } = {}) {
  const t = /^zh/i.test(lingua) ? TESTI.zh : TESTI.en, coda = [], registro = [];
  let ponte = null, corrente = null, pronto = false, attivo = false;
  const FS = () => Module.FS;

  const riquadro = document.createElement('div');
  riquadro.id = 'ink-estensioni';
  riquadro.dataset.pageUi = ''; // gtk-shell.js lascia qui i tasti
  // Il documento e' tutto di Broadway: gli eventi su questo riquadro non devono arrivargli
  for (const e of ['mousedown', 'mouseup', 'mousemove', 'pointerdown', 'pointerup', 'pointermove', 'touchstart', 'touchend', 'wheel', 'click', 'contextmenu']) {
    riquadro.addEventListener(e, (ev) => ev.stopPropagation());
  }
  radice.append(riquadro);

  function avviso(classe, ...figli) {
    const el = document.createElement('div');
    el.className = classe;
    el.setAttribute('role', 'status');
    el.append(...figli);
    riquadro.append(el);
    return el;
  }

  let barra = null;
  function mostraCaricamento(frazione) {
    if (!barra) {
      const p = document.createElement('progress');
      p.max = 1;
      barra = avviso('ink-carico', Object.assign(document.createElement('span'), { textContent: t.carico }), p);
      p.setAttribute('aria-label', t.carico);
    }
    barra.querySelector('progress').value = frazione;
  }
  const nascondiCaricamento = () => { barra?.remove(); barra = null; };

  function mostraEsiti({ fileCreati, collegamenti }) {
    if (!fileCreati.length && !collegamenti.length) return;
    const righe = [], url = [];
    if (fileCreati.length) righe.push(Object.assign(document.createElement('strong'), { textContent: t.file }));
    for (const f of fileCreati) {
      const href = URL.createObjectURL(new Blob([f.dati]));
      url.push(href);
      righe.push(Object.assign(document.createElement('a'), { href, download: f.file.split('/').at(-1), textContent: f.file.split('/').at(-1) }));
    }
    const pagine = collegamenti.filter((c) => /^(https?|mailto):/i.test(c));
    if (pagine.length) righe.push(Object.assign(document.createElement('strong'), { textContent: t.pagina }));
    for (const c of pagine) righe.push(Object.assign(document.createElement('a'), { href: c, target: '_blank', rel: 'noopener', textContent: c }));
    if (!righe.length) return;
    const chiudi = Object.assign(document.createElement('button'), { type: 'button', textContent: t.chiudi });
    const el = avviso('ink-esito', ...righe, chiudi);
    chiudi.onclick = () => { el.remove(); url.forEach((u) => URL.revokeObjectURL(u)); };
  }

  const tipo = (via) => { // 'file', 'cartella' o null
    try { return FS().isDir(FS().stat(via).mode) ? 'cartella' : 'file'; } catch { return null; }
  };
  const risolvi = (via, base) => new URL(via.replaceAll('%', '%25').replaceAll('?', '%3F').replaceAll('#', '%23'), `file://${base}/`).pathname;
  const senzaEscape = (s) => { try { return decodeURIComponent(s); } catch { return s; } };

  // Il worker ha un filesystem suo: gli si mandano i file che lo script puo' leggere, cioe' le immagini
  // collegate nel documento e i percorsi scritti nei parametri.
  function raccogli(ingresso, input, args) {
    const vie = new Set(), cartelle = new Set();
    if (ingresso[0] === 0x3c) { // XML: i file temporanei di Inkscape non finiscono in .svg
      for (const [, v] of decodifica.decode(ingresso).matchAll(/(?:href|absref)="(?!data:|https?:|#)([^"]+)"/g)) {
        const pulito = senzaEscape(v.replace(/^file:\/\//, '').replaceAll('&amp;', '&').replaceAll('&quot;', '"').replaceAll('&#39;', "'"));
        vie.add(senzaEscape(risolvi(pulito, input.slice(0, input.lastIndexOf('/')))));
      }
    }
    for (const a of args) {
      const v = /^--[^=]+=(\/[^/].*)$/.exec(a)?.[1];
      if (!v || v.startsWith(`${DATI}/`)) continue;
      const che = tipo(v);
      if (che === 'file') vie.add(v);
      const cartella = che === 'cartella' ? v.replace(/\/+$/, '') : v.slice(0, v.lastIndexOf('/'));
      if (cartella && cartella !== '/tmp' && tipo(cartella) === 'cartella') cartelle.add(cartella);
    }
    const file = {};
    for (const v of vie) if (tipo(v) === 'file') file[v] = FS().readFile(v);
    return { file, cartelle: [...cartelle] };
  }

  async function creaPonte() {
    const { Ponte } = await import(new URL('estensioni.mjs', new URL(estensioni, import.meta.url)).href);
    return new Ponte({ suAvanzamento: (f) => { if (barra) mostraCaricamento(f); }, servizio });
  }

  // Un'estensione ha lanciato "inkscape": le azioni girano in questa istanza, su una copia del file aperta a parte
  // (page-api.cpp). I percorsi sono gli stessi nei due filesystem; i file nuovi tornano al worker.
  let comandi = 0;
  const attese = new Map();
  async function servizio({ file, azioni, dati }) {
    const fs = FS(), cartella = (v) => v.slice(0, v.lastIndexOf('/')) || '/';
    const uscita = /(?:^|;)export-filename:([^;]+)/.exec(azioni)?.[1];
    const cartelle = [...new Set([cartella(file), ...(uscita?.startsWith('/') ? [cartella(uscita)] : [])])];
    const nuove = cartelle.filter((c) => !tipo(c));
    cartelle.forEach((c) => fs.mkdirTree(c));
    fs.writeFile(file, dati);
    const elenco = () => new Map(cartelle.flatMap((c) => fs.readdir(c).map((n) => `${c === '/' ? '' : c}/${n}`))
      .filter((v) => tipo(v) === 'file').map((v) => { const x = fs.stat(v); return [v, `${+x.mtime} ${x.size}`]; }));
    const prima = elenco(), id = ++comandi;
    const ptr = [file, azioni].map((x) => Module.stringToNewUTF8(x));
    const r = await new Promise((ok) => {
      attese.set(id, ok);
      Module._inkscape_page_run_command(id, ...ptr);
      ptr.forEach((x) => Module._free(x));
    });
    const tornano = { [file]: fs.readFile(file) };
    for (const [v, segno] of elenco()) {
      if (prima.get(v) === segno) continue;
      tornano[v] = fs.readFile(v);
      if (!prima.has(v)) fs.unlink(v);
    }
    fs.unlink(file);
    nuove.reverse().forEach((c) => { try { fs.rmdir(c); } catch { /* non vuota */ } });
    return { ...r, file: tornano };
  }

  function rispondi(r, stdout, stderr) {
    if (r.annullata) return;
    FS().writeFile(`/tmp/ink_ext_${r.id}.out`, stdout);
    FS().writeFile(`/tmp/ink_ext_${r.id}.err`, codifica.encode(stderr));
    Module._inkscape_extension_finished(r.id);
  }

  function termina() {
    ponte.annulla();
    pronto = false;
  }

  async function esegui(r) {
    const voce = { id: r.id, script: r.script, args: r.args, conAvvio: !pronto };
    registro.push(voce);
    if (registro.length > 200) registro.shift();
    const t0 = performance.now();
    try {
      ponte ??= await creaPonte();
      if (!pronto) {
        mostraCaricamento(0);
        try { await ponte.avvia(); } catch (e) { termina(); throw Object.assign(new Error(t.fallito), { cause: e }); } finally { nascondiCaricamento(); }
        pronto = true;
      }
      voce.avvioMs = Math.round(performance.now() - t0);
      if (r.annullata) return;
      r.inizio = performance.now();
      const nome = r.input.split('/').at(-1);
      const esito = await ponte.eseguiEstensione(null, {
        script: r.script.replace(`${DATI}/`, ''), argomentiEsatti: r.args.map((a) => a.replace(`=${DATI}/`, `=${SCRIPT}/`)),
        conIngresso: !!r.input, nomeIngresso: nome, documento: r.document, file: r.file, cartelle: r.cartelle, conservaFile: true,
      }, r.ingresso);
      Object.assign(voce, { pythonMs: esito.tempoMs, codice: esito.codiceUscita, eccezione: esito.eccezione, stderr: esito.stderr, byteUscita: esito.byteUscita, memoria: esito.memoria,
        programmi: esito.chiamate.map((c) => c.programma), fileCreati: esito.fileCreati.map((f) => f.file), collegamenti: esito.collegamenti });
      if (r.annullata) return;
      for (const f of esito.fileCreati) {
        FS().mkdirTree(f.file.slice(0, f.file.lastIndexOf('/')) || '/');
        FS().writeFile(f.file, f.dati);
      }
      mostraEsiti(esito);
      await globalThis.inkscapeLanguage?.ready(esito.uscita);
      if (r.annullata) return;
      rispondi(r, esito.uscita, esito.stderr);
    } catch (e) {
      if (r.annullata) return;
      console.error('estensioni:', e, e.cause ?? '');
      voce.stderr = String(e.message);
      if (pronto) termina(); // errore del worker, non dello script: si riparte da un interprete nuovo
      rispondi(r, new Uint8Array(), e.message === t.fallito ? t.fallito : `${t.interrotto}\n${e.message}`);
    } finally {
      voce.totaleMs = Math.round(performance.now() - t0);
      voce.annullata = !!r.annullata;
      clearTimeout(r.scadenza);
    }
  }

  async function scorri() {
    if (attivo) return;
    attivo = true;
    while (coda.length) {
      corrente = coda.shift();
      await esegui(corrente);
      corrente = null;
    }
    attivo = false;
  }

  globalThis.inkscapeExtensions = {
    registro,
    commandDone(id, ok, out, err) { attese.get(id)?.({ ok: !!ok, out, err }); attese.delete(id); },
    run(richiesta) { // i file si leggono subito: Inkscape cancella quello d'ingresso quando la richiesta finisce
      const ingresso = richiesta.input ? FS().readFile(richiesta.input) : new Uint8Array();
      coda.push({ ...richiesta, ingresso, ...raccogli(ingresso, richiesta.input, richiesta.args) });
      scorri();
    },
    cancel(id) {
      const i = coda.findIndex((r) => r.id === id);
      if (i >= 0) { coda.splice(i, 1); return; }
      const r = corrente;
      if (r?.id !== id) return;
      r.annullata = true;
      // Ancora in avvio: Pyodide continua a caricarsi, servira' alla prossima. In esecuzione: un po' di pazienza,
      // perche' ripartire da un worker nuovo costa secondi (l'anteprima annulla a ogni ritocco).
      if (r.inizio === undefined) return;
      r.scadenza = setTimeout(() => {
        if (corrente !== r) return;
        termina();
        if (!coda.length) ponte.avvia().then(() => { pronto = true; }, () => {}); // pronto per il prossimo uso
      }, Math.max(0, PAZIENZA_MS - (performance.now() - r.inizio)));
    },
  };
  return globalThis.inkscapeExtensions;
}
