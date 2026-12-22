# Pubblicare il sito

Nulla di quanto segue è stato eseguito. Servono Node.js, un account Cloudflare e, per il dominio, una carta di pagamento. Hosting: il piano gratuito basta.

## 1. Completare `site/config.json`

| Campo | Che cosa metterci |
|---|---|
| `nome` | Il nome definitivo (vedi `docs/nome-e-marchio.md`). Mai "Inkscape". |
| `nomeProvvisorio` | `false` quando il nome è definitivo: toglie la scritta "working name". |
| `dominio` | Il dominio comprato, senza `https://`, per esempio `esempio.com`. |
| `repository` | L'indirizzo pubblico dei sorgenti: patch, script di build, codice del sito. Arriva anche nella finestra Informazioni del programma (`INKSCAPE_PRODUCT_SOURCE`). |
| `contatto` | Un indirizzo di posta che qualcuno legge. |
| `worker` | Nome del progetto su Cloudflare: minuscole, cifre e trattini. |
| `assistente`, `piani` | Servono solo quando apre l'assistente: vedi sezione 6. |

**I sorgenti devono essere pubblici prima del sito.** La pagina "Source and licences" promette che il repository contiene tutto; GPL e LGPL lo richiedono.

Vanno poi riletti da un madrelingua i testi cinesi: `site/pagine/zh/`, `site/testi.json` (voce `zh`) e `descrizione` in `config.json`.

## 2. Account

1. Creare l'account su https://dash.cloudflare.com/sign-up, confermare la posta e attivare la verifica in due passaggi.
2. Dalla radice del repository: `npx wrangler@4 login`. Si apre il browser: autorizzare.
3. Controllo: `npx wrangler@4 whoami`.

## 3. Prova su un indirizzo temporaneo

Con `dominio` ancora `example.com`:

```sh
node site/pubblica.mjs --app demo/inkscape/dist
npx wrangler@4 deploy --config site/wrangler.jsonc
```

`demo/inkscape/dist` va costruita in modalità rilascio: `RILASCIO=1 bash demo/inkscape/build.sh`. `pubblica.mjs` assembla, elenca ciò che manca e stampa il secondo comando, senza lanciarlo. Wrangler risponde con un indirizzo `https://NOME.ACCOUNT.workers.dev`. È pubblico: chi conosce l'indirizzo vede il sito, quindi i punti sul repository valgono già qui.

Controlli su quell'indirizzo:

```sh
curl -sI https://NOME.ACCOUNT.workers.dev/parts/FILE.gzip.0.part
```

(il nome del file è in `site/dist/parts/`). Devono comparire `content-type: application/octet-stream`, `cache-control: ... immutable, no-transform` e nessun `content-encoding`. Poi, dalla cartella `tests`, la stessa prova usata in locale:

```sh
SITO_URL=https://NOME.ACCOUNT.workers.dev npx playwright test sito.spec.mjs
```

In PowerShell: `$env:SITO_URL='https://...'; npx playwright test sito.spec.mjs`.

## 4. Dominio

1. Comprarlo. Con Cloudflare Registrar (dashboard, "Domain Registration") la zona è già nell'account. Con un altro venditore: aggiungere il dominio a Cloudflare e sostituire i nameserver presso il venditore; aspettare che la zona risulti "Active".
2. Mettere il dominio in `config.json`, poi ripetere i due comandi del punto 3. La configurazione generata contiene il dominio come Custom Domain: Cloudflare crea da sé record DNS e certificato, e l'indirizzo `workers.dev` viene spento.
3. Se la pubblicazione segnala un conflitto, eliminare nel DNS il record CNAME già presente su quel nome.

## 5. Impostazioni da controllare nella dashboard

