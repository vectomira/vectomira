// CPU per richiesta del Worker dell'assistente in workerd, su questa macchina, con un finto DeepSeek. Uso: node tests/misure/cpu-worker.mjs (Windows)
// Misura il tempo di CPU del processo workerd e toglie quello di una richiesta piccola respinta subito (403). Resta compreso il lavoro
// di rete e del Durable Object, che Cloudflare non conta tutto: e' una stima per eccesso. Il profilo V8 dell'ispettore non serve: conta anche le attese.
// Il piano gratuito di Workers concede 10 ms a richiesta.
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fintoDeepseek, pezzi } from '../assistente/finto-deepseek.mjs';
import { configurazione, wranglerDev } from '../assistente/wrangler-dev.mjs';

const { versione } = JSON.parse(readFileSync(new URL('../../assistente/protocollo/strumenti.json', import.meta.url), 'utf8'));
const N = 150, RIPETI = 3, SITO = configurazione().vars.ORIGINI.split(',')[0];
const testo = (n) => ({ role: 'user', content: [{ type: 'text', text: 'a'.repeat(n) }] });
const conImmagine = (byte) => [testo(200), { role: 'assistant', content: [{ type: 'tool_use', id: 't1', name: 'view_canvas', input: {} }] }, { role: 'user', content: [{ type: 'tool_result', tool_use_id: 't1', content: [{ type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'A'.repeat(byte) } }] }] }];
const casi = [['domanda breve, 150 pezzi', [testo(500)], 150], ['500 pezzi', [testo(500)], 500], ['1500 pezzi', [testo(500)], 1500], ['immagine da 300 kB, 150 pezzi', conImmagine(300_000), 150], ['immagine da 1,5 MB, 150 pezzi', conImmagine(1_500_000), 150]];
const ps = (c) => spawnSync('powershell', ['-NoProfile', '-Command', c], { encoding: 'utf8' }).stdout.trim();

for (const [nome, messaggi, n] of casi) { // un pezzo ogni 9 caratteri: vedi finto-deepseek.mjs
  const finto = await fintoDeepseek(Array.from({ length: N * (RIPETI + 1) }, () => pezzi({ ragionamento: 'r'.repeat(n * 9 * 0.7), testo: 't'.repeat(n * 9 * 0.3) })));
  const w = await wranglerDev({ DEEPSEEK_API_KEY: 'sk-finta', DEEPSEEK_URL: finto.url, TETTO_GIORNO: '100000' }, { ingresso: 'tests/assistente/worker-prova.mjs' });
  try {
    // tutti i workerd nati da questo wrangler: quelli in ascolto sulle nostre porte
    const pid = [...new Set(ps(`(Get-NetTCPConnection -State Listen -LocalPort ${new URL(w.url).port},${w.ispettore}).OwningProcess`).split(/\s+/))].join();
    const cpu = () => Number(ps(`(Get-Process -Id ${pid} | Measure-Object -Property CPU -Sum).Sum.ToString([Globalization.CultureInfo]::InvariantCulture)`)) * 1000;
    if (ps(`(Get-Process -Id ${pid}).ProcessName`).split(/\s+/).some((x) => x !== 'workerd')) console.log(`attenzione: fra i processi misurati (${pid}) non c'e' solo workerd`);
    const corpo = JSON.stringify({ versione, livello: 'equilibrato', messaggi }); let ip = 0;
    const manda = async (origin) => { ip++; const r = await fetch(`${w.url}/assistente/v1/turno`, { method: 'POST', headers: { origin, 'content-type': 'application/json', 'x-ip-prova': `10.0.${ip >> 8}.${ip & 255}` }, body: origin === SITO ? corpo : '{}' }), t = await r.text(); if (origin === SITO && !t.includes('"tipo":"fine"')) throw new Error(`${r.status} ${t.slice(0, 200)}`); };
    const giro = async (origin) => { const a = cpu(); for (let i = 0; i < N; i++) await manda(origin); return (cpu() - a) / N; };
    await giro(SITO); const buone = [], respinte = [];
    for (let i = 0; i < RIPETI; i++) { respinte.push(await giro('https://altro.example')); buone.push(await giro(SITO)); }
    const media = (v) => v.reduce((a, b) => a + b) / v.length;
    console.log(`${nome}: ${(media(buone) - media(respinte)).toFixed(1)} ms (piena ${buone.map((x) => x.toFixed(1)).join(' / ')}, respinta ${respinte.map((x) => x.toFixed(1)).join(' / ')})`);
  } finally { w.chiudi(); finto.chiudi(); }
}
process.exit(0);
