// Lato pagina del ponte: avvio pigro del worker, esecuzione, annullamento.
const codifica = new TextEncoder(), decodifica = new TextDecoder();

export class Ponte {
  #worker = null; #attese = new Map(); #n = 0; #pronto = null; #opzioni;

  // opzioni: riscalda; suAvanzamento(frazione); servizio({file, azioni, dati}) -> Promise({ok, out, err, file})
  constructor(opzioni = {}) { this.#opzioni = opzioni; }

  // Pyodide si scarica qui, alla prima chiamata.
  avvia() {
    this.#pronto ??= (async () => {
      const { suAvanzamento, servizio, ...opzioni } = this.#opzioni; // le funzioni non passano al worker
      const w = this.#worker = new Worker(new URL('./worker.mjs', import.meta.url), { type: 'module' });
      w.onmessage = ({ data }) => {
        if (data.avanzamento !== undefined) return suAvanzamento?.(data.avanzamento); // da 0 a 1, durante l'avvio
        if (data.servizio) { // lo script ha lanciato "inkscape" e aspetta la risposta di opzioni.servizio
          return servizio(data).catch((e) => ({ ok: false, out: '', err: String(e) })).then((r) => w.postMessage({ ...r, servizio: data.servizio }));
        }
        const a = this.#attese.get(data.n);
        this.#attese.delete(data.n);
        if (data.ok) a?.ok(data); else a?.ko(new Error(data.errore));
      };
      w.onerror = (e) => this.#fallisci(new Error(`worker: ${e.message}`));
      return this.#manda('avvia', { ...opzioni, conServizio: !!servizio });
    })();
    return this.#pronto;
  }

  #manda(op, dati = {}, trasferisci = []) {
    return new Promise((ok, ko) => {
      const n = ++this.#n;
      this.#attese.set(n, { ok, ko });
      this.#worker.postMessage({ n, op, ...dati }, trasferisci);
    });
  }

  #fallisci(errore) {
    for (const a of this.#attese.values()) a.ko(errore);
    this.#attese.clear();
  }

  // Equivale a uccidere il processo: l'interprete e' perso, il prossimo uso ne crea uno nuovo.
  annulla() {
    this.#worker?.terminate();
    this.#worker = this.#pronto = null;
    this.#fallisci(Object.assign(new Error('annullata'), { annullata: true }));
  }

  async chiedi(op, dati) { await this.avvia(); return this.#manda(op, dati); }
  async catalogo() { return (await this.chiedi('catalogo')).catalogo; }

  // argomenti: { parametri: {nome: valore}, selezione: [id], documento: percorso, file: {percorso: Uint8Array},
  //   modo: 'riusa'|'purga', seme }; i parametri assenti prendono il valore predefinito del file .inx.
  async eseguiEstensione(idOppureFile, { file, ...argomenti } = {}, svgIngresso = '') {
    const ingresso = typeof svgIngresso === 'string' ? codifica.encode(svgIngresso) : svgIngresso;
    // idOppureFile null: lo script e' in argomenti.script (vedi _richiesta_da_inkscape in ponte.py)
    const r = await this.chiedi('esegui', { richiesta: { ...argomenti, estensione: idOppureFile ?? undefined }, ingresso, file });
    const { n, ok, ...resto } = r;
    return { ...resto, svgUscita: decodifica.decode(r.uscita) };
  }
}

const predefinito = new Ponte();
export const eseguiEstensione = (...a) => predefinito.eseguiEstensione(...a);
export default predefinito;
