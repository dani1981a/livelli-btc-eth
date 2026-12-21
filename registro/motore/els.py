"""els.py — «Folla contro» tra altcoin (E_ls_livello). Regola: btc-ricerca/src/xs.py (universo, quintili, simula)
e 22_posizionamento.py (segnale = −rapporto long/short dei conti all'ultima riga del dump metrics del giorno prima).

Tutto a posteriori dai dump di data.binance.vision: il paniere del lunedì D si determina quando sono pubblicati le
candele 1d di D e i metrics della domenica; il risultato del giorno D quando è pubblicata la candela di D+1."""
import json
from . import base as B
from .base import GIORNO

CAMPI_G = ["giorno", "settimana", "simbolo", "peso", "apertura", "aperturaSucc", "rendimento", "lordo", "fundingTasso", "funding",
           "costo", "fundingStato", "determinatoT"]


def _g(ms):
    return B.giorno(ms)


def giornaliere(sim, giorni, sha=False):
    """{giorno_ms: (open, close, quote_volume)} per i giorni chiesti: dump mensile dove c'è, altrimenti giornaliero."""
    out, per_mese = {}, {}
    for g in giorni:
        per_mese.setdefault(B.mese(g), []).append(g)
    for m, gg in per_mese.items():
        k = B.candele_mese("um", sim, "1d", m, sha)     # None senza richieste se il mese non può essere uscito
        if k is not None:
            out.update({g: (k[g][0], k[g][3], k[g][5]) for g in gg if g in k})
            continue
        for g in gg:
            kd = B.candele_giorno("um", sim, "1d", _g(g), sha)
            if kd and g in kd:
                out[g] = (kd[g][0], kd[g][3], kd[g][5])
    return out


def _storia(sim, D, minimo):
    """Numero di chiusure giornaliere del simbolo prima di D (dal 2020-01-01), contate sull'elenco dei dump giornalieri."""
    chiavi = B.elenca_s3(f"data/futures/um/daily/klines/{sim}/1d/", delim="")
    n = 0
    for k in chiavi:
        if k.endswith(".zip"):
            g = k[-14:-4]
            if "2020-01-01" <= g < _g(D):
                n += 1
    return n


_memo = {}


def _universo_e_rapporti(D, regole):
    """Universo dei 30 e rapporti long/short della domenica per il lunedì D; None se i dati non sono ancora pubblicati.
    Memorizzato nell'esecuzione: la regola primaria e il controllo usano gli stessi dati."""
    if D in _memo:
        return _memo[D]
    p = regole["parametri"]
    N, q, min_storia, fin = p["n_universo"], p["quantile"], p["min_storia_giorni"], p["finestra_volume_giorni"]
    if B.candele_giorno("um", "BTCUSDT", "1d", _g(D), True) is None:
        return None
    met_btc = B.zip_righe(f"data/futures/um/daily/metrics/BTCUSDT/BTCUSDT-metrics-{_g(D - GIORNO)}.zip", True) if B.pubblicabile(D - GIORNO, "metrics") else None
    if met_btc is None:
        return None
    simboli = [x.rstrip("/").split("/")[-1] for x in B.elenca_s3("data/futures/um/daily/klines/")]
    simboli = sorted(s for s in simboli if s.endswith("USDT") and s not in set(regole["parametri"]["esclusi"]))
    vivi = [s for s, k in zip(simboli, B.in_parallelo(lambda s: giornaliere(s, [D]), simboli)) if D in k]
    giorni = [D - i * GIORNO for i in range(1, fin + 1)]
    dati = dict(zip(vivi, B.in_parallelo(lambda s: giornaliere(s, giorni), vivi)))
    vol = {s: sum(d[g][2] for g in giorni) / fin for s, d in dati.items() if len(d) == fin}
    universo, scartati = [], []
    prima = [D - i * GIORNO for i in range(fin + 1, min_storia + 1)]
    for s in sorted(vol, key=lambda s: -vol[s]):
        if len(universo) == N:
            break
        n = fin + len(giornaliere(s, prima))
        if n < min_storia:
            n = _storia(s, D, min_storia)             # buchi negli ultimi 60 giorni: conteggio esatto sull'intera storia
        if n >= min_storia:
            universo.append(s)
        else:
            scartati.append(s)

    def rapporto(s):
        righe = B.zip_righe(f"data/futures/um/daily/metrics/{s}/{s}-metrics-{_g(D - GIORNO)}.zip", True)
        if not righe or len(righe) < 2:
            return None
        i = righe[0].index("count_long_short_ratio")
        ult = righe[-1]                               # ULTIMA RIGA DEL FILE, come nel codice di ricerca (df.tail(1))
        try:
            v = float(ult[i])
        except ValueError:
            return None
        return None if v != v else (v, ult[0])
    ls = {s: r for s, r in zip(universo, B.in_parallelo(rapporto, universo)) if r is not None}
    _memo[D] = (universo, vol, scartati, ls, len(simboli), len(vivi))
    return _memo[D]


