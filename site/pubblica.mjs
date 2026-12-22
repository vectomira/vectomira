// Assembla il sito, controlla che sia pronto e STAMPA il comando di pubblicazione. Non pubblica niente.
// Uso: node site/pubblica.mjs [--app demo/inkscape/dist] [--stato FILE]   (le stesse opzioni di assembla.mjs)
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const qui = (f) => fileURLToPath(new URL(f, import.meta.url));
if (process.env.ASSISTENTE_PROVA) { console.error('ASSISTENTE_PROVA serve solo alle prove in locale: toglierla.'); process.exit(1); }
const esito = spawnSync(process.execPath, [qui('./assembla.mjs'), ...process.argv.slice(2)], { stdio: 'inherit' });
if (esito.status !== 0) process.exit(esito.status ?? 1);

const c = JSON.parse(readFileSync(qui('./config.json'), 'utf8'));
const { stato } = JSON.parse(readFileSync(qui('./dist/manifest.json'), 'utf8'));
const blocchi = [
  c.repository.includes('example.com') && 'repository: manca il link ai sorgenti. Senza sorgenti pubblici non si possono distribuire i programmi (GPL e LGPL).',
  c.contatto.includes('example.com') && 'contatto: manca un indirizzo vero.',
  c.nomeProvvisorio && 'nomeProvvisorio: il nome e\' ancora segnato come provvisorio.',
  c.dominio === 'example.com' && 'dominio: ancora example.com. Si puo\' pubblicare solo in prova, su *.workers.dev.',
].filter(Boolean);
if (stato.editor === 'disponibile') console.log('\nPrima di pubblicare: cd tests && npx playwright test prodotto.spec.mjs sito.spec.mjs --workers=1, e le affermazioni in site/PUBBLICA.md, sezione 6.');
if (blocchi.length) console.log(`\nDA SISTEMARE in site/config.json prima di pubblicare:\n${blocchi.map((b) => `  - ${b}`).join('\n')}`);
console.log(`\nComando di pubblicazione (NON eseguito), dalla radice del repository:
  npx wrangler@4 deploy --config site/wrangler.jsonc
Passi completi: site/PUBBLICA.md`);
process.exitCode = blocchi.length ? 2 : 0;
