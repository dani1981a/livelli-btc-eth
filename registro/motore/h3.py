"""h3.py — «Premio Coinbase su BTC» (H3). Regola: btc-ricerca/src/11_premio_coinbase.py, funzioni segnale() ed esegui().

Tempo reale: premio = chiusura oraria Coinbase BTC-USD / chiusura oraria OKX BTC-USDT − 1 (variante H3_rif_okx del
codice di ricerca: Binance non è raggiungibile dai runner). A posteriori, dai dump del giorno dopo: stesso calcolo
con Binance spot BTCUSDT (la regola originale) e scarto tra i due segnali. Prezzi di contabilità: aperture orarie del
perpetual Binance BTCUSDT dai dump (un giorno di ritardo)."""
import math
from . import base as B
from .base import ORA, GIORNO

ID = "h3_premio_coinbase"
CAMPI_ORE = ["t", "cbClose", "cbVol", "okxClose", "premio", "z", "segnale", "fase", "determinatoT"]
CAMPI_BIN = ["t", "binClose", "premioBin", "zBin", "segnaleBin", "determinatoT"]
RISCALDAMENTO = 45 * GIORNO


def coinbase_ore(t0, t1):
    """{t_ms: (close, volume)} delle candele orarie Coinbase BTC-USD con apertura in [t0, t1]."""
    out, a = {}, t0
    while a <= t1:
        b = min(a + 299 * ORA, t1)
        raw = B.scarica("https://api.exchange.coinbase.com/products/BTC-USD/candles",
                        {"granularity": 3600, "start": B.iso(a), "end": B.iso(b)})
        if raw is None:
            raise B.ErroreFonte("Coinbase: 404 sulle candele BTC-USD")
        import json
        d = json.loads(raw)
        if not isinstance(d, list):
            raise B.ErroreFonte("Coinbase: risposta inattesa " + str(d)[:100])
        for r in d:                                   # [tempo s, low, high, open, close, volume]
            t = int(r[0]) * 1000
            if t0 <= t <= t1:
                out[t] = (float(r[4]), float(r[5]))
        a = b + ORA
    return out


def okx_ore(strumento, t0, t1):
    """{t_ms: (open, close)} delle candele orarie OKX CHIUSE con apertura in [t0, t1] (API v5 pubblica, history-candles)."""
    import json, time
    out, dopo = {}, t1 + 1
    if t1 >= B.ADESSO - 90 * ORA:                     # le candele più recenti arrivano prima su /market/candles
        raw = B.scarica("https://www.okx.com/api/v5/market/candles", {"instId": strumento, "bar": "1H", "limit": "100"})
        d = json.loads(raw) if raw else None
        if not d or d.get("code") != "0":
            raise B.ErroreFonte("OKX: risposta inattesa per " + strumento + " " + str(d)[:100])
        for r in d["data"]:
            if t0 <= int(r[0]) <= t1 and r[8] == "1":
                out[int(r[0])] = (float(r[1]), float(r[4]))
        if out and min(out) <= t0:
            return out
    while dopo > t0:
        raw = B.scarica("https://www.okx.com/api/v5/market/history-candles",
                        {"instId": strumento, "bar": "1H", "after": str(dopo), "limit": "100"})
        d = json.loads(raw) if raw else None
        if not d or d.get("code") != "0":
            raise B.ErroreFonte("OKX: risposta inattesa per " + strumento + " " + str(d)[:100])
        if not d["data"]:
            break
        for r in d["data"]:                           # [ts, o, h, l, c, vol, ..., confirm]
            t = int(r[0])
            if t0 <= t <= t1 and r[8] == "1":
                out[t] = (float(r[1]), float(r[4]))
        dopo = min(int(r[0]) for r in d["data"])
        time.sleep(0.12)
    return out


def zeta(finestra):
    """z dell'ultimo valore sulla finestra (ultime 720 ore, lui compreso): media e deviazione standard campionaria
    sui valori presenti, minimo 360 — come pandas rolling(720, min_periods=360)."""
    x = finestra[-1]
    if x is None:
        return None
    v = [a for a in finestra if a is not None]
    if len(v) < 360:
        return None
    m = math.fsum(v) / len(v)
    var = math.fsum((a - m) ** 2 for a in v) / (len(v) - 1)
    if var <= 0:
        return None
    return (x - m) / math.sqrt(var)


