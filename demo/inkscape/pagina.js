// I file dell'utente, gli appunti SVG, il nome del prodotto e la chiusura della scheda per Inkscape in pagina.
// Va caricato dopo gtk-shell.js e lingua.js, prima di inkscape.js. L'altra meta' e' src/ui/page-files.h di Inkscape
// (globalThis.inkscapePage). Prova: tests/inkscape-uso.spec.mjs.
//
// Inkscape vede un filesystem virtuale in memoria. Qui si aggiunge:
//  - conservazione: ogni file scritto sotto /home/web_user finisce in IndexedDB e torna al prossimo avvio. Non si usa
//    IDBFS: sincronizza la cartella intera, quindi una scheda cancellerebbe i file salvati nel frattempo da un'altra;
//  - consegna: i file che l'utente salva o esporta arrivano sul suo dispositivo, nel file scelto con il selettore del
//    browser (File System Access API) oppure come scaricamento;
//  - apertura dal dispositivo con il selettore, o trascinando i file sulla pagina.
//
// Il codice C++ non viene mai sospeso da qui: le funzioni di Inkscape chiamate da eventi leggono o accodano soltanto.
(() => {
  'use strict';

  // Nome predefinito. Se la pagina ha gia' impostato ENV.INKSCAPE_PRODUCT_NAME vince quello: il sito lo prende da
  // site/config.json, insieme a INKSCAPE_PRODUCT_SOURCE, l'indirizzo dei sorgenti.
  const PRODUCT = { name: 'Vectomira' };

  // Lingua: attributo lang della pagina, come in lingua.js
  const TEXTS = { en: {
    fromDevice: 'Choose from this device…',
    dropHint: 'or drop files anywhere on the page',
    stored: 'Saved in this browser',
    autosaved: 'Saved automatically, in case something goes wrong',
    recovered: (name) => `${name} (recovered).svg`,
    nothingStored: 'Nothing yet. Drawings you save also stay here, so you find them after closing the page.',
    cancel: 'Cancel',
    download: 'Download',
    remove: 'Delete',
    reallyRemove: 'Delete for good?',
    save: 'Save',
    chooseWhere: 'Choose where to save…',
    fileName: 'File name',
    format: 'Format',
    replaces: 'This replaces the copy saved in this browser.',
    saved: (name) => `${name} saved on this device`,
    downloaded: (name) => `${name} downloaded`,
    notWritten: (name) => `${name} was saved in this browser, but could not be written to the file on this device.`,
    tryAgain: 'Try again',
    notStored: 'This browser does not let the page store files: save to your device before you close it.',
    dropToOpen: 'Drop to open',
    closed: (product) => `You have quit ${product}.`,
    crashed: (product) => `${product} stopped working. Files you have saved are safe; the last automatic copy is under File › Open.`,
    restart: 'Start again',
    supported: 'Supported files',
    noOtherFont: 'A font in this text could not be downloaded, so another one is shown in its place. Check your connection, then open the file or paste the text again.',
    noFont: 'The font for Chinese text could not be downloaded, so some characters appear as boxes. Check your connection, then open the file or type the text again.',
  }, zh: {
    fromDevice: '从此设备选择…',
    dropHint: '也可以把文件拖到页面上的任意位置',
    stored: '保存在此浏览器中',
    autosaved: '自动保存，以防万一',
    recovered: (name) => `${name}（已恢复）.svg`,
    nothingStored: '暂无文件。您保存的图形也会留在这里，关闭页面后仍能找到。',
    cancel: '取消',
    download: '下载',
    remove: '删除',
    reallyRemove: '确定永久删除？',
    save: '保存',
    chooseWhere: '选择保存位置…',
    fileName: '文件名',
    format: '格式',
    replaces: '这会替换保存在此浏览器中的副本。',
    saved: (name) => `${name} 已保存到此设备`,
    downloaded: (name) => `${name} 已下载`,
    notWritten: (name) => `${name} 已保存在此浏览器中，但无法写入此设备上的文件。`,
    tryAgain: '重试',
    notStored: '此浏览器不允许页面存储文件：关闭页面前，请先把图形保存到设备。',
    dropToOpen: '松开即可打开',
    closed: (product) => `您已退出 ${product}。`,
    crashed: (product) => `${product} 已停止运行。已保存的文件不受影响，最近一次自动保存的副本可在“文件”›“打开”中找到。`,
    restart: '重新启动',
    supported: '支持的文件',
    noOtherFont: '文本所用的一种字体下载失败，暂以其他字体显示。请检查网络，然后重新打开文件或重新粘贴文字。',
    noFont: '中文字体下载失败，部分文字会显示为方框。请检查网络，然后重新打开文件或重新输入文字。',
  } };
  const { zh, ready: prepareText } = inkscapeLanguage;
  const TEXT = zh ? TEXTS.zh : TEXTS.en;

  const HOME = '/home/web_user';
  const IMPORTED = `${HOME}/imported`; // immagini e file messi dentro un documento: si conservano, non si elencano
  const AUTOSAVES = `${HOME}/.cache/inkscape/autosave-`; // + data, nome, uid, pid, numero (src/auto-save.cpp)
  const DEFAULT_PREFERENCES = '/usr/share/inkscape-page/preferences.xml';

  // ---------------------------------------------------------------- archivio nel browser

  // Due tabelle: files {path, data, time} e handles {path, handle}, cioe' il file vero sul dispositivo.
  let database = null;
  const request = (r) => new Promise((ok, ko) => { r.onsuccess = () => ok(r.result); r.onerror = () => ko(r.error); });
  const table = (name, mode = 'readonly') => database.transaction(name, mode).objectStore(name);

  function openDatabase() {
    return new Promise((ok, ko) => {
      const r = indexedDB.open('editor-files', 1);
      r.onupgradeneeded = () => {
        r.result.createObjectStore('files', { keyPath: 'path' });
        r.result.createObjectStore('handles', { keyPath: 'path' });
      };
      r.onsuccess = () => ok(r.result);
      r.onerror = () => ko(r.error);
      r.onblocked = () => ko(new Error('IndexedDB blocked'));
    });
  }

  // ---------------------------------------------------------------- quali file

  const profile = () => ENV.INKSCAPE_PROFILE_DIR || `${HOME}/inkscape`;
  const baseName = (path) => path.slice(path.lastIndexOf('/') + 1);
  const isHidden = (path) => path.slice(HOME.length).includes('/.');
  /** File dell'utente: documenti ed esportazioni, non preferenze o file di servizio. */
  const isUserFile = (path) => path.startsWith(`${HOME}/`) && !isHidden(path)
    && !path.startsWith(`${profile()}/`) && !path.startsWith(`${IMPORTED}/`);
  /** La cache contiene solo file temporanei, tranne i salvataggi automatici. */
  const isKept = (path) => path.startsWith(`${HOME}/`)
    && (!path.startsWith(`${HOME}/.cache/`) || path.startsWith(AUTOSAVES));
  const exists = (path) => FS.analyzePath(path).exists;

  // ---------------------------------------------------------------- scritture di Inkscape

  let quiet = false; // le scritture fatte da questo file non vanno consegnate all'utente
  const quietly = (work) => { quiet = true; try { return work(); } finally { quiet = false; } };

  const unsaved = new Set(); // da riportare nell'archivio
  const undelivered = new Set(); // da consegnare all'utente
  let working = 0; // operazioni che la chiusura della scheda interromperebbe
  let keepTimer = 0, deliverTimer = 0;

  function changed(path, written) {
    if (isKept(path)) {
      unsaved.add(path);
      keepTimer ||= setTimeout(keep, 50);
    }
    // Un'esportazione puo' scrivere piu' volte lo stesso file, o piu' file di seguito
    if (written && !quiet && isUserFile(path)) {
      undelivered.add(path);
      clearTimeout(deliverTimer);
      deliverTimer = setTimeout(deliver, 300);
    }
  }

  function watchFileSystem() {
    const { close, write, unlink, rename } = FS;
    FS.write = (stream, ...rest) => { stream.pageWritten = true; return write.call(FS, stream, ...rest); };
    FS.close = (stream) => {
      const written = stream.pageWritten || (stream.flags & 512 /* O_TRUNC */);
      const { path } = stream;
      close.call(FS, stream);
      if (written && path) changed(path, true);
    };
    FS.unlink = (path) => { const at = FS.lookupPath(path, { parent: true }).path; unlink.call(FS, path); changed(at, false); };
    FS.rename = (from, to) => {
      const [a, b] = [from, to].map((p) => FS.lookupPath(p, { parent: true }).path);
      rename.call(FS, from, to);
      changed(a, false);
      changed(b, !quiet && exists(b) && !FS.isDir(FS.stat(b).mode));
    };
  }

  /** Porta nell'archivio lo stato attuale dei file toccati. */
  async function keep() {
    keepTimer = 0;
    if (!database) return unsaved.clear();
    working++;
    const paths = [...unsaved];
    unsaved.clear();
    try {
      const files = table('files', 'readwrite');
      const done = new Promise((ok, ko) => {
        files.transaction.oncomplete = ok;
        files.transaction.onabort = () => ko(files.transaction.error);
      });
      for (const path of paths) {
        if (!exists(path)) files.delete(path);
        else if (!FS.isDir(FS.stat(path).mode)) files.put({ path, data: FS.readFile(path), time: Date.now() });
      }
      await done;
    } catch (error) {
      console.error(error);
      if (paths.some(isUserFile)) toast(TEXT.notStored);
    } finally {
      working--;
    }
  }

  // ---------------------------------------------------------------- consegna all'utente

  function download(name, data, type = '') {
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([data], { type }));
    link.download = name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
  }

  async function deliver() {
    const paths = [...undelivered].filter(exists);
    undelivered.clear();
    const downloads = [];
    for (const path of paths) {
      const { handle } = database && await request(table('handles').get(path)).catch(() => null) || {};
      if (handle) await writeToDevice(path, handle);
      else downloads.push({ name: baseName(path), data: FS.readFile(path) });
    }
    if (downloads.length === 1) {
      download(downloads[0].name, downloads[0].data);
      toast(TEXT.downloaded(downloads[0].name));
    } else if (downloads.length) {
      // Molti scaricamenti insieme: il browser li bloccherebbe o chiederebbe conferma
      const name = `${PRODUCT.name.toLowerCase()}-export.zip`;
      download(name, zip(downloads), 'application/zip');
      toast(TEXT.downloaded(name));
    }
  }

  async function writeToDevice(path, handle) {
    working++;
    const data = FS.readFile(path);
    try {
      // Chiede il permesso se il file era stato solo aperto, o dopo aver ricaricato la pagina
      if (await handle.queryPermission?.({ mode: 'readwrite' }) !== 'granted'
          && await handle.requestPermission?.({ mode: 'readwrite' }) !== 'granted') throw new Error('permission denied');
      const file = await handle.createWritable();
      await file.write(data);
      await file.close();
      toast(TEXT.saved(handle.name));
    } catch (error) {
      console.warn(`${path}: ${error}`);
      toast(TEXT.notWritten(handle.name), [
        [TEXT.tryAgain, () => writeToDevice(path, handle)],
        [TEXT.download, () => download(handle.name, data)],
      ]);
    } finally {
      working--;
    }
  }

  /** Archivio zip senza compressione. files: [{name, data}] */
  function zip(files) {
    const crcTable = Uint32Array.from({ length: 256 }, (_, n) => {
      for (let k = 0; k < 8; k++) n = n & 1 ? 0xEDB88320 ^ (n >>> 1) : n >>> 1;
      return n;
    });
    const crc = (data) => {
      let c = 0xFFFFFFFF;
      for (const byte of data) c = crcTable[(c ^ byte) & 255] ^ (c >>> 8);
      return (c ^ 0xFFFFFFFF) >>> 0;
    };
    const now = new Date();
    const time = now.getHours() << 11 | now.getMinutes() << 5 | now.getSeconds() >> 1;
    const date = (now.getFullYear() - 1980) << 9 | (now.getMonth() + 1) << 5 | now.getDate();
    const record = (...fields) => { // [valore, byte]
      const view = new DataView(new ArrayBuffer(fields.reduce((n, [, size]) => n + size, 0)));
      let at = 0;
      for (const [value, size] of fields) {
        if (size === 2) view.setUint16(at, value, true); else view.setUint32(at, value, true);
        at += size;
      }
      return new Uint8Array(view.buffer);
    };
    const parts = [], directory = [];
    let offset = 0;
    for (const { name, data } of files) {
      const title = new TextEncoder().encode(name);
      // versione 2.0, nomi in UTF-8, nessuna compressione
      const common = [[20, 2], [0x800, 2], [0, 2], [time, 2], [date, 2], [crc(data), 4], [data.length, 4], [data.length, 4], [title.length, 2], [0, 2]];
      const header = record([0x04034b50, 4], ...common);
      directory.push(record([0x02014b50, 4], [20, 2], ...common, [0, 2], [0, 2], [0, 2], [0, 4], [offset, 4]), title);
      parts.push(header, title, data);
      offset += header.length + title.length + data.length;
    }
    const size = directory.reduce((n, d) => n + d.length, 0);
    return new Blob([...parts, ...directory,
      record([0x06054b50, 4], [0, 2], [0, 2], [files.length, 2], [files.length, 2], [size, 4], [offset, 4], [0, 2])]);
  }

  // ---------------------------------------------------------------- dal dispositivo al filesystem virtuale

  const sameData = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);

  /** Percorso nella cartella per un file con questo nome; non copre un altro file con lo stesso nome. */
  async function pathFor(name, handle, data, folder = HOME) {
    const clean = name.replace(/[/\\\x00-\x1f]/g, '_').replace(/^\.+/, '') || 'file';
    if (handle && database) {
      for (const known of await request(table('handles').getAll())) {
        if (known.path.startsWith(`${folder}/`) && await handle.isSameEntry(known.handle).catch(() => false)) return known.path;
      }
    }
    const dot = clean.lastIndexOf('.') > 0 ? clean.lastIndexOf('.') : clean.length;
    for (let n = 1; ; n++) {
      const path = `${folder}/${n === 1 ? clean : `${clean.slice(0, dot)} (${n})${clean.slice(dot)}`}`;
      if (!exists(path) || data && sameData(FS.readFile(path), data)) return path;
    }
  }

  /** Il file vero di un percorso; null: non c'e', si scarica. */
  const linkTo = (path, handle) => database && request(handle
    ? table('handles', 'readwrite').put({ path, handle }) : table('handles', 'readwrite').delete(path)).catch(console.warn);

  async function takeFile(file, handle, isImport) {
    const data = new Uint8Array(await file.arrayBuffer());
    await prepareText(data);
    const folder = isImport ? IMPORTED : HOME;
    const path = await pathFor(file.name, handle, data, folder);
    quietly(() => { FS.mkdirTree(folder); FS.writeFile(path, data); });
    if (!isImport) await linkTo(path, handle);
    navigator.storage?.persist?.().catch(() => {});
    return path;
  }

  /** "*.[sS][vV][gG]" -> ".svg" */
  const suffix = (pattern) => /^\*(\.(?:[\w-]|\[\w\w\])+)$/.exec(pattern)?.[1].replace(/\[(\w)\w\]/g, '$1').toLowerCase();
  const suffixes = (filters) => [...new Set(filters.flatMap((f) => f.patterns).map(suffix).filter(Boolean))];
  const MIME = { '.svg': 'image/svg+xml', '.svgz': 'image/svg+xml', '.png': 'image/png', '.pdf': 'application/pdf', '.jpg': 'image/jpeg', '.zip': 'application/zip' };
  const mime = (ending) => MIME[ending] ?? 'application/octet-stream';
  const isAbort = (error) => error?.name === 'AbortError';

  async function pickFromDevice(filters, multiple) {
    const endings = suffixes(filters).filter((e) => e.length <= 16);
    if (globalThis.showOpenFilePicker) {
      try {
        const handles = await showOpenFilePicker({
          multiple, types: endings.length ? [{ description: TEXT.supported, accept: { 'application/octet-stream': endings } }] : [],
        });
        return Promise.all(handles.map(async (handle) => ({ handle, file: await handle.getFile() })));
      } catch (error) {
        if (isAbort(error)) return [];
        console.warn(error); // vietato, per esempio dentro un iframe di un altro sito
      }
    }
    return new Promise((ok) => {
      const input = document.createElement('input');
      Object.assign(input, { type: 'file', multiple, accept: endings.join(',') });
      input.onchange = () => ok([...input.files].map((file) => ({ file, handle: null })));
      input.oncancel = () => ok([]);
      input.click();
    });
  }

  // ---------------------------------------------------------------- pannelli della pagina

  const style = new CSSStyleSheet();
  style.replaceSync(`
    [data-page-ui] { font: 14px/1.45 system-ui, sans-serif; color: #1d232b; z-index: 100000; }
    [data-page-ui] * { box-sizing: border-box; }
    [data-page-ui].backdrop { position: fixed; inset: 0; background: rgb(20 24 30 / .45); display: grid; place-items: center; }
    [data-page-ui] .panel { background: #fff; border-radius: 10px; box-shadow: 0 12px 48px rgb(0 0 0 / .35); width: min(520px, calc(100vw - 32px));
      max-height: calc(100vh - 32px); display: flex; flex-direction: column; gap: 14px; padding: 20px; }
    [data-page-ui] h2, [data-page-ui] h3 { margin: 0; font-size: 17px; font-weight: 600; }
    [data-page-ui] h3 { font-size: 13px; color: #56606d; }
    [data-page-ui] p { margin: 0; color: #56606d; }
    [data-page-ui] button { font: inherit; padding: 7px 14px; border-radius: 6px; border: 1px solid #b9c1cb; background: #fff; color: inherit; cursor: pointer; }
    [data-page-ui] button:hover { background: #f0f3f6; }
    [data-page-ui] button.main { background: #1f5fbf; border-color: #1f5fbf; color: #fff; font-weight: 600; }
    [data-page-ui] button.main:hover { background: #194f9f; }
    [data-page-ui] :focus-visible { outline: 2px solid #1f5fbf; outline-offset: 2px; }
    [data-page-ui] ul { list-style: none; margin: 0; padding: 0; overflow: auto; flex-shrink: 1; min-height: 46px; border: 1px solid #dde2e8; border-radius: 6px; }
    [data-page-ui] li { display: flex; align-items: center; gap: 4px; padding: 4px; }
    [data-page-ui] li + li { border-top: 1px solid #eceff3; }
    [data-page-ui] li button { border: 0; padding: 5px 8px; }
    [data-page-ui] li button.file { flex: 1; min-width: 0; text-align: left; display: flex; justify-content: space-between; gap: 12px; }
    [data-page-ui] li .name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    [data-page-ui] li small { color: #56606d; white-space: nowrap; }
    [data-page-ui] label { display: grid; gap: 4px; font-size: 13px; color: #56606d; }
    [data-page-ui] input, [data-page-ui] select { font: inherit; padding: 7px 9px; border-radius: 6px; border: 1px solid #b9c1cb; color: #1d232b; background: #fff; width: 100%; }
    [data-page-ui] .buttons { display: flex; justify-content: flex-end; gap: 8px; }
    [data-page-ui].toast { position: fixed; left: 72px; bottom: 104px; max-width: min(420px, calc(100vw - 32px)); background: #1d232b; color: #fff;
      border-radius: 8px; padding: 10px 14px; display: flex; flex-wrap: wrap; gap: 8px; align-items: center; box-shadow: 0 6px 24px rgb(0 0 0 / .3); }
    [data-page-ui].toast button { background: transparent; color: #a9ccff; border-color: #56606d; padding: 4px 10px; }
    [data-page-ui].drop { position: fixed; inset: 10px; border: 3px dashed #1f5fbf; border-radius: 12px; background: rgb(31 95 191 / .15); display: grid;
      place-items: center; font-size: 24px; font-weight: 600; color: #123c7c; pointer-events: none; }
  `);
  document.adoptedStyleSheets = [...document.adoptedStyleSheets, style];

  function element(tag, properties = {}, ...children) {
    const e = document.createElement(tag);
    const { role, label, ...rest } = properties;
    Object.assign(e, rest);
    if (role) e.setAttribute('role', role);
    if (label) e.setAttribute('aria-label', label);
    e.append(...children.filter((c) => c != null));
    return e;
  }

  /** Un pezzo di pagina che non e' di GTK: broadway.js non deve ricevere i suoi eventi. */
  function pageUi(className, ...children) {
    const e = element('div', { className }, ...children);
    e.dataset.pageUi = '';
    for (const type of ['mousedown', 'mouseup', 'mousemove', 'mouseover', 'mouseout', 'mousewheel', 'touchstart', 'touchmove', 'touchend',
      'keydown', 'keypress', 'keyup']) {
      e.addEventListener(type, (event) => event.stopPropagation());
    }
    return e;
  }

  let toastElement = null, toastTimer = 0;
  function toast(text, actions = []) {
    toastElement?.remove();
    clearTimeout(toastTimer);
    const box = toastElement = pageUi('toast', text, ...actions.map(([label, act]) =>
      element('button', { type: 'button', textContent: label, onclick: () => { box.remove(); act(); } })));
    box.setAttribute('role', 'status');
    document.body.append(box);
    if (!actions.length) toastTimer = setTimeout(() => box.remove(), 4000);
  }

  /** Mostra un pannello modale. build(close) restituisce i suoi elementi; la promessa vale cio' che riceve close. */
  function showPanel(title, build, cancelled) {
    const focused = document.activeElement;
    return new Promise((ok) => {
      const close = (value) => { back.remove(); focused?.focus?.(); ok(value); };
      const panel = element('div', { className: 'panel', role: 'dialog', label: title }, element('h2', { textContent: title }), ...build(close));
      panel.setAttribute('aria-modal', 'true');
      const back = pageUi('backdrop', panel);
      if (cancelled !== undefined) {
        back.addEventListener('keydown', (event) => { if (event.key === 'Escape') close(cancelled); });
        back.addEventListener('click', (event) => { if (event.target === back) close(cancelled); });
      }
      // Il fuoco resta nel pannello
      back.addEventListener('keydown', (event) => {
        if (event.key !== 'Tab') return;
        const stops = [...panel.querySelectorAll('button, input, select')];
        const next = event.shiftKey ? stops[0] : stops.at(-1);
        if (document.activeElement === next) { event.preventDefault(); (event.shiftKey ? stops.at(-1) : stops[0]).focus(); }
      });
      document.body.append(back);
      (panel.querySelector('.first') ?? panel.querySelector('button'))?.focus();
    });
  }

  const size = (n) => n < 1024 ? `${n} B` : n < 1048576 ? `${Math.round(n / 1024)} KB` : `${(n / 1048576).toFixed(1)} MB`;

  async function chooseOpen({ title, filters, multiple, import: isImport }) {
    const endings = suffixes(filters);
    const opens = (path) => !endings.length || endings.some((e) => path.toLowerCase().endsWith(e));
    // Dall'archivio e non dalla memoria: un'altra scheda puo' aver salvato dopo l'avvio di questa
    const all = database ? await request(table('files').getAll()).catch(() => []) : [];
    const newest = (a, b) => b.time - a.time;
    const stored = all.filter((f) => isUserFile(f.path) && opens(f.path)).sort(newest);
    const autosaves = isImport ? [] : all.filter((f) => f.path.startsWith(AUTOSAVES)).sort(newest).slice(0, 3);
    const autosaveName = (path) => /^[\d_]+-(.*)-\d+-\d+-\d+\.svg$/.exec(path.slice(AUTOSAVES.length))?.[1] ?? 'untitled';

    return showPanel(title, (close) => {
      const openStored = async (f) => {
        await prepareText(f.data);
        if (!exists(f.path) || !sameData(FS.readFile(f.path), f.data)) quietly(() => FS.writeFile(f.path, f.data));
        close([f.path]);
      };
      // Una copia con un nome: salvando non deve restare fra i file di servizio
      const openAutosave = async (f) => {
        await prepareText(f.data);
        const path = await pathFor(TEXT.recovered(autosaveName(f.path)), null, f.data);
        quietly(() => FS.writeFile(path, f.data));
        close([path]);
      };
      const fileButton = (f, name, act) => element('button', { type: 'button', className: 'file', onclick: () => act(f) },
        element('span', { className: 'name', textContent: name }),
        element('small', { textContent: `${new Date(f.time).toLocaleString(document.documentElement.lang)} · ${size(f.data.length)}` }));
      const list = element('ul', {}, ...stored.map((f) => {
        const remove = element('button', { type: 'button', textContent: TEXT.remove, label: `${TEXT.remove} ${baseName(f.path)}` });
        const item = element('li', {},
          fileButton(f, baseName(f.path), openStored),
          element('button', { type: 'button', textContent: TEXT.download, onclick: () => download(baseName(f.path), f.data) }),
          remove);
        remove.onclick = async () => {
          if (remove.textContent !== TEXT.reallyRemove) { remove.textContent = TEXT.reallyRemove; return; }
          if (exists(f.path)) quietly(() => FS.unlink(f.path));
          await request(table('files', 'readwrite').delete(f.path));
          await linkTo(f.path, null);
          item.remove();
        };
        return item;
      }));
      dropTarget = async (dropped) => close(await Promise.all(dropped.map((d) => takeFile(d.file, d.handle, isImport))));
      return [
        element('div', {}, element('button', {
          type: 'button', className: 'main first', textContent: TEXT.fromDevice,
          onclick: async () => {
            const picked = await pickFromDevice(filters, multiple);
            if (picked.length) close(await Promise.all(picked.map((p) => takeFile(p.file, p.handle, isImport))));
          },
        }), ' ', element('small', { textContent: TEXT.dropHint })),
        element('h3', { textContent: TEXT.stored }),
        stored.length ? list : element('p', { textContent: TEXT.nothingStored }),
        ...autosaves.length ? [
          element('h3', { textContent: TEXT.autosaved }),
          element('ul', {}, ...autosaves.map((f) => element('li', {}, fileButton(f, autosaveName(f.path), openAutosave)))),
        ] : [],
        element('div', { className: 'buttons' }, element('button', { type: 'button', textContent: TEXT.cancel, onclick: () => close([]) })),
      ];
    }, []).finally(() => { dropTarget = null; });
  }

  /** Il browser ha gia' chiesto se sostituire il file: Inkscape non deve chiederlo di nuovo per la copia in memoria. */
  function clearTheWay(path) {
    if (exists(path)) quietly(() => { FS.unlink(path); unsaved.delete(path); });
    navigator.storage?.persist?.().catch(() => {});
    return [path];
  }

  async function saveWithPicker(name, filters) {
    const types = filters.map((f) => ({ description: f.name, endings: [...new Set(f.patterns.map(suffix).filter(Boolean))] }))
      .filter((t) => t.endings.length && t.endings.every((e) => e.length <= 16));
    // Il primo tipo e' quello proposto
    const mine = (t) => t.endings.some((e) => name.toLowerCase().endsWith(e));
    types.sort((a, b) => mine(b) - mine(a));
    const handle = await showSaveFilePicker({
      suggestedName: name, types: types.map((t) => ({ description: t.description, accept: { [mime(t.endings[0])]: t.endings } })),
    });
    const path = await pathFor(handle.name, handle);
    await linkTo(path, handle);
    return clearTheWay(path);
  }

  async function chooseSave({ title, name, filters }) {
    if (globalThis.showSaveFilePicker) {
      try {
        // Il selettore si apre solo poco dopo un clic o un tasto: altrimenti lo si chiede con un pulsante
        if (navigator.userActivation?.isActive !== false) return await saveWithPicker(name, filters);
        return await showPanel(title, (close) => [
          element('p', { textContent: name }),
          element('div', { className: 'buttons' },
            element('button', { type: 'button', textContent: TEXT.cancel, onclick: () => close([]) }),
            element('button', {
              type: 'button', className: 'main first', textContent: TEXT.chooseWhere,
              onclick: () => saveWithPicker(name, filters).then(close, (error) => { if (!isAbort(error)) close(askName({ title, name, filters })); }),
            })),
        ], []);
      } catch (error) {
        if (isAbort(error)) return [];
        console.warn(error);
      }
    }
    return askName({ title, name, filters });
  }

  /** Senza selettore di salvataggio: si chiedono nome e formato, poi il file si scarica. */
  function askName({ title, name, filters }) {
    const formats = filters.map((f) => ({ name: f.name, ending: suffix(f.patterns[0] ?? '') })).filter((f) => f.ending);
    return showPanel(title, (close) => {
      const field = element('input', { type: 'text', value: name, className: 'first', spellcheck: false });
      const known = () => formats.filter((f) => field.value.toLowerCase().endsWith(f.ending)).sort((a, b) => b.ending.length - a.ending.length)[0];
      const select = element('select', {}, ...formats.map((f) => element('option', { value: f.ending, textContent: f.name })));
      const note = element('p', { textContent: TEXT.replaces });
      const update = () => {
        if (known()) select.value = known().ending;
        note.style.visibility = exists(`${HOME}/${field.value.trim()}`) ? 'visible' : 'hidden';
      };
      select.onchange = () => {
        field.value = (known() ? field.value.slice(0, -known().ending.length) : field.value) + select.value;
        update();
      };
      field.oninput = update;
      update();
      const save = async () => {
        let value = field.value.trim().replace(/[/\\\x00-\x1f]/g, '_').replace(/^\.+/, '');
        if (!value) return field.focus();
        if (!known() && select.value) value += select.value;
        const path = `${HOME}/${value}`;
        await linkTo(path, null);
        close(clearTheWay(path));
      };
      field.onkeydown = (event) => { if (event.key === 'Enter') save(); };
      setTimeout(() => field.setSelectionRange(0, Math.max(0, name.lastIndexOf('.'))));
      return [
        element('label', {}, TEXT.fileName, field),
        formats.length ? element('label', {}, TEXT.format, select) : null,
        note,
        element('div', { className: 'buttons' },
          element('button', { type: 'button', textContent: TEXT.cancel, onclick: () => close([]) }),
          element('button', { type: 'button', className: 'main', textContent: TEXT.save, onclick: save })),
      ].filter(Boolean);
    }, []);
  }

  // ---------------------------------------------------------------- trascinamento di file

  let dropTarget = null; // un pannello aperto prende i file al posto di Inkscape
  let dropHint = null;
  const hasFiles = (event) => event.dataTransfer?.types.includes('Files');

  addEventListener('dragover', (event) => {
    if (!hasFiles(event)) return;
    event.preventDefault();
    if (!dropHint) document.body.append(dropHint = pageUi('drop', TEXT.dropToOpen));
  });
  addEventListener('dragleave', (event) => { if (!event.relatedTarget) { dropHint?.remove(); dropHint = null; } });
  addEventListener('drop', async (event) => {
    if (!hasFiles(event)) return;
    event.preventDefault();
    dropHint?.remove();
    dropHint = null;
    // Tutto prima del primo await: poi dataTransfer e' vuoto
    const files = await Promise.all([...event.dataTransfer.items].filter((i) => i.kind === 'file').map(async (item) => {
      const file = item.getAsFile();
      const handle = await item.getAsFileSystemHandle?.().catch(() => null);
      return handle?.kind === 'directory' ? null : { file, handle: handle ?? null };
    }));
    const dropped = files.filter((d) => d?.file);
    if (!dropped.length) return;
    if (dropTarget) return dropTarget(dropped);
    for (const { file, handle } of dropped) {
      // Le immagini vanno nel documento aperto, i disegni si aprono
      const isImport = /\.(png|jpe?g|gif|webp|bmp|tiff?|ico)$/i.test(file.name);
      const path = await takeFile(file, handle, isImport);
      inkscapePage.open?.(path, isImport);
    }
  });

  // ---------------------------------------------------------------- avvio e chiusura

  let ended = false;
  function endScreen(text) {
    if (ended) return;
    ended = true;
    document.querySelector('.backdrop[data-page-ui]')?.remove();
    showPanel(PRODUCT.name, () => [
      element('p', { textContent: text }),
      element('div', { className: 'buttons' },
        element('button', { type: 'button', className: 'main first', textContent: TEXT.restart, onclick: () => location.reload() })),
    ]);
  }

  globalThis.inkscapePage = {
    chooseOpen,
    chooseSave,
    closed: () => endScreen(TEXT.closed(PRODUCT.name)),
    crashed: () => endScreen(TEXT.crashed(PRODUCT.name)),
    fontMissing: (which) => toast(which === 'other' ? TEXT.noOtherFont : TEXT.noFont),
  };

  const hasChanges = () => { try { return !ended && inkscapePage.hasChanges?.(); } catch { return false; } };
  addEventListener('beforeunload', (event) => {
    if (hasChanges() || !ended && (working || undelivered.size)) event.preventDefault();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden' && !ended) try { inkscapePage.saveState?.(); } catch { /* programma caduto */ }
  });

  // Tasti del browser che Inkscape non deve prendere: ricarica, schermo intero, strumenti di sviluppo. Tutti gli altri
  // li ferma broadway.js. F5 perde l'ellisse, che resta su E; Ctrl+R resta ai righelli.
  addEventListener('keydown', (event) => {
    const { key, code, ctrlKey, shiftKey } = event;
    if (key === 'F5' || key === 'F11' && !shiftKey && !ctrlKey || ctrlKey && shiftKey && ['KeyI', 'KeyJ'].includes(code)) event.stopImmediatePropagation();
  }, true);

  // Il titolo della scheda e' quello della finestra del documento
  gtkBroadwayPage.onTitle = (id, title) => { if (title.endsWith(` - ${PRODUCT.name}`)) document.title = title; };

  // SVG negli appunti. inkscape:clipboard c'e' solo in cio' che ha copiato Inkscape, anche in un'altra scheda.
  gtkBroadwayPage.textFormat = (text) => {
    if (!/^\s*(?:<\?xml[^>]*\?>\s*)?(?:<!--[\s\S]*?-->\s*|<!DOCTYPE[^>]*>\s*)*<svg[\s>]/.test(text)) return null;
    return text.includes('<inkscape:clipboard') ? 'image/x-inkscape-svg' : 'image/svg+xml';
  };

  Module.preRun.push(() => {
    ENV.INKSCAPE_PRODUCT_NAME ??= PRODUCT.name;

    Module.addRunDependency('user files');
    (async () => {
      try {
        database = await openDatabase();
        for (const { path, data } of await request(table('files').getAll())) {
          FS.mkdirTree(path.slice(0, path.lastIndexOf('/')));
          FS.writeFile(path, data);
        }
      } catch (error) {
        console.error(error);
        toast(TEXT.notStored);
      }
      watchFileSystem();
      Module.removeRunDependency('user files');
    })();
  });

  const { onRuntimeInitialized, onAbort } = Module;
  Module.onRuntimeInitialized = () => {
    onRuntimeInitialized?.();
    // Qui e non in preRun: la pagina puo' impostare ENV dopo questo file
    PRODUCT.name = ENV.INKSCAPE_PRODUCT_NAME;
    document.title = PRODUCT.name;
    // Inkscape vi scrive cio' che incolla, e non la crea
    FS.mkdirTree(`${HOME}/.cache`);
    // Le preferenze iniziali arrivano con i dati: solo per chi non ha le sue
    const mine = `${ENV.INKSCAPE_PROFILE_DIR}/preferences.xml`;
    if (!exists(mine) && exists(DEFAULT_PREFERENCES)) {
      FS.mkdirTree(ENV.INKSCAPE_PROFILE_DIR);
      FS.writeFile(mine, FS.readFile(DEFAULT_PREFERENCES));
    }
  };
  Module.onAbort = (what) => {
    onAbort?.(what);
    if (onAbort && document.getElementById('gtk-loading')) return; // non e' ancora partito: lo dice la pagina che ospita
    inkscapePage.crashed();
  };
})();
