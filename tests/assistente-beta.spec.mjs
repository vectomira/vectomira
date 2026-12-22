// La beta gratuita dell'assistente: il Worker in workerd ("wrangler dev") con un finto DeepSeek, e il consenso nel pannello. Nessuna rete, nessuna chiave.
// Il sito assemblato nei due stati lo prova prodotto.spec.mjs.
import { test, expect } from '@playwright/test';
import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { avvia, protocollo } from '../assistente/servizio/avvia-locale.mjs';
import { fintoDeepseek, pezzi } from './assistente/finto-deepseek.mjs';
import { configurazione, wranglerDev } from './assistente/wrangler-dev.mjs';

const CHIAVE = 'sk-chiave-finta-0123456789', prove = fileURLToPath(new URL('../prove/assistente-beta/', import.meta.url));
const config = JSON.parse(readFileSync(new URL('../site/config.json', import.meta.url), 'utf8'));
const SITO = configurazione().vars.ORIGINI.split(',')[0], GIORNO = 86_400_000;
const corpo = { versione: protocollo.versione, livello: 'rapido', messaggi: [{ role: 'user', content: [{ type: 'text', text: 'ciao' }] }] };
let finto, w;
test.use({ viewport: { width: 1400, height: 860 }, channel: 'chromium' });
test.setTimeout(180_000);
test.beforeAll(() => mkdirSync(prove, { recursive: true }));
test.afterEach(() => { // all'avvio wrangler elenca le variabili passate: contano i log delle richieste
  const log = w?.log().split('Ready on')[1] ?? ''; w?.chiudi(); finto?.chiudi(); w = finto = null; expect(log).not.toContain(CHIAVE);
});

async function accendi(vars = {}, opzioni) {
  finto = await fintoDeepseek(Array.from({ length: 60 }, () => pezzi({ testo: 'ok' })));
  w = await wranglerDev({ DEEPSEEK_API_KEY: CHIAVE, DEEPSEEK_URL: finto.url, ...vars }, opzioni);
}
async function manda(ip, { origin = SITO, dati = corpo } = {}) {
  const r = await fetch(`${w.url}/assistente/v1/turno`, { method: 'POST', headers: { origin, 'content-type': 'application/json', ...(ip ? { 'x-ip-prova': ip } : {}) }, body: JSON.stringify(dati) });
  const t = await r.text(); return { stato: r.status, codice: r.ok ? /"tipo":"fine"/.test(t) && 'fine' : JSON.parse(t).codice, cors: r.headers.get('access-control-allow-origin') };
}
const prova = (via) => fetch(`${w.url}/prova/${via}`).then((r) => r.text());
const finora = () => finto.richieste.length;

test('configurazione da pubblicare: beta con DeepSeek, limiti, indirizzo uguale a quello del sito', () => {
  const c = configurazione();
  expect(c.vars).toEqual({ ORIGINI: 'https://vectomira.dxfmagic.workers.dev,https://vectomira.com,https://www.vectomira.com', ACCESSO: 'beta', FORNITORE: 'deepseek', QUOTA_IP_GIORNO: '30', TETTO_GIORNO: '3000' });
  expect(c.workers_dev).toBe(true); expect(c.observability.enabled).toBe(false); expect(c.migrations).toEqual([{ tag: 'v1', new_sqlite_classes: ['Quote'] }]);
  expect(new URL(config.assistente.url).hostname.split('.')[0]).toBe(c.name);
});

test('Worker vero, configurazione da pubblicare: 30 richieste al giorno per rete, origine, CORS', async () => {
  await accendi();
  expect(await manda(null, { origin: 'https://altro.example' })).toEqual({ stato: 403, codice: 'origine', cors: null });
  const pre = await fetch(`${w.url}/assistente/v1/turno`, { method: 'OPTIONS', headers: { origin: 'https://vectomira.com' } }); expect(pre.status).toBe(204); expect(pre.headers.get('access-control-allow-origin')).toBe('https://vectomira.com');
  expect(finora()).toBe(0);
  for (let i = 0; i < 30; i++) expect(await manda()).toEqual({ stato: 200, codice: 'fine', cors: SITO });
  expect(await manda(), 'anche il rifiuto deve essere leggibile dalla pagina').toEqual({ stato: 429, codice: 'quota_giorno', cors: SITO });
  expect(finora()).toBe(30); expect(finto.richieste[0].autorizzazione).toBe(`Bearer ${CHIAVE}`);
});

test('ACCESSO chiuso o sbagliato: 401; un limite scritto male chiude; limite al minuto', async () => {
  for (const ACCESSO of ['chiuso', 'Beta']) { await accendi({ ACCESSO }); expect(await manda()).toMatchObject({ stato: 401, codice: 'accesso' }); expect(finora()).toBe(0); w.chiudi(); finto.chiudi(); }
  await accendi({ TETTO_GIORNO: 'tanti' }); expect(await manda()).toMatchObject({ stato: 503, codice: 'configurazione' }); expect(finora()).toBe(0); w.chiudi(); finto.chiudi();
  await accendi({ QUOTA_IP_GIORNO: '1000' }); const esiti = []; for (let i = 0; i < 45; i++) esiti.push(await manda());
  expect(esiti.filter((e) => e.codice === 'occupato').length, 'oltre 40 al minuto').toBeGreaterThan(0); expect(esiti.slice(0, 40).every((e) => e.stato === 200)).toBe(true);
});