def paniere(D, regole):
    """Paniere del lunedì D (ms). Ritorna dict con universo, rapporti, pesi; None se i dati non sono ancora pubblicati.
    parametri.solo_simboli (solo nel controllo): tiene i rapporti dei soli simboli che la ricerca aveva scaricato."""
    r = _universo_e_rapporti(D, regole)
    if r is None:
        return None
    universo, vol, scartati, ls, n_sim, n_vivi = r
    q = regole["parametri"]["quantile"]
    solo = regole["parametri"].get("solo_simboli")
    if solo is not None:
        ls = {s: v for s, v in ls.items() if s in set(solo)}
    # quintili come xs.quintili: rango percentuale (media sui pari) di −LS; long rango > 1−q, short rango <= q
    val = {s: -ls[s][0] for s in ls}
    n = len(val)
    rango = {}
    for s in val:
        minori = sum(1 for x in val.values() if x < val[s])
        pari = sum(1 for x in val.values() if x == val[s])
        rango[s] = (minori + (pari + 1) / 2) / n
    lunghi = sorted(s for s in rango if rango[s] > 1 - q)
    corti = sorted(s for s in rango if rango[s] <= q)
    pesi = {}
    if lunghi and corti:
        pesi.update({s: 0.5 / len(lunghi) for s in lunghi})
        pesi.update({s: -0.5 / len(corti) for s in corti})
    return {"lunedi": _g(D), "determinatoT": B.iso(B.ADESSO), "universo": [{"simbolo": s, "volume30": vol[s]} for s in universo],
            "scartatiPerStoria": scartati, "rapporti": {s: {"ls": ls[s][0], "rilevazione": ls[s][1]} for s in ls},
            "long": lunghi, "short": corti, "pesi": pesi,
            "fonte": f"candele 1d perpetual (dump, {n_sim} simboli USDT, {n_vivi} quotati il {_g(D)}); metrics {_g(D - GIORNO)} (sha256), ultima riga del file"}


