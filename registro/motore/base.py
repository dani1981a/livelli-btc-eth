"""base.py — fondamenta del registro su carta: orologio, file, log, rete, dump Binance, funding.

Nessun dato inventato: quando una fonte non risponde o un file non è ancora pubblicato, le funzioni
sollevano ErroreFonte oppure ritornano None; chi chiama salta l'aggiornamento, lo scrive nel log e
riprova all'esecuzione successiva."""
import csv, datetime as dt, hashlib, io, json, os, re, shutil, time, zipfile
from concurrent.futures import ThreadPoolExecutor
import requests

ORA = 3_600_000
GIORNO = 24 * ORA
RADICE = os.path.abspath(os.environ.get("REGISTRO_RADICE") or os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
CACHE = os.environ.get("REGISTRO_CACHE")              # solo per le prove: cartella di cache dei dump (mai nel repo)
CACHE_404 = os.environ.get("REGISTRO_CACHE_404") == "1"
BACKUP_N = 5                                          # copie di sicurezza tenute per ogni file di stato
BASE = "https://data.binance.vision/"
S3 = "https://s3-ap-northeast-1.amazonaws.com/data.binance.vision"


class ErroreFonte(Exception):
    """Una fonte dati non è raggiungibile o ha risposto in modo inatteso: l'aggiornamento si salta e si riprova."""


# ---------------------------------------------------------------- orologio
def _adesso_ms():
    s = os.environ.get("REGISTRO_ADESSO")            # orologio simulato (prove e ripasso)
    if s:
        return ms_da_iso(s)
    return int(time.time() * 1000)


def ms_da_iso(s):
    d = dt.datetime.fromisoformat(s.replace("Z", "+00:00"))
    if d.tzinfo is None:
        d = d.replace(tzinfo=dt.timezone.utc)
    return int(d.timestamp() * 1000)


def iso(ms):
    if ms is None:
        return None
    return dt.datetime.fromtimestamp(ms / 1000, dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def giorno(ms):
    return dt.datetime.fromtimestamp(ms / 1000, dt.timezone.utc).strftime("%Y-%m-%d")


def ms_da_giorno(g):
    return ms_da_iso(g + "T00:00:00Z")


def mese(ms):
    return giorno(ms)[:7]


def mese_succ(m):
    a, b = int(m[:4]), int(m[5:7])
    return f"{a + (b == 12)}-{(b % 12) + 1:02d}"


ADESSO = _adesso_ms()


# ---------------------------------------------------------------- log e file
_righe_log = []


def log(msg):
    """Riga di log: finisce in registro/log/AAAA-MM.log solo se l'esecuzione ha cambiato qualcosa o ha avuto errori."""
    r = f"{iso(ADESSO)} {msg}"
    _righe_log.append(r)
    print(r, flush=True)


def scrivi_log():
    if not _righe_log:
        return
    p = os.path.join(RADICE, "log", mese(ADESSO) + ".log")
    os.makedirs(os.path.dirname(p), exist_ok=True)
    with open(p, "a", encoding="utf-8") as f:
        f.write("\n".join(_righe_log) + "\n")
    _righe_log.clear()


def percorso(*parti):
    return os.path.join(RADICE, *parti)


def leggi_json(rel, predefinito=None):
    p = percorso(rel)
    if not os.path.exists(p):
        return predefinito
    with open(p, encoding="utf-8") as f:
        return json.load(f)


def leggi_csv(rel):
    p = percorso(rel)
    if not os.path.exists(p):
        return []
    with open(p, encoding="utf-8", newline="") as f:
        return list(csv.DictReader(f))


def testo_csv(righe, campi):
    b = io.StringIO()
    w = csv.DictWriter(b, fieldnames=campi, lineterminator="\n", extrasaction="raise")
    w.writeheader()
    for r in righe:
        w.writerow({k: ("" if r.get(k) is None else r.get(k)) for k in campi})
    return b.getvalue()


def testo_json(o, compatto=False):
    if compatto:
        return json.dumps(o, ensure_ascii=False, separators=(",", ":")) + "\n"
    return json.dumps(o, ensure_ascii=False, indent=1) + "\n"


def scrivi_se_cambia(rel, testo, backup=True):
    """Scrive il file solo se il contenuto cambia; prima ne fa una copia in backup/ (ultime BACKUP_N). Ritorna True se ha scritto."""
    p = percorso(rel)
    if os.path.exists(p):
        with open(p, encoding="utf-8") as f:
            if f.read() == testo:
                return False
        if backup:
            cart = percorso("backup")
            os.makedirs(cart, exist_ok=True)
            nome = rel.replace("/", "__")
            shutil.copy2(p, os.path.join(cart, f"{nome}.{iso(ADESSO).replace(':', '').replace('-', '')}"))
            vecchi = sorted(x for x in os.listdir(cart) if x.startswith(nome + "."))
            for x in vecchi[:-BACKUP_N]:
                os.remove(os.path.join(cart, x))
    os.makedirs(os.path.dirname(p), exist_ok=True)
    tmp = p + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        f.write(testo)
    os.replace(tmp, p)                                # scrittura atomica
    return True


def num(x):
    """Numero in forma di testo stabile per i CSV (repr: nessuna perdita, rilettura identica)."""
    if x is None or (isinstance(x, float) and x != x):
        return ""
    return repr(float(x)) if isinstance(x, float) else str(x)


def fl(s):
    return None if s in ("", None) else float(s)


# ---------------------------------------------------------------- rete
_ses = None
conta = {"richieste": 0, "cache": 0}


def _sessione():
    global _ses
    if _ses is None:
        _ses = requests.Session()
        _ses.headers["User-Agent"] = "registro-carta/1"
        ad = requests.adapters.HTTPAdapter(pool_connections=4, pool_maxsize=40)
        _ses.mount("https://", ad)
    return _ses


def scarica(url, params=None, tentativi=4, cache=False):
    """GET con ritentativi. Ritorna i byte, oppure None se 404. Solleva ErroreFonte negli altri casi."""
    chiave = None
    if cache and CACHE:
        chiave = os.path.join(CACHE, hashlib.sha1(url.encode()).hexdigest()[:2], hashlib.sha1(url.encode()).hexdigest())
        if os.path.exists(chiave):
            conta["cache"] += 1
            with open(chiave, "rb") as f:
                b = f.read()
            return None if b == b"__404__" else b
    ultimo = ""
    for i in range(tentativi):
        try:
            conta["richieste"] += 1
            r = _sessione().get(url, params=params, timeout=40)
            if r.status_code == 200:
                if chiave:
                    os.makedirs(os.path.dirname(chiave), exist_ok=True)
                    with open(chiave + ".tmp", "wb") as f:
                        f.write(r.content)
                    os.replace(chiave + ".tmp", chiave)
                return r.content
            if r.status_code == 404:
                if chiave and CACHE_404:
                    os.makedirs(os.path.dirname(chiave), exist_ok=True)
                    with open(chiave, "wb") as f:
                        f.write(b"__404__")
                return None
            ultimo = f"HTTP {r.status_code}"
        except requests.RequestException as e:
            ultimo = type(e).__name__ + ": " + str(e)[:120]
        time.sleep(1.0 + 1.5 * i)
    raise ErroreFonte(f"{url.split('?')[0]} non disponibile dopo {tentativi} tentativi ({ultimo})")


def in_parallelo(funzione, elementi, fili=24):
    with ThreadPoolExecutor(fili) as ex:
        return list(ex.map(funzione, elementi))


# ---------------------------------------------------------------- dump di data.binance.vision
def zip_righe(chiave, sha=True):
    """Righe (liste di stringhe) del csv dentro lo zip `chiave`; None se il file non esiste (non ancora pubblicato).
    sha=True: verifica lo sha256 col file .CHECKSUM; altrimenti solo il CRC interno dello zip."""
    b = scarica(BASE + chiave, cache=True)
    if b is None:
        return None
    if sha:
        c = scarica(BASE + chiave + ".CHECKSUM", cache=True)
        if c is None:
            return None                               # zip pubblicato ma checksum non ancora: si riprova
        if c.decode().split()[0] != hashlib.sha256(b).hexdigest():
            raise ErroreFonte(f"sha256 errato per {chiave}")
    try:
        z = zipfile.ZipFile(io.BytesIO(b))
        if z.testzip() is not None:
            raise zipfile.BadZipFile("CRC")
        raw = z.read(z.namelist()[0]).decode()
    except zipfile.BadZipFile as e:
        raise ErroreFonte(f"zip corrotto {chiave}: {e}")
    righe = [r for r in csv.reader(io.StringIO(raw)) if r]
    return righe


def _candele(righe):
    """{t_ms: (o, h, l, c, volume, quote_volume)}; salta l'intestazione; i tempi in microsecondi (spot dal 2025) diventano ms."""
    out = {}
    for r in righe:
        if not r[0][:1].isdigit():
            continue
        t = int(r[0])
        if t > 10 ** 14:
            t //= 1000
        out[t] = (float(r[1]), float(r[2]), float(r[3]), float(r[4]), float(r[5]), float(r[7]))
    return out


RITARDO_PUBBL = {"spot": 3 * ORA, "um": 11 * ORA, "metrics": 8 * ORA}   # ritardo tipico osservato dopo la mezzanotte UTC


def pubblicabile(g_ms, tipo):
    """Il dump del giorno che inizia a g_ms può essere già uscito? (pre-filtro; serve anche all'orologio simulato)."""
    return ADESSO >= g_ms + GIORNO + RITARDO_PUBBL[tipo]


def candele_giorno(mercato, sim, intervallo, g, sha=True):
    """Candele del giorno g ('AAAA-MM-GG') dal dump giornaliero. mercato: 'spot' | 'um'. None se non pubblicato."""
    if not pubblicabile(ms_da_giorno(g), mercato):
        return None
    pref = "data/spot/daily/klines" if mercato == "spot" else "data/futures/um/daily/klines"
    righe = zip_righe(f"{pref}/{sim}/{intervallo}/{sim}-{intervallo}-{g}.zip", sha)
    return None if righe is None else _candele(righe)


def candele_mese(mercato, sim, intervallo, m, sha=True):
    """Candele del mese m ('AAAA-MM') dal dump mensile; None se non (ancora) pubblicato."""
    if ADESSO < ms_da_giorno(mese_succ(m) + "-01") + 2 * GIORNO:
        return None
    pref = "data/spot/monthly/klines" if mercato == "spot" else "data/futures/um/monthly/klines"
    righe = zip_righe(f"{pref}/{sim}/{intervallo}/{sim}-{intervallo}-{m}.zip", sha)
    return None if righe is None else _candele(righe)


def elenca_s3(prefisso, delim="/"):
    """Chiavi (delim='') o sottocartelle (delim='/') sotto un prefisso del bucket pubblico, con paginazione."""
    out, marker = [], ""
    while True:
        b = scarica(f"{S3}?prefix={prefisso}&delimiter={delim}&marker={marker}", cache=False)
        if b is None:
            raise ErroreFonte("elenco S3 non disponibile: " + prefisso)
        x = b.decode()
        nuovi = re.findall(r"<Prefix>([^<]+)</Prefix>", x)[1:] if delim else re.findall(r"<Key>([^<]+)</Key>", x)
        out += nuovi
        if "<IsTruncated>true" not in x:
            return out
        m = re.findall(r"<NextMarker>([^<]+)</NextMarker>", x)
        marker = m[0] if m else nuovi[-1]


# ---------------------------------------------------------------- funding (dump mensili Binance)
_fund = {}


def funding_mese(sim, m):
    """Lista [(t_ms arrotondato all'ora, tasso)] del mese; None se il dump mensile non è ancora pubblicato."""
    k = (sim, m)
    if k in _fund:
        return _fund[k]
    out = None
    if ADESSO >= ms_da_giorno(mese_succ(m) + "-01") + 9 * ORA:
        righe = zip_righe(f"data/futures/um/monthly/fundingRate/{sim}/{sim}-fundingRate-{m}.zip", True)
        if righe is not None:
            out = [((int(r[0]) // ORA) * ORA, float(r[2])) for r in righe if r[0][:1].isdigit()]
    _fund[k] = out
    return out


def funding_tra(sim, t0, t1, ipotesi_8h):
    """Funding cumulato (frazione del nozionale, positivo = pagato dai long) nei regolamenti in (t0, t1].
    Ritorna (valore, 'definitivo'|'provvisorio'). Dove il dump mensile non è ancora pubblicato il valore è quello
    IPOTIZZATO dal codice di ricerca (ipotesi_8h per ogni scadenza di 8 ore) ed è marcato 'provvisorio'."""
    tot, stato, m = 0.0, "definitivo", mese(t0 + 1)
    while ms_da_giorno(m + "-01") <= t1:
        a = max(t0, ms_da_giorno(m + "-01") - 1)
        b = min(t1, ms_da_giorno(mese_succ(m) + "-01") - 1)
        dati = funding_mese(sim, m)
        if dati is None:
            if funding_mese("BTCUSDT", m) is None:    # mese non ancora pubblicato per nessuno
                stato = "provvisorio"
            tot += ipotesi_8h * max(0, b // (8 * ORA) - a // (8 * ORA))
        else:
            tot += sum(r for t, r in dati if a < t <= b)
        m = mese_succ(m)
    return tot, stato


def sha_file(p):
    with open(p, "rb") as f:
        return hashlib.sha256(f.read()).hexdigest()
