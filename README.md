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
