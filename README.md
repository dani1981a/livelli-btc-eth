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
