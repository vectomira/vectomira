// Compiti che richiedono le operazioni native di Inkscape: il motore SVG non li sa fare. Stesse convenzioni di compiti.mjs.
import { intatti } from './compiti.mjs';
const vicino = (a, b, tol) => Math.abs(a - b) <= tol;
const riga = (b) => (b ? [b.x, b.y, b.l, b.a].map((v) => v.toFixed(1)).join(',') : '-');
const stessoPosto = (a, b, tol) => a && b && ['x', 'y', 'l', 'a'].every((k) => vicino(a[k], b[k], tol));
const attributo = (svg, id, nome) => { const e = [...svg.matchAll(/<[a-z:]+\s[^>]*>/gi)].map((m) => m[0]).find((t) => new RegExp(`\\sid="${id}"`).test(t)); return e && new RegExp(`\\s${nome}="([^"]*)"`).exec(e)?.[1]; };
// Area dei poligoni in un attributo d fatto di soli tratti dritti; null se ci sono curve. I fori girano al contrario.
export function area(d) {
  let x = 0, y = 0, sx = 0, sy = 0, tot = 0, c = ''; const t = d.match(/[a-z]|-?(?:\d+\.?\d*|\.\d+)(?:e-?\d+)?/gi) ?? [];
  const vai = (nx, ny) => { tot += x * ny - nx * y; x = nx; y = ny; };
  for (let i = 0; i < t.length;) {
    if (/[a-z]/i.test(t[i])) c = t[i++];
    const r = c === c.toLowerCase(), n = () => +t[i++];
    switch (c.toLowerCase()) {
      case 'm': { const a = n(), b = n(); x = r ? x + a : a; y = r ? y + b : b; sx = x; sy = y; c = r ? 'l' : 'L'; break; }
      case 'l': { const a = n(), b = n(); vai(r ? x + a : a, r ? y + b : b); break; }
      case 'h': { const a = n(); vai(r ? x + a : a, y); break; }
      case 'v': { const a = n(); vai(x, r ? y + a : a); break; }
      case 'z': vai(sx, sy); break;
      default: return null;
    }
  }
  return Math.abs(tot) / 2;
}

