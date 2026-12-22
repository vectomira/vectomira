// Cinese per Inkscape in pagina: interfaccia tradotta e caratteri. Va caricato dopo gtk-shell.js e prima di pagina.js.
//
//  - La lingua e' quella dell'attributo lang della pagina. "zh...": traduzioni e font si scaricano prima dell'avvio.
//  - Altrimenti niente, finche' nel programma non sta per entrare un testo con caratteri dell'Asia orientale. Le strade
//    sono poche e passano tutte dalla pagina, che puo' aspettare: file, appunti, metodo di input, estensioni, assistente.
//    Ognuna chiama inkscapeLanguage.ready(testo) prima di consegnarlo.
//  - cjk.otf copre i caratteri comuni; cjk-tutti.otf arriva solo per un carattere che manca nel primo (vedi cjk.sh).
//
// L'altra meta' e' inkscape_page_add_font() in src/page-api.cpp. Prova: tests/prodotto.spec.mjs.
(() => {
  'use strict';
  const zh = /^zh/i.test(document.documentElement.lang);
  const FONTS = '/usr/share/fonts', MESSAGES = '/usr/share/locale/zh_CN/LC_MESSAGES';
  const COMMON = 'cjk.otf', ALL = 'cjk-tutti.otf';
  // Sinogrammi, kana, punteggiatura e forme a larghezza piena. Niente hangul: i due font non lo hanno
  const CJK = /[\u2e80-\u312f\u3190-\u9fff\uf900-\ufaff\ufe30-\ufe4f\uff00-\uffef]|[\ud840-\ud88d][\udc00-\udfff]/gu;

  async function download(name) {
    const r = await fetch(Module.locateFile(name));
    if (!r.ok) throw new Error(`${name}: HTTP ${r.status}`);
    return new Uint8Array(await r.arrayBuffer());
  }

  /** Caratteri di un font: la tabella "cmap" di formato 12, che copre tutto Unicode. */
  function coverage(font) {
    const v = new DataView(font.buffer, font.byteOffset, font.byteLength), ranges = [];
    for (let t = 12; t < 12 + 16 * v.getUint16(4); t += 16) {
      if (v.getUint32(t) !== 0x636d6170) continue; // "cmap"
      const cmap = v.getUint32(t + 8);
      for (let i = 0; i < v.getUint16(cmap + 2); i++) {
        const at = cmap + v.getUint32(cmap + 4 + 8 * i + 4);
        if (v.getUint16(at) !== 12) continue;
        for (let g = 0; g < v.getUint32(at + 12); g++) ranges.push([v.getUint32(at + 16 + 12 * g), v.getUint32(at + 20 + 12 * g)]);
        return (c) => {
          let low = 0, high = ranges.length - 1;
          while (low <= high) {
            const middle = (low + high) >> 1;
            if (c < ranges[middle][0]) high = middle - 1; else if (c > ranges[middle][1]) low = middle + 1; else return true;
          }
          return false;
        };
      }
    }
    return () => false;
  }

  // ---------------------------------------------------------------- font
  let has = () => false;
  const loading = new Map(); // nome -> promessa
  const added = new Map(); // percorso -> funzione da chiamare quando Inkscape l'ha aggiunto
  globalThis.inkscapeFontAdded = (path) => added.get(path)?.();

  const addFont = (name) => {
    if (!loading.has(name)) {
      const work = (async () => {
        const data = await download(name), path = `${FONTS}/${name}`;
        if (name === COMMON) has = coverage(data);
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
      const characters = new Set(plain.match(CJK));
      if (!characters.size) return;
      await addFont(COMMON);
      if ([...characters].some((c) => !has(c.codePointAt(0)))) await addFont(ALL);
    } catch (error) {
      console.warn(`Font: ${error}`);
      globalThis.inkscapePage?.fontMissing?.();
    }
  }

  // ---------------------------------------------------------------- avvio
  let started = false;
  Module.preRun.push(() => {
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
  Module.onRuntimeInitialized = () => { started = true; onRuntimeInitialized?.(); };

  globalThis.inkscapeLanguage = { zh, ready };
  gtkBroadwayPage.prepareText = ready;
})();
