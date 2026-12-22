// Tabelle dai file prove/assistente/esiti-*.json:  node tests/assistente/riepilogo.mjs
// I controlli sulla sola risposta (lingua, domanda di chiarimento) si rifanno con le regole attuali; quelli sul documento restano com'erano al momento della prova.
import { readFileSync } from 'node:fs';
import { COMPITI, lingua } from './compiti.mjs';
const leggi = (n) => JSON.parse(readFileSync(new URL(`../../prove/assistente/${n}.json`, import.meta.url)));
// $/milione di token, https://platform.claude.com/docs/en/about-claude/pricing letta il 2026-12-22 (cache a 5 minuti; Haiku con prompt fino a 100 mila token)
const PREZZI = { 'claude-haiku-5-5': [0.1, 0.125, 0.01, 0.5], 'claude-sonnet-5-6': [2, 2.5, 0.1, 10], 'claude-opus-5-6': [4, 5, 0.2, 20] };
const MODELLI = { rapido: 'claude-haiku-5-5', equilibrato: 'claude-sonnet-5-6', massimo: 'claude-opus-5-6' };
const costo = (uso, l) => { const p = PREZZI[MODELLI[l]]; return uso.reduce((s, u) => s + (u.ingresso * p[0] + u.scritturaCache * p[1] + u.letturaCache * p[2] + u.uscita * p[3]) / 1e6, 0); };
// come se la cache fosse vuota all'inizio del compito: la prima lettura diventa scrittura
const aFreddo = (uso, l) => costo(uso.map((u, i) => (i ? u : { ...u, scritturaCache: u.scritturaCache + u.letturaCache, letturaCache: 0 })), l);
const media = (v) => v.reduce((a, b) => a + b, 0) / v.length, f = (x) => x.toFixed(4);
const giudica = (r) => { const c = COMPITI.find((x) => x.id === r.compito), t = { testo: r.risposta }; const d = r.difetti.filter((x) => !/altra lingua|non fa domande/.test(x)); if (c.tipo === 'chiarimento') d.push(...c.verifica({ svg: 1 }, { svg: 1 }, t)); if (!r.errore) d.push(...lingua(c, t)); return d; };
for (const l of ['rapido', 'equilibrato', 'massimo']) {
  const righe = leggi(`esiti-${l}`).map((r) => ({ ...r, difetti: giudica(r) })), n = {};
  for (const r of righe) r.giro = n[r.compito] = (n[r.compito] ?? 0) + 1;
  console.log(`\n## ${l} (${righe.length} esecuzioni)`);
  for (const c of COMPITI) { const v = righe.filter((r) => r.compito === c.id); if (!v.length) continue;
    console.log(`| ${c.id} | ${v.map((r) => (r.difetti.length ? 'KO' : 'ok')).join(' ')} | ${v.map((r) => r.passi.length).join(' / ')} | ${v.map((r) => (r.ms / 1000).toFixed(1)).join(' / ')} | ${Math.round(media(v.map((r) => r.uso.reduce((s, u) => s + u.ingresso + u.scritturaCache + u.letturaCache, 0))))} | ${Math.round(media(v.map((r) => r.uso.reduce((s, u) => s + u.uscita, 0))))} | ${f(media(v.map((r) => aFreddo(r.uso, l))))} | ${v.map((r) => (r.estensioneUsata ? 'si' : '-')).join(' ')} | ${v.flatMap((r) => r.difetti).join('; ').slice(0, 160)}`); }
  for (const [nome, x] of [['tutti', righe], ['en', righe.filter((r) => r.lingua === 'en')], ['zh', righe.filter((r) => r.lingua === 'zh')]]) console.log(`${nome}: ${x.filter((r) => !r.difetti.length).length}/${x.length}, ${(media(x.map((r) => r.ms)) / 1000).toFixed(1)} s, costo ${f(media(x.map((r) => costo(r.uso, l))))} (a freddo ${f(media(x.map((r) => aFreddo(r.uso, l))))}, massimo ${f(Math.max(...x.map((r) => aFreddo(r.uso, l))))})`);
  console.log('per giro:', [1, 2, 3].map((g) => { const x = righe.filter((r) => r.giro === g); return `${x.filter((r) => !r.difetti.length).length}/${x.length}`; }).join(', '));
  try { const s = leggi(`sessione-${l}`); console.log(`sessione: ${s.turni.filter((t) => t.riuscito).length}/${s.turni.length}, ${(s.turni.reduce((a, t) => a + t.ms, 0) / 1000).toFixed(0)} s, costo ${f(aFreddo(s.turni.flatMap((t) => t.uso), l))}, contesto finale ${Object.values(s.turni.at(-1).uso.at(-1)).filter(Number.isFinite).slice(0, 3).reduce((a, b) => a + b)} token, settimana ${s.settimana}`); } catch { /* nessuna sessione a questo livello */ }
}
