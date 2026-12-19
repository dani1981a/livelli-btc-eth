#!/usr/bin/env python3
"""Genera dati/btc-1d.json: tutte le candele giornaliere BTCUSDT spot di Binance dal 2017-08.

Fonte: dump pubblici https://data.binance.vision (zip mensili + zip giornalieri per il mese in corso).
Ogni zip viene verificato con il suo file .CHECKSUM (sha256). Dal 2025 i timestamp sono in
microsecondi: vengono riportati a millisecondi. Si conserva il "taker buy volume" (serve per il CVD).

Uso:  python3 strumenti/genera_storico.py [cartella_cache_zip]
Il file prodotto dichiara data di generazione, numero di candele e la quadratura (giorni attesi,
presenti, buchi). Se la quadratura non torna lo script esce con errore e non scrive nulla.
"""
import csv, hashlib, io, json, sys, zipfile
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

import requests

BASE = "https://data.binance.vision/data/spot"
SIMBOLO, TF, GIORNO_MS = "BTCUSDT", "1d", 86_400_000
INIZIO = date(2017, 8, 1)
RADICE = Path(__file__).resolve().parent.parent
USCITA = RADICE / "dati" / "btc-1d.json"
CACHE = Path(sys.argv[1]) if len(sys.argv) > 1 else RADICE / ".cache-storico"
S = requests.Session()
S.headers["User-Agent"] = "Mozilla/5.0"


def scarica(url):
    """Restituisce i byte dello zip verificato, oppure None se il file non esiste (404)."""
    dest = CACHE / url.split("/")[-1]
    r = S.get(url + ".CHECKSUM", timeout=30)
    if r.status_code == 404:
        return None
    r.raise_for_status()
    atteso = r.text.split()[0].strip().lower()
    if dest.exists() and hashlib.sha256(dest.read_bytes()).hexdigest() == atteso:
        return dest.read_bytes()
    z = S.get(url, timeout=60)
    z.raise_for_status()
    if hashlib.sha256(z.content).hexdigest() != atteso:
        raise SystemExit(f"CHECKSUM non corrisponde: {url}")
    dest.write_bytes(z.content)
    return z.content


def righe(blob):
    out = []
    with zipfile.ZipFile(io.BytesIO(blob)) as z:
        for nome in z.namelist():
            for r in csv.reader(io.TextIOWrapper(z.open(nome), "utf-8")):
                if not r or not r[0].strip().isdigit():
                    continue  # eventuale intestazione
                t = int(r[0])
                if t > 10**14:  # microsecondi (dump dal 2025) -> millisecondi
                    t //= 1000
                out.append((t, float(r[1]), float(r[2]), float(r[3]), float(r[4]), float(r[5]), float(r[9])))
    return out


def main():
    CACHE.mkdir(parents=True, exist_ok=True)
    oggi = datetime.now(timezone.utc).date()
    mesi, m = [], INIZIO
    while m < oggi.replace(day=1):
        mesi.append(m)
        m = (m.replace(day=28) + timedelta(days=4)).replace(day=1)
    url_m = lambda d: f"{BASE}/monthly/klines/{SIMBOLO}/{TF}/{SIMBOLO}-{TF}-{d:%Y-%m}.zip"
    url_g = lambda d: f"{BASE}/daily/klines/{SIMBOLO}/{TF}/{SIMBOLO}-{TF}-{d:%Y-%m-%d}.zip"
    with ThreadPoolExecutor(12) as ex:
        blob_mesi = list(ex.map(lambda d: scarica(url_m(d)), mesi))
    candele, giorni_extra, file_usati = {}, [], 0
    for d, b in zip(mesi, blob_mesi):
        if b is None:  # zip mensile non ancora pubblicato: si usano i giornalieri di quel mese
            g = d
            while g.month == d.month:
                giorni_extra.append(g); g += timedelta(days=1)
            continue
        file_usati += 1
        for r in righe(b):
            candele[r[0]] = r
    g = oggi.replace(day=1)
    while g < oggi:
        giorni_extra.append(g); g += timedelta(days=1)
    with ThreadPoolExecutor(12) as ex:
        blob_g = list(ex.map(lambda d: scarica(url_g(d)), giorni_extra))
    for b in blob_g:
        if b is None:
            continue
        file_usati += 1
        for r in righe(b):
            candele[r[0]] = r
    ts = sorted(candele)
    if not ts:
        raise SystemExit("nessuna candela scaricata")
    # quadratura
    fuori_griglia = [t for t in ts if t % GIORNO_MS]
    attesi = (ts[-1] - ts[0]) // GIORNO_MS + 1
    buchi = [datetime.fromtimestamp(t / 1000, timezone.utc).strftime("%Y-%m-%d")
             for t in range(ts[0], ts[-1] + 1, GIORNO_MS) if t not in candele]
    incoerenti = [t for t in ts if not (candele[t][3] <= min(candele[t][1], candele[t][4]) and
                                         candele[t][2] >= max(candele[t][1], candele[t][4]) and
                                         0 <= candele[t][6] <= candele[t][5] + 1e-6)]
    if fuori_griglia or incoerenti or attesi != len(ts) + len(buchi):
        raise SystemExit(f"quadratura fallita: fuori griglia {len(fuori_griglia)}, incoerenti {len(incoerenti)}")
    iso = lambda t: datetime.fromtimestamp(t / 1000, timezone.utc).strftime("%Y-%m-%d")
    num = lambda x, d: (lambda v: int(v) if v.is_integer() else v)(round(x, d))
    k = [[(t - ts[0]) // GIORNO_MS, num(c[1], 2), num(c[2], 2), num(c[3], 2), num(c[4], 2), num(c[5], 2), num(c[6], 2)]
         for t, c in ((t, candele[t]) for t in ts)]
    doc = {
        "simbolo": SIMBOLO, "tf": TF, "fonte": "data.binance.vision (spot, zip verificati con CHECKSUM sha256)",
        "generato": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "n": len(k), "primo": iso(ts[0]), "ultimo": iso(ts[-1]), "t0": ts[0], "passo": GIORNO_MS,
        "quadratura": {"giorni_attesi": attesi, "giorni_presenti": len(ts), "buchi": buchi, "file_verificati": file_usati},
        "colonne": ["giorno (indice da t0)", "apertura", "massimo", "minimo", "chiusura", "volume BTC", "volume taker buy BTC"],
        "k": k,
    }
    USCITA.parent.mkdir(parents=True, exist_ok=True)
    USCITA.write_text(json.dumps(doc, separators=(",", ":")))
    print(json.dumps({x: doc[x] for x in ("generato", "n", "primo", "ultimo", "quadratura")}, ensure_ascii=False))
    print("scritto", USCITA, USCITA.stat().st_size, "byte")


if __name__ == "__main__":
    main()