def _file_ore(prefisso, t):
    return f"dati/{prefisso}_{B.mese(t)}.csv"


def _coda(prefisso, campo, fino_t, n):
    """Ultimi n valori (campo) dei file mensili, per le ore <= fino_t."""
    out, m = [], B.mese(fino_t)
    for _ in range(4):
        righe = [r for r in B.leggi_csv(f"dati/{prefisso}_{m}.csv") if B.ms_da_iso(r["t"]) <= fino_t]
        out = [B.fl(r[campo]) for r in righe] + out
        if len(out) >= n:
            break
        a, b = int(m[:4]), int(m[5:7])
        m = f"{a - (b == 1)}-{12 if b == 1 else b - 1:02d}"
    return out[-n:]


def aggiorna(regole, avvio, st, scritture):
    """st = stato interno (dict, modificato sul posto). scritture = {rel: testo} da scrivere. Ritorna le operazioni chiuse nuove."""
    p = regole["parametri"]
    soglia, fin, tenuta = p["soglia_z"], p["finestra_ore"], p["tenuta_ore"]
    nuove = []
    ultima_chiusa = (B.ADESSO // ORA) * ORA - ORA      # apertura dell'ultima candela oraria già chiusa
    da = st["ultimaOra"] + ORA if st.get("ultimaOra") is not None else (avvio // ORA) * ORA - RISCALDAMENTO
    # ---------- 1. ore nuove: segnale in tempo reale (Coinbase / OKX)
    if da <= ultima_chiusa:
        cb = coinbase_ore(da, ultima_chiusa)
        ok = okx_ore("BTC-USDT", da - 6 * ORA, ultima_chiusa)
        if ultima_chiusa not in ok:
            raise B.ErroreFonte("OKX: manca la candela oraria appena chiusa " + B.iso(ultima_chiusa))
        if not cb or max(cb) < ultima_chiusa - 3 * ORA:
            raise B.ErroreFonte("Coinbase: candele orarie ferme a " + (B.iso(max(cb)) if cb else "nessuna"))
        finestra = _coda("h3_ore", "premio", da - ORA, fin - 1)
        okx_ult = st.get("okxUltimo")
        per_file = {}
        for t in range(da, ultima_chiusa + 1, ORA):
            if t in ok:
                okx_ult = ok[t][1]            # ora mancante su OKX: resta l'ultima chiusura (ffill, come nel codice di ricerca)
            c = cb.get(t)
            premio = (c[0] / okx_ult - 1) if (c and c[1] > 0 and okx_ult) else None
            finestra.append(premio)
            finestra = finestra[-fin:]
            z = zeta(finestra)
            seg = 0 if z is None else (1 if z > soglia else (-1 if z < -soglia else 0))
            T = t + ORA                                # il segnale agisce dall'apertura dell'ora successiva
            pos = st.get("posizione")
            if seg:
                if pos and pos["lato"] != seg:
                    _esci(st, pos, T, "ribaltamento")
                    pos = None
                if pos is None:
                    st["posizione"] = {"lato": seg, "ingressoT": T, "segnaleT": t, "z": z, "premio": premio,
                                       "scadenzaT": T + tenuta * ORA, "segnali": 1, "contabile": T >= avvio}
                    st["ingressiContabili"] = st.get("ingressiContabili", 0) + (T >= avvio)
                    B.log(f"H3 segnale {'long' if seg > 0 else 'short'} all'ora {B.iso(t)} z={z:+.2f}: ingresso {B.iso(T)}"
                          + ("" if T >= avvio else " (riscaldamento, non contabile)"))
                else:
                    pos["scadenzaT"] = T + tenuta * ORA
                    pos["segnali"] += 1
            elif pos and T >= pos["scadenzaT"]:
                _esci(st, pos, pos["scadenzaT"], "scadenza")
            per_file.setdefault(_file_ore("h3_ore", t), []).append(
                {"t": B.iso(t), "cbClose": B.num(c[0]) if c else "", "cbVol": B.num(c[1]) if c else "", "okxClose": B.num(okx_ult),
                 "premio": B.num(premio), "z": B.num(z), "segnale": seg, "fase": "reg" if T >= avvio else "risc", "determinatoT": B.iso(B.ADESSO)})
            st["ultimoZ"] = {"z": z, "t": T, "premio": premio}
        for rel, righe in per_file.items():
            scritture[rel] = B.testo_csv(B.leggi_csv(rel) + righe, CAMPI_ORE)
        st["ultimaOra"], st["okxUltimo"] = ultima_chiusa, okx_ult
        st.setdefault("primaOra", da)
        st["oreElaborate"] = st.get("oreElaborate", 0) + (ultima_chiusa - da) // ORA + 1
        B.log(f"H3 elaborate {(ultima_chiusa - da) // ORA + 1} ore ({B.iso(da)} → {B.iso(ultima_chiusa)}), fonte Coinbase+OKX")
    # ---------- 2. contabilità delle operazioni uscite: aperture del perpetual Binance dai dump del giorno dopo
    resto = []
    for op in st.get("daContabilizzare", []):
        r = _contabilizza(op, regole)
        if r is None:
            resto.append(op)
        else:
            nuove.append(r)
    st["daContabilizzare"] = resto
    # ---------- 3. confronto a posteriori con Binance spot
    _confronto_binance(regole, avvio, st, scritture)
    # ---------- 4. prezzo provvisorio della posizione aperta (OKX swap), solo per la visualizzazione
    pos = st.get("posizione")
    if pos and pos["contabile"]:
        try:
            sw = okx_ore("BTC-USDT-SWAP", pos["ingressoT"] - ORA, ultima_chiusa)
            if pos["ingressoT"] in sw:
                pos["prezzoProvv"] = sw[pos["ingressoT"]][0]
            elif pos["ingressoT"] - ORA in sw:
                pos["prezzoProvv"] = sw[pos["ingressoT"] - ORA][1]
            if sw:
                pos["ultimoProvv"] = sw[max(sw)][1]
        except B.ErroreFonte as e:
            B.log("H3 AVVISO prezzo provvisorio OKX swap non disponibile: " + str(e))
    return nuove


def _esci(st, pos, T, tipo):
    B.log(f"H3 uscita ({tipo}) alle {B.iso(T)} della posizione {'long' if pos['lato'] > 0 else 'short'} aperta {B.iso(pos['ingressoT'])}")
    if pos["contabile"]:
        op = dict(pos)
        op.update({"uscitaT": T, "tipoUscita": tipo})
        st.setdefault("daContabilizzare", []).append(op)
    st["posizione"] = None


def _aperture_perp(t0, t1):
    """{t: apertura} del perpetual Binance BTCUSDT per le ore in [t0, t1]; None se manca il dump di un giorno."""
    out, g = {}, (t0 // GIORNO) * GIORNO
    while g <= t1:
        k = B.candele_giorno("um", "BTCUSDT", "1h", B.giorno(g))
        if k is None:
            return None
        out.update({t: v[0] for t, v in k.items() if t0 <= t <= t1})
        g += GIORNO
    return out


def _contabilizza(op, regole):
    ap = _aperture_perp(op["ingressoT"], op["uscitaT"])
    if ap is None:
        return None
    if op["ingressoT"] not in ap or op["uscitaT"] not in ap:
        B.log(f"H3 AVVISO nel dump Binance manca l'apertura di {B.iso(op['ingressoT'])} o {B.iso(op['uscitaT'])}: operazione in sospeso")
        return None
    tt = sorted(ap)
    lordo = op["lato"] * math.fsum(ap[b] / ap[a] - 1 for a, b in zip(tt, tt[1:]))   # somma dei rendimenti orari, come esegui()
    c = regole["costi"]["per_lato"]
    f, fs = B.funding_tra("BTCUSDT", op["ingressoT"], op["uscitaT"], regole["funding"]["ipotesi_8h_se_manca"])
    fund = op["lato"] * f
    netto = lordo - 2 * c - fund
    return {"id": f"{ID}|BTCUSDT|{B.iso(op['ingressoT'])}|{'long' if op['lato'] > 0 else 'short'}", "strategia": ID, "mercato": "BTCUSDT",
            "lato": "long" if op["lato"] > 0 else "short", "gruppo": "", "ingressoT": B.iso(op["ingressoT"]), "ingressoPrezzo": B.num(ap[op["ingressoT"]]),
            "uscitaT": B.iso(op["uscitaT"]), "uscitaPrezzo": B.num(ap[op["uscitaT"]]), "tipoUscita": op["tipoUscita"], "stop": "", "obiettivo": "",
            "peso": "1", "rischioPerc": "", "lordoPerc": B.num(lordo * 100), "costiPerc": B.num(2 * c * 100), "fundingPerc": B.num(fund * 100), "fundingStato": fs,
            "risultatoPerc": B.num(netto * 100), "risultatoR": "", "effettoCapitalePerc": B.num(netto * 100), "determinatoT": B.iso(B.ADESSO),
            "fonteDati": "segnale: Coinbase BTC-USD / OKX BTC-USDT 1h (API); prezzi: aperture 1h perpetual Binance BTCUSDT (data.binance.vision, sha256); funding: dump mensile Binance",
            "nota": f"z={op['z']:+.3f} premio={op['premio'] * 100:+.4f}% all'ora {B.iso(op['segnaleT'])}; segnali nella posizione: {op['segnali']}"}


def _confronto_binance(regole, avvio, st, scritture):
    """Ricalcola a posteriori il segnale con Binance spot al posto di OKX (regola originale) per i giorni già pubblicati."""
    p = regole["parametri"]
    if st.get("ultimaOra") is None:
        return
    inizio = (((avvio // ORA) * ORA - RISCALDAMENTO) // GIORNO + 1) * GIORNO
    g = st["binFino"] + GIORNO if st.get("binFino") is not None else inizio
    fatto = 0
    while g + GIORNO - ORA <= st["ultimaOra"]:
        k = B.candele_giorno("spot", "BTCUSDT", "1h", B.giorno(g))
        if k is None:
            break
        ore = {B.ms_da_iso(r["t"]): r for m in {B.mese(g), B.mese(g + GIORNO - ORA)} for r in B.leggi_csv(f"dati/h3_ore_{m}.csv")}
        if scritture.get(_file_ore("h3_ore", g)):       # ore scritte in questa stessa esecuzione
            import csv, io
            ore.update({B.ms_da_iso(r["t"]): r for r in csv.DictReader(io.StringIO(scritture[_file_ore("h3_ore", g)]))})
        finestra = st.get("_finBin")
        if finestra is None:
            finestra = _coda("h3_binance", "premioBin", g - ORA, p["finestra_ore"] - 1)
        ult, righe = st.get("binUltimo"), []
        for t in range(g, g + GIORNO, ORA):
            if t in k:
                ult = k[t][3]
            r = ore.get(t)
            cbc, cbv = (B.fl(r["cbClose"]), B.fl(r["cbVol"])) if r else (None, None)
            premio = (cbc / ult - 1) if (cbc and cbv and cbv > 0 and ult) else None
            finestra.append(premio)
            finestra = finestra[-p["finestra_ore"]:]
            z = zeta(finestra)
            seg = 0 if z is None else (1 if z > p["soglia_z"] else (-1 if z < -p["soglia_z"] else 0))
            righe.append({"t": B.iso(t), "binClose": B.num(k[t][3]) if t in k else "", "premioBin": B.num(premio), "zBin": B.num(z),
                          "segnaleBin": seg, "determinatoT": B.iso(B.ADESSO)})
            if t + ORA >= avvio and r is not None:
                c = st.setdefault("confronto", {"ore": 0, "segnaliOkx": 0, "segnaliBinance": 0, "oreDiscordi": 0, "sommaScartoZ": 0.0, "oreConZ": 0})
                so, zo = int(r["segnale"]), B.fl(r["z"])
                c["ore"] += 1
                c["segnaliOkx"] += so != 0
                c["segnaliBinance"] += seg != 0
                c["oreDiscordi"] += so != seg
                if z is not None and zo is not None:
                    c["sommaScartoZ"] += abs(z - zo)
                    c["oreConZ"] += 1
        rel = _file_ore("h3_binance", g)
        prima = scritture.get(rel)
        if prima is None:
            prima = B.testo_csv(B.leggi_csv(rel), CAMPI_BIN)
        scritture[rel] = prima + "".join(B.testo_csv([x], CAMPI_BIN).split("\n", 1)[1] for x in righe)
        st["_finBin"], st["binUltimo"], st["binFino"] = finestra, ult, g
        g += GIORNO
        fatto += 1
    st.pop("_finBin", None)
    if fatto:
        B.log(f"H3 confronto Binance: aggiunti {fatto} giorni fino a {B.giorno(st['binFino'])} (spot BTCUSDT 1h, dump)")
