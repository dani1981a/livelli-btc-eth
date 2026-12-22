# Livelli e flussi BTC/ETH

Pagina statica (nessun server, nessuna chiave API) che calcola nel browser i livelli di supporto e resistenza
con i dati pubblici di Binance, su più timeframe: 15m, 1h, 4h, 1d, 1w.
Solo analisi: non invia ordini. Le decisioni di trading restano all'utente.

- Pulsante "Ricalcola livelli": ricalcolo solo manuale. Ogni calcolo resta salvato sul dispositivo (localStorage) e si può riselezionare.
- Passando il mouse (o toccando) un'etichetta si vedono confluenze, punti e motivo delle stelle.
- Installabile come app (PWA): da Chrome "Installa app", da Safari "Aggiungi alla schermata Home".
- Strumenti di disegno (✏): linea, raggio, orizzontale, verticale, rettangolo, Fib retracement, Fib extension, misura. Salvati sul dispositivo.
- Pulsante ＋ Aggiungi: qualsiasi coppia USDT di Binance (spot + futures), con la stessa analisi; l elenco resta sul dispositivo.
- Pulsante ⛶ su ogni grafico per lo schermo intero.
- Footprint e heatmap del book richiedono il raccoglitore locale e compaiono solo nella versione locale.

## Nuova interfaccia (index.html)

- `index.html` + `css/app.css` + `js/` : grafico BTC a tutto schermo, Panoramica del mercato, pannelli a scomparsa, strumenti di disegno, scala lineare/log/percentuale.
- `classico.html` : la pagina precedente, invariata (tutti i pannelli e gli altri mercati). `prova.html` : laboratorio, invariato.
- `vendor/lightweight-charts-4.1.3.js` : libreria dei grafici in locale (Apache 2.0), nessuna CDN.
- `dati/btc-1d.json` : tutte le candele giornaliere BTCUSDT dal 17/08/2017. Si rigenera con `python3 strumenti/genera_storico.py` (scarica i dump di data.binance.vision, verifica i CHECKSUM e la quadratura dei giorni).
- `zone-engine.js` : motore delle zone (gira in un Web Worker, `js/zone-worker.js`); `js/zone-ripiego.js` è il calcolo di riserva basato su `analisi.js` (si attiva con `motoreZone: false` in `js/config.js`).
- Fonte dati: Binance; se non risponde, OKX in automatico (senza CVD).
- Le chiavi di memoria del dispositivo sono le stesse di prima (`zone_*`, `livelli_*`, `disegni_*`, `tfshow_*`, ...); la nuova interfaccia aggiunge solo `app2_ui` e la memoria delle candele (IndexedDB `livelli_app`).

### Seconda fase

- `prova.html` : laboratorio con la nuova grafica (`css/lab.css`); lo script della logica è identico byte per byte a `prova-classica.html`, che resta raggiungibile da «Versione classica».
- Nuova app: pannelli sotto al grafico (RSI, CVD, delta, open interest, funding, long/short, delta e CVD futures, liquidazioni) ridimensionabili e ricordati; mappa stimata delle liquidazioni come strato; pannello «Analisi» con la lettura del mercato completa (`Analisi.lettura`, gli stessi dati in ingresso della classica); altri mercati dal selettore del simbolo (`?s=ETH`).
- Footprint e heatmap del book restano in `classico.html`: funzionano solo con il raccoglitore locale.

### Terza fase

- `range-engine.js` : range e zone forti per lo swing (4h, 1G, 1S), calcolati nel Web Worker; strato «Range e zone forti» nel pannello Livelli (spento di default) e tessera «Range» nella Panoramica.
- `js/registro.js` : pannello «Registro» (prova su carta, nessun ordine reale). Legge `registro/stato.json` e `registro/curva.json` dalla rete a ogni apertura; il service worker non li mette in cache.

### Quarta fase: test in avanti con zone aggiornate (laboratorio)

- A test avviato i livelli manuali vivono in una sessione di test (`prova_sessione_<mercato>`), separata dai livelli del grafico principale (`zone_<mercato>`), che non vengono toccati.
- Ogni livello della sessione ha `da` e `fino`: una modifica fatta in pausa vale dalla candela successiva, mai all'indietro. Dopo ogni modifica un controllo interno verifica che tutto ciò che era già avvenuto sia rimasto identico.
- Schede «Diario zone» e «Confronto» (zone aggiornate contro sole zone iniziali) compaiono quando durante il test le zone sono state cambiate.
- `prova-classica.html` resta la versione precedente; senza modifiche durante il test i risultati coincidono.

### Quinta fase: strumenti di disegno nel laboratorio, magnete, schermo intero, etichette e Fibonacci

- Il laboratorio usa gli stessi strumenti di disegno dell'app (`js/disegni2.js` + `js/lab-strumenti.js`); `disegni.js` resta solo per `classico.html` e `prova-classica.html`.
- Magnete (aggancio a massimo/minimo/apertura/chiusura) anche per i livelli aggiunti o spostati col tocco; livelli spostabili col dito: si tocca la linea, la si trascina, si conferma.
- Schermo intero nel laboratorio (pulsante «Schermo intero»), con strumenti, magnete, LIN/LOG e comandi del replay.
- Storico più lungo nel laboratorio, solo per guardare e disegnare: sul giornaliero di BTC tutto dal 2017, sugli altri timeframe a blocchi scorrendo a sinistra. La simulazione usa le stesse candele di prima.
- Ogni disegno ricorda il timeframe su cui è stato fatto (`tf`) e lo mostra in un'etichetta; livelli dei Fib personalizzabili (`liv` nel disegno, predefiniti in `disegni_opzioni`). Finestra comune: `js/disegni-opzioni.js`.
- Nel laboratorio ogni operazione ha un numero (N°) in ordine di apertura: è in tabella, nel Diario zone e accanto a ogni suo segno sul grafico (`#7`, `#7 TP1`, `#7 SL`, `#7 BE`). Si spegne da «Numeri delle operazioni sul grafico».
- Nell'app principale i «livelli tuoi» si spostano col dito come nel laboratorio: si tocca la linea, la si trascina, si conferma. Il magnete vale anche lì.
- Piano datato dei livelli tuoi: campi facoltativi `da` (da quando vale) e `fino` (quando è stato spostato o chiuso) dentro `zone_<mercato>`; senza campi il livello vale sempre. Nel laboratorio `da` è l'ultima candela visibile al taglio, nel grafico principale è l'istante di creazione. Il test attiva e spegne i livelli alle loro date («Usa le date dei livelli», acceso di default). I livelli chiusi restano nello «Storico dei livelli». I disegni nuovi hanno anch'essi `da`.