La pagina sulla privacy dice "nessun cookie e nessuna statistica". Perché resti vero, per questo dominio tenere **spenti**: Web Analytics (compresa l'aggiunta automatica), Bot Fight Mode, Rocket Loader, Email Address Obfuscation, Zaraz. Se se ne accende uno, aggiornare prima `site/pagine/*/privacy.html`.

## 6. Che cosa dichiara il sito

I testi dipendono da **un solo file**, `site/stato-prodotto.json`:

```json
{ "editor": "disponibile", "estensioni": "disponibile", "assistente": "in-arrivo" }
```

Una voce diventa `disponibile` solo quando la cosa funziona davvero **nel sito assemblato** (`tests/prodotto.spec.mjs`).

| Voce | Per dire `disponibile` serve |
|---|---|
| `editor` | Assemblare con `--app demo/inkscape/dist` |
| `estensioni` | `editor` già `disponibile` e un'app con `"estensioni": true` in `config.json` |
| `assistente` | `editor` già `disponibile`; in `config.json`: `assistente.url` (origine https del servizio pubblicato), `fornitore`, `conservazione`, `pagamento`, e almeno un piano con `nome` e `prezzo`, in inglese e cinese |

Se una combinazione farebbe dire il falso al sito, l'assemblaggio si ferma e dice perché.

### Affermazioni

| Affermazione | Dove | Come è provata |
|---|---|---|
| Si disegna, si apre e si salva un file, che resta sul dispositivo; l'app avviata disegna senza rete | `home`, `faq`, `privacy` | `prodotto.spec.mjs` |
| Interfaccia cinese dalle pagine cinesi, testo cinese nei disegni | `faq` | `prodotto.spec.mjs`; il metodo di input solo con eventi simulati |
| 138 estensioni su 161 nella pagina di prova, 127 su 131 nell'editor | `extensions` | `estensioni.spec.mjs`, `inkscape-estensioni.spec.mjs` |
| Peso del programma, del cinese e di Python | `home`, `faq`, `extensions`, `browsers` | calcolati dall'assemblaggio |
| Che cosa invia l'assistente, a chi, consenso, limite giornaliero, niente IP conservati | `privacy`, `assistant`, `pricing` | `docs/assistente.md`; `assistente-beta.spec.mjs`, `prodotto.spec.mjs` |
| Gli esempi di richieste | `assistant` | **Da provare tutti** prima di aprire l'assistente |
| Nome e logo di Inkscape nella finestra del programma | `docs/nome-e-marchio.md` | **Da valutare a mano** |

### Il pannello dell'assistente

`assistente.modulo` in `config.json` è già `pagina/monta.mjs`. Entra nel sito solo se lo stato è `disponibile`; altrimenti il pannello dice che l'assistente non è ancora disponibile. `assistente.url` è l'origine del servizio: l'assemblaggio la aggiunge da sé a `connect-src`. Il servizio si pubblica prima, a parte: `docs/assistente.md`, "Pubblicare la beta".

Per provarlo in locale (consuma l'abbonamento Claude di chi è autenticato nella CLI):

```powershell
$env:ASSISTENTE_PROVA='1'; node site/assembla.mjs --app demo/inkscape/dist; $env:ASSISTENTE_PROVA=''
node site/server-prova.mjs --assistente        # http://127.0.0.1:8788/app/
```

`ASSISTENTE_PROVA` scrive in `site/dist-prova` e si rifiuta di scrivere in `site/dist`: quella versione non può essere pubblicata per sbaglio.

### File generati

Si rifanno solo se cambia la fonte, poi si riassembla:

| Comando | Quando |
|---|---|
| `node site/genera-estensioni.mjs` | cambia `prove/estensioni/tabella.md` o `prove/inkscape-estensioni/tabella.json` |
| `node site/genera-esempi.mjs` | cambia l'uccello (`site/disegno.json`) o le estensioni |
| `node site/genera-immagini.mjs` | cambiano uccello, icona o colori |
| `node site/genera-schermate.mjs` | cambia l'aspetto dell'editor: fotografa quello in `site/dist` per le anteprime dei link |

`site/date-pagine.json` lo aggiorna l'assemblaggio da sé: contiene le date `lastmod` della sitemap e va messo in git.

Motori di ricerca: `docs/indicizzazione.md`.

## 7. Aggiornare e tornare indietro

- Aggiornare: ripetere i due comandi del punto 3. I file già caricati non vengono ricaricati.
- Tornare alla versione precedente: `npx wrangler@4 rollback --config site/wrangler.jsonc`.

## R2

Non serve: le parti stanno sotto il limite di 25 MiB per file. Motivi e alternative in `docs/pubblicazione-cloudflare.md`.
