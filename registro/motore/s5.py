"""s5.py — «Con il bordo» (S5a) in forma incrementale, un'ora alla volta.

Riproduce btc-swing/src/motore.py (trova_range: nascita e rottura del range) e btc-swing/src/sim.py
(processa_box: ordini S5; simula: gestione dell'operazione). Dettagli presi dal codice, non dal testo:
 - un lato torna disponibile solo dopo la chiusura di ENTRAMBE le varianti S5a e S5b nate dallo stesso tocco
   (sim.py: libero5 = max delle due uscite): S5b è quindi simulata in ombra, senza contabilità;
 - nell'ora d'ingresso lo stop può scattare, l'obiettivo no; a parità di ora vince lo stop;
 - l'obiettivo richiede un attraversamento dello 0,02%; l'uscita a tempo è alla chiusura dell'ora j_in + N·ore;
 - il conteggio delle ore è sulle candele presenti (i buchi della fonte non contano)."""
import math
from . import base as B
from .base import ORA

ORE_TF = {"1d": 24, "4h": 4}


def nuovo_tf():
    return {"barra": None, "nBarre": 0, "atr": None, "cPrec": None, "tr": [], "barre": [], "range": None, "aperte": []}


def nuovo_mercato():
    return {"ultimaOra": None, "nOre": 0, "ultimoClose": None, "tf": {}}


def _tocchi(barre, H, L, fascia):
    W = H - L
    su, giu = H - fascia * W, L + fascia * W
    nU = nD = ult = 0
    for h, l in barre:
        u, d = h >= su, l <= giu
        if u and d:
            continue
        if u and ult != 1:
            nU += 1
            ult = 1
        elif d and ult != -1:
            nD += 1
            ult = -1
    return nU, nD


def _chiudi_barra(s, par, eventi):
    """Chiusura di una barra del timeframe: ATR, stop mobile delle S5b in ombra, rottura o nascita del range."""
    b = s["barra"]
    h, l, c = b["h"], b["l"], b["c"]
    tr = (h - l) if s["cPrec"] is None else max(h - l, abs(h - s["cPrec"]), abs(l - s["cPrec"]))
    s["tr"].append(tr)
    s["nBarre"] += 1
    n = par["n_atr"]
    if s["nBarre"] == n:
        s["atr"] = math.fsum(s["tr"][-n:]) / n
    elif s["nBarre"] > n:
        s["atr"] = (s["atr"] * (n - 1) + tr) / n
    s["tr"] = s["tr"][-par["n_al"]:]
    al = math.fsum(s["tr"]) / par["n_al"] if s["nBarre"] >= par["n_al"] else None
    s["cPrec"] = c
    N = par["N"]
    s["barre"].append([h, l])
    s["barre"] = s["barre"][-N:]
    A = s["atr"]
    for tr_ in s["aperte"]:                           # stop mobile S5b (ombra): massimo favorevole di chiusura − 3·ATR
        if tr_["tipo"] == "b" and A is not None:
            d = tr_["d"]
            if (c - tr_["best"]) * d > 0:
                tr_["best"] = c
            ns = tr_["best"] - d * par["trail_k"] * A
            if (ns - tr_["s"]) * d > 0:
                tr_["s"] = ns
    rg = s["range"]
    if rg is not None:
        if c > rg["max"] + par["k_rott"] * A or c < rg["min"] - par["k_rott"] * A:
            eventi.append(("fine_range", b["t"], rg))
            s["range"] = None
    elif s["nBarre"] >= N and al is not None and A is not None:
        H = max(x[0] for x in s["barre"])
        L = min(x[1] for x in s["barre"])
        W = H - L
        if 0 < W <= par["kappa"] * al * math.sqrt(N):
            nU, nD = _tocchi(s["barre"], H, L, par["fascia"])
            if nU >= 2 and nD >= 2:
                s["range"] = {"nascitaT": b["t"], "min": L, "max": H, "ord": {"1": c > L + 0.3 * W, "-1": c < H - 0.3 * W},
                              "libero": {"1": -1, "-1": -1}}
                eventi.append(("nascita_range", b["t"], s["range"]))
    s["barra"] = None


