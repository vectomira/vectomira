// Interfaccia cinese e caratteri a richiesta. Va caricato dopo gtk-shell.js e caratteri.js, prima di pagina.js.
//
//  - La lingua e' quella dell'attributo lang della pagina. "zh...": traduzioni e font cinese si scaricano prima dell'avvio.
//  - Gli altri caratteri no, finche' nel programma non sta per entrare un testo che li nomina o, per il cinese, che ne ha
//    bisogno. Le strade sono poche e passano tutte dalla pagina, che puo' aspettare: file, appunti, metodo di input,
//    estensioni, assistente. Ognuna chiama inkscapeLanguage.ready(testo) prima di consegnarlo.
//  - I latini (3 MB) arrivano comunque in sottofondo, BACKGROUND ms dopo la prima finestra: cosi' sono nel menu dei
//    caratteri. Il cinese con grazie anche, ma solo nell'interfaccia cinese o dopo il primo testo cinese.
//  - Del cinese ci sono due file per stile: i caratteri comuni, e tutti, chiesto solo per uno che manca nel primo (cjk.sh).
//
// Le famiglie sono in caratteri.js. L'altra meta' e' inkscape_page_add_font() in src/page-api.cpp.
// Prove: tests/caratteri.spec.mjs, tests/prodotto.spec.mjs.
(() => {
  'use strict';
  const zh = /^zh/i.test(document.documentElement.lang);
  const FONTS = '/usr/share/fonts', MESSAGES = '/usr/share/locale/zh_CN/LC_MESSAGES';
  const CONFIG = '/usr/share/inkscape-page/fonts.conf', BACKGROUND = 5000;
  const { FAMILIES, config, named } = inkscapeFonts, { sansSC, serifSC } = FAMILIES, COMMON = sansSC.files[0];
  // Sinogrammi, kana, punteggiatura e forme a larghezza piena. Niente hangul: i due font non lo hanno
  const CJK = /[\u2e80-\u312f\u3190-\u9fff\uf900-\ufaff\ufe30-\ufe4f\uff00-\uffef]|[\ud840-\ud88d][\udc00-\udfff]/gu;

  async function download(name) {
    const r = await fetch(Module.locateFile(name));
    if (!r.ok) throw new Error(`${name}: HTTP ${r.status}`);
    return new Uint8Array(await r.arrayBuffer());
  }

  /** Caratteri di un font, dalla tabella "cmap": formato 12, o 4 se nessuno supera U+FFFF (i sottoinsiemi di cjk.sh). */
  function coverage(font) {
    const v = new DataView(font.buffer, font.byteOffset, font.byteLength), tables = new Map(); // formato -> posizione
    for (let t = 12; t < 12 + 16 * v.getUint16(4); t += 16) {
      if (v.getUint32(t) !== 0x636d6170) continue; // "cmap"
      const cmap = v.getUint32(t + 8);
      for (let i = 0; i < v.getUint16(cmap + 2); i++) {
        const at = cmap + v.getUint32(cmap + 4 + 8 * i + 4);
        tables.set(v.getUint16(at), at);
      }
    }
    const ranges = [], full = tables.get(12), short = tables.get(4);
    if (full) {
      for (let g = 0; g < v.getUint32(full + 12); g++) ranges.push([v.getUint32(full + 16 + 12 * g), v.getUint32(full + 20 + 12 * g)]);
    } else if (short) {
      const size = v.getUint16(short + 6); // due byte per intervallo: prima tutte le fini, poi tutti gli inizi
      for (let g = 0; g < size; g += 2) ranges.push([v.getUint16(short + 16 + size + g), v.getUint16(short + 14 + g)]);
    }
    return (c) => {
      let low = 0, high = ranges.length - 1;
      while (low <= high) {
        const middle = (low + high) >> 1;
        if (c < ranges[middle][0]) high = middle - 1; else if (c > ranges[middle][1]) low = middle + 1; else return true;
      }
      return false;
    };
  }

  // ---------------------------------------------------------------- font
  const has = new Map(); // file del cinese comune -> funzione: ha questo carattere?
  const loading = new Map(); // nome -> promessa
  const added = new Map(); // percorso -> funzione da chiamare quando Inkscape l'ha aggiunto
  globalThis.inkscapeFontAdded = (path) => added.get(path)?.();

  const addFont = (name) => {
    if (!loading.has(name)) {
      const work = (async () => {
        const data = await download(name), path = `${FONTS}/${name}`;
        if (name === COMMON || name === serifSC.files[0]) has.set(name, coverage(data));
        FS.mkdirTree(FONTS);
        FS.writeFile(path, data);
        if (!started) return; // Fontconfig legge la cartella all'avvio
        const done = new Promise((ok) => { added.set(path, ok); });
        const at = Module.stringToNewUTF8(path);
        Module._inkscape_page_add_font(at);
        Module._free(at);
        await done;
      })();
      loading.set(name, work);
      work.catch(() => loading.delete(name)); // la prossima volta si riprova
    }
    return loading.get(name);
  };

  async function textOf(data) {
    if (typeof data === 'string') return data;
    if (!data?.length) return '';
    if (data[0] === 0x1f && data[1] === 0x8b) { // SVG compresso
      const plain = new Blob([data]).stream().pipeThrough(new DecompressionStream('gzip'));
      data = new Uint8Array(await new Response(plain).arrayBuffer().catch(() => new ArrayBuffer(0)));
    }
    // Solo testo: un PNG o un PDF darebbero sequenze a caso
    return data.subarray(0, 512).includes(0) ? '' : new TextDecoder().decode(data);
  }

  /** Da aspettare prima di dare al programma un testo o un file. Non fallisce mai: senza font il testo entra lo stesso. */
  async function ready(data) {
    try {
      const text = await textOf(data);
      // Anche i riferimenti numerici di XML
      const plain = text.includes('&#') ? text.replace(/&#(?:x([\da-f]{1,6})|(\d{1,7}));/gi, (_, h, d) => {
        const c = h ? parseInt(h, 16) : +d;
        return c <= 0x10ffff ? String.fromCodePoint(c) : '';
      }) : text;
      const characters = [...new Set(plain.match(CJK))], wanted = named(plain);
      if (characters.length) {
        wanted.add('sansSC'); // anche per i testi che non dicono la famiglia
        if (wanted.has('serif') || wanted.has('script')) wanted.add('serifSC');
      }
      let failed = null;
      await Promise.all([...wanted].map(async (key) => {
        const { files, all, chinese } = FAMILIES[key];
        try {
          await Promise.all(files.map(addFont));
          if (all && characters.some((c) => !has.get(files[0])(c.codePointAt(0)))) await addFont(all);
        } catch (error) {
          console.warn(`Font: ${error}`);
          if (failed !== 'chinese') failed = chinese && characters.length ? 'chinese' : 'other';
        }
      }));
      if (failed) globalThis.inkscapePage?.fontMissing?.(failed);
      if (characters.length) background([serifSC]);
    } catch (error) {
      console.warn(`Font: ${error}`);
    }
  }

  /** Un file alla volta, con una pausa: aggiungerne uno rifa' l'elenco dei caratteri dell'interfaccia. */
  let queue = Promise.resolve();
  function background(families) {
    if (navigator.connection?.saveData) return;
    queue = queue.then(async () => {
      await windowOpen;
      for (const name of families.flatMap((f) => f.files)) {
        if (loading.has(name)) continue;
        await new Promise((ok) => setTimeout(ok, 200));
        await addFont(name).catch((error) => console.warn(`Font: ${error}`)); // quando servira' si riprova
      }
    });
  }
  let opened;
  const windowOpen = new Promise((ok) => { opened = ok; });
  /** Il testo che l'utente sta per scrivere ha lo stile dell'ultima volta: sta nelle sue preferenze. */
  function textToolStyle() {
    try {
      const text = FS.readFile(`${ENV.INKSCAPE_PROFILE_DIR}/preferences.xml`, { encoding: 'utf8' });
      return text.match(/<group[^>]*>/g).filter((g) => /\sid="text"/.test(g)).join('');
    } catch { return ''; }
  }

  // ---------------------------------------------------------------- avvio
  let started = false;
  Module.preRun.push(() => {
    FS.mkdirTree(CONFIG.slice(0, CONFIG.lastIndexOf('/')));
    FS.writeFile(CONFIG, config);
    ENV.FONTCONFIG_FILE = CONFIG;
    if (!zh) return;
    ENV.LANG = ENV.LC_ALL = 'zh_CN.UTF-8';
    Module.addRunDependency('zh_CN');
    FS.mkdirTree(MESSAGES);
    Promise.all([
      addFont(COMMON),
      ...['inkscape', 'gtk40'].map(async (domain) => FS.writeFile(`${MESSAGES}/${domain}.mo`, await download(`zh_CN-${domain}.mo`))),
    ]).catch((error) => { console.error(`zh_CN: ${error}`); }) // si parte comunque, in inglese
      .finally(() => Module.removeRunDependency('zh_CN'));
  });
  const { onRuntimeInitialized } = Module;
  Module.onRuntimeInitialized = () => {
    started = true;
    onRuntimeInitialized?.();
    const timer = setInterval(() => {
      if (!globalThis.gtkFirstWindowMs) return;
      clearInterval(timer);
      ready(textToolStyle());
      setTimeout(opened, BACKGROUND);
    }, 200);
    background([...Object.values(FAMILIES).filter((f) => !f.chinese), ...(zh ? [serifSC] : [])]);
  };

  globalThis.inkscapeLanguage = { zh, ready };
  gtkBroadwayPage.prepareText = ready;
})();
