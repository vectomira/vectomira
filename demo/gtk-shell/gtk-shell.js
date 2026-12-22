// Collega un programma GTK (Broadway in pagina) a broadway.js di GTK.
// Va caricato dopo broadway.js e prima del programma. Contratto: gdk/broadway/broadway-page.h.
//
// broadway.js resta quello di upstream: la sua connect(), che apre un WebSocket, non viene chiamata.

globalThis.gtkBroadwayPage = {
  // Chiamata da GTK mentre apre il display, prima della prima finestra.
  open(send) {
    inputSocket = { send };
    start(); // registra gli eventi e spedisce subito la dimensione della pagina
    active = true;
  },
  receive(buffer) {
    handleMessage(buffer);
    if (inputMethod.wanted !== showKeyboard) inputMethod.follow(); // broadway.js: GTK aspetta del testo
  },
  // Titolo di una finestra. L'applicazione puo' dare onTitle per aggiornare quello della scheda.
  titles: new Map(),
  title(id, title) {
    this.titles.set(id, title);
    this.onTitle?.(id, title);
  },
  // L'applicazione ha copiato qualcosa: Map da tipo MIME a Uint8Array. Il testo e' in "text/plain...".
  async clipboardWrite(items) {
    const data = {};
    let text = null;
    for (const [type, bytes] of items) {
      const name = type.split(';')[0];
      if (name === 'text/plain') text = new TextDecoder().decode(bytes);
      if (name === 'text/plain' || globalThis.ClipboardItem?.supports?.(name) || name === 'image/png') {
        data[name] = new Blob([bytes], { type: name });
      }
    }
    if (!Object.keys(data).length) return;
    clipboard.written = text === null ? null : normalize(text);
    try {
      await navigator.clipboard.write([new ClipboardItem(data)]);
    } catch (error) {
      if (text === null) return console.warn(`Appunti: copia non riuscita: ${error}`);
      await navigator.clipboard?.writeText(text).catch((e) => console.warn(`Appunti: copia non riuscita: ${e}`));
    }
  },
  // Facoltativa: tipo MIME piu' preciso di un testo, per esempio SVG. Si aggiunge al testo.
  textFormat: null,
  // Facoltativa: da aspettare prima di dare a GTK un testo che viene da fuori, per esempio per caricare un font.
  prepareText: null,
};

// Appunti di sistema. Con Ctrl+V il browser consegna gli appunti nell'evento "paste", senza chiedere permessi, ma
// solo se nessuno blocca il tasto: broadway.js blocca tutto cio' che ha Ctrl. Quindi il tasto si trattiene qui, si
// passano gli appunti a GTK e poi si ripete il tasto, con quelli arrivati nel frattempo.
const clipboard = { written: null, held: null, timer: 0 };
const normalize = (text) => text.replace(/\r\n?/g, '\n');

function sendClipboard(items) { // [[tipo, Uint8Array]]
  if (!items.length || !Module._gtk_broadway_page_clipboard_add) return;
  const copy = (bytes) => {
    const at = Module._gtk_broadway_page_clipboard_alloc(bytes.length || 1);
    HEAPU8.set(bytes, at);
    return at;
  };
  for (const [type, bytes] of items) {
    Module._gtk_broadway_page_clipboard_add(copy(new TextEncoder().encode(`${type}\0`)), copy(bytes), bytes.length);
  }
  Module._gtk_broadway_page_clipboard_commit();
}

// text: stringa o ''; blobs: immagini
async function offerClipboard(text, blobs) {
  // Cio' che ha copiato l'applicazione stessa: GTK ha gia' l'originale, piu' completo
  if (text && normalize(text) === clipboard.written) return;
  if (!text && !blobs.length) return;
  clipboard.written = null;
  const items = [];
  if (text) {
    await gtkBroadwayPage.prepareText?.(text);
    const bytes = new TextEncoder().encode(normalize(text));
    items.push(['text/plain;charset=utf-8', bytes], ['text/plain', bytes]);
    const format = gtkBroadwayPage.textFormat?.(text);
    if (format) items.push([format, bytes]);
  }
  for (const blob of blobs) items.push([blob.type, new Uint8Array(await blob.arrayBuffer())]);
  sendClipboard(items);
}

function releaseKeys() {
  clearTimeout(clipboard.timer);
  const events = clipboard.held;
  clipboard.held = null;
  const handlers = { keydown: onKeyDown, keypress: onKeyPress, keyup: onKeyUp };
  for (const event of events ?? []) handlers[event.type](event);
}

// Gli elementi della pagina che non sono di GTK (attributo data-page-ui) tengono i loro eventi
const isPageUi = (event) => event.target instanceof Element && event.target.closest('[data-page-ui]');

