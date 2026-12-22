// L'uccello della pagina iniziale: un tracciato SVG chiuso (M + soli C) con i nodi modificabili.
const tavola = document.getElementById('tavola');
const svg = tavola.querySelector('svg');
const forma = svg.querySelector('.forma');
const strato = svg.querySelector('.maniglie');
const codice = document.getElementById('codice');
const NS = svg.namespaceURI;
const iniziale = forma.getAttribute('d');

// Nodo: posizione p, maniglia in entrata a, in uscita b (coordinate assolute)
let nodi, scelto = 2;
function leggi(d) {
  const n = d.match(/-?[\d.]+/g).map(Number);
  const punti = [];
  for (let i = 0; i < n.length; i += 2) punti.push([n[i], n[i + 1]]);
  const quanti = (punti.length - 1) / 3;
  return Array.from({ length: quanti }, (_, i) => {
    const p = punti[3 * i], b = punti[3 * i + 1], a = punti[i ? 3 * i - 1 : punti.length - 2];
    const seno = (p[0] - a[0]) * (b[1] - p[1]) - (p[1] - a[1]) * (b[0] - p[0]);
    const lunghi = Math.hypot(p[0] - a[0], p[1] - a[1]) * Math.hypot(b[0] - p[0], b[1] - p[1]);
    return { p: [...p], a: [...a], b: [...b], liscio: Math.abs(seno) < 0.05 * lunghi };
  });
}
function scriviD() {
  const c = (v) => v.map((x) => Math.round(x)).join(' ');
  return `M${c(nodi[0].p)}` + nodi.map((n, i) => {
    const dopo = nodi[(i + 1) % nodi.length];
    return ` C${c(n.b)} ${c(dopo.a)} ${c(dopo.p)}`;
  }).join('') + ' Z';
}

const crea = (nome, attributi, padre) => {
  const e = document.createElementNS(NS, nome);
  for (const [k, v] of Object.entries(attributi)) e.setAttribute(k, v);
  return padre.appendChild(e);
};
// Gli elementi si creano una volta e poi si spostano: cosi' il trascinamento e il fuoco non si perdono
const linee = ['a', 'b'].map((lato) => ({ lato, linea: crea('line', {}, strato), punta: crea('circle', { r: 6 }, strato), presa: crea('circle', { r: 16, class: 'presa' }, strato) }));
let gruppi;
function costruisci() {
  nodi = leggi(iniziale);
  gruppi = nodi.map((_, i) => {
    const g = crea('g', { tabindex: 0, role: 'button', 'aria-label': tavola.dataset.nodo.replace('{n}', i + 1) }, strato);
    crea('rect', { x: -18, y: -18, width: 36, height: 36, class: 'presa' }, g);
    crea('rect', { x: -7, y: -7, width: 14, height: 14, class: 'punto' }, g);
    g.addEventListener('focus', () => { scelto = i; disegna(); });
    g.addEventListener('keydown', (e) => {
      const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
      if (!d) return;
      e.preventDefault();
      sposta(i, d[0] * (e.shiftKey ? 20 : 5), d[1] * (e.shiftKey ? 20 : 5));
    });
    trascina(g, () => { scelto = i; }, (dx, dy) => sposta(i, dx, dy));
    return g;
  });
}
function sposta(i, dx, dy) {
  for (const k of ['p', 'a', 'b']) { nodi[i][k][0] += dx; nodi[i][k][1] += dy; }
  disegna();
}
function spostaManiglia(lato, dx, dy) {
  const n = nodi[scelto], m = n[lato], o = n[lato === 'a' ? 'b' : 'a'];
  m[0] += dx; m[1] += dy;
  const lunga = Math.hypot(m[0] - n.p[0], m[1] - n.p[1]);
  if (n.liscio && lunga > 1) { // nodo liscio: l'altra maniglia resta allineata
    const l = Math.hypot(o[0] - n.p[0], o[1] - n.p[1]) / lunga;
    o[0] = n.p[0] - (m[0] - n.p[0]) * l;
    o[1] = n.p[1] - (m[1] - n.p[1]) * l;
  }
  disegna();
}
function trascina(elemento, inizio, muovi) {
  elemento.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    elemento.setPointerCapture(e.pointerId);
    inizio();
    disegna();
    let da = [e.clientX, e.clientY];
    const mosso = (m) => {
      const s = svg.getScreenCTM().a;
      muovi((m.clientX - da[0]) / s, (m.clientY - da[1]) / s);
      da = [m.clientX, m.clientY];
    };
    elemento.addEventListener('pointermove', mosso);
    elemento.addEventListener('lostpointercapture', () => elemento.removeEventListener('pointermove', mosso), { once: true });
  });
}
function disegna() {
  const d = scriviD();
  forma.setAttribute('d', d);
  codice.textContent = d;
  gruppi.forEach((g, i) => {
    g.setAttribute('transform', `translate(${nodi[i].p})`);
    g.lastChild.classList.toggle('scelto', i === scelto);
  });
  for (const { lato, linea, punta, presa } of linee) {
    const [x, y] = nodi[scelto][lato], [px, py] = nodi[scelto].p;
    for (const [k, v] of Object.entries({ x1: px, y1: py, x2: x, y2: y })) linea.setAttribute(k, v);
    for (const c of [punta, presa]) { c.setAttribute('cx', x); c.setAttribute('cy', y); }
  }
}
for (const { lato, presa } of linee) trascina(presa, () => {}, (dx, dy) => spostaManiglia(lato, dx, dy));

const azioni = {
  ripristina() { nodi = leggi(iniziale); disegna(); },
  salva() {
    const ala = svg.querySelector('.ala').getAttribute('d');
    const testo = `<svg xmlns="${NS}" viewBox="${svg.getAttribute('viewBox')}"><path fill="#2438d6" d="${scriviD()}"/><path fill="none" stroke="#17193a" stroke-width="5" stroke-linecap="round" d="${ala}"/><circle cx="176" cy="160" r="8" fill="#ffc61a"/></svg>\n`;
    const url = URL.createObjectURL(new Blob([testo], { type: 'image/svg+xml' }));
    Object.assign(document.createElement('a'), { href: url, download: tavola.dataset.file }).click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  },
};
const comandi = tavola.querySelector('.comandi');
comandi.addEventListener('click', (e) => azioni[e.target.dataset.azione]?.());
comandi.classList.add('pronti');
costruisci();
disegna();
