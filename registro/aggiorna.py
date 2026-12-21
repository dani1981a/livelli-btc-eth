#!/usr/bin/env python3
"""aggiorna.py — unico punto d'ingresso del REGISTRO SU CARTA (paper trading: nessun ordine, nessuna chiave, nessun denaro).

Uso:  python registro/aggiorna.py
Scarica i dati pubblici raggiungibili, applica le tre regole congelate di regole.json, aggiorna lo stato e scrive
stato.json, operazioni.csv, curva.json, log/ e dati/. È idempotente: rieseguito sugli stessi dati non cambia nulla;
se salta ore o giorni li recupera in ordine. Lo stato vive solo nei file di questa cartella.

Variabili d'ambiente per le PROVE (mai nel workflow): REGISTRO_RADICE (cartella dei dati al posto di registro/),
REGISTRO_ADESSO (orologio simulato, ISO UTC), REGISTRO_CACHE (cache dei dump), REGISTRO_AVVIO (data d'avvio forzata:
solo per il ripasso, rifiutata se la radice è la cartella vera)."""
import copy, csv, hashlib, io, json, math, os, random, sys, traceback

QUI = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, QUI)
from motore import base as B, h3, els, s5       # noqa: E402

CAMPI_OP = ["id", "strategia", "mercato", "lato", "gruppo", "ingressoT", "ingressoPrezzo", "uscitaT", "uscitaPrezzo", "tipoUscita", "stop", "obiettivo",
            "peso", "rischioPerc", "lordoPerc", "costiPerc", "fundingPerc", "fundingStato", "risultatoPerc", "risultatoR", "effettoCapitalePerc",
            "determinatoT", "fonteDati", "nota"]
NUMERICI = ["ingressoPrezzo", "uscitaPrezzo", "stop", "obiettivo", "peso", "rischioPerc", "lordoPerc", "costiPerc", "fundingPerc", "risultatoPerc",
            "risultatoR", "effettoCapitalePerc"]
S5_IDS = ["s5a_1d_con_il_bordo", "s5a_4h_controllo"]
ELS = {"els_folla_contro": "els", "els_folla_contro_69": "els69"}      # id della regola → prefisso dei file di stato


def impronta(o):
    return hashlib.sha256(json.dumps(o, ensure_ascii=False, sort_keys=True, separators=(",", ":")).encode()).hexdigest()


def piu_mesi(ms, n):
    import datetime as dt
    d = dt.datetime.fromtimestamp(ms / 1000, dt.timezone.utc)
    a, m = d.year + (d.month - 1 + n) // 12, (d.month - 1 + n) % 12 + 1
    g = min(d.day, [31, 29 if a % 4 == 0 and (a % 100 != 0 or a % 400 == 0) else 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][m - 1])
    return int(d.replace(year=a, month=m, day=g).timestamp() * 1000)


# ---------------------------------------------------------------- completamento delle righe (funding e campi derivati)
def deriva(op, regole):
    """Campi derivati di una riga H3 / S5 da lordo, costi e funding (nessun accesso alla rete)."""
    reg = regole[op["strategia"]]
    netto = float(op["lordoPerc"]) - float(op["costiPerc"]) - float(op["fundingPerc"])
    op["risultatoPerc"] = B.num(netto)
    if op["strategia"] == h3.ID:
        op["risultatoR"], op["effettoCapitalePerc"] = "", B.num(netto)
    else:
        rf, par = float(op["rischioPerc"]), reg["parametri"]
        scala = min(1.0, par["leva_max"] * (rf / 100) / par["rischio"])            # statis.rend_cap: rischio 1%, leva massima 3
        op["risultatoR"], op["effettoCapitalePerc"] = B.num(netto / rf), B.num(par["rischio"] * scala * (netto / rf) * 100)


def consolida(op, regole):
    """Sostituisce il funding provvisorio con quello del dump mensile, se è uscito. Ritorna True se la riga è cambiata."""
    if op["fundingStato"] != "provvisorio":
        return False
    d = 1 if op["lato"] == "long" else -1
    f, fs = B.funding_tra(op["mercato"], B.ms_da_iso(op["ingressoT"]), B.ms_da_iso(op["uscitaT"]), regole[op["strategia"]]["funding"]["ipotesi_8h_se_manca"])
    if fs != "definitivo":
        return False
    op["fundingPerc"], op["fundingStato"] = B.num(d * f * 100), fs
    deriva(op, regole)
    return True


