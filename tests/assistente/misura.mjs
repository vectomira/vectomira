// Strumenti di prova che girano nella pagina: fotografia misurabile del documento, denti di un ingranaggio, lettura del QR, confronto di pixel.
export async function fotografa({ pixelPrima, qr } = {}) {
  const { esadecimale, famiglia } = await import('/assistente/pagina/motore-svg.mjs');
  const m = window.motore, s = await m.stato(), svg = m.svg;
  const radice = document.getElementById('disegno').shadowRoot.querySelector('#carta svg');
  const oggetti = [...radice.querySelectorAll('*')].filter((e) => e instanceof SVGGraphicsElement && !e.closest('defs,symbol,clipPath,mask,marker,pattern') && !['tspan', 'textPath', 'svg'].includes(e.localName)).map((e) => {
    const cs = getComputedStyle(e), b = m.riquadro(e.id), f = esadecimale(cs.fill), st = esadecimale(cs.stroke);
    const o = { id: e.id, tag: e.localName, fill: f, stroke: st, famiglia: famiglia(f === 'none' ? st : f), peso: cs.fontWeight, testo: e.localName === 'text' ? e.textContent.trim() : '', b: b && { x: b.x, y: b.y, l: b.larghezza, a: b.altezza } };
    if (e.localName === 'path' && b) o.denti = denti(e);
    return o;
  });
  const fuori = { oggetti, pagina: { x: s.pagina.x, y: s.pagina.y, l: s.pagina.larghezza, a: s.pagina.altezza }, svg };
  const pixel = await punti(m);
  if (pixelPrima) { const a = pixelPrima, b = pixel.dati; let n = 0; if (a.length !== b.length) n = b.length; else for (let i = 0; i < a.length; i += 4) if (Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]) > 30) n += 4; fuori.differenzaPixel = n / b.length; }
  if (qr) { const r = globalThis.jsQR(pixel.dati, pixel.l, pixel.a); fuori.qr = r?.data ?? null; }
  window.pixelUltimi = pixel.dati;
  return fuori;
}
async function punti(m) {
  const b = await createImageBitmap(await m.esporta('png')), c = new OffscreenCanvas(b.width, b.height), g = c.getContext('2d'); g.drawImage(b, 0, 0);
  return { dati: g.getImageData(0, 0, b.width, b.height).data, l: b.width, a: b.height };
}
// Denti = numero di massimi del raggio lungo il primo sottotracciato, contati come passaggi sopra il raggio medio.
function denti(p) {
  const d = p.getAttribute('d') ?? '', primo = /^[^zZ]+[zZ]?/.exec(d)?.[0]; if (!primo) return 0;
  const k = document.createElementNS('http://www.w3.org/2000/svg', 'path'); k.setAttribute('d', primo); const L = k.getTotalLength(); if (!L) return 0;
  const N = 2400, q = Array.from({ length: N }, (_, i) => k.getPointAtLength((L * i) / N)), b = { x0: Math.min(...q.map((z) => z.x)), x1: Math.max(...q.map((z) => z.x)), y0: Math.min(...q.map((z) => z.y)), y1: Math.max(...q.map((z) => z.y)) };
  const r = q.map((z) => Math.hypot(z.x - (b.x0 + b.x1) / 2, z.y - (b.y0 + b.y1) / 2)), M = Math.max(...r), mi = Math.min(...r); if (M - mi < M * 0.03) return 0;
  const s = (M + mi) / 2; let n = 0; for (let i = 0; i < N; i++) if (r[i] >= s && r[(i + N - 1) % N] < s) n++; return n;
}