def aggiorna(sid, pref, regole, avvio, st, scritture):
    """Contabilizza i giorni mancanti, in ordine. st: {'ultimoGiorno': ms|None, 'pesi': {sim: peso corrente}}."""
    costi, magg = regole["costi"], set(regole["costi"]["maggiori"])
    if st.get("ultimoGiorno") is None:
        d0 = -(-avvio // GIORNO) * GIORNO             # primo giorno intero dopo l'avvio
        while (d0 // GIORNO + 3) % 7 != 0:            # 1970-01-01 era giovedì: +3 → lunedì = 0
            d0 += GIORNO
        st["primoLunedi"], D = d0, d0
    else:
        D = st["ultimoGiorno"] + GIORNO
    righe_nuove, n, cambiato = [], 0, False
    while True:
        lunedi = (D // GIORNO + 3) % 7 == 0
        sett = D - ((D // GIORNO + 3) % 7) * GIORNO
        if lunedi and st.get("paniereDi") != D:       # il paniere si determina appena escono i dati del lunedì (martedì mattina)
            pn = paniere(D, regole) if B.pubblicabile(D, "um") else None
            if pn is None:
                if B.ADESSO > D + 3 * GIORNO:
                    B.log(f"{sid} AVVISO dati per il paniere di {_g(D)} non ancora pubblicati dopo 3 giorni: riprovo")
                break
            scritture[f"dati/{pref}_panieri/{_g(D)}.json"] = B.testo_json(pn)
            st["paniereDi"], st["paniere"] = D, {"pesi": pn["pesi"], "determinatoT": pn["determinatoT"]}
            cambiato = True
            B.log(f"{sid} paniere {_g(D)}: universo {len(pn['universo'])}, con rapporto {len(pn['rapporti'])}, long {pn['long']}, short {pn['short']}")
        if not B.pubblicabile(D + GIORNO, "um"):
            break
        if B.candele_giorno("um", "BTCUSDT", "1d", _g(D + GIORNO), True) is None:
            break
        w = dict(st.get("pesi", {}))
        nuovo = dict(st["paniere"]["pesi"]) if lunedi else None
        sims = sorted(set(w) | set(nuovo or {}))
        k0 = {s: giornaliere(s, [D], True).get(D) for s in sims}
        k1 = {s: giornaliere(s, [D + GIORNO], True).get(D + GIORNO) for s in sims}
        if nuovo is None:
            nuovo = {s: (w[s] if k0[s] is not None else 0.0) for s in w}     # simbolo sparito: posizione chiusa
        for s in sims:
            w0, w1 = w.get(s, 0.0), nuovo.get(s, 0.0)
            c = abs(w1 - w0) * (costi["per_lato_maggiori"] if s in magg else costi["per_lato"])
            if w1 == 0.0:
                if w0 != 0.0:                         # sola chiusura: il costo va all'operazione della settimana che finisce
                    righe_nuove.append({"giorno": _g(D), "settimana": _g(sett - 7 * GIORNO if lunedi else sett), "simbolo": s, "peso": "0.0", "apertura": B.num(k0[s][0]) if k0[s] else "",
                                        "aperturaSucc": "", "rendimento": "", "lordo": "0.0", "fundingTasso": "", "funding": "0.0", "costo": B.num(c),
                                        "fundingStato": "definitivo", "determinatoT": B.iso(B.ADESSO)})
                continue
            if k0[s] is None:
                raise B.ErroreFonte(f"E_ls: {s} nel paniere ma senza candela 1d del {_g(D)}")
            r = (k1[s][0] / k0[s][0] - 1) if k1[s] is not None else (k0[s][1] / k0[s][0] - 1)   # ultimo giorno di vita: close/open
            f, fs = B.funding_tra(s, D, D + GIORNO, regole["funding"]["ipotesi_8h_se_manca"])
            righe_nuove.append({"giorno": _g(D), "settimana": _g(sett), "simbolo": s, "peso": B.num(w1), "apertura": B.num(k0[s][0]),
                                "aperturaSucc": B.num(k1[s][0]) if k1[s] is not None else "", "rendimento": B.num(r), "lordo": B.num(w1 * r),
                                "fundingTasso": B.num(f), "funding": B.num(w1 * f), "costo": B.num(c), "fundingStato": fs, "determinatoT": B.iso(B.ADESSO)})
            nuovo[s] = w1 * (1 + r)                   # deriva del peso fino al prossimo ribilanciamento
        st["pesi"] = {s: v for s, v in nuovo.items() if v != 0.0}
        st["ultimoGiorno"] = D
        D += GIORNO
        n += 1
    if righe_nuove or n:
        tutte = B.leggi_csv(f"dati/{pref}_giorni.csv") + righe_nuove
        scritture[f"dati/{pref}_giorni.csv"] = B.testo_csv(tutte, CAMPI_G)
        B.log(f"{sid} contabilizzati {n} giorni fino a {_g(st['ultimoGiorno'])} ({len(righe_nuove)} righe moneta-giorno), fonte dump Binance 1d")


def consolida_funding(sid, pref, regole, scritture):
    """Ricalcola il funding delle righe ancora provvisorie quando il dump mensile è uscito. Ritorna quante ne ha consolidate."""
    import csv, io
    if f"dati/{pref}_giorni.csv" in scritture:
        righe = list(csv.DictReader(io.StringIO(scritture[f"dati/{pref}_giorni.csv"])))
    else:
        righe = B.leggi_csv(f"dati/{pref}_giorni.csv")
    n = 0
    for r in righe:
        if r["fundingStato"] != "provvisorio":
            continue
        D = B.ms_da_giorno(r["giorno"])
        f, fs = B.funding_tra(r["simbolo"], D, D + GIORNO, regole["funding"]["ipotesi_8h_se_manca"])
        if fs == "definitivo":
            r["fundingTasso"], r["funding"], r["fundingStato"] = B.num(f), B.num(float(r["peso"]) * f), "definitivo"
            n += 1
    if n:
        scritture[f"dati/{pref}_giorni.csv"] = B.testo_csv(righe, CAMPI_G)
        B.log(f"{sid} funding consolidato su {n} righe moneta-giorno (dump mensile Binance pubblicato)")
    return righe


def operazioni(sid, righe, st):
    """Operazioni moneta-settimana chiuse, ricavate dalle righe giornaliere (una settimana è chiusa quando è contabilizzato il lunedì dopo)."""
    if st.get("ultimoGiorno") is None:
        return [], []
    gruppi = {}
    for r in righe:
        gruppi.setdefault((r["settimana"], r["simbolo"]), []).append(r)
    chiuse, aperte = [], []
    for (sett, s), rr in sorted(gruppi.items()):
        S = B.ms_da_giorno(sett)
        att = [r for r in rr if float(r["peso"]) != 0.0]
        if not att:
            continue
        lordo = sum(float(r["lordo"]) for r in rr)
        fund = sum(float(r["funding"]) for r in rr)
        costo = sum(float(r["costo"]) for r in rr)
        prima, ultima = att[0], att[-1]
        lato = "long" if float(prima["peso"]) > 0 else "short"
        prezzo_out = ultima["aperturaSucc"]
        fine = B.ms_da_giorno(ultima["giorno"]) + GIORNO
        if st["ultimoGiorno"] >= S + 7 * GIORNO:
            completa = len(att) == 7
            chiuse.append({"id": f"{sid}|{s}|{sett}T00:00:00Z|{lato}", "strategia": sid, "mercato": s, "lato": lato, "gruppo": sett,
                           "ingressoT": prima["giorno"] + "T00:00:00Z", "ingressoPrezzo": prima["apertura"], "uscitaT": B.iso(fine), "uscitaPrezzo": prezzo_out,
                           "tipoUscita": "ribilanciamento" if completa else "fine quotazione", "stop": "", "obiettivo": "", "peso": prima["peso"], "rischioPerc": "",
                           "lordoPerc": B.num(lordo * 100), "costiPerc": B.num(costo * 100), "fundingPerc": B.num(fund * 100),
                           "fundingStato": "provvisorio" if any(r["fundingStato"] == "provvisorio" for r in rr) else "definitivo",
                           "risultatoPerc": B.num((lordo - costo - fund) * 100), "risultatoR": "", "effettoCapitalePerc": B.num((lordo - costo - fund) * 100),
                           "determinatoT": max(r["determinatoT"] for r in rr),
                           "fonteDati": "paniere: candele 1d di tutti i perpetual USDT + metrics della domenica (dump Binance, sha256 su metrics e prezzi del paniere); prezzi: aperture 1d perpetual; funding: dump mensile Binance",
                           "nota": "valori in punti % di capitale"})
        else:
            aperte.append({"mercato": s, "lato": lato, "ingressoT": prima["giorno"] + "T00:00:00Z", "ingressoPrezzo": B.fl(prima["apertura"]), "stop": None, "obiettivo": None,
                           "scadenzaT": B.iso(S + 7 * GIORNO), "risultatoCorrenteR": None, "risultatoCorrentePerc": (lordo - costo - fund) * 100,
                           "peso": float(prima["peso"]), "prezzoProvvisorio": False, "nota": "contributo in punti % di capitale, contabilizzato fino al " + ultima["giorno"]})
    return chiuse, aperte


def netti_giornalieri(righe):
    """{giorno: rendimento netto del portafoglio} = Σ lordo − Σ funding − Σ costi, come xs.simula."""
    out = {}
    for r in righe:
        out[r["giorno"]] = out.get(r["giorno"], 0.0) + float(r["lordo"]) - float(r["funding"]) - float(r["costo"])
    return out
