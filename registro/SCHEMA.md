# Registro su carta — schema dei file

Paper trading: nessun ordine reale, nessuna chiave, nessun denaro. I file sono scritti da `python registro/aggiorna.py`
(workflow `.github/workflows/registro.yml`) e letti dall'app con `fetch`. Tutti i tempi sono ISO 8601 in UTC (`2026-12-21T09:00:00Z`).
I numeri assenti sono `null` (JSON) o campo vuoto (CSV). Versione dello schema: **1**.

## registro/stato.json

| Campo | Tipo | Significato |
|---|---|---|
| `versioneSchema` | intero | 1 |
| `aggiornato` | ISO | istante dell'ultima esecuzione che ha cambiato qualcosa (un'esecuzione senza dati nuovi non lo tocca) |
| `avvioRegistro` | ISO | prima esecuzione reale: le operazioni con ingresso precedente non entrano nella contabilità |
| `prossimoGiudizio` | ISO | prima data in cui una regola primaria può essere giudicata (avvio + 12 mesi) |
| `controlli.esito` | testo | `"ok"` oppure `"errore"` |
| `controlli.dettagli` | lista di testi | un testo per ogni controllo di quadratura, con esito |
| `avvisi` | lista di testi | fonti mancanti, ritardi, `"regola modificata il …"`, funding ancora provvisorio |
| `fonti` | oggetto | per ogni fonte: ultimo dato elaborato (`fino`) e ritardo tipico (testo) |
| `strategie` | lista | una voce per regola (sotto) |

### Voce di `strategie`

| Campo | Tipo | Significato |
|---|---|---|
| `id` | testo | `h3_premio_coinbase`, `els_folla_contro`, `els_folla_contro_69` (controllo), `s5a_1d_con_il_bordo`, `s5a_4h_controllo` (controllo) |
| `nome`, `descrizioneBreve`, `regola` | testo | italiano; `regola` è il testo completo congelato |
| `ruolo` | testo | `"primaria"` oppure `"controllo"` (il 4h è solo un controllo: nessun giudizio) |
| `unita` | testo | `"R"` (con il bordo) oppure `"%"` (premio Coinbase, folla contro: non hanno stop, quindi niente R) |
| `stato` | testo | `"in attesa"`, `"ordine in attesa"`, `"in posizione"` |
| `indicatore` | oggetto | `{ nome, valore, soglie:[…], t }` — `valore` può essere `null` |
| `ordiniInAttesa` | lista | solo «con il bordo»: `{ mercato, lato, livello, stop, obiettivo, rangeMin, rangeMax, nascitaT }` |
| `posizioniAperte` | lista | `{ mercato, lato:"long"|"short", ingressoT, ingressoPrezzo, stop, obiettivo, scadenzaT, risultatoCorrenteR, risultatoCorrentePerc, peso, prezzoProvvisorio, nota }` (i campi non applicabili sono `null`) |
| `daContabilizzare` | intero | operazioni già uscite ma in attesa dei prezzi ufficiali del giorno dopo |
| `statistiche` | oggetto | `{ operazioniChiuse, vincenti, percVincenti, rNettoMedio, rendimentoMedioPerc, rendimentoCumulatoPerc, perditaMassimaPerc, giorniDiRegistro, operazioniMancantiAlGiudizio, periodiChiusi, fundingProvvisorio }` |
| `giudizio` | oggetto | `{ stato:"in corso"|"promossa"|"abbandonata", motivo, dataMinima }` |
| `ultimeOperazioni` | lista | ultime 20 chiuse, la più recente per prima: stesse colonne di `operazioni.csv` (senza `fonteDati`) più `esito` (= `tipoUscita`); i numeri sono numeri JSON |
| `confrontoBinance` | oggetto | solo premio Coinbase: scarto tra segnale OKX (tempo reale) e segnale Binance (a posteriori) |

Note sulle statistiche: `rNettoMedio` è `null` dove `unita` è `"%"` (lì vale `rendimentoMedioPerc`, media netta per operazione).
`rendimentoCumulatoPerc` e `perditaMassimaPerc` vengono dalla curva del capitale teorico (`curva.json`).
Per «folla contro» `operazioniChiuse` conta le righe moneta-settimana e `periodiChiusi` le settimane.
`fundingProvvisorio` = numero di operazioni chiuse il cui funding è ancora quello provvisorio (vedi `fundingStato`).

## registro/operazioni.csv

Una riga per operazione chiusa, in ordine di uscita. Separatore virgola, punto decimale.

| Colonna | Significato |
|---|---|
| `id` | identificativo stabile (strategia, mercato, istante d'ingresso, lato): garantisce l'assenza di doppioni |
| `strategia`, `mercato`, `lato` | id della regola, simbolo (es. `BTCUSDT`), `long`/`short` |
| `gruppo` | «folla contro»: lunedì della settimana (`AAAA-MM-GG`); «con il bordo»: nascita del range |
| `ingressoT`, `ingressoPrezzo`, `uscitaT`, `uscitaPrezzo` | tempi e prezzi di contabilità |
| `tipoUscita` | `obiettivo`, `stop`, `tempo`, `scadenza`, `ribaltamento`, `ribilanciamento`, `fine quotazione` |
| `stop`, `obiettivo` | livelli (solo «con il bordo») |
| `peso` | frazione del capitale impegnata all'ingresso (folla contro: ±0,5/n; premio: 1; con il bordo: vuoto, rischio 1%) |
| `rischioPerc` | solo «con il bordo»: distanza ingresso–stop in % del prezzo d'ingresso (1 R) |
| `lordoPerc`, `costiPerc`, `fundingPerc`, `risultatoPerc` | in % del nozionale della posizione (premio, con il bordo) o in punti % di capitale (folla contro). `fundingPerc` positivo = pagato. `risultatoPerc = lordoPerc − costiPerc − fundingPerc` |
| `fundingStato` | `definitivo` (dump mensile Binance) oppure `provvisorio` (dump del mese non ancora pubblicato: valore ipotizzato come nel codice di ricerca; la riga viene ricalcolata UNA volta all'arrivo del dump) |
| `risultatoR` | risultato netto in R (solo «con il bordo») |
| `effettoCapitalePerc` | effetto sul capitale teorico della strategia, in % (premio: = risultatoPerc; folla contro: = risultatoPerc; con il bordo: 1% × R, ridotto se servirebbe leva oltre 3) |
| `determinatoT` | quando il motore ha determinato la chiusura |
| `fonteDati` | con quali dati sono stati determinati segnale, ingresso e uscita |
| `nota` | testo libero (es. z e premio al segnale) |

## registro/curva.json

`{ versioneSchema, aggiornato, base:100, serie:{ <id strategia>: [[ "AAAA-MM-GG", valore ], …] } }` — un punto per giorno UTC concluso,
dal giorno di avvio. Premio Coinbase e «con il bordo»: capitale realizzato (cambia alla chiusura delle operazioni; rischio 1% per
operazione per «con il bordo», leva 1 per il premio). «Folla contro»: rendimenti netti giornalieri composti, come nel codice di ricerca.

## Altri file

- `regole.json` — regole congelate, parametri, costi, soglie, impronta (sha256) e data di avvio. Non si modifica dopo l'avvio.
- `dati/` — stato interno e serie elaborate (ore del premio, panieri settimanali, righe giornaliere, stato dei range). Non servono all'app.
- `log/AAAA-MM.log` — cosa è stato fatto, quando, quanti record, errori. `backup/` — ultime copie dei file di stato prima di ogni riscrittura.
