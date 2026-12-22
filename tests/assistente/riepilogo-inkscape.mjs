// Tabella dei compiti su Inkscape, da prove/inkscape-assistente/esiti.json:  node tests/assistente/riepilogo-inkscape.mjs
// Il confronto e' con le esecuzioni dello stesso compito sul motore SVG (prove/assistente/esiti-*.json).
import { existsSync, readFileSync } from 'node:fs';
const leggi = (p) => { const u = new URL(`../../prove/${p}`, import.meta.url); return existsSync(u) ? JSON.parse(readFileSync(u)) : []; };
// $/milione di token: ingresso, scrittura e lettura cache, uscita. Come in riepilogo.mjs
const PREZZI = { rapido: [0.1, 0.125, 0.01, 0.5], equilibrato: [2, 2.5, 0.1, 10], massimo: [4, 5, 0.2, 20] };
const aFreddo = (uso, l) => { const p = PREZZI[l]; return uso.map((u, i) => (i ? u : { ...u, scritturaCache: u.scritturaCache + u.letturaCache, letturaCache: 0 })).reduce((s, u) => s + (u.ingresso * p[0] + u.scritturaCache * p[1] + u.letturaCache * p[2] + u.uscita * p[3]) / 1e6, 0); };
const media = (v) => v.reduce((a, b) => a + b, 0) / v.length, f = (x) => x.toFixed(4);
const righe = leggi('inkscape-assistente/esiti.json');
for (const l of Object.keys(PREZZI)) {
  const q = righe.filter((r) => r.livello === l), svg = leggi(`assistente/esiti-${l}.json`); if (!q.length) continue;
  console.log(`\n## ${l}: ${q[0].modello}\n\n| Compito | Esito | Strumenti usati | Tempo (s) | Costo ($) | Motore SVG: esito, s, $ | Difetti |\n| --- | --- | --- | --- | --- | --- | --- |`);
  for (const id of new Set(q.map((r) => r.compito))) {
    const v = q.filter((r) => r.compito === id), s = svg.filter((r) => r.compito === id);
    console.log(`| ${id} | ${v.map((r) => (r.riuscito ? 'ok' : 'KO')).join(' ')} | ${v.map((r) => r.passi.length).join(' / ')}${v.some((r) => r.azioniUsate.length) ? ` (${[...new Set(v.flatMap((r) => r.azioniUsate))].join(', ')})` : ''} | ${v.map((r) => (r.ms / 1000).toFixed(1)).join(' / ')} | ${v.map((r) => f(aFreddo(r.uso, l))).join(' / ')} | ${s.length ? `${s.filter((r) => r.riuscito).length}/${s.length}, ${(media(s.map((r) => r.ms)) / 1000).toFixed(1)}, ${f(media(s.map((r) => aFreddo(r.uso, l))))}` : '-'} | ${v.flatMap((r) => r.difetti).join('; ').replace(/[|\n]/g, ' ').slice(0, 200)} |`);
  }
  for (const [n, x] of [['tutti', q], ['en', q.filter((r) => r.lingua === 'en')], ['zh', q.filter((r) => r.lingua === 'zh')]]) if (x.length) console.log(`\n${n}: ${x.filter((r) => r.riuscito).length}/${x.length}, media ${(media(x.map((r) => r.ms)) / 1000).toFixed(1)} s e ${f(media(x.map((r) => aFreddo(r.uso, l))))} $ a compito`);
}
if (righe.length) console.log(`\nsettimana dell'abbonamento: ${righe[0].settimana} -> ${righe.at(-1).settimana}; totale stimato a prezzi API ${f(righe.reduce((s, r) => s + aFreddo(r.uso, r.livello), 0))} $`);
