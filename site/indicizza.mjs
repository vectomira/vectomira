// Manda gli indirizzi della sitemap a IndexNow (Bing, Yandex, Naver, Seznam e altri) con UNA richiesta. Google non lo usa: docs/indicizzazione.md
// Uso: node site/indicizza.mjs [--prova] [--dist cartella] [--config file.json]
// --prova: stampa il corpo e non contatta nessuno. Senza, si ferma se il dominio non e' attivo o se il sito in linea non e' pronto.
// Da lanciare dopo una pubblicazione che ha cambiato dei testi, non a ripetizione: gli invii identici sono considerati spam.
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const opzione = (nome, predefinita) => { const i = process.argv.indexOf(`--${nome}`); return i < 0 ? fileURLToPath(new URL(predefinita, import.meta.url)) : resolve(process.argv[i + 1] ?? ''); };
const basta = (perche) => { console.error(`NON inviato: ${perche}`); process.exit(1); };
const dist = opzione('dist', './dist');
const { dominio, dominioAttivo, indexnow: key } = JSON.parse(readFileSync(opzione('config', './config.json'), 'utf8'));

const urlList = [...readFileSync(join(dist, 'sitemap.xml'), 'utf8').matchAll(/<loc>(.*?)<\/loc>/g)].map(([, u]) => u.replaceAll('&amp;', '&'));
const keyLocation = `https://${dominio}/${key}.txt`;
const corpo = JSON.stringify({ host: dominio, key, keyLocation, urlList }, null, 2);

if (!urlList.length || urlList.some((u) => new URL(u).host !== dominio)) basta(`la sitemap e' vuota o ha indirizzi fuori da ${dominio}: riassemblare il sito`);
if (process.argv.includes('--prova')) { console.log(corpo); process.exit(0); }
if (dominioAttivo !== true) basta('config.json, "dominioAttivo" non e\' true');
if (!existsSync(join(dist, `${key}.txt`)) || /X-Robots-Tag: noindex/i.test(readFileSync(join(dist, '_headers'), 'utf8'))) basta('site/dist e\' stato assemblato prima di attivare il dominio: riassemblare e pubblicare');

// Il sito in linea deve gia' avere la chiave e non essere "noindex"
try {
  const chiave = await fetch(keyLocation);
  if (!chiave.ok || (await chiave.text()).trim() !== key) basta(`${keyLocation} non risponde con la chiave (HTTP ${chiave.status}): pubblicare prima`);
  const casa = await fetch(`https://${dominio}/`);
  if (!casa.ok || /noindex/i.test(casa.headers.get('x-robots-tag') ?? '')) basta(`https://${dominio}/ risponde ${casa.status}, o con "noindex"`);
} catch (e) { basta(`https://${dominio} non raggiungibile: ${e.cause?.message ?? e.message}`); }

const r = await fetch('https://api.indexnow.org/indexnow', { method: 'POST', headers: { 'Content-Type': 'application/json; charset=utf-8' }, body: corpo });
const ESITI = { 200: 'ricevuto', 202: 'ricevuto, chiave ancora da verificare', 400: 'formato non valido', 403: 'chiave non valida', 422: 'indirizzi fuori dal dominio o chiave sbagliata', 429: 'troppe richieste: aspettare, non riprovare subito' };
console.log(`IndexNow: ${urlList.length} indirizzi, HTTP ${r.status} (${ESITI[r.status] ?? 'risposta non prevista'}) ${await r.text()}`);
process.exitCode = r.ok ? 0 : 1;