def _gestisci(tr, j, t, o, h, l, c, par, costi):
    """Un'ora di vita di un'operazione aperta. Ritorna None se resta aperta, altrimenti (prezzo, tipo)."""
    d, s, tg = tr["d"], tr["s"], tr["tg"]
    primo = j == tr["jIn"]
    if d > 0:
        stop = l <= s
        obi = tg is not None and h >= tg * (1 + par["passa"])
    else:
        stop = h >= s
        obi = tg is not None and l <= tg * (1 - par["passa"])
    if primo:
        obi = False
    if stop:
        return (o if ((o - s) * d <= 0 and not primo) else s), "stop"
    if obi:
        return (o if ((o - tg) * d >= 0 and not primo) else tg), "obiettivo"
    if j >= tr["jMax"]:
        return c, "tempo"
    return None


def ora(sim, tf, st_m, s, par, costi, j, t, o, h, l, c, avvio, chiuse, eventi):
    """Elabora la candela oraria j (apertura t) del mercato `sim` per il timeframe `tf`."""
    passo = ORE_TF[tf] * ORA
    g = t // passo
    if s["barra"] is not None and s["barra"]["g"] != g:
        _chiudi_barra(s, par, eventi)                 # barra rimasta incompleta per un buco della fonte
    if s["barra"] is None:
        s["barra"] = {"g": g, "t": g * passo, "o": o, "h": h, "l": l, "c": c}
    else:
        b = s["barra"]
        b["h"], b["l"], b["c"] = max(b["h"], h), min(b["l"], l), c
    # --- operazioni già aperte
    restano = []
    for tr in s["aperte"]:
        es = _gestisci(tr, j, t, o, h, l, c, par, costi)
        if es is None:
            restano.append(tr)
        else:
            _chiudi_op(sim, tf, s, tr, j, t, es, costi, chiuse)
    s["aperte"] = restano
    # --- ordini ai bordi del range attivo
    rg = s["range"]
    if rg is not None:
        H, L = rg["max"], rg["min"]
        W = H - L
        Mid = (H + L) / 2
        oreN = par["N"] * ORE_TF[tf]
        for d, e in ((1, L + par["zona"] * W), (-1, H - par["zona"] * W)):
            k = str(d)
            tocca = (l <= e) if d > 0 else (h >= e)
            occupato = any(x["nascitaT"] == rg["nascitaT"] and x["latoBox"] == d for x in s["aperte"])
            if tocca and rg["ord"][k] and not occupato and j > rg["libero"][k]:
                rg["ord"][k] = False
                d5 = -d
                px = e
                if (d > 0 and o < e) or (d < 0 and o > e):
                    px = o                            # l'ora apre oltre il livello: eseguito all'apertura
                stop, tg = e - d5 * par["s5"] * W, e + d5 * par["t5"] * W
                rg["libero"][k] = max(rg["libero"][k], j)
                if (px - stop) * d5 > 0:
                    comune = {"tf": tf, "d": d5, "jIn": j, "tIn": t, "px": px, "stop0": stop, "s": stop, "best": px, "nascitaT": rg["nascitaT"], "latoBox": d,
                              "rMin": L, "rMax": H, "contabile": t >= avvio}
                    nuove = []
                    if (tg - px) * d5 > 0:
                        nuove.append(dict(comune, tipo="a", tg=tg, jMax=j + oreN))
                    nuove.append(dict(comune, tipo="b", tg=None, jMax=j + 6 * oreN))
                    for tr in nuove:
                        es = _gestisci(tr, j, t, o, h, l, c, par, costi)
                        if es is None:
                            s["aperte"].append(tr)
                        else:
                            _chiudi_op(sim, tf, s, tr, j, t, es, costi, chiuse)
                    if nuove[0]["tipo"] == "a" and nuove[0]["contabile"]:
                        eventi.append(("ingresso", t, nuove[0]))
                elif t >= avvio:
                    eventi.append(("segnale_non_valido", t, {"d": d5, "px": px, "stop": stop}))
            torna = (h >= Mid) if d > 0 else (l <= Mid)
            if torna and not tocca:
                rg["ord"][k] = True
    if (t + ORA) % passo == 0:
        _chiudi_barra(s, par, eventi)