test('quota per rete, tetto globale, cambio di giorno, niente IP conservati', async () => {
  await accendi({ QUOTA_IP_GIORNO: '3', TETTO_GIORNO: '7' }, { ingresso: 'tests/assistente/worker-prova.mjs' });
  const [a, b, c] = ['203.0.113.7', '2001:db8:1:2::1', '198.51.100.9'];
  expect(await manda(a, { dati: { ...corpo, versione: 0 } }), 'una richiesta non valida non consuma').toMatchObject({ stato: 409 });
  // insieme: il conto resta esatto
  const insieme = await Promise.all(Array.from({ length: 6 }, () => manda(a)));
  expect(insieme.filter((e) => e.stato === 200).length).toBe(3); expect(insieme.filter((e) => e.codice === 'quota_giorno').length).toBe(3);
  for (const ip of [b, '2001:db8:1:2:aaaa::5', b]) expect((await manda(ip)).stato).toBe(200);
  expect(await manda('2001:db8:1:2:ffff::1'), 'stessa /64').toMatchObject({ stato: 429, codice: 'quota_giorno' });
  expect((await manda(c)).stato).toBe(200);
  expect(await manda(c), 'settima passata, ottava no').toMatchObject({ stato: 429, codice: 'tetto_giorno' });
  expect(await manda('198.51.100.10')).toMatchObject({ stato: 429, codice: 'tetto_giorno' });
  expect(await manda(a), 'chi ha finito la sua quota lo sa').toMatchObject({ codice: 'quota_giorno' });
  expect(finora()).toBe(7);
  const testo = await prova('righe'), righe = JSON.parse(testo), oggi = righe.giorni[0].giorno;
  expect(righe.giorni).toEqual([{ giorno: oggi, totale: 7 }]); expect(righe.reti.map((r) => r.richieste).sort()).toEqual([1, 3, 3]);
  for (const r of righe.reti) expect(r.impronta).toMatch(/^[0-9a-f]{32}$/); expect(testo).not.toMatch(/203\.0|2001:|198\.51/);

  // la sveglia e' a mezzanotte UTC: prima non cancella niente, dopo cancella tutto
  expect(JSON.parse(await prova('sveglia')).quando).toBe(Date.parse(`${oggi}T00:00:00Z`) + GIORNO); expect(JSON.parse(await prova('righe')).reti.length).toBe(3);
  await prova(`avanza?ms=${GIORNO}`); await prova('sveglia'); expect(JSON.parse(await prova('righe'))).toEqual({ giorni: [], reti: [] });
  expect((await manda(a)).stato, 'giorno nuovo, quota nuova').toBe(200);
  const prima = JSON.parse(await prova('righe')); expect(prima.giorni[0]).toMatchObject({ totale: 1 }); expect(righe.reti.map((r) => r.impronta), 'altro giorno, altra impronta').not.toContain(prima.reti[0].impronta);
  // anche senza sveglia, la prima richiesta del giorno dopo cancella
  await prova(`avanza?ms=${GIORNO}`); expect((await manda(c)).stato).toBe(200); const dopo = JSON.parse(await prova('righe')); expect(dopo.giorni.length).toBe(1); expect(dopo.reti.length).toBe(1); expect(dopo.giorni[0].giorno > prima.giorni[0].giorno).toBe(true);
});

for (const [lingua, T] of Object.entries({ en: { accetta: 'I agree, turn on the assistant', invia: 'Send', quota: /Daily free limit reached\. Come back tomorrow/, tetto: /daily limit for all users\. Come back tomorrow/ }, zh: { accetta: '我同意，启用助手', invia: '发送', quota: /今天的免费次数已用完，请明天再来/, tetto: /今天的总次数已用完，请明天再来/ } })) {
  test(`pannello, ${lingua}: consenso prima di inviare, ricordato; messaggi dei limiti`, async ({ page }) => {
    let codice = 'quota_giorno'; const inviate = [];
    const srv = await avvia({ fornitore: async function* () { throw new Error('non serve'); } });
    try {
      await page.route('**/assistente/v1/turno', (r) => { inviate.push(r.request().postDataJSON()); return r.fulfill({ status: 429, contentType: 'application/json', body: JSON.stringify({ codice }) }); });
      const apri = async () => { await page.goto(`${srv.url}/assistente/prova/?documento=forme&lingua=${lingua}&consenso`); await expect(page.locator('body[data-pronta]')).toBeAttached(); };
      await apri();
      const avviso = page.locator('.consenso'), campo = page.locator('.assistente textarea');
      await expect(avviso).toBeVisible(); await expect(avviso).toContainText('DeepSeek'); await expect(avviso).toContainText('Cloudflare'); await expect(campo).toBeHidden(); await expect(page.locator('.assistente .invito')).toHaveCount(0);
      await page.locator('.assistente form').evaluate((f) => { f.querySelector('textarea').value = 'forzata'; f.requestSubmit(); }); await page.waitForTimeout(300); expect(inviate).toEqual([]);
      await page.screenshot({ path: join(prove, `consenso-${lingua}.png`) });
      await apri(); await expect(avviso, 'senza un si\' si richiede').toBeVisible();
      await page.getByRole('button', { name: T.accetta }).click(); await expect(avviso).toBeHidden(); await expect(campo).toBeFocused(); expect(inviate).toEqual([]);
      await apri(); await expect(avviso, 'ricordato').toBeHidden();
      await campo.fill('x'); await page.getByRole('button', { name: T.invia, exact: true }).click(); await expect(page.getByText(T.quota)).toBeVisible();
      await page.screenshot({ path: join(prove, `quota-finita-${lingua}.png`) });
      codice = 'tetto_giorno'; await campo.fill('y'); await page.getByRole('button', { name: T.invia, exact: true }).click(); await expect(page.getByText(T.tetto)).toBeVisible(); expect(inviate.length).toBe(2);
      await page.evaluate(() => localStorage.setItem('assistente-consenso', 'altro-1')); await apri(); await expect(avviso, 'un consenso dato per altro non vale').toBeVisible();
    } finally { srv.chiudi(); }
  });
}
