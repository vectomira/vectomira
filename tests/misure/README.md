# Strumenti di misura (Fase 3)

Chromium vero tramite Playwright, headless. Nessuna dipendenza oltre a `tests/package.json`. Che cosa misura ogni strumento, e con quali limiti, sta nel commento in testa al suo file.

| Script | Criterio o misura del brief | Valore da riportare |
|---|---|---|
| `fps.mjs` | fotogrammi al secondo durante lo scorrimento (almeno 20) | `contenuto.fpsMedi`, se `limitatoDagliIngressi` è falso |
| `avvio.mjs` | avvio a freddo (sotto 30 s) | `mediana.prontoMs` |
| `dimensione.mjs` | scaricamento compresso (sotto 60 MB) | `totale.brotli` |
| `memoria.mjs` | memoria della scheda | `processo_privata` |
| `sessione.mjs` | 10 minuti senza crash né abort, memoria dopo 10 minuti | `esito`, `memoria.ultimo.processo_privata` |
| `valida.mjs` | controllo degli strumenti contro `pagina-finta/`, casi negativi compresi | codice di uscita 0 |

## Uso

Dalla radice del repository. L'indirizzo è un percorso relativo alla radice, senza barra iniziale (Git Bash la trasformerebbe in un percorso Windows): lo strumento avvia da solo `demo/serve.mjs` su una porta libera. Va bene anche un `http://...` già servito.

```sh
node tests/misure/valida.mjs                 # circa 4 minuti
node tests/misure/avvio.mjs demo/prima-finestra/ --ripetizioni 3
node tests/misure/dimensione.mjs demo/prima-finestra/
node tests/misure/fps.mjs tests/misure/pagina-finta/ --x 200 --y 300 --durata 10 --inverti 200
node tests/misure/memoria.mjs demo/prima-finestra/ --durata 600 --intervallo 30
node tests/misure/sessione.mjs --azioni tests/misure/azioni/prima-finestra.json --minuti 10
```

Per gli argomenti del programma: `"demo/NOME/?arg=--run=listview_ucd"` (li legge `gtk-shell.js`).

Opzioni comuni:

- `--uscita CARTELLA` (predefinita `work/misure`, ignorata da git): JSON, CSV e screenshot.
- `--larghezza`, `--altezza`: vista, 1280x800. Le coordinate delle azioni dipendono da questa.
- `--headed`, `--canale chromium` (headless nuovo) o `--canale chrome`.
- `--coop`: server con COOP/COEP.
- `--pronto-js ESPRESSIONE`, `--pronto-console REGEX`, `--timeout-pronto MS`. Senza, la pagina è pronta quando un `<div>` assoluto figlio di `body` è visibile e contiene un'immagine decodificata o un canvas.

Opzioni proprie: `fps` ha `--x --y --dy --al-secondo --inverti --durata`; `dimensione` ha `--attesa` (secondi dopo il pronto); `memoria` ha `--wasm-js ESPRESSIONE`, `--gc`, `--ua-specifica` (vuole anche `--coop --canale chromium`); `sessione` ha `--minuti --continua --wasm-js` ed esce con 1 se l'esito è FAIL.

## File delle azioni

```json
{
  "indirizzo": "demo/prima-finestra/",
  "vista": { "width": 1280, "height": 800 },
  "pronto": { "console": "^STATO finestra=" },
  "preparazione": [{ "tipo": "click", "x": 640, "y": 442 }],
  "ciclo": [
    { "tipo": "click", "x": 640, "y": 368 },
    { "tipo": "rotella", "x": 200, "y": 300, "dy": 100, "volte": 20 },
    { "tipo": "scrivi", "testo": "ciao" },
    { "tipo": "tasto", "tasto": "Escape" },
    { "tipo": "attesa", "ms": 300 }
  ],
  "verificaFinale": {
    "azioni": [{ "tipo": "click", "x": 640, "y": 368 }],
    "console": "^STATO contatore="
  }
}
```

`preparazione` si esegue una volta, `ciclo` si ripete fino alla fine del tempo.

| `tipo` | Campi (tra parentesi quelli facoltativi) |
|---|---|
| `click` | `x`, `y` (`tasto`: left, right, middle; `volte`; `durataMs`) |
| `muovi` | `x`, `y` (`passi`) |
| `trascina` | `x`, `y`, `x2`, `y2` (`passi`) |
| `rotella` | `x`, `y` (`dy`, `dx`, `volte`, `pausaMs`) |
| `scrivi` | `testo` (`pausaMs`) |
| `tasto` | `tasto` con i nomi di Playwright, per esempio `Control+a` (`volte`) |
| `attesa` | `ms` |

`verificaFinale` prova che l'app risponde ancora: esegue `azioni` e cerca un effetto. Il modo dipende dal campo presente, dal più affidabile: `console` (nuova riga che corrisponde), `js` (il valore dell'espressione cambia), `area` (`{x, y, width, height}`: cambiano i pixel; evitare il cursore lampeggiante). Senza nessuno dei tre si confrontano le mutazioni del DOM con quelle a riposo, che è il controllo più debole. Se `verificaFinale` manca, il rapporto lo segnala tra gli avvisi.

Altri campi: `timeoutAzioneMs` (30000), `schemiErrore` (sostituisce l'elenco predefinito, maiuscole ignorate), `ignora` (espressioni regolari per errori noti e innocui), `wasmJs`.

La cartella `sessione/` contiene `rapporto.txt`, `rapporto.json`, `memoria.csv` (un campione ogni 30 s), `console.log` e uno screenshot al minuto. Le righe con `CRITICAL` o `WARNING` finiscono tra gli avvisi e non fanno fallire la sessione.