def _chiudi_op(sim, tf, s, tr, j, t, es, costi, chiuse):
    """Chiude un'operazione; libera il lato del range (se è ancora quello) e registra la S5a contabile."""
    rg = s["range"]
    if rg is not None and rg["nascitaT"] == tr["nascitaT"]:
        k = str(tr["latoBox"])
        rg["libero"][k] = max(rg["libero"][k], j)
    if tr["tipo"] != "a" or not tr["contabile"]:
        return
    px_out, tipo = es
    d, px = tr["d"], tr["px"]
    rf = (px - tr["stop0"]) * d / px
    lordo = d * (px_out - px) / px
    c_in = costi["taker"] + costi["slippage_mercato"]
    c_out = costi["maker"] if tipo == "obiettivo" else (costi["taker"] + costi["slippage_stop"] if tipo == "stop" else costi["taker"] + costi["slippage_mercato"])
    chiuse.append({"sim": sim, "tf": tf, "d": d, "tIn": tr["tIn"], "tOut": t + ORA, "px": px, "pxOut": px_out, "tipo": tipo, "stop": tr["stop0"], "tg": tr["tg"],
                   "rf": rf, "lordo": lordo, "costi": c_in + c_out, "nascitaT": tr["nascitaT"], "rMin": tr["rMin"], "rMax": tr["rMax"]})


def ordini_in_attesa(sim, s, par):
    """Ordini stop che la regola terrebbe in questo momento sul mercato (range attivo, lato armato e libero)."""
    rg = s["range"]
    if rg is None:
        return []
    H, L = rg["max"], rg["min"]
    W = H - L
    out = []
    for d, e in ((1, L + par["zona"] * W), (-1, H - par["zona"] * W)):
        occupato = any(x["nascitaT"] == rg["nascitaT"] and x["latoBox"] == d for x in s["aperte"])
        if rg["ord"][str(d)] and not occupato:
            d5 = -d
            out.append({"mercato": sim, "lato": "long" if d5 > 0 else "short", "livello": e, "stop": e - d5 * par["s5"] * W, "obiettivo": e + d5 * par["t5"] * W,
                        "rangeMin": L, "rangeMax": H, "nascitaT": B.iso(rg["nascitaT"])})
    return out


# ---------------------------------------------------------------- guida: dai dump alle operazioni
def _ore_nuove(sim, m):
    """Generatore di blocchi {t: candela} in ordine di tempo, dal cursore del mercato fino all'ultimo dump pubblicato."""
    G = B.GIORNO
    if m.get("ultimoGiorno") is None:                 # riscaldamento: tutta la storia dai dump mensili
        chiavi = [k for k in B.elenca_s3(f"data/spot/monthly/klines/{sim}/1h/", delim="") if k.endswith(".zip")]
        mesi = sorted(k[-11:-4] for k in chiavi)
        mesi = [x for x in mesi if B.ADESSO >= B.ms_da_giorno(B.mese_succ(x) + "-01") + 2 * G]
        if not mesi:
            raise B.ErroreFonte(f"S5: nessun dump mensile spot 1h per {sim}")
        for i in range(0, len(mesi), 12):
            for x, k in zip(mesi[i:i + 12], B.in_parallelo(lambda x: B.candele_mese("spot", sim, "1h", x), mesi[i:i + 12], 12)):
                if k is None:
                    raise B.ErroreFonte(f"S5: dump mensile {sim} {x} elencato ma non leggibile")
                yield B.ms_da_giorno(B.mese_succ(x) + "-01") - G, k
        g = B.ms_da_giorno(B.mese_succ(mesi[-1]) + "-01")
    else:
        g = m["ultimoGiorno"] + G
    while B.pubblicabile(g, "spot"):
        k = B.candele_giorno("spot", sim, "1h", B.giorno(g))
        if k is None:
            return
        yield g, k
        g += G


