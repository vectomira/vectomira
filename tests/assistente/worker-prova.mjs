// Ingresso di prova per "wrangler dev": il Worker vero, con l'IP e l'orologio dei contatori decisi dal test. Mai pubblicato.
import worker from '../../assistente/servizio/worker.mjs';
import { Quote as Vera } from '../../assistente/servizio/quote.mjs';

export class Quote extends Vera {
  scarto = 0;
  ora() { return Date.now() + this.scarto; }
  avanza(ms) { this.scarto += ms; }
  righe() { return { giorni: this.sql.exec('SELECT giorno, totale FROM giorni').toArray(), reti: this.sql.exec('SELECT * FROM reti').toArray() }; }
  async sveglia() { const quando = await this.ctx.storage.getAlarm(); await this.alarm(); return quando; }
}
export default { async fetch(req, env, ctx) {
  const u = new URL(req.url), quote = env.QUOTE?.get(env.QUOTE.idFromName('tutti'));
  if (u.pathname === '/prova/avanza') { await quote.avanza(Number(u.searchParams.get('ms'))); return new Response('ok'); }
  if (u.pathname === '/prova/righe') return Response.json(await quote.righe());
  if (u.pathname === '/prova/sveglia') return Response.json({ quando: await quote.sveglia() });
  const h = new Headers(req.headers); h.set('cf-connecting-ip', req.headers.get('x-ip-prova') ?? '192.0.2.1');
  return worker.fetch(new Request(req, { headers: h }), env, ctx);
} };
