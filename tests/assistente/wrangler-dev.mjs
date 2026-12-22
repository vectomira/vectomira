// Avvia il Worker dell'assistente in workerd con "wrangler dev", senza account e senza rete verso DeepSeek.
// La configurazione e' quella da pubblicare (assistente/servizio/wrangler.jsonc); cambiano solo le variabili passate qui e, se richiesto, l'ingresso.
import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const radice = fileURLToPath(new URL('../..', import.meta.url));
const libera = () => new Promise((ok) => { const s = createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => ok(port)); }); });
export const configurazione = () => JSON.parse(readFileSync(join(radice, 'assistente/servizio/wrangler.jsonc'), 'utf8').replace(/^\s*\/\/.*$/gm, '').replace(/ \/\/ .*$/gm, ''));

export async function wranglerDev(vars, { ingresso = 'assistente/servizio/worker.mjs' } = {}) {
  const c = configurazione(); c.main = join(radice, ingresso); c.vars = { ...c.vars, ...vars };
  mkdirSync(join(radice, 'work'), { recursive: true });
  const cartella = mkdtempSync(join(radice, 'work/wrangler-')), porta = await libera(), ispettore = await libera();
  writeFileSync(join(cartella, 'wrangler.json'), JSON.stringify(c));
  const p = spawn(`npx -y wrangler@4 dev --config wrangler.json --ip 127.0.0.1 --port ${porta} --inspector-port ${ispettore} --persist-to stato --show-interactive-dev-session=false`, { cwd: cartella, shell: true, env: { ...process.env, CI: '1', WRANGLER_SEND_METRICS: 'false' } });
  let log = '', chiuso = false; for (const s of [p.stdout, p.stderr]) s.on('data', (d) => { log += d; });
  const chiudi = () => { if (chiuso) return; chiuso = true; if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(p.pid), '/T', '/F']); else p.kill(); 
    for (let n = 0; n < 20; n++) try { return rmSync(cartella, { recursive: true, force: true }); } catch { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 150); } // Windows libera i file con calma
  };
  const url = `http://127.0.0.1:${porta}`;
  for (const fine = Date.now() + 90_000; ;) {
    if (p.exitCode !== null || Date.now() > fine) { chiudi(); throw new Error(`wrangler dev non parte:\n${log}`); }
    if (await fetch(url).then(() => true, () => false)) break;
    await new Promise((ok) => setTimeout(ok, 300));
  }
  return { url, ispettore, log: () => log, chiudi };
}