// Metodi di input (cinese, giapponese, tasti morti del sistema, pannello delle emoji). Il browser li offre solo a un
// campo modificabile con il fuoco. Mentre GTK aspetta del testo (GtkIMContextBroadway chiede la tastiera) il fuoco sta
// in un campo invisibile: i tasti normali li prende broadway.js come sempre, una composizione resta al browser e il
// testo finito arriva a GTK come una sequenza di tasti Unicode. Fuori dai campi di testo il fuoco non c'e', cosi' una
// lettera resta una scorciatoia anche con il metodo di input acceso.
const inputMethod = {
  wanted: false,
  field: Object.assign(document.createElement('textarea'), { id: 'gtk-input-method', tabIndex: -1, spellcheck: false, rows: 1 }),
  at: [0, 0],
  follow() {
    this.wanted = showKeyboard;
    const { activeElement } = document, { field } = this;
    if (!this.wanted) return field.blur();
    if (!field.isConnected) document.body.append(field);
    if (!activeElement || activeElement === document.body) field.focus({ preventScroll: true });
  },
  // Durante la composizione il campo si vede, vicino all'ultimo clic: GTK non dice alla pagina dov'e' il cursore
  show(composing) {
    const [x, y] = this.at;
    this.field.style.cssText = `position:fixed;left:${Math.min(x, innerWidth - 240)}px;top:${Math.min(y + 8, innerHeight - 40)}px;padding:2px 4px;margin:0;border:1px solid #1f5fbf;`
      + `font:16px system-ui,sans-serif;width:14em;height:1.6em;resize:none;outline:none;overflow:hidden;z-index:100001;pointer-events:none;opacity:${composing ? 1 : 0}`;
  },
  async commit(text) {
    this.field.value = '';
    this.show(false);
    if (!text) return;
    await gtkBroadwayPage.prepareText?.(text);
    for (const c of text.replace(/\r\n?/g, '\n')) {
      const code = c.codePointAt(0);
      const key = c === '\n' ? 0xff0d : code < 0x100 ? code : 0x1000000 + code; // keysym
      sendInput(BROADWAY_EVENT_KEY_PRESS, [key, 0]);
      sendInput(BROADWAY_EVENT_KEY_RELEASE, [key, 0]);
    }
  },
};
inputMethod.field.setAttribute('aria-hidden', 'true');
inputMethod.show(false);
inputMethod.field.addEventListener('compositionstart', () => inputMethod.show(true));
inputMethod.field.addEventListener('compositionend', (event) => inputMethod.commit(event.data));
// Testo senza composizione ne' tasti: pannello delle emoji, dettatura
inputMethod.field.addEventListener('input', (event) => { if (!event.isComposing) inputMethod.commit(inputMethod.field.value); });
addEventListener('mousedown', (event) => {
  if (isPageUi(event) || !event.target.closest?.('body > div')?.surface) return;
  inputMethod.at = [event.clientX, event.clientY];
  inputMethod.show(false);
  // broadway.js annulla il mousedown: il fuoco non si muove da solo
  if (inputMethod.wanted) setTimeout(() => { if (inputMethod.wanted) inputMethod.field.focus({ preventScroll: true }); });
}, true);

for (const type of ['keydown', 'keypress', 'keyup']) {
  addEventListener(type, (event) => {
    if (!active || isPageUi(event)) return;
    if (event.isComposing || event.keyCode === 229) return event.stopImmediatePropagation(); // e' del metodo di input
    if (clipboard.held) {
      event.stopImmediatePropagation();
      if (event.repeat || type === 'keypress') event.preventDefault();
      clipboard.held.push(event);
      return;
    }
    const paste = event.ctrlKey && event.code === 'KeyV' || event.shiftKey && event.key === 'Insert';
    if (type !== 'keydown' || !paste) return;
    event.stopImmediatePropagation();
    clipboard.held = [event];
    // Ctrl+Alt+V e simili non producono "paste"
    clipboard.timer = setTimeout(releaseKeys, 50);
  }, true);
}

addEventListener('paste', async (event) => {
  if (!active || isPageUi(event)) return;
  event.preventDefault();
  clearTimeout(clipboard.timer);
  const data = event.clipboardData;
  const images = [...data.items].filter((i) => i.kind === 'file' && /^image\/(png|jpeg|svg\+xml)$/.test(i.type))
    .map((i) => i.getAsFile()).filter(Boolean);
  try {
    await offerClipboard(data.getData('text/plain'), images);
  } finally {
    releaseKeys();
  }
}, true);

// "Incolla" dal menu non produce "paste". Se l'utente ha gia' dato il permesso di leggere gli appunti, li si
// aggiorna quando la scheda riprende il fuoco; altrimenti dal menu si incolla l'ultimo contenuto conosciuto.
addEventListener('focus', async () => {
  if (!active || !navigator.clipboard?.read) return;
  try {
    const { state } = await navigator.permissions.query({ name: 'clipboard-read' });
    if (state !== 'granted') return;
    let text = '';
    const images = [];
    for (const item of await navigator.clipboard.read()) {
      if (item.types.includes('text/plain')) text = await (await item.getType('text/plain')).text();
      if (item.types.includes('image/png')) images.push(await item.getType('image/png'));
    }
    await offerClipboard(text, images);
  } catch { /* permesso sconosciuto a questo browser, o scheda di nuovo senza fuoco */ }
});

// Variabili d'ambiente per GTK: motivi in docs/progetto-ponte-broadway.md, sezione d5.
const GTK_ENV = {
  GDK_BACKEND: 'broadway',
  GDK_DEBUG: 'no-portals',
  GDK_DISABLE: 'threads,gl,vulkan,dmabuf',
  GTK_A11Y: 'none',
  GSETTINGS_BACKEND: 'memory',
  DBUS_SESSION_BUS_ADDRESS: 'disabled:',
  XDG_DATA_DIRS: '/usr/share',
  LANG: 'en_US.UTF-8',
};

var Module = {
  arguments: new URLSearchParams(location.search).getAll('arg'),
  preRun: [() => Object.assign(ENV, GTK_ENV)],
  print: (text) => console.log(text),
  printErr: (text) => console.error(text),
};

// Istante in cui la prima superficie e' visibile e ha un contenuto, in ms dall'inizio del caricamento.
(function waitFirstWindow() {
  const shown = [...document.querySelectorAll('body > div')]
    .some((d) => d.surface && d.style.visibility !== 'hidden' && d.querySelector('div, img'));
  if (!shown) return requestAnimationFrame(waitFirstWindow);
  globalThis.gtkFirstWindowMs = Math.round(performance.now());
  document.getElementById('gtk-loading')?.remove();
  console.log(`STATO prima-finestra-ms=${globalThis.gtkFirstWindowMs}`);
})();
