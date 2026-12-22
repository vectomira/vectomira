// Imita la pagina GTK con Broadway: superfici = <div> assoluti figli di body con la proprieta' `surface`,
// contenuto in <img> PNG, eventi ascoltati su document, un "orologio" a 33 ms come quello di GTK.
// Non e' GTK: serve solo a controllare gli strumenti contro valori noti.
// Parametri: ?ritardo=ms prima della finestra (800); ?scatti=ms blocca la pagina ogni 20 ridisegni (0).
const opt = new URLSearchParams(location.search);
const DELAY = Number(opt.get('ritardo') ?? 800);
const JANK = Number(opt.get('scatti') ?? 0);
const TICK = 33, ROW = 30, ROWS = 14, BUTTON_X = 460;
const state = { first: 0, text: '', clicks: 0, frozen: false, dirty: false, draws: 0 };
globalThis.statoFinto = state;

function png(text, w, h, bg = '#fff') {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d');
  g.fillStyle = bg; g.fillRect(0, 0, w, h);
  g.fillStyle = '#222'; g.font = '15px sans-serif'; g.fillText(text, 8, h / 2 + 5);
  return c.toDataURL('image/png');
}
function surface(id, x, y, w, h) {
  const div = document.createElement('div');
  div.surface = { id };
  div.style.cssText = `position:absolute;left:${x}px;top:${y}px;width:${w}px;height:${h}px;visibility:hidden;background:#ddd`;
  document.body.appendChild(div);
  return div;
}
function img(parent, x, y, src = '') {
  const i = new Image();
  i.style.cssText = `position:absolute;left:${x}px;top:${y}px`;
  if (src) i.src = src;
  parent.appendChild(i);
  return i;
}
const BUTTONS = [
  ['Conta', () => { state.clicks++; console.log(`STATO contatore=${state.clicks}`); }],
  ['Errore (trap)', () => { console.error('Aborted(prova voluta)'); throw new WebAssembly.RuntimeError('unreachable'); }],
  ['Rifiuto di promessa', () => { Promise.reject(new Error('SuspendError: prova voluta')); }],
  ['Blocca il thread', () => { for (;;); }],
  ['Ferma solo l\'app', () => { state.frozen = true; }],
];

async function main() {
  const [{ instance }, data] = await Promise.all([
    WebAssembly.instantiateStreaming(fetch('dist/finto.wasm')),
    fetch('dist/dati.data').then((r) => r.arrayBuffer()),
  ]);
  new Uint8Array(instance.exports.memory.buffer).fill(1); // pagine davvero occupate: 10 MiB
  console.log(`STATO dati=${data.byteLength}`);
  await new Promise((r) => setTimeout(r, DELAY));

  const win = surface(1, 40, 40, 900, 600);
  const rows = Array.from({ length: ROWS }, (_, i) => img(win, 10, 10 + i * ROW));
  const field = img(win, 420, 10);
  const count = img(win, 420, 50);
  BUTTONS.forEach(([name], i) => img(win, 420, 100 + i * 40, png(name, 200, 32, '#bcd')));

  const draw = () => {
    rows.forEach((r, i) => { r.src = png(`Riga ${state.first + i}`, 380, ROW - 2); });
    field.src = png(state.text.slice(-30) || '(campo)', 300, 32);
    count.src = png(`Clic: ${state.clicks}`, 300, 32);
  };
  draw();
  win.style.visibility = 'visible';
  document.getElementById('gtk-loading').remove();
  console.log('STATO finestra=900x600');

  setInterval(() => {
    if (!state.dirty || state.frozen) return;
    state.dirty = false;
    requestAnimationFrame(() => {
      draw();
      if (JANK && ++state.draws % 20 === 0) { const t = performance.now(); while (performance.now() - t < JANK); }
    });
  }, TICK);

  document.addEventListener('mousewheel', (e) => {
    e.preventDefault();
    if (state.frozen) return;
    state.first = Math.max(0, state.first + Math.sign(e.deltaY));
    state.dirty = true;
  }, { passive: false });
  document.addEventListener('keydown', (e) => {
    e.preventDefault();
    if (state.frozen) return;
    if (e.key === 'Backspace') state.text = state.text.slice(0, -1);
    else if (e.key === 'Escape') state.text = '';
    else if (e.key.length === 1) state.text += e.key;
    state.dirty = true;
  });
  document.addEventListener('mousedown', (e) => {
    const i = Math.floor((e.pageY - 140) / 40);
    if (state.frozen || e.pageX < BUTTON_X || e.pageX > BUTTON_X + 200 || !BUTTONS[i]) return;
    state.dirty = true;
    BUTTONS[i][1]();
  });
}
main();
