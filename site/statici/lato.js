// Barra e pannello dell'assistente, a destra dell'app.
//
// Vincolo di Broadway: le finestre GTK sono div assoluti in body e il mouse si legge con pageX/pageY, quindi
// l'area dell'app deve cominciare in 0,0. Si toglie spazio solo a destra: broadway.js chiede la dimensione a
// window.innerWidth, e qui innerWidth risponde "larghezza della finestra meno barra e pannello".
// Va caricato prima di broadway.js, che resta quello di upstream.
//
// Aggancio per l'assistente: vedi montaAssistente() in fondo.
const $ = (id) => document.getElementById(id);
const lato = $('lato'), pannello = $('pannello'), bordo = $('bordo'), apriBottone = $('apri-assistente'), info = $('info');

const BARRA = 40;        // come --barra-lato in app.css
const MINIMO = 260, MASSIMO = 720;
const APP_MINIMA = 480;  // sotto questa larghezza dell'app il pannello la copre invece di stringerla
const descrittore = Object.getOwnPropertyDescriptor(window, 'innerWidth');
const finestra = () => descrittore.get.call(window);

let desiderata = 340, aperto = false, visibile = false;
const spazio = () => finestra() - BARRA;
const sovrapposto = () => spazio() - MINIMO < APP_MINIMA;
const larghezza = () => (sovrapposto() ? spazio() : Math.round(Math.min(Math.max(desiderata, MINIMO), MASSIMO, spazio() - APP_MINIMA)));

Object.defineProperty(window, 'innerWidth', {
  configurable: true, enumerable: true,
  get: () => spazio() - (aperto && !sovrapposto() ? larghezza() : 0),
});

function disponi() {
  pannello.style.width = `${larghezza()}px`;
  bordo.hidden = sovrapposto();
  bordo.setAttribute('aria-valuemin', MINIMO);
  bordo.setAttribute('aria-valuemax', Math.max(MINIMO, Math.min(MASSIMO, spazio() - APP_MINIMA)));
  bordo.setAttribute('aria-valuenow', larghezza());
}
let attesa;
function avvisaApp() { // GTK rifa' la disposizione a ogni avviso: durante il trascinamento al massimo 10 al secondo
  attesa ??= setTimeout(() => { attesa = null; dispatchEvent(new Event('resize')); }, 100);
}
addEventListener('resize', disponi); // registrato prima di broadway.js, quindi eseguito prima

// Gli eventi del pannello non devono arrivare a broadway.js, che ascolta su document e annulla tasti e clic.
// Fa eccezione un trascinamento cominciato nell'app: GTK deve vedere anche il rilascio.
let premutoNellApp = false;
document.addEventListener('mousedown', (e) => {
  premutoNellApp = !lato.contains(e.target);
  // broadway.js annulla il mousedown, quindi il fuoco non lascerebbe da solo il pannello
  if (premutoNellApp && lato.contains(document.activeElement)) document.activeElement.blur();
}, true);
addEventListener('mouseup', () => { setTimeout(() => { premutoNellApp = false; }); }, true);
export function isola(elemento) {
  for (const tipo of ['mousedown', 'mouseup', 'mousemove', 'mouseover', 'mouseout', 'keydown', 'keypress', 'keyup', 'contextmenu',
    'mousewheel', 'DOMMouseScroll', 'touchstart', 'touchmove', 'touchend']) {
    elemento.addEventListener(tipo, (e) => { if (!premutoNellApp || !tipo.startsWith('mouse')) e.stopPropagation(); });
  }
}
isola(lato);

export function apri() {
  if (aperto) return;
  aperto = true;
  pannello.hidden = false;
  apriBottone.setAttribute('aria-expanded', 'true');
  disponi(); avvisaApp();
  document.dispatchEvent(new CustomEvent('pannello-assistente', { detail: { aperto } }));
  carica();
}
export function chiudi() {
  if (!aperto) return;
  const dentro = pannello.contains(document.activeElement);
  aperto = false;
  pannello.hidden = true;
  apriBottone.setAttribute('aria-expanded', 'false');
  if (dentro) apriBottone.focus();
  avvisaApp();
  document.dispatchEvent(new CustomEvent('pannello-assistente', { detail: { aperto } }));
}
apriBottone.addEventListener('click', () => (aperto ? chiudi() : apri()));
$('chiudi-assistente').addEventListener('click', chiudi);
$('apri-info').addEventListener('click', () => info.showModal());
info.addEventListener('click', (e) => { // clic fuori dal riquadro
  const r = info.getBoundingClientRect();
  if (e.target === info && (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)) info.close();
});

const cambia = (l) => { desiderata = Math.min(Math.max(l, MINIMO), MASSIMO); disponi(); avvisaApp(); };
bordo.addEventListener('pointerdown', (e) => {
  bordo.setPointerCapture(e.pointerId);
  const muovi = (m) => cambia(spazio() - m.clientX);
  bordo.addEventListener('pointermove', muovi);
  bordo.addEventListener('lostpointercapture', () => bordo.removeEventListener('pointermove', muovi), { once: true });
});
bordo.addEventListener('keydown', (e) => {
  const d = { ArrowLeft: 20, ArrowRight: -20, Home: -MASSIMO, End: MASSIMO }[e.key];
  if (d) { e.preventDefault(); cambia(larghezza() + d); }
});
pannello.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !e.defaultPrevented) chiudi(); });

// L'app riceve tutti i tasti, Tab compreso: serve una scorciatoia per uscirne
document.addEventListener('keydown', (e) => {
  if (e.key !== 'F6' || !e.ctrlKey || !e.shiftKey || !visibile) return;
  e.preventDefault(); e.stopImmediatePropagation();
  if (lato.contains(document.activeElement)) document.activeElement.blur(); else apriBottone.focus();
}, true);

// Chiamata da app.js quando compare la prima finestra
export function mostra() { visibile = true; lato.hidden = false; disponi(); }

// --- Aggancio per l'assistente ---
// config.json, "assistente.modulo": modulo ES dentro "assistente.cartella" (copiata nel sito con i suoi file) che esporta
//   monta({ contenitore, lang, Module, apri, chiudi })
// Il modulo si scarica alla prima apertura del pannello, mai prima: senza assistente non parte nessuna richiesta.
let modulo, lingua, testi, montato = false;
export function configura(o) { ({ modulo, lingua, testi } = o); }
async function carica() {
  if (!modulo || montato) return;
  montato = true;
  const contenitore = $('assistente');
  contenitore.textContent = testi.assistenteCarico;
  try {
    const { monta } = await import(modulo);
    contenitore.textContent = '';
    await monta({ contenitore, lang: lingua, Module: globalThis.Module, apri, chiudi });
  } catch (e) {
    montato = false; // riaprendo il pannello si riprova
    console.error(e);
    contenitore.textContent = testi.assistenteErrore;
  }
}