# ---------------------------------------------------------------- curva, statistiche, giudizio
def curva_di(sid, ops, avvio, netti_els, els_fino):
    g0, g1 = (avvio // B.GIORNO) * B.GIORNO, (B.ADESSO // B.GIORNO) * B.GIORNO - B.GIORNO
    if sid in ELS:
        g1 = min(g1, els_fino) if els_fino is not None else g0 - 1
    out, v = [], 100.0
    per_giorno = {}
    if sid in ELS:
        per_giorno = {k: [x * 100] for k, x in netti_els.items()}
    else:
        for o in ops:
            per_giorno.setdefault(o["uscitaT"][:10], []).append(float(o["effettoCapitalePerc"]))
    g = g0
    while g <= max(g1, g0):
        if g <= g1:
            for e in per_giorno.get(B.giorno(g), []):
                v *= 1 + e / 100
        out.append([B.giorno(g), round(v, 6)])
        g += B.GIORNO
    return out


def perdita_massima(serie):
    mx, dd = 100.0, 0.0
    for _, v in serie:
        mx = max(mx, v)
        dd = min(dd, v / mx - 1)
    return dd


def sharpe_t(serie):
    r = [b[1] / a[1] - 1 for a, b in zip(serie, serie[1:])]
    if len(r) < 20:
        return None, None
    m = math.fsum(r) / len(r)
    sd = math.sqrt(math.fsum((x - m) ** 2 for x in r) / (len(r) - 1))
    if sd == 0:
        return None, None
    return m / sd * math.sqrt(365), m / sd * math.sqrt(len(r))


def ic_bootstrap(valori, blocchi, n=2000, seme=7):
    """IC 95% della media con bootstrap a blocchi di mese di calendario (come comune.boot_media; generatore diverso da numpy)."""
    u = sorted(set(blocchi))
    s = {k: 0.0 for k in u}
    c = {k: 0 for k in u}
    for x, k in zip(valori, blocchi):
        s[k] += x
        c[k] += 1
    rng, medie = random.Random(seme), []
    for _ in range(n):
        scelti = [u[rng.randrange(len(u))] for _ in u]
        medie.append(sum(s[k] for k in scelti) / max(1, sum(c[k] for k in scelti)))
    medie.sort()
    return medie[int(0.025 * n)], medie[int(0.975 * n) - 1]


def giudica(sid, reg, ops, serie, avvio, extra):
    """Applica le soglie congelate. Ritorna (giudizio, operazioni mancanti)."""
    g = reg["giudizio"]
    if g is None:
        return {"stato": "in corso", "motivo": "Regola di controllo: registrata a parte, senza giudizio.", "dataMinima": None}, None
    n = len(ops)
    dd = perdita_massima(serie)
    if sid in ELS:
        primo = extra.get("primoLunedi")
        data_min = primo + g["settimane_minime"] * 7 * B.GIORNO if primo is not None else None
        sett = extra.get("settimaneChiuse", 0)
        if dd < -g["abbandono_perdita_dal_massimo"]:
            return {"stato": "abbandonata", "motivo": f"Perdita dal massimo {dd * 100:.1f}%: oltre la soglia del {g['abbandono_perdita_dal_massimo'] * 100:.0f}%.", "dataMinima": B.iso(data_min)}, None
        if sett < g["settimane_minime"]:
            return {"stato": "in corso", "motivo": f"{sett} settimane concluse su {g['settimane_minime']}. Abbandono se la perdita dal massimo supera il 35%.", "dataMinima": B.iso(data_min)}, None
        per_moneta = {}
        for o in ops:
            per_moneta[o["mercato"]] = per_moneta.get(o["mercato"], 0.0) + float(o["risultatoPerc"])
        tot = sum(per_moneta.values())
        fund = sum(float(o["fundingPerc"]) for o in ops)
        migliori = sorted(per_moneta.values(), reverse=True)
        sh, t = sharpe_t(serie)
        if tot > 0 and migliori and migliori[0] > g["abbandono_quota_singola_moneta"] * tot:
            return {"stato": "abbandonata", "motivo": "Una sola moneta fa oltre metà del profitto: non è un effetto diffuso.", "dataMinima": B.iso(data_min)}, None
        if fund > 0:
            return {"stato": "abbandonata", "motivo": f"Funding netto pagato sull'anno ({fund:.1f} punti).", "dataMinima": B.iso(data_min)}, None
        if sh is not None and sh > g["promozione_sharpe_min"] and t > g["promozione_t_min"] and tot - sum(migliori[:g["promozione_senza_migliori"]]) > 0:
            return {"stato": "promossa", "motivo": f"Sharpe {sh:.2f}, t {t:.2f}, profitto positivo anche senza le 3 monete migliori.", "dataMinima": B.iso(data_min)}, None
        return {"stato": "in corso", "motivo": f"52 settimane raggiunte: né promozione né abbandono (Sharpe {sh if sh is None else round(sh, 2)}). Decide una persona.", "dataMinima": B.iso(data_min)}, None
    data_min = piu_mesi(avvio, g["mesi_minimi"])
    manc = max(0, g["operazioni_minime"] - n)
    maturo = n >= g["operazioni_minime"] and B.ADESSO >= data_min
    if sid == h3.ID:
        media = sum(float(o["risultatoPerc"]) for o in ops) / n if n else None
        if dd < -g["abbandono_perdita_dal_massimo"]:
            return {"stato": "abbandonata", "motivo": f"Perdita dal massimo {dd * 100:.1f}%: oltre la soglia del 30%.", "dataMinima": B.iso(data_min)}, manc
        if n >= g["operazioni_minime"] and media <= g["abbandono_media_netta_max"]:
            return {"stato": "abbandonata", "motivo": f"Dopo {n} operazioni la media netta è {media:+.2f}%: non sopra zero.", "dataMinima": B.iso(data_min)}, manc
        if maturo:
            sh, t = sharpe_t(serie)
            if sh is not None and sh > g["promozione_sharpe_min"] and t > g["promozione_t_min"]:
                return {"stato": "promossa", "motivo": f"Sharpe netto {sh:.2f} e t {t:.2f} sulle sole operazioni in avanti.", "dataMinima": B.iso(data_min)}, manc
            return {"stato": "in corso", "motivo": "Giudizio raggiunto: né promozione né abbandono. Decide una persona.", "dataMinima": B.iso(data_min)}, manc
        return {"stato": "in corso", "motivo": f"Servono {g['operazioni_minime']} operazioni e 12 mesi (il più lontano dei due). Abbandono se la perdita dal massimo supera il 30%.", "dataMinima": B.iso(data_min)}, manc
    # con il bordo (R)
    rr = [float(o["risultatoR"]) for o in ops]
    cum = picco = peggio = 0.0
    for x in rr:
        cum += x
        picco = max(picco, cum)
        peggio = min(peggio, cum - picco)
    media = sum(rr) / n if n else None
    if peggio < -g["abbandono_perdita_cumulata_r"]:
        return {"stato": "abbandonata", "motivo": f"Perdita cumulata di {-peggio:.1f} R dal massimo: oltre la soglia di 15 R.", "dataMinima": B.iso(data_min)}, manc
    if n >= g["operazioni_minime"] and media <= g["abbandono_r_max"]:
        return {"stato": "abbandonata", "motivo": f"Dopo {n} operazioni l'R netto medio è {media:+.2f}: non sopra zero.", "dataMinima": B.iso(data_min)}, manc
    if maturo:
        lo, hi = ic_bootstrap(rr, [o["ingressoT"][:7] for o in ops])
        if media >= g["promozione_r_min"] and lo > 0:
            return {"stato": "promossa", "motivo": f"R netto medio {media:+.2f} con intervallo al 95% [{lo:+.2f}; {hi:+.2f}] sopra zero. Resta da misurare lo scarto dal prezzo reale.", "dataMinima": B.iso(data_min)}, manc
        return {"stato": "in corso", "motivo": f"Giudizio raggiunto: R medio {media:+.2f}, intervallo [{lo:+.2f}; {hi:+.2f}]: né promozione né abbandono. Decide una persona.", "dataMinima": B.iso(data_min)}, manc
    return {"stato": "in corso", "motivo": f"Servono {g['operazioni_minime']} operazioni concluse e 12 mesi. Abbandono se la perdita cumulata supera 15 R.", "dataMinima": B.iso(data_min)}, manc


def per_app(o):
    r = dict(o)
    for k in NUMERICI:
        r[k] = B.fl(o[k])
    r["esito"] = o["tipoUscita"]
    r.pop("fonteDati", None)                          # testo lungo: resta in operazioni.csv
    return r


# ---------------------------------------------------------------- esecuzione
def main():
    vera = B.RADICE == QUI
    avvio_forzato = os.environ.get("REGISTRO_AVVIO")
    if vera and (avvio_forzato or os.environ.get("REGISTRO_ADESSO")):
        print("ERRORE: orologio simulato o avvio forzato non sono ammessi sulla cartella vera del registro.")
        return 2
    scritture, avvisi, errore, saltate = {}, [], False, []
    doc = B.leggi_json("regole.json")
    if doc is None:
        print("ERRORE: manca regole.json in " + B.RADICE)
        return 2
    regole = doc["regole"]
    imp_regole = impronta(regole)
    imp_codice = {f: B.sha_file(os.path.join(QUI, f)) for f in doc["fileDiRegola"]}
    interno = B.leggi_json("dati/registro_stato.json", {"modifiche": []})
    if doc.get("avvio") is None:
        doc["avvio"] = {"data": B.iso(B.ms_da_iso(avvio_forzato)) if avvio_forzato else B.iso(B.ADESSO), "improntaRegole": imp_regole, "improntaCodice": imp_codice}
        scritture["regole.json"] = B.testo_json(doc)
        B.log(f"AVVIO DEL REGISTRO: {doc['avvio']['data']} — impronta delle regole {imp_regole[:16]}…")
    else:
        for cosa, ora_, prima in [("regola", imp_regole, doc["avvio"]["improntaRegole"])] + [("codice " + f, imp_codice[f], doc["avvio"]["improntaCodice"].get(f)) for f in imp_codice]:
            if ora_ != prima and not any(m["impronta"] == ora_ and m["cosa"] == cosa for m in interno["modifiche"]):
                interno["modifiche"].append({"cosa": cosa, "quando": B.iso(B.ADESSO), "impronta": ora_})
                B.log(f"ATTENZIONE: {cosa} — contenuto diverso da quello dell'avvio (impronta {ora_[:16]}…)")
    for m in interno["modifiche"]:
        avvisi.append(f"{'Regola' if m['cosa'] == 'regola' else 'Codice di regola (' + m['cosa'][7:] + ')'} modificata il {m['quando'][:10]}: il conteggio andrebbe azzerato.")
    avvio = B.ms_da_iso(doc["avvio"]["data"])
    ops = B.leggi_csv("operazioni.csv")
    stati = {"h3": B.leggi_json("dati/h3_stato.json", {}), "s5": B.leggi_json("dati/s5_stato.json", {})}
    stati.update({pref: B.leggi_json(f"dati/{pref}_stato.json", {}) for pref in ELS.values()})
    nuove, s5_ritardo = [], []

    def prova(nome, funzione):
        """Esegue un modulo su una copia dello stato: se fallisce, lo stato resta quello di prima e si riprova la prossima volta."""
        nonlocal errore
        st, scr = copy.deepcopy(stati[nome]), {}
        try:
            ris = funzione(st, scr)
        except B.ErroreFonte as e:
            B.log(f"SALTATO {nome}: fonte non disponibile — {e}. Riprovo alla prossima esecuzione.")
            saltate.append(nome)
            return None
        except Exception:
            B.log(f"ERRORE in {nome}:\n{traceback.format_exc()}")
            errore = True
            saltate.append(nome)
            return None
        stati[nome] = st
        scritture.update(scr)
        return ris

    solo = set((os.environ.get("REGISTRO_SOLO") or "h3,els,s5").split(","))
    if "h3" in solo:
        r = prova("h3", lambda st, scr: h3.aggiorna(regole[h3.ID], avvio, st, scr))
        nuove += r or []
    if "els" in solo:
        for sid_, pref in ELS.items():
            prova(pref, lambda st, scr: els.aggiorna(sid_, pref, regole[sid_], avvio, st, scr))
    if "s5" in solo:
        r = prova("s5", lambda st, scr: s5.aggiorna({k: regole[k] for k in S5_IDS}, avvio, st, regole[S5_IDS[0]]["funding"]["ipotesi_8h_se_manca"]))
        if r:
            nuove += r[0]
            s5_ritardo = r[1]
    # --- righe: niente doppioni, funding, operazioni E_ls rigenerate dalle righe giornaliere
    ids = {o["id"] for o in ops}
    doppioni = [o["id"] for o in nuove if o["id"] in ids]
    ops += [o for o in nuove if o["id"] not in ids]
    for o in nuove:
        deriva(o, regole)
    consolidate = 0
    try:
        for o in ops:
            if o["strategia"] not in ELS and consolida(o, regole):
                consolidate += 1
    except B.ErroreFonte as e:
        B.log(f"SALTATO consolidamento del funding: {e}")
        saltate.append("funding")
    if consolidate:
        B.log(f"Funding consolidato su {consolidate} operazioni già registrate (dump mensile Binance pubblicato)")
    ops = [o for o in ops if o["strategia"] not in ELS]
    righe_els, aperte_els, netti_els = {}, {}, {}
    for sid_, pref in ELS.items():
        try:
            righe_els[sid_] = els.consolida_funding(sid_, pref, regole[sid_], scritture)
        except B.ErroreFonte as e:
            B.log(f"SALTATO consolidamento del funding di {sid_}: {e}")
            saltate.append("funding " + pref)
            rel = f"dati/{pref}_giorni.csv"
            righe_els[sid_] = list(csv.DictReader(io.StringIO(scritture[rel]))) if rel in scritture else B.leggi_csv(rel)
        chiuse_, aperte_els[sid_] = els.operazioni(sid_, righe_els[sid_], stati[pref])
        ops += chiuse_
        netti_els[sid_] = els.netti_giornalieri(righe_els[sid_])
    ops.sort(key=lambda o: (o["uscitaT"], o["id"]))

    # --- stato per l'app
    strategie, serie_tutte, controlli = [], {}, []
    ok = True

    def controllo(nome, esito, dettaglio=""):
        nonlocal ok
        ok = ok and esito
        controlli.append(f"{nome}: {'ok' if esito else 'ERRORE'}{' — ' + dettaglio if dettaglio else ''}")

    controllo("nessuna operazione duplicata", not doppioni and len({o["id"] for o in ops}) == len(ops), f"{len(ops)} righe")
    sbagliate = [o["id"] for o in ops if abs(float(o["lordoPerc"]) - float(o["costiPerc"]) - float(o["fundingPerc"]) - float(o["risultatoPerc"])) > 1e-9]
    controllo("risultato = lordo − costi − funding su ogni riga", not sbagliate, ", ".join(sbagliate[:3]))
    prima_avvio = [o["id"] for o in ops if B.ms_da_iso(o["ingressoT"]) < avvio]
    controllo("nessuna operazione con ingresso prima dell'avvio", not prima_avvio, ", ".join(prima_avvio[:3]))
    giorni_reg = max(0, (B.ADESSO - avvio) // B.GIORNO)
    for sid, reg in regole.items():
        mie = [o for o in ops if o["strategia"] == sid]
        serie = curva_di(sid, mie, avvio, netti_els.get(sid), stati[ELS[sid]].get("ultimoGiorno") if sid in ELS else None)
        serie_tutte[sid] = serie
        aperte, ordini, da_cont, ind, extra, confronto = [], [], 0, {"nome": "", "valore": None, "soglie": [], "t": None}, {}, None
        if sid == h3.ID:
            st = stati["h3"]
            z = st.get("ultimoZ") or {}
            ind = {"nome": "z del premio Coinbase (30 giorni)", "valore": z.get("z"), "soglie": [-reg["parametri"]["soglia_z"], reg["parametri"]["soglia_z"]], "t": B.iso(z.get("t"))}
            pos = st.get("posizione")
            if pos and pos["contabile"]:
                pp, uu = pos.get("prezzoProvv"), pos.get("ultimoProvv")
                aperte.append({"mercato": "BTCUSDT", "lato": "long" if pos["lato"] > 0 else "short", "ingressoT": B.iso(pos["ingressoT"]), "ingressoPrezzo": pp, "stop": None, "obiettivo": None,
                               "scadenzaT": B.iso(pos["scadenzaT"]), "risultatoCorrenteR": None, "risultatoCorrentePerc": (pos["lato"] * (uu / pp - 1) * 100) if pp and uu else None, "peso": 1.0,
                               "prezzoProvvisorio": True, "nota": f"z={pos['z']:+.2f} all'ora {B.iso(pos['segnaleT'])}; prezzo provvisorio OKX swap, quello di contabilità (perpetual Binance) arriva il giorno dopo"})
            da_cont = len(st.get("daContabilizzare", []))
            tot = st.get("ingressiContabili", 0)
            controllo("premio Coinbase: aperte + da contabilizzare + chiuse = ingressi", len(aperte) + da_cont + len(mie) == tot, f"{len(aperte)}+{da_cont}+{len(mie)} = {tot}")
            if st.get("ultimaOra") is not None:
                attese = (st["ultimaOra"] - st["primaOra"]) // B.ORA + 1
                import csv, io
                tt = []
                for m in sorted({B.mese(st["ultimaOra"] - 31 * B.GIORNO), B.mese(st["ultimaOra"])}):
                    rel = f"dati/h3_ore_{m}.csv"
                    righe = list(csv.DictReader(io.StringIO(scritture[rel]))) if rel in scritture else B.leggi_csv(rel)
                    tt += [B.ms_da_iso(r["t"]) for r in righe]
                buchi = sum(1 for a, b in zip(tt, tt[1:]) if b - a != B.ORA)
                controllo("premio Coinbase: nessun buco nelle ore elaborate", st.get("oreElaborate") == attese and buchi == 0 and (not tt or tt[-1] == st["ultimaOra"]),
                          f"{st.get('oreElaborate')} ore fino a {B.iso(st['ultimaOra'])}")
            c = st.get("confronto")
            if c:
                confronto = {"oreConfrontate": c["ore"], "oreConSegnaleOkx": c["segnaliOkx"], "oreConSegnaleBinance": c["segnaliBinance"], "oreDiscordi": c["oreDiscordi"],
                             "scartoMedioAssolutoZ": (c["sommaScartoZ"] / c["oreConZ"]) if c["oreConZ"] else None, "fino": B.giorno(st["binFino"]) if st.get("binFino") is not None else None}
        elif sid in ELS:
            st = stati[ELS[sid]]
            aperte = aperte_els[sid]
            righe_mie, netti_miei = righe_els[sid], netti_els[sid]
            if not aperte and st.get("paniereDi") is not None and (st.get("ultimoGiorno") is None or st["paniereDi"] > st["ultimoGiorno"]):
                aperte = [{"mercato": s, "lato": "long" if w > 0 else "short", "ingressoT": B.iso(st["paniereDi"]), "ingressoPrezzo": None, "stop": None, "obiettivo": None,
                           "scadenzaT": B.iso(st["paniereDi"] + 7 * B.GIORNO), "risultatoCorrenteR": None, "risultatoCorrentePerc": None, "peso": w, "prezzoProvvisorio": False,
                           "nota": "paniere determinato; prezzi e risultati arrivano con i dump dei giorni successivi"} for s, w in sorted(st["paniere"]["pesi"].items())]
            ind = {"nome": "monete nel paniere della settimana", "valore": len(aperte), "soglie": [], "t": B.iso(st.get("paniereDi"))}
            sett_chiuse = sorted({o["gruppo"] for o in mie})
            extra = {"primoLunedi": st.get("primoLunedi"), "settimaneChiuse": 0 if st.get("ultimoGiorno") is None else max(0, (st["ultimoGiorno"] - st["primoLunedi"]) // (7 * B.GIORNO))}
            gg = sorted(netti_miei)
            chiuso_fino = B.giorno(st["primoLunedi"] + extra["settimaneChiuse"] * 7 * B.GIORNO) if st.get("primoLunedi") is not None else ""
            somma_g = sum(float(r["lordo"]) - float(r["funding"]) - float(r["costo"]) for r in righe_mie if r["settimana"] < chiuso_fino) * 100
            somma_o = sum(float(o["risultatoPerc"]) for o in mie)
            controllo(f"{sid}: somma delle operazioni = somma delle righe giornaliere delle settimane chiuse", abs(somma_g - somma_o) < 1e-7, f"{somma_o:+.6f} punti, {len(sett_chiuse)} settimane con posizioni")
            if st.get("ultimoGiorno") is not None:
                controllo(f"{sid}: giorni contabilizzati in sequenza", not gg or (B.ms_da_giorno(gg[0]) >= st["primoLunedi"] and B.ms_da_giorno(gg[-1]) <= st["ultimoGiorno"]), f"fino al {B.giorno(st['ultimoGiorno'])}")
        else:
            st = stati["s5"]
            tf = reg["parametri"]["timeframe"]
            n_range, ult = 0, None
            for sim, m in st.get("mercati", {}).items():
                s = m["tf"].get(tf)
                if s is None:
                    continue
                n_range += s["range"] is not None
                ult = m["ultimaOra"] if ult is None else max(ult, m["ultimaOra"] or 0)
                ordini += s5.ordini_in_attesa(sim, s, reg["parametri"])
                for tr in s["aperte"]:
                    if tr["tipo"] == "a" and tr["contabile"]:
                        aperte.append({"mercato": sim, "lato": "long" if tr["d"] > 0 else "short", "ingressoT": B.iso(tr["tIn"]), "ingressoPrezzo": tr["px"], "stop": tr["stop0"], "obiettivo": tr["tg"],
                                       "scadenzaT": B.iso(tr["tIn"] + (tr["jMax"] - tr["jIn"] + 1) * B.ORA), "risultatoCorrenteR": tr["d"] * (m["ultimoClose"] - tr["px"]) / abs(tr["px"] - tr["stop0"]),
                                       "risultatoCorrentePerc": None, "peso": None, "prezzoProvvisorio": False, "nota": f"range {tr['rMin']:.8g}–{tr['rMax']:.8g}; valutata fino a {B.iso(m['ultimaOra'] + B.ORA)}"})
            ind = {"nome": f"range attivi su {len(reg['parametri']['mercati'])} mercati", "valore": n_range, "soglie": [], "t": B.iso(ult + B.ORA) if ult else None}
            tot = st.get("ingressi", {}).get(sid, 0)
            controllo(f"{sid}: aperte + chiuse = ingressi", len(aperte) + len(mie) == tot, f"{len(aperte)}+{len(mie)} = {tot}")
        composto = 100.0
        for o in sorted(mie, key=lambda o: o["uscitaT"]):
            if sid not in ELS and o["uscitaT"][:10] <= serie[-1][0] and B.ms_da_iso(o["uscitaT"]) < (B.ADESSO // B.GIORNO) * B.GIORNO:
                composto *= 1 + float(o["effettoCapitalePerc"]) / 100
        if sid not in ELS:
            controllo(f"{sid}: curva = capitale composto dalle operazioni chiuse", abs(composto - serie[-1][1]) < 1e-4, f"{serie[-1][1]:.4f}")
        giud, manc = giudica(sid, reg, mie, serie, avvio, extra)
        ris = [float(o["risultatoR"] if reg["unita"] == "R" else o["risultatoPerc"]) for o in mie]
        vinc = sum(1 for x in ris if x > 0)
        stato = "in posizione" if aperte else ("ordine in attesa" if ordini else "in attesa")
        strategie.append({
            "id": sid, "nome": reg["nome"], "ruolo": reg["ruolo"], "unita": reg["unita"], "descrizioneBreve": reg["descrizioneBreve"], "regola": reg["regola"],
            "stato": stato, "indicatore": ind, "ordiniInAttesa": ordini, "posizioniAperte": aperte, "daContabilizzare": da_cont,
            "statistiche": {"operazioniChiuse": len(mie), "vincenti": vinc, "percVincenti": (vinc / len(mie) * 100) if mie else None,
                            "rNettoMedio": (sum(ris) / len(ris)) if (mie and reg["unita"] == "R") else None,
                            "rendimentoMedioPerc": (sum(float(o["risultatoPerc"]) for o in mie) / len(mie)) if mie else None,
                            "rendimentoCumulatoPerc": serie[-1][1] - 100, "perditaMassimaPerc": perdita_massima(serie) * 100, "giorniDiRegistro": giorni_reg,
                            "operazioniMancantiAlGiudizio": manc, "periodiChiusi": extra.get("settimaneChiuse"),
                            "fundingProvvisorio": sum(1 for o in mie if o["fundingStato"] == "provvisorio")},
            "giudizio": giud, "ultimeOperazioni": [per_app(o) for o in mie[::-1][:20]], "confrontoBinance": confronto})
    if s5_ritardo:
        avvisi.append("Con il bordo: dati orari fermi da oltre 4 giorni per " + ", ".join(s5_ritardo) + ".")
    if saltate:
        avvisi.append("Aggiornamento saltato in questa esecuzione per: " + ", ".join(saltate) + " (fonte non disponibile o errore: vedi log). Si riprova alla prossima.")
    n_prov = sum(1 for o in ops if o["fundingStato"] == "provvisorio") + sum(1 for rr_ in righe_els.values() for r in rr_ if r["fundingStato"] == "provvisorio")
    if n_prov:
        avvisi.append(f"Funding ancora provvisorio su {n_prov} righe: Binance pubblica il dump mensile all'inizio del mese dopo; le righe vengono ricalcolate allora.")
    h, e, m5 = stati["h3"], stati["els"], stati["s5"].get("mercati", {})
    fonti = {
        "premioTempoReale": {"fonte": "api.exchange.coinbase.com BTC-USD 1h + www.okx.com BTC-USDT 1h", "fino": B.iso(h["ultimaOra"] + B.ORA) if h.get("ultimaOra") is not None else None, "ritardo": "meno di un'ora"},
        "premioBinanceAPosteriori": {"fonte": "data.binance.vision spot BTCUSDT 1h", "fino": B.giorno(h["binFino"]) if h.get("binFino") is not None else None, "ritardo": "un giorno"},
        "follaContro": {"fonte": "data.binance.vision futures um 1d + metrics + fundingRate", "fino": B.giorno(e["ultimoGiorno"]) if e.get("ultimoGiorno") is not None else None, "ritardo": "paniere il martedì, risultati due giorni dopo"},
        "conIlBordo": {"fonte": "data.binance.vision spot 1h (13 mercati)", "fino": B.iso(min((m["ultimaOra"] or 0) for m in m5.values()) + B.ORA) if m5 else None, "ritardo": "un giorno"}}
    primarie = [s["giudizio"]["dataMinima"] for s in strategie if s["ruolo"] == "primaria" and s["giudizio"]["dataMinima"]]
    stato_doc = {"versioneSchema": 1, "aggiornato": None, "avvioRegistro": doc["avvio"]["data"], "prossimoGiudizio": min(primarie) if primarie else None,
                 "controlli": {"esito": "ok" if ok else "errore", "dettagli": controlli}, "avvisi": avvisi, "fonti": fonti, "strategie": strategie}
    curva_doc = {"versioneSchema": 1, "aggiornato": None, "base": 100, "serie": serie_tutte}

    # --- scrittura (solo ciò che cambia; copia di sicurezza prima di ogni riscrittura dei file di stato)
    for nome, rel in [("h3", "dati/h3_stato.json"), ("s5", "dati/s5_stato.json")] + [(p_, f"dati/{p_}_stato.json") for p_ in ELS.values()]:
        scritture[rel] = B.testo_json(stati[nome], compatto=(nome == "s5"))
    scritture["dati/registro_stato.json"] = B.testo_json(interno)
    scritture["operazioni.csv"] = B.testo_csv(ops, CAMPI_OP)
    cambiati = []
    for rel, testo in sorted(scritture.items()):
        solo_aggiunta = rel.startswith("dati/h3_ore") or rel.startswith("dati/h3_binance") or "_panieri/" in rel
        if B.scrivi_se_cambia(rel, testo, backup=not solo_aggiunta):
            cambiati.append(rel)
    vecchio = B.leggi_json("stato.json") or {}
    senza = lambda d: {k: v for k, v in d.items() if k != "aggiornato"}        # noqa: E731
    vecchia_curva = B.leggi_json("curva.json") or {}
    if cambiati or senza(vecchio) != json.loads(json.dumps(senza(stato_doc))) or senza(vecchia_curva) != json.loads(json.dumps(senza(curva_doc))) or B._righe_log:
        stato_doc["aggiornato"] = curva_doc["aggiornato"] = B.iso(B.ADESSO)
        B.scrivi_se_cambia("stato.json", B.testo_json(stato_doc))
        B.scrivi_se_cambia("curva.json", B.testo_json(curva_doc, compatto=True))
        B.log(f"Esecuzione conclusa: {len(nuove)} operazioni nuove, {len(ops)} totali; file di dati cambiati: {len(cambiati)}; "
              f"controlli {'ok' if ok else 'ERRORE'}; richieste di rete {B.conta['richieste']}")
        B.scrivi_log()
    else:
        print("Nessun dato nuovo: nessun file modificato.")
    return 1 if (errore or not ok) else 0


if __name__ == "__main__":
    sys.exit(main())