def aggiorna(regole_tf, avvio, st, funding_ipotesi):
    """regole_tf = {id_strategia: regola} per i timeframe da seguire. st = {'mercati': {sim: stato}}.
    Ritorna (operazioni chiuse nuove, in ritardo: lista di simboli senza dati recenti)."""
    nuove, ritardo = [], []
    primo = next(iter(regole_tf.values()))
    for sim in primo["parametri"]["mercati"]:
        m = st.setdefault("mercati", {}).setdefault(sim, nuovo_mercato())
        chiuse, eventi, n_ore = [], [], 0
        for g, k in _ore_nuove(sim, m):
            for t in sorted(k):
                o, h, l, c = k[t][0], k[t][1], k[t][2], k[t][3]
                if m["ultimaOra"] is not None and t <= m["ultimaOra"]:
                    continue
                if not (h >= l and c > 0):            # candela incoerente: scartata come nel codice di ricerca
                    continue
                for sid, reg in regole_tf.items():
                    tf = reg["parametri"]["timeframe"]
                    s = m["tf"].setdefault(tf, nuovo_tf())
                    ora(sim, tf, m, s, reg["parametri"], reg["costi"], m["nOre"], t, o, h, l, c, avvio, chiuse, eventi)
                m["ultimaOra"], m["ultimoClose"] = t, c
                m["nOre"] += 1
                n_ore += 1
            m["ultimoGiorno"] = g
        id_di = {reg["parametri"]["timeframe"]: sid for sid, reg in regole_tf.items()}
        for ev, t, x in eventi:
            if t >= avvio and ev in ("nascita_range", "fine_range"):
                B.log(f"S5 {sim} {ev.replace('_', ' ')} alla barra {B.iso(t)}: min {x['min']:.8g} max {x['max']:.8g}")
            elif ev == "ingresso":
                sid_ = id_di[x["tf"]]
                st.setdefault("ingressi", {})[sid_] = st.setdefault("ingressi", {}).get(sid_, 0) + 1
                B.log(f"S5 {sim} ingresso {'long' if x['d'] > 0 else 'short'} nell'ora {B.iso(t)} a {x['px']:.8g} (stop {x['stop0']:.8g}, obiettivo {x['tg']:.8g})")
            elif ev == "segnale_non_valido":
                B.log(f"S5 {sim} segnale NON eseguibile nell'ora {B.iso(t)}: apertura {x['px']:.8g} già oltre lo stop {x['stop']:.8g}")
        for c in chiuse:
            sid = id_di[c["tf"]]
            f, fs = B.funding_tra(sim, c["tIn"], c["tOut"], funding_ipotesi)
            nuove.append(riga_operazione(sid, c, f, fs))
        if n_ore:
            B.log(f"S5 {sim}: elaborate {n_ore} ore fino a {B.iso(m['ultimaOra'])} (spot Binance 1h, dump con sha256); operazioni chiuse {len(chiuse)}")
        if m.get("ultimoGiorno") is None or B.ADESSO - m["ultimoGiorno"] > 4 * B.GIORNO:
            ritardo.append(sim)
    return nuove, ritardo


def riga_operazione(sid, c, f, fs):
    d = c["d"]
    fund = d * f
    netto = c["lordo"] - c["costi"] - fund
    lato = "long" if d > 0 else "short"
    return {"id": f"{sid}|{c['sim']}|{B.iso(c['tIn'])}|{lato}", "strategia": sid, "mercato": c["sim"], "lato": lato, "gruppo": "range " + B.giorno(c["nascitaT"]),
            "ingressoT": B.iso(c["tIn"]), "ingressoPrezzo": B.num(c["px"]), "uscitaT": B.iso(c["tOut"]), "uscitaPrezzo": B.num(c["pxOut"]), "tipoUscita": c["tipo"],
            "stop": B.num(c["stop"]), "obiettivo": B.num(c["tg"]), "peso": "", "rischioPerc": B.num(c["rf"] * 100), "lordoPerc": B.num(c["lordo"] * 100),
            "costiPerc": B.num(c["costi"] * 100), "fundingPerc": B.num(fund * 100), "fundingStato": fs, "risultatoPerc": B.num(netto * 100),
            "risultatoR": B.num(netto / c["rf"]), "effettoCapitalePerc": B.num(netto / c["rf"]), "determinatoT": B.iso(B.ADESSO),
            "fonteDati": "range, ingresso e uscita: candele 1h spot Binance (data.binance.vision, sha256), valutate a posteriori; funding: dump mensile Binance del perpetual",
            "nota": f"range {c['rMin']:.8g}–{c['rMax']:.8g} nato {B.giorno(c['nascitaT'])}; ingresso dentro l'ora indicata"}