const inTracciato = (p, d) => {
  const e = [], a = p.oggetti.get('headline').b;
  if ([...d.oggetti.values()].some((o) => o.tag === 'text' && o.testo.includes('Summer'))) return ['il titolo e\' ancora testo'];
  const n = [...d.oggetti.values()].filter((o) => o.tag === 'path' && o.b && o.b.x >= a.x - 3 && o.b.x + o.b.l <= a.x + a.l + 3 && o.b.y >= a.y - 3 && o.b.y + o.b.a <= a.y + a.a + 3);
  if (!n.length) return ['nessun tracciato al posto del titolo'];
  const x = Math.min(...n.map((o) => o.b.x)), l = Math.max(...n.map((o) => o.b.x + o.b.l)) - x;
  if (!vicino(l, a.l, a.l * 0.03)) e.push(`largo ${l.toFixed(1)}, il testo era ${a.l.toFixed(1)}`);
  if (!n.every((o) => o.fill === '#1d3557')) e.push(`colore ${n[0].fill}`);
  return [...e, ...intatti(p, d, ['headline'])];
};
const uniti = (p, d) => {
  const r = ['house', 'roof'].filter((i) => d.oggetti.has(i)), nuovi = [...d.oggetti.keys()].filter((i) => !p.oggetti.has(i)), c = [...r, ...nuovi];
  if (c.length !== 1) return [`restano ${c.length} oggetti: ${c}`];
  const o = d.oggetti.get(c[0]), A = area(attributo(d.svg, c[0], 'd') ?? ''), e = [];
  if (o.tag !== 'path') e.push(`e' un ${o.tag}`);
  if (!stessoPosto(o.b, { x: 70, y: 170, l: 210, a: 240 }, 0.5)) e.push(`riquadro ${riga(o.b)}`);
  if (A === null || !vicino(A, 170 * 150 + 210 * 90 / 2, 40)) e.push(`area ${A}, attesa 34950`);
  return [...e, ...intatti(p, d, ['house', 'roof'])];
};
const bucata = (p, d) => {
  const o = d.oggetti.get('house') ?? [...d.oggetti.values()].find((q) => !p.oggetti.has(q.id) && q.tag === 'path'); if (!o) return ['la casa e\' sparita'];
  const A = area(attributo(d.svg, o.id, 'd') ?? ''), e = [];
  if (d.oggetti.has('door')) e.push('la porta c\'e\' ancora');
  if (o.tag !== 'path') e.push(`la casa e' un ${o.tag}`);
  if (o.fill !== '#e8b04a') e.push(`colore ${o.fill}`);
  if (A === null || !vicino(A, 170 * 150 - 40 * 80, 40)) e.push(`area ${A}, attesa 22300`);
  return [...e, ...intatti(p, d, ['house', 'door'])];
};
const contorno = (p, d) => {
  const o = d.oggetti.get('ground') ?? [...d.oggetti.values()].find((q) => !p.oggetti.has(q.id) && q.tag === 'path'); if (!o) return ['la linea e\' sparita'];
  const e = [];
  if (o.fill !== '#39424e') e.push(`riempimento ${o.fill}`);
  if (o.stroke !== 'none') e.push(`ha ancora il contorno ${o.stroke}`);
  if (!stessoPosto(o.b, { x: 20, y: 410, l: 760, a: 4 }, 0.5)) e.push(`riquadro ${riga(o.b)}`);
  return [...e, ...intatti(p, d, ['ground'])];
};
const allargato = (p, d) => {
  const o = d.oggetti.get('roof') ?? [...d.oggetti.values()].find((q) => !p.oggetti.has(q.id) && q.tag === 'path'), a = p.oggetti.get('roof').b; if (!o) return ['il tetto e\' sparito'];
  const e = []; if (o.tag !== 'path') e.push(`e' un ${o.tag}`);
  if (!(o.b.x < a.x - 0.3 && o.b.y < a.y - 0.3 && o.b.x + o.b.l > a.x + a.l + 0.3 && o.b.y + o.b.a > a.y + a.a + 0.3)) e.push(`non e' piu' grande su tutti i lati: ${riga(a)} -> ${riga(o.b)}`);
  if (o.b.l > a.l * 1.6) e.push(`troppo grande: ${riga(o.b)}`);
  return [...e, ...intatti(p, d, ['roof'])];
};

export const COMPITI_INKSCAPE = [
  { id: 'in-tracciato-en', lingua: 'en', tipo: 'nativo', documento: 'poster', selezione: '#headline', testo: 'Convert the headline to outlines', verifica: inTracciato },
  { id: 'in-tracciato-zh', lingua: 'zh', tipo: 'nativo', documento: 'poster', testo: '把标题文字转换为路径', verifica: inTracciato },
  { id: 'unione-en', lingua: 'en', tipo: 'nativo', documento: 'forme', testo: 'Merge the wall of the house and the roof into one single shape', verifica: uniti },
  { id: 'unione-zh', lingua: 'zh', tipo: 'nativo', documento: 'forme', selezione: '#house, #roof', testo: '把选中的两个图形合并成一个路径（并集）', verifica: uniti },
  { id: 'differenza-en', lingua: 'en', tipo: 'nativo', documento: 'forme', testo: 'Cut the door out of the house, so that there is a real hole where the door was', verifica: bucata },
  { id: 'differenza-zh', lingua: 'zh', tipo: 'nativo', documento: 'forme', selezione: '#house, #door', testo: '用门的形状从房子的墙上减去，门的位置要变成真正的镂空', verifica: bucata },
  { id: 'contorno-en', lingua: 'en', tipo: 'nativo', documento: 'forme', testo: 'Turn the ground line into a filled shape instead of a stroke, looking exactly the same', verifica: contorno },
  { id: 'allarga-zh', lingua: 'zh', tipo: 'nativo', documento: 'forme', selezione: '#roof', testo: '把屋顶的路径向外扩展一点（外扩偏移）', verifica: allargato },
];
