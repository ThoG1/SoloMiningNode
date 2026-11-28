#!/usr/bin/env python3
import calendar, json, os, sqlite3, threading, time
from http.server import ThreadingHTTPServer, BaseHTTPRequestHandler

POOL_DB = "/home/umbrel/umbrel/app-data/public-pool/data/database/public-pool.sqlite"
OWN_DB = "/home/umbrel/pool-stats/total.sqlite"
PORT = 8099
INTERVAL = 60
SLOT_MS = 600000
H = 4294967296


def own():
    con = sqlite3.connect(OWN_DB, timeout=10)
    con.execute("CREATE TABLE IF NOT EXISTS slots(address TEXT, client TEXT, session TEXT, time INTEGER, shares REAL, accepted INTEGER, PRIMARY KEY(address, client, session, time))")
    return con


def collect():
    src = sqlite3.connect("file:%s?mode=ro" % POOL_DB, uri=True, timeout=10)
    try:
        rows = src.execute("SELECT address, clientName, sessionId, time, shares, acceptedCount FROM client_statistics_entity").fetchall()
    finally:
        src.close()
    rows = [(a, c, s, t, sh or 0, ac or 0) for a, c, s, t, sh, ac in rows]
    con = own()
    try:
        with con:
            con.executemany(
                "INSERT INTO slots VALUES (?,?,?,?,?,?) ON CONFLICT(address, client, session, time) "
                "DO UPDATE SET shares=MAX(shares, excluded.shares), accepted=MAX(accepted, excluded.accepted)",
                rows)
    finally:
        con.close()


from urllib.parse import quote as _q, unquote as _uq


def totals(addr=None):
    now = int(time.time() * 1000)
    cur = now // SLOT_MS * SLOT_MS
    pa = (addr,) if addr else ()
    con = own()
    try:
        diff, acc, first, last = con.execute(
            "SELECT COALESCE(SUM(shares),0), COALESCE(SUM(accepted),0), MIN(time), MAX(time) FROM slots" + (" WHERE address = ?" if addr else ""), pa).fetchone()
        recent = con.execute(
            "SELECT COALESCE(SUM(shares),0) FROM slots WHERE time >= ? AND time < ?" + (" AND address = ?" if addr else ""),
            (cur - 3 * SLOT_MS, cur) + pa).fetchone()[0]
    finally:
        con.close()
    return {
        "hashes": diff * H,
        "difficulty": diff,
        "accepted": acc,
        "since": first,
        "last_slot": last,
        "rate": recent * H / (3 * 600),
        "now": now,
    }


def sess_history(days, addr=None):
    now = int(time.time() * 1000)
    cur = now // SLOT_MS * SLOT_MS
    since = cur - days * 86400000
    GAP = 3600000
    con = own()
    try:
        rows = con.execute(
            "SELECT address, time FROM slots WHERE time >= ?" + (" AND address = ?" if addr else "") + " GROUP BY address, time ORDER BY address, time",
            (since - 2 * GAP,) + ((addr,) if addr else ())).fetchall()
    finally:
        con.close()
    n = (cur - since) // SLOT_MS + 1
    diff = [0] * (n + 1)
    iv = []
    pa = None
    st = ls = 0
    for a, t in rows:
        if a != pa or t - ls > GAP:
            if pa is not None:
                iv.append((st, ls))
            st = t
        ls = t
        pa = a
    if pa is not None:
        iv.append((st, ls))
    for s0, s1 in iv:
        i0 = max(0, (s0 - since) // SLOT_MS)
        i1 = min(n - 1, (s1 - since) // SLOT_MS)
        if i1 >= i0:
            diff[i0] += 1
            diff[i1 + 1] -= 1
    pts = []
    c = 0
    for k in range(n):
        c += diff[k]
        pts.append([since + k * SLOT_MS, c])
    return {"step": SLOT_MS, "points": pts}


# wc5-v2
WC5_DB = __import__("os").path.join(__import__("os").path.dirname(__import__("os").path.abspath(__file__)), "wc5.db")
WC5_STEP = 60000


def wc5_con():
    c = sqlite3.connect(WC5_DB, timeout=10)
    c.execute("CREATE TABLE IF NOT EXISTS wc5(t INTEGER PRIMARY KEY, w INTEGER, s INTEGER)")
    c.execute("CREATE TABLE IF NOT EXISTS wc5a(a TEXT, t INTEGER, w INTEGER, PRIMARY KEY(a, t))")
    return c


def wc5_sample():
    import urllib.request, json as _j
    with urllib.request.urlopen("http://127.0.0.1:8099/miners.json?address=", timeout=15) as r:
        j = _j.loads(r.read().decode())
    ms = j.get("miners") or []
    per = {}
    for m in ms:
        per[m.get("addr")] = per.get(m.get("addr"), 0) + 1
    t = int(time.time() * 1000) // WC5_STEP * WC5_STEP
    c = wc5_con()
    try:
        c.execute("INSERT OR REPLACE INTO wc5 VALUES(?,?,?)", (t, len(ms), len(per)))
        for a, n in per.items():
            if a:
                c.execute("INSERT OR REPLACE INTO wc5a VALUES(?,?,?)", (a, t, n))
        c.execute("DELETE FROM wc5 WHERE t < ?", (t - 9 * 86400000,))
        c.execute("DELETE FROM wc5a WHERE t < ?", (t - 9 * 86400000,))
        c.commit()
    finally:
        c.close()


def wc5_loop():
    time.sleep(25)
    while True:
        try:
            wc5_sample()
        except Exception as e:
            print("wc5:", e, flush=True)
        time.sleep(WC5_STEP / 1000.0 - (time.time() % (WC5_STEP / 1000.0)) + 2)


def wc5_history(days, addr=None):
    since = int(time.time() * 1000) - int(days) * 86400000
    c = wc5_con()
    try:
        rows = c.execute("SELECT t, w, s FROM wc5 WHERE t >= ? ORDER BY t", (since,)).fetchall()
        if addr:
            per = dict(c.execute("SELECT t, w FROM wc5a WHERE a = ? AND t >= ?", (addr, since)).fetchall())
            return {"step": WC5_STEP, "w": [[r[0], per.get(r[0], 0)] for r in rows], "s": []}
    finally:
        c.close()
    return {"step": WC5_STEP, "w": [[r[0], r[1]] for r in rows], "s": [[r[0], r[2]] for r in rows]}


__import__("threading").Thread(target=wc5_loop, daemon=True).start()


def worker_history(days, addr=None):
    now = int(time.time() * 1000)
    cur = now // SLOT_MS * SLOT_MS
    since = cur - days * 86400000
    GAP = 3600000
    OFF = 900000
    con = own()
    try:
        sess = con.execute(
            "SELECT session, address, client, MIN(time), MAX(time) FROM slots" + (" WHERE address = ?" if addr else "") + " GROUP BY session HAVING MAX(time) >= ?",
            ((addr,) if addr else ()) + (since - 2 * GAP,)).fetchall()
        try:
            ups = con.execute("SELECT session, grp, start, last FROM up_sess").fetchall()
        except sqlite3.OperationalError:
            ups = []
    finally:
        con.close()
    grp = {u[0]: u[1] for u in ups}
    hb = {u[0]: (u[2], u[3]) for u in ups}
    byg = {}
    for sid, addr, cl, f, l in sess:
        g = grp.get(sid) or ("%s|%s|" % (addr, cl))
        byg.setdefault(g, []).append((f, l, sid))
    chains = []
    for lst in byg.values():
        lst.sort()
        open_ = []
        for f, l, sid in lst:
            cand = None
            for c in open_:
                gap = f - c["last"]
                if gap < 0 or gap > GAP:
                    continue
                if gap == 0 and not (f < cur or (c["sid"] in hb and sid in hb and hb[c["sid"]][1] < hb[sid][0] + 60000)):
                    continue
                if cand is None or c["last"] < cand["last"]:
                    cand = c
            if cand is None:
                cand = {"first": f, "last": l, "sid": sid, "iv": [(f, l)]}
                open_.append(cand)
                chains.append(cand)
            else:
                cand["last"] = max(cand["last"], l)
                cand["sid"] = sid
                cand["iv"].append((f, l))
    pts = []
    if chains:
        t = max(since, min(c["first"] for c in chains)) // SLOT_MS * SLOT_MS
        while t <= cur:
            n = 0
            for c in chains:
                for a, b in c["iv"]:
                    if a <= t <= b + OFF:
                        n += 1
                        break
            pts.append([t, n])
            t += SLOT_MS
    return {"step": SLOT_MS, "now": now, "points": pts}


def shares_history(days, addr=None):
    now = int(time.time() * 1000)
    cur = now // SLOT_MS * SLOT_MS
    since = cur - days * 86400000
    con = own()
    try:
        rows = con.execute(
            "SELECT time, SUM(accepted) FROM slots WHERE time >= ? AND time < ?" + (" AND address = ?" if addr else "") + " GROUP BY time",
            (since, cur) + ((addr,) if addr else ())).fetchall()
    finally:
        con.close()
    counts = dict(rows)
    pts = []
    if counts:
        t = max(since, min(counts)) // SLOT_MS * SLOT_MS
        while t < cur:
            pts.append([t, int(counts.get(t, 0))])
            t += SLOT_MS
    return {"step": SLOT_MS, "now": now, "points": pts}


def work_history(days, addr=None):
    now = int(time.time() * 1000)
    cur = now // SLOT_MS * SLOT_MS
    since = cur - days * 86400000
    con = own()
    try:
        base = con.execute(
            "SELECT COALESCE(SUM(shares), 0) FROM slots WHERE time < ?" + (" AND address = ?" if addr else ""),
            (since,) + ((addr,) if addr else ())).fetchone()[0]
        rows = con.execute(
            "SELECT time, SUM(shares) FROM slots WHERE time >= ? AND time < ?" + (" AND address = ?" if addr else "") + " GROUP BY time",
            (since, cur) + ((addr,) if addr else ())).fetchall()
    finally:
        con.close()
    sums = dict(rows)
    pts = []
    if sums:
        t = min(sums) // SLOT_MS * SLOT_MS
        c = base
        while t < cur:
            pts.append([t, sums.get(t, 0)])
            t += SLOT_MS
    return {"step": SLOT_MS, "now": now, "points": pts}


BEST_FILE = "/home/umbrel/umbrel/app-data/public-pool/data/database/slot-best.jsonl"


def read_best():
    if not os.path.exists(BEST_FILE):
        return
    con = own()
    try:
        con.execute("CREATE TABLE IF NOT EXISTS best(address TEXT, time INTEGER, best REAL, PRIMARY KEY(address, time))")
        con.execute("CREATE TABLE IF NOT EXISTS meta(k TEXT PRIMARY KEY, v INTEGER)")
        row = con.execute("SELECT v FROM meta WHERE k = 'best_off'").fetchone()
        off = row[0] if row else 0
        if os.path.getsize(BEST_FILE) < off:
            off = 0
        with open(BEST_FILE, "rb") as f:
            f.seek(off)
            data = f.read()
        nl = data.rfind(b"\n")
        if nl < 0:
            return
        chunk = data[:nl + 1]
        rows = []
        for line in chunk.splitlines():
            try:
                o = json.loads(line)
                rows.append((o["a"], int(o["t"]), float(o["d"])))
            except Exception:
                pass
        with con:
            con.executemany(
                "INSERT INTO best VALUES (?,?,?) ON CONFLICT(address, time) DO UPDATE SET best=MAX(best, excluded.best)",
                rows)
            con.execute(
                "INSERT INTO meta VALUES ('best_off', ?) ON CONFLICT(k) DO UPDATE SET v=excluded.v",
                (off + len(chunk),))
    finally:
        con.close()


def best_history(days, addr=None):
    now = int(time.time() * 1000)
    since = now // SLOT_MS * SLOT_MS - days * 86400000
    con = own()
    try:
        try:
            rows = con.execute(
                "SELECT time, MAX(best) FROM best WHERE time >= ?" + (" AND address = ?" if addr else "") + " GROUP BY time ORDER BY time",
                (since,) + ((addr,) if addr else ())).fetchall()
        except sqlite3.OperationalError:
            rows = []
    finally:
        con.close()
    return {"step": SLOT_MS, "now": now, "points": [[t, b] for t, b in rows]}


def record_snap():
    now = int(time.time() * 1000)
    con = own()
    try:
        con.execute("CREATE TABLE IF NOT EXISTS snap(t INTEGER PRIMARY KEY, c REAL)")
        total = con.execute("SELECT COALESCE(SUM(shares), 0) FROM slots").fetchone()[0]
        con.execute("INSERT OR REPLACE INTO snap VALUES (?, ?)", (now, total))
        con.execute("DELETE FROM snap WHERE t < ?", (now - 30 * 86400000,))
        con.commit()
    finally:
        con.close()
    try:
        record_sess_snap()
    except Exception:
        pass


def record_sess_snap():
    now = int(time.time() * 1000)
    con = own()
    try:
        con.execute("CREATE TABLE IF NOT EXISTS snaps(t INTEGER, session TEXT, c REAL, PRIMARY KEY(t, session))")
        rows = con.execute(
            "SELECT session, SUM(shares) FROM slots WHERE session IN (SELECT DISTINCT session FROM slots WHERE time >= ?) GROUP BY session",
            (now - 1800000,)).fetchall()
        con.executemany("INSERT OR REPLACE INTO snaps VALUES (?,?,?)", [(now, s, c or 0) for s, c in rows])
        con.execute("DELETE FROM snaps WHERE t < ?", (now - 8 * 86400000,))
        con.commit()
    finally:
        con.close()


def qparams(query):
    out = {}
    for kv in query.split("&"):
        if "=" in kv:
            k, v = kv.split("=", 1)
            out[k] = v
    return out


def chain_sessions(con, session):
    r = con.execute("SELECT chain FROM up_sess WHERE session = ?", (session,)).fetchone()
    if not r or r[0] is None:
        return [session]
    rows = con.execute("SELECT session FROM up_sess WHERE chain = ?", (r[0],)).fetchall()
    ss = [x[0] for x in rows]
    return ss or [session]


def chain_series(con, ss, since):
    ph = ",".join("?" * len(ss))
    rows = con.execute(
        "SELECT session, t, c FROM snaps WHERE session IN (%s) AND t >= ? ORDER BY t" % ph,
        list(ss) + [since]).fetchall()
    ser = {}
    for s, t, c in rows:
        ser.setdefault(s, ([], []))
        ser[s][0].append(t)
        ser[s][1].append(c)
    return ser


def chain_cum(ser, t):
    import bisect
    tot = 0.0
    for ts, cs in ser.values():
        i = bisect.bisect_right(ts, t)
        if i == 0:
            continue
        if i >= len(ts):
            tot += cs[-1]
        else:
            t0, t1, c0, c1 = ts[i - 1], ts[i], cs[i - 1], cs[i]
            tot += (c0 + (c1 - c0) * (t - t0) / (t1 - t0)) if t1 > t0 else c0
    return tot


def resolve_sessions(con, q, session):
    from urllib.parse import unquote
    if q.get("address") and not q.get("client") and not session:
        a_ = unquote(q["address"])
        ss_ = [r[0] for r in con.execute("SELECT DISTINCT session FROM slots WHERE address = ?", (a_,)).fetchall()]
        try:
            ss_ += [r[0] for r in con.execute("SELECT session FROM up_sess WHERE grp LIKE ?", (a_ + "|%",)).fetchall()]
        except sqlite3.OperationalError:
            pass
        return sorted(set(ss_)) or [""]
    if q.get("client") and q.get("address"):
        rows = con.execute("SELECT DISTINCT session FROM slots WHERE address = ? AND client = ?",
                           (unquote(q["address"]), unquote(q["client"]))).fetchall()
        ss = [r[0] for r in rows]
        return ss or [session]
    return chain_sessions(con, session)


def wchart(query):
    from datetime import datetime, timezone
    q = qparams(query)
    session = q.get("session", "")
    days = max(1, min(7, int(q.get("days", "3"))))
    now = int(time.time() * 1000)
    step = 300000
    since = now // step * step - days * 86400000
    con = own()
    try:
        ss = resolve_sessions(con, q, session)
        con.execute("CREATE TABLE IF NOT EXISTS snaps(t INTEGER, session TEXT, c REAL, PRIMARY KEY(t, session))")
        ser = chain_series(con, ss, since - 600000)
        ph = ",".join("?" * len(ss))
        times = sorted({t for ts, _ in ser.values() for t in ts})
        first = times[0] if times else now
        old = con.execute(
            "SELECT time, SUM(shares) FROM slots WHERE session IN (%s) AND time >= ? AND time < ? GROUP BY time ORDER BY time" % ph,
            list(ss) + [since // 600000 * 600000, first // 600000 * 600000]).fetchall()
    finally:
        con.close()

    def iso(t):
        return datetime.fromtimestamp(t / 1000, timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.000Z")

    pts = []
    if old:
        SL = 600000
        sl = dict(old)

        def co(x):
            sh_sum = cov = 0.0
            for t0, sh in sl.items():
                if x >= t0 + SL:
                    sh_sum += sh
                    cov += SL
                elif x > t0:
                    f = (x - t0) / SL
                    sh_sum += sh * f
                    cov += SL * f
            return sh_sum, cov

        bb = min(sl) + step
        end = max(sl) + SL - step
        while bb <= end:
            lo = (bb - step) // SL * SL
            hi = (bb + step - 1) // SL * SL
            if lo in sl or hi in sl:
                s1, c1 = co(bb - step)
                s2, c2 = co(bb + step)
                if c2 - c1 > 0:
                    pts.append({"label": iso(bb), "data": (s2 - s1) * H / ((c2 - c1) / 1000)})
            bb += step
    if len(times) >= 2:
        last = times[-1]
        b = (first + step - 1) // step * step
        while b + step <= last:
            if b - step >= first:
                a, span = chain_cum(ser, b - step), 2 * step
            else:
                a, span = chain_cum(ser, b), step
            z = chain_cum(ser, b + step)
            pts.append({"label": iso(b), "data": max(0.0, (z - a)) * H / (span / 1000)})
            b += step
    return pts


def wwork(query):
    q = qparams(query)
    session = q.get("session", "")
    now = int(time.time() * 1000)
    con = own()
    try:
        ss = resolve_sessions(con, q, session)
        ph = ",".join("?" * len(ss))
        tot, acc, first = con.execute(
            "SELECT COALESCE(SUM(shares), 0), COALESCE(SUM(accepted), 0), MIN(time) FROM slots WHERE session IN (%s)" % ph,
            list(ss)).fetchone()
        con.execute("CREATE TABLE IF NOT EXISTS snaps(t INTEGER, session TEXT, c REAL, PRIMARY KEY(t, session))")
        ser = chain_series(con, ss, now - 1800000)
        try:
            ubest, ustart = con.execute("SELECT MAX(best), MIN(start) FROM up_sess WHERE session IN (%s)" % ph, list(ss)).fetchone()
        except sqlite3.OperationalError:
            ubest = ustart = None
    finally:
        con.close()
    rate = 0.0
    times = sorted({t for ts, _ in ser.values() for t in ts})
    if times:
        last = times[-1]
        if last - times[0] >= 300000:
            t0 = max(times[0], last - 600000)
            rate = max(0.0, chain_cum(ser, last) - chain_cum(ser, t0)) * H / ((last - t0) / 1000)
    return {"difficulty": tot, "hashes": tot * H, "rate": rate, "accepted": acc, "since": first, "sessions": len(ss), "now": now, "best": ubest, "start": ustart}


def wrates(query):
    q = qparams(query)
    session = q.get("session", "")
    now = int(time.time() * 1000)
    con = own()
    res = []
    try:
        ss = resolve_sessions(con, q, session)
        if not ss:
            return {"rates": []}
        ph = ",".join("?" * len(ss))
        first = con.execute("SELECT MIN(time) FROM slots WHERE session IN (%s)" % ph, list(ss)).fetchone()[0]
        con.execute("CREATE TABLE IF NOT EXISTS snaps(t INTEGER, session TEXT, c REAL, PRIMARY KEY(t, session))")
        ser = chain_series(con, ss, now - 1800000)
        v10 = None
        span10 = 600
        times = sorted({t for ts, _ in ser.values() for t in ts})
        if times:
            last = times[-1]
            if last - times[0] >= 300000:
                t0 = max(times[0], last - 600000)
                span10 = (last - t0) / 1000
                v10 = max(0.0, chain_cum(ser, last) - chain_cum(ser, t0)) * H / span10
        res.append({"label": "10 Minuten", "v": v10, "span": span10, "want": 600})
        for label, want in (("1 Stunde", 3600), ("6 Stunden", 21600), ("1 Tag", 86400), ("30 Tage", 2592000)):
            if first is None:
                res.append({"label": label, "v": None, "span": 0, "want": want})
                continue
            start = (now - want * 1000) // SLOT_MS * SLOT_MS
            tot = con.execute("SELECT COALESCE(SUM(shares), 0) FROM slots WHERE session IN (%s) AND time >= ?" % ph,
                              list(ss) + [start]).fetchone()[0]
            span = min(now - start, now - first) / 1000
            res.append({"label": label, "v": (tot * H / span) if span > 60 else None, "span": span, "want": want})
    finally:
        con.close()
    return {"rates": res}


def rates(addr=None):
    if addr:
        r_ = wrates("address=" + _q(addr, safe=""))
        r_["now"] = int(time.time() * 1000)
        return r_
    now = int(time.time() * 1000)
    cur = now // SLOT_MS * SLOT_MS
    res = []
    con = own()
    try:
        first = con.execute("SELECT MIN(time) FROM slots").fetchone()[0]
        latest = old = None
        try:
            latest = con.execute("SELECT t, c FROM snap ORDER BY t DESC LIMIT 1").fetchone()
            if latest:
                old = con.execute(
                    "SELECT t, c FROM snap WHERE t <= ? ORDER BY t DESC LIMIT 1",
                    (latest[0] - 600000,)).fetchone()
        except sqlite3.OperationalError:
            latest = old = None
        if latest and old and latest[0] > old[0]:
            sec = (latest[0] - old[0]) / 1000
            res.append({"label": "10 Minuten", "v": (latest[1] - old[1]) * H / sec, "span": sec, "want": 600})
        else:
            tot = con.execute("SELECT COALESCE(SUM(shares), 0) FROM slots WHERE time = ?", (cur - SLOT_MS,)).fetchone()[0]
            ok = first is not None and first <= cur - SLOT_MS
            res.append({"label": "10 Minuten", "v": (tot * H / 600) if ok else None, "span": 600, "want": 600})
        wins = [("1 Stunde", 3600), ("6 Stunden", 21600), ("1 Tag", 86400), ("30 Tage", 2592000)]
        for label, w in wins:
            if first is None or first >= cur:
                res.append({"label": label, "v": None, "span": 0, "want": w})
                continue
            start = max(cur - w * 1000, first)
            span = (cur - start) / 1000
            tot = con.execute(
                "SELECT COALESCE(SUM(shares), 0) FROM slots WHERE time >= ? AND time < ?",
                (start, cur)).fetchone()[0]
            res.append({"label": label, "v": tot * H / span, "span": span, "want": w})
    finally:
        con.close()
    return {"now": now, "rates": res}


REJ_FILE = "/home/umbrel/umbrel/app-data/public-pool/data/database/slot-rejected.jsonl"


def read_rej():
    if not os.path.exists(REJ_FILE):
        return
    con = own()
    try:
        con.execute("CREATE TABLE IF NOT EXISTS rej(address TEXT, time INTEGER, n INTEGER, PRIMARY KEY(address, time))")
        con.execute("CREATE TABLE IF NOT EXISTS meta(k TEXT PRIMARY KEY, v INTEGER)")
        if not con.execute("SELECT v FROM meta WHERE k = 'rej_all'").fetchone():
            with con:
                con.execute("DELETE FROM rej")
                con.execute("INSERT INTO meta VALUES ('rej_off', 0) ON CONFLICT(k) DO UPDATE SET v = 0")
                con.execute("INSERT INTO meta VALUES ('rej_all', 1) ON CONFLICT(k) DO UPDATE SET v = 1")
        row = con.execute("SELECT v FROM meta WHERE k = 'rej_off'").fetchone()
        off = row[0] if row else 0
        if os.path.getsize(REJ_FILE) < off:
            off = 0
        with open(REJ_FILE, "rb") as f:
            f.seek(off)
            data = f.read()
        nl = data.rfind(b"\n")
        if nl < 0:
            return
        chunk = data[:nl + 1]
        counts = {}
        for line in chunk.splitlines():
            try:
                o = json.loads(line)
                k = (o["a"], int(o["t"]))
                counts[k] = counts.get(k, 0) + 1
            except Exception:
                pass
        with con:
            for (a, t), c in counts.items():
                con.execute("INSERT INTO rej VALUES (?,?,?) ON CONFLICT(address, time) DO UPDATE SET n = n + excluded.n", (a, t, c))
            con.execute("INSERT INTO meta VALUES ('rej_off', ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v", (off + len(chunk),))
    finally:
        con.close()


import threading as _stale_th
_STALE_LOCK = _stale_th.Lock()


def read_stale():
    if not os.path.exists(REJ_FILE):
        return
    with _STALE_LOCK:
        con = own()
        try:
            con.execute("CREATE TABLE IF NOT EXISTS stale(address TEXT, time INTEGER, n INTEGER, PRIMARY KEY(address, time))")
            con.execute("CREATE TABLE IF NOT EXISTS meta(k TEXT PRIMARY KEY, v INTEGER)")
            row = con.execute("SELECT v FROM meta WHERE k = 'stale_off'").fetchone()
            off = row[0] if row else 0
            if os.path.getsize(REJ_FILE) < off:
                off = 0
            with open(REJ_FILE, "rb") as f:
                f.seek(off)
                data = f.read()
            nl = data.rfind(b"\n")
            if nl < 0:
                return
            chunk = data[:nl + 1]
            counts = {}
            for line in chunk.splitlines():
                try:
                    o = json.loads(line)
                    if o.get("w") != "JobNotFound":
                        continue
                    k = (o["a"], int(o["t"]))
                    counts[k] = counts.get(k, 0) + 1
                except Exception:
                    pass
            with con:
                for (a, t), c in counts.items():
                    con.execute("INSERT INTO stale VALUES (?,?,?) ON CONFLICT(address, time) DO UPDATE SET n = n + excluded.n", (a, t, c))
                con.execute("INSERT INTO meta VALUES ('stale_off', ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v", (off + len(chunk),))
        finally:
            con.close()


def stale_history(days, addr=None):
    try:
        read_stale()
    except Exception:
        pass
    now = int(time.time() * 1000)
    since = now // SLOT_MS * SLOT_MS - days * 86400000
    con = own()
    try:
        try:
            rows = con.execute("SELECT time, SUM(n) FROM stale WHERE time >= ?" + (" AND address = ?" if addr else "") + " GROUP BY time ORDER BY time", (since,) + ((addr,) if addr else ())).fetchall()
            tot = con.execute("SELECT COALESCE(SUM(n), 0) FROM stale" + (" WHERE address = ?" if addr else ""), ((addr,) if addr else ())).fetchone()[0]
            first = con.execute("SELECT MIN(time) FROM stale" + (" WHERE address = ?" if addr else ""), ((addr,) if addr else ())).fetchone()[0] if tot else None
        except sqlite3.OperationalError:
            rows, tot, first = [], 0, None
    finally:
        con.close()
    return {"step": SLOT_MS, "now": now, "total": tot, "since": first, "points": [[r[0], r[1]] for r in rows]}


import threading as _rs_th
_RS_LOCK = _rs_th.Lock()
_RS = {"off": 0, "c": {}}


def _rej_reasons(days, addr=None):
    with _RS_LOCK:
        if os.path.exists(REJ_FILE):
            size = os.path.getsize(REJ_FILE)
            if size < _RS["off"]:
                _RS["off"] = 0
                _RS["c"] = {}
            with open(REJ_FILE, "rb") as f:
                f.seek(_RS["off"])
                data = f.read()
            nl = data.rfind(b"\n")
            if nl >= 0:
                for line in data[:nl + 1].splitlines():
                    try:
                        o = json.loads(line)
                        k = (o["a"], int(o["t"]), o.get("w") == "JobNotFound")
                        _RS["c"][k] = _RS["c"].get(k, 0) + 1
                    except Exception:
                        pass
                _RS["off"] += nl + 1
        now = int(time.time() * 1000)
        since = now // SLOT_MS * SLOT_MS - days * 86400000
        st = lo = 0
        for (a, t, is_stale), n in _RS["c"].items():
            if t >= since and (not addr or a == addr):
                if is_stale:
                    st += n
                else:
                    lo += n
        return st, lo


import threading as _rw_th
_RW_LOCK = _rw_th.Lock()
_RW = {"off": 0, "ex": {}, "exs": {}, "nod": {}, "ts": 0.0, "avg": {}, "gavg": 0.0}


def _rej_work(addr=None):
    with _RW_LOCK:
        if os.path.exists(REJ_FILE):
            if os.path.getsize(REJ_FILE) < _RW["off"]:
                _RW["off"] = 0
                _RW["ex"] = {}
                _RW["exs"] = {}
                _RW["nod"] = {}
            with open(REJ_FILE, "rb") as f:
                f.seek(_RW["off"])
                data = f.read()
            nl = data.rfind(b"\n")
            if nl >= 0:
                for line in data[:nl + 1].splitlines():
                    try:
                        o = json.loads(line)
                        a = o["a"]
                        dv = o.get("d")
                        if dv is not None and float(dv) > 0:
                            _RW["ex"][a] = _RW["ex"].get(a, 0.0) + float(dv)
                            ks = (a, int(o["t"]))
                            _RW["exs"][ks] = _RW["exs"].get(ks, 0.0) + float(dv)
                        else:
                            k = (a, int(o["t"]))
                            _RW["nod"][k] = _RW["nod"].get(k, 0) + 1
                    except Exception:
                        pass
                _RW["off"] += nl + 1
        if time.time() - _RW["ts"] > 60:
            con = own()
            try:
                rows = con.execute("SELECT time, SUM(shares), SUM(accepted) FROM slots GROUP BY time").fetchall()
            finally:
                con.close()
            av = {}
            ts_ = 0.0
            ta = 0
            for t, sh, ac in rows:
                if ac:
                    av[t] = sh / ac
                    ts_ += sh
                    ta += ac
            _RW["avg"] = av
            _RW["gavg"] = ts_ / ta if ta else 0.0
            _RW["ts"] = time.time()
        ex = sum(v for a, v in _RW["ex"].items() if not addr or a == addr)
        est = sum(n * _RW["avg"].get(t, _RW["gavg"]) for (a, t), n in _RW["nod"].items() if not addr or a == addr)
    return {"rej_work_exact": ex, "rej_work_est": est, "rej_work": ex + est}


def _rej_work_slots(days, addr=None):
    _rej_work(addr)
    now = int(time.time() * 1000)
    since = now // SLOT_MS * SLOT_MS - days * 86400000
    out = {}
    with _RW_LOCK:
        for (a, t), v in _RW["exs"].items():
            if t >= since and (not addr or a == addr):
                out[t] = out.get(t, 0.0) + v
        for (a, t), n in _RW["nod"].items():
            if t >= since and (not addr or a == addr):
                out[t] = out.get(t, 0.0) + n * _RW["avg"].get(t, _RW["gavg"])
    return [[t, round(v, 1)] for t, v in sorted(out.items())]


def rej_history(days, addr=None):
    d = _rej_base(days, addr)
    try:
        d["stale_n"], d["low_n"] = _rej_reasons(days, addr)
        d["stale_all"], d["low_all"] = _rej_reasons(36500, addr)
        d.update(_rej_work(addr))
        d["work_points"] = _rej_work_slots(days, addr)
    except Exception:
        pass
    return d


def _rej_base(days, addr=None):
    now = int(time.time() * 1000)
    since = now // SLOT_MS * SLOT_MS - days * 86400000
    con = own()
    try:
        try:
            rows = con.execute("SELECT time, SUM(n) FROM rej WHERE time >= ?" + (" AND address = ?" if addr else "") + " GROUP BY time ORDER BY time", (since,) + ((addr,) if addr else ())).fetchall()
            tot = con.execute("SELECT COALESCE(SUM(n), 0) FROM rej" + (" WHERE address = ?" if addr else ""), ((addr,) if addr else ())).fetchone()[0]
        except sqlite3.OperationalError:
            rows, tot = [], 0
        rs = None
        try:
            rs = con.execute("SELECT v FROM meta WHERE k = 'rej_start'").fetchone()
        except sqlite3.OperationalError:
            pass
        first = con.execute("SELECT MIN(time) FROM rej").fetchone()[0] if tot else None
        since_rej = rs[0] if rs else first
        acc_since = 0
        if since_rej:
            acc_since = con.execute("SELECT COALESCE(SUM(accepted), 0) FROM slots WHERE time >= ?" + (" AND address = ?" if addr else ""), (since_rej // SLOT_MS * SLOT_MS,) + ((addr,) if addr else ())).fetchone()[0]
    finally:
        con.close()
    return {"step": SLOT_MS, "now": now, "total": tot, "since": since_rej, "acc_since": acc_since, "points": [[t, n] for t, n in rows]}


def chart5(days, addr=None):
    if addr:
        return wchart("days=%d&address=%s" % (days, _q(addr, safe="")))
    import bisect
    from datetime import datetime, timezone
    now = int(time.time() * 1000)
    step = 300000
    cur = now // step * step
    since = cur - days * 86400000
    con = own()
    try:
        try:
            snaps = con.execute("SELECT t, c FROM snap WHERE t >= ? ORDER BY t", (since - 600000,)).fetchall()
        except sqlite3.OperationalError:
            snaps = []
        first = snaps[0][0] if snaps else now
        old = con.execute(
            "SELECT time, SUM(shares) FROM slots WHERE time >= ? AND time < ? GROUP BY time ORDER BY time",
            (since // 600000 * 600000, first // 600000 * 600000)).fetchall()
    finally:
        con.close()

    def iso(t):
        return datetime.fromtimestamp(t / 1000, timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.000Z")

    pts = [{"label": iso(t), "data": sh * H / 600} for t, sh in old]
    ts = [x[0] for x in snaps]
    cs = [x[1] for x in snaps]

    def cum_at(t):
        i = bisect.bisect_right(ts, t)
        if i == 0 or i >= len(ts):
            return cs[-1] if (ts and t == ts[-1]) else None
        t0, t1, c0, c1 = ts[i - 1], ts[i], cs[i - 1], cs[i]
        return c0 + (c1 - c0) * (t - t0) / (t1 - t0) if t1 > t0 else c0

    if len(ts) >= 2:
        b = (ts[0] + step - 1) // step * step
        while b + step <= ts[-1]:
            a, z = cum_at(b), cum_at(b + step)
            if a is not None and z is not None:
                pts.append({"label": iso(b), "data": (z - a) * H / (step / 1000)})
            b += step
    return pts


UP_SQL = "CREATE TABLE IF NOT EXISTS up_sess(session TEXT PRIMARY KEY, grp TEXT, start INTEGER, chain INTEGER, last INTEGER, claimed INTEGER, final INTEGER, gone INTEGER DEFAULT 0)"
UP_GRACE = 5 * 60 * 1000
UP_GAP = 60 * 60 * 1000


def parse_ms(v):
    if not v:
        return None
    try:
        return int(calendar.timegm(time.strptime(str(v)[:19], "%Y-%m-%d %H:%M:%S")) * 1000)
    except Exception:
        return None


def up_table(con):
    con.execute(UP_SQL)
    cols = [r[1] for r in con.execute("PRAGMA table_info(up_sess)")]
    for c, t in (("gone", "INTEGER DEFAULT 0"), ("hr", "REAL DEFAULT 0"), ("best", "REAL DEFAULT 0"), ("bt", "INTEGER DEFAULT 0")):
        if c not in cols:
            con.execute("ALTER TABLE up_sess ADD COLUMN %s %s" % (c, t))


POOLSTART_FILE = "/home/umbrel/pool-stats/poolstart.txt"


def poolstarts(con):
    con.execute("CREATE TABLE IF NOT EXISTS pool_starts(t INTEGER PRIMARY KEY)")
    try:
        v = open(POOLSTART_FILE).read().strip()
    except OSError:
        v = ""
    t = parse_ms(v.replace("T", " ")) if v else None
    if t and t > 1000000000000:
        con.execute("INSERT OR IGNORE INTO pool_starts(t) VALUES(?)", (t,))
    return [r[0] for r in con.execute("SELECT t FROM pool_starts")]


def track_uptime():
    src = sqlite3.connect("file:%s?mode=ro" % POOL_DB, uri=True, timeout=10)
    try:
        rows = src.execute("SELECT sessionId, address, clientName, userAgent, startTime, updatedAt, deletedAt, hashRate, bestDifficulty FROM client_entity").fetchall()
    finally:
        src.close()
    now = int(time.time() * 1000)
    con = own()
    try:
        with con:
            up_table(con)
            known = {}
            for r in con.execute("SELECT session, grp, start, chain, last, claimed, final, COALESCE(gone, 0), COALESCE(hr, 0), COALESCE(best, 0), COALESCE(bt, 0) FROM up_sess"):
                known[r[0]] = list(r)
            first = not known
            rs = poolstarts(con)
            for sid, addr, cn, ua, st, up, dele, hrv, bst in rows:
                s_ms = parse_ms(st)
                u_ms = parse_ms(up)
                d_ms = parse_ms(dele) if dele is not None else None
                hrv = float(hrv or 0)
                bst = float(bst or 0)
                if s_ms is None:
                    continue
                if sid in known:
                    k = known[sid]
                    if dele is None:
                        if u_ms is not None and u_ms > k[4]:
                            k[4] = u_ms
                            con.execute("UPDATE up_sess SET last=? WHERE session=?", (u_ms, sid))
                    elif not k[7]:
                        k[7] = d_ms or now
                        con.execute("UPDATE up_sess SET gone=? WHERE session=?", (k[7], sid))
                    if hrv != k[8] or bst > k[9]:
                        if bst > k[9] and k[9] > 0:
                            k[10] = now
                            con.execute("UPDATE up_sess SET bt=? WHERE session=?", (now, sid))
                        k[8] = hrv
                        k[9] = max(k[9], bst)
                        con.execute("UPDATE up_sess SET hr=?, best=? WHERE session=?", (k[8], k[9], sid))
                    continue
                grp = "%s|%s|%s" % (addr, cn, ua or "")
                if dele is not None:
                    gone = d_ms or now
                    fresh = (not first) and (now - gone <= UP_GAP)
                    k = [sid, grp, s_ms, s_ms, u_ms or s_ms, 0 if fresh else 1, 1, gone, hrv, bst, 0]
                else:
                    k = [sid, grp, s_ms, s_ms, u_ms or s_ms, 0, 1 if first else 0, 0, hrv, bst, (now if ((not first) and bst > 0 and s_ms > now - 120000) else 0)]
                known[sid] = k
                con.execute("INSERT INTO up_sess(session, grp, start, chain, last, claimed, final, gone, hr, best, bt) VALUES(?,?,?,?,?,?,?,?,?,?,?)", k)
            pend = sorted([k for k in known.values() if k[6] == 0], key=lambda k: k[2])
            for p in pend:
                group = [k for k in known.values() if k[1] == p[1] and k[0] != p[0] and k[5] == 0]
                cands = sorted([k for k in group if k[4] < p[2] + 60000 and p[2] - k[4] <= UP_GAP and not any(k[4] < T <= p[2] for T in rs)], key=lambda k: k[3])
                gcands = [k for k in cands if k[7]]
                age = now - p[2]
                pick = None
                if gcands:
                    pick = gcands[0]
                elif cands and (age >= UP_GRACE or (len(cands) == 1 and len(group) == 1 and now - cands[0][4] >= 120000)):
                    pick = cands[0]
                if pick is not None:
                    p[3] = pick[3]
                    pick[5] = 1
                    p[6] = 1
                    con.execute("UPDATE up_sess SET claimed=1 WHERE session=?", (pick[0],))
                    con.execute("UPDATE up_sess SET chain=?, final=1 WHERE session=?", (p[3], p[0]))
                elif age >= UP_GRACE:
                    p[6] = 1
                    con.execute("UPDATE up_sess SET final=1 WHERE session=?", (p[0],))
            con.execute("DELETE FROM up_sess WHERE last < ?", (now - 35 * 86400 * 1000,))
    finally:
        con.close()


def uptimes():
    con = own()
    try:
        up_table(con)
        rows = con.execute("SELECT session, chain, start, claimed, COALESCE(hr, 0), COALESCE(best, 0) FROM up_sess").fetchall()
    finally:
        con.close()
    bych = {}
    for r in rows:
        bych.setdefault(r[1], []).append(r)
    out = {}
    for ch, lst in bych.items():
        lst.sort(key=lambda r: r[2])
        cbest = max(r[5] for r in lst)
        prev = 0.0
        for r in lst:
            out[r[0]] = {"chain": ch, "start": r[2], "hide": bool(r[3]), "best": cbest, "hrb": prev}
            if r[4] > 0:
                prev = r[4]
    return out


def record_snapacc():
    now = int(time.time() * 1000)
    con = own()
    try:
        con.execute("CREATE TABLE IF NOT EXISTS snapacc(t INTEGER PRIMARY KEY, a REAL)")
        total = con.execute("SELECT COALESCE(SUM(accepted), 0) FROM slots").fetchone()[0]
        con.execute("INSERT OR REPLACE INTO snapacc VALUES (?, ?)", (now, total))
        con.execute("DELETE FROM snapacc WHERE t < ?", (now - 30 * 86400000,))
        con.commit()
    finally:
        con.close()


def sps(days, addr=None):
    import bisect
    now = int(time.time() * 1000)
    step = 60000
    end = now // step * step
    start = end - days * 86400000
    con = own()
    try:
        con.execute("CREATE TABLE IF NOT EXISTS snapacc(t INTEGER PRIMARY KEY, a REAL)")
        snaps = [] if addr else con.execute("SELECT t, a FROM snapacc ORDER BY t").fetchall()
        slots = con.execute("SELECT time, SUM(accepted) FROM slots" + (" WHERE address = ?" if addr else "") + " GROUP BY time ORDER BY time", ((addr,) if addr else ())).fetchall()
    finally:
        con.close()
    first = snaps[0][0] if snaps else None
    knots = []
    cum = 0.0
    for t, a in slots:
        if first is not None and t >= first:
            break
        knots.append((t, cum))
        cum += a or 0
    if first is None:
        if slots:
            knots.append((min(slots[-1][0] + 600000, now), cum))
    else:
        knots.extend((t, a) for t, a in snaps)
    kt = [k[0] for k in knots]
    ka = [k[1] for k in knots]

    def A(t):
        if not kt or t <= kt[0]:
            return None
        if t >= kt[-1]:
            return ka[-1]
        i = bisect.bisect_right(kt, t)
        t0, t1 = kt[i - 1], kt[i]
        if t1 <= t0:
            return ka[i - 1]
        return ka[i - 1] + (ka[i] - ka[i - 1]) * (t - t0) / (t1 - t0)

    out = {"t0": start, "step": step, "now": now, "m1": [], "m5": [], "m15": [], "h1": []}
    wins = (("m1", 60), ("m5", 300), ("m15", 900), ("h1", 3600))
    t = start
    while t <= end:
        a = A(t)
        for key, w in wins:
            b = A(t - w * 1000)
            if a is None or b is None:
                out[key].append(None)
            else:
                out[key].append(round(max(0.0, a - b) / w, 4))
        t += step
    return out


def uptime_loop():
    while True:
        try:
            track_uptime()
        except Exception as e:
            print("Uptime-Verknuepfung fehlgeschlagen:", e, flush=True)
        time.sleep(5)


def miners(query="", offline=False):
    addr = None
    for kv in (query or "").split("&"):
        if kv.startswith("address="):
            addr = kv[8:]
    now = int(time.time() * 1000)
    con = own()
    try:
        up_table(con)
        rows = con.execute("SELECT session, grp, start, chain, last, claimed, COALESCE(gone, 0), COALESCE(hr, 0), COALESCE(best, 0), COALESCE(bt, 0) FROM up_sess").fetchall()
        try:
            brows = con.execute("SELECT time, best FROM best").fetchall()
        except sqlite3.OperationalError:
            brows = []
    finally:
        con.close()
    cbest = {}
    cbt = {}
    bych = {}
    for r in rows:
        if r[8] > cbest.get(r[3], 0):
            cbest[r[3]] = r[8]
            cbt[r[3]] = r[9]
        elif r[8] == cbest.get(r[3], 0) and r[9] > cbt.get(r[3], 0):
            cbt[r[3]] = r[9]
        bych.setdefault(r[3], []).append(r)
    hrb = {}
    for lst in bych.values():
        lst.sort(key=lambda r: r[2])
        prev = 0.0
        for r in lst:
            hrb[r[0]] = prev
            if r[7] > 0:
                prev = r[7]
    hsb = {}
    mp = {}
    hcon = own()
    try:
        hcon.execute("CREATE TABLE IF NOT EXISTS hs_best(grp TEXT, slot INTEGER, best REAL, bt INTEGER, PRIMARY KEY(grp, slot))")
        hcon.execute("CREATE TABLE IF NOT EXISTS hs_map(chain INTEGER, grp TEXT, slot INTEGER, PRIMARY KEY(chain, grp))")
        live = [r for r in rows if not (r[5] or r[6] or now - r[4] > 180000) and (not addr or r[1].startswith(addr + "|"))]
        chains = {}
        for r in live:
            chains.setdefault((r[1], r[3]), r)
        gb = {}
        for r in rows:
            gb.setdefault(r[1], {})[r[3]] = (cbest.get(r[3], 0), cbt.get(r[3], 0))
        mp = {(c, g): sl for c, g, sl in hcon.execute("SELECT chain, grp, slot FROM hs_map")}
        used = {}
        for (g, c) in chains:
            if (c, g) in mp:
                used.setdefault(g, set()).add(mp[(c, g)])
        for (g, c) in sorted(chains):
            if (c, g) not in mp:
                u = used.setdefault(g, set())
                sl = 0
                while sl in u:
                    sl += 1
                u.add(sl)
                mp[(c, g)] = sl
                hcon.execute("INSERT OR REPLACE INTO hs_map VALUES(?,?,?)", (c, g, sl))
        hsb = {(g, sl): (b, t) for g, sl, b, t in hcon.execute("SELECT grp, slot, best, bt FROM hs_best")}
        for (g, c), r in chains.items():
            sl = mp[(c, g)]
            c0 = (cbest.get(c, 0), cbt.get(c, 0))
            if (g, sl) not in hsb:
                seeds = sorted(gb.get(g, {}).values(), reverse=True)
                hsb[(g, sl)] = seeds[sl] if sl < len(seeds) else (0, 0)
                hcon.execute("INSERT OR REPLACE INTO hs_best VALUES(?,?,?,?)", (g, sl, hsb[(g, sl)][0], hsb[(g, sl)][1]))
            pb, pt = hsb[(g, sl)]
            if c0[0] > pb or (c0[0] == pb and c0[1] > pt):
                hsb[(g, sl)] = c0
                hcon.execute("INSERT OR REPLACE INTO hs_best VALUES(?,?,?,?)", (g, sl, c0[0], c0[1]))
        hcon.commit()
    finally:
        hcon.close()
    out = []
    for r in rows:
        if r[5] or r[6] or now - r[4] > 180000:
            continue
        if addr and not r[1].startswith(addr + "|"):
            continue
        parts = r[1].split("|", 2)
        ua = parts[2] if len(parts) > 2 and parts[2] else (parts[1] if len(parts) > 1 else "?")
        hr = r[7]
        if now - r[2] < 600000 and hrb.get(r[0], 0) > hr:
            hr = hrb[r[0]]
        cb, bt = hsb.get((r[1], mp.get((r[3], r[1]), -1)), (cbest.get(r[3], 0), cbt.get(r[3], 0)))
        approx = False
        if not bt and cb > 0:
            hits = [t for t, b in brows if abs(b - cb) <= cb * 1e-9]
            if hits:
                bt = min(hits) + SLOT_MS // 2
                approx = True
        out.append({"session": r[0], "addr": parts[0], "ua": ua, "best": cb, "cur": cbest.get(r[3], 0), "bt": bt, "bt_approx": approx, "hr": hr, "start": r[3]})
    if offline:
        livek = set((g, mp[(c, g)]) for (g, c) in chains)
        for (g, sl), (b, t) in hsb.items():
            if (g, sl) in livek or not b or b <= 0:
                continue
            if addr and not g.startswith(addr + "|"):
                continue
            chs = [c for (c, gg), s2 in mp.items() if gg == g and s2 == sl]
            lasts = [r[4] for r in rows if r[3] in chs]
            parts = g.split("|", 2)
            ua = parts[2] if len(parts) > 2 and parts[2] else (parts[1] if len(parts) > 1 else "?")
            ap = False
            if not t and b > 0:
                hits = [tt for tt, bb in brows if abs(bb - b) <= b * 1e-9]
                if hits:
                    t = min(hits) + SLOT_MS // 2
                    ap = True
            out.append({"session": "", "addr": parts[0], "ua": ua, "best": b, "cur": 0, "bt": t, "bt_approx": ap, "hr": 0, "start": min(chs) if chs else 0, "offline": True, "last": max(lasts) if lasts else 0})
    out.sort(key=lambda m: -m["best"])
    return {"now": now, "miners": out}


def loop():
    while True:
        try:
            collect()
        except Exception as e:
            print("Sammeln fehlgeschlagen:", e, flush=True)
        try:
            read_best()
        except Exception as e:
            print("Best-Lesen fehlgeschlagen:", e, flush=True)
        try:
            record_snap()
        except Exception as e:
            print("Schnappschuss fehlgeschlagen:", e, flush=True)
        try:
            read_rej()
        except Exception as e:
            print("Ablehnungen lesen fehlgeschlagen:", e, flush=True)
        try:
            record_snapacc()
        except Exception as e:
            print("Share-Schnappschuss fehlgeschlagen:", e, flush=True)
        time.sleep(INTERVAL)


def share_diff_from_hex(h):
    import hashlib
    raw = bytes.fromhex(h[:160])
    d = hashlib.sha256(hashlib.sha256(raw).digest()).digest()
    n = int.from_bytes(d, "little")
    return (0xffff * 2 ** 208) / n if n else 0.0


def blocks():
    import datetime
    src = sqlite3.connect("file:%s?mode=ro" % POOL_DB, uri=True, timeout=10)
    try:
        rows = src.execute("SELECT height, minerAddress, createdAt, blockData FROM blocks_entity WHERE deletedAt IS NULL ORDER BY height").fetchall()
    finally:
        src.close()
    out = {}
    for h, a, c, bd in rows:
        diff = None
        approx = False
        try:
            diff = share_diff_from_hex(bd if isinstance(bd, str) else bytes(bd).decode())
        except Exception:
            diff = None
        if not diff:
            try:
                ts = datetime.datetime.strptime(str(c)[:19], "%Y-%m-%d %H:%M:%S").replace(tzinfo=datetime.timezone.utc).timestamp() * 1000
                slot = int(ts // 600000) * 600000
                con = own()
                try:
                    r = con.execute("SELECT MAX(best) FROM best WHERE address = ? AND time = ?", (a, slot)).fetchone()
                finally:
                    con.close()
                if r and r[0]:
                    diff = float(r[0]); approx = True
            except Exception:
                pass
        out[str(h)] = {"d": diff, "approx": approx}
    return {"blocks": {k: v for k, v in out.items()}}


class Handler(BaseHTTPRequestHandler):
    def do_GET(self):
        path, _, query = self.path.partition("?")
        if path.startswith("/stats/"):
            path = path[6:]
        ADDR = _uq(qparams(query).get("address", "")) or None
        if path not in ("/hscores.json", "/wchart.json", "/wwork.json", "/blocks.json", "/total.json", "/sessions.json", "/wc5.json", "/workers.json", "/shares.json", "/work.json", "/best.json", "/rates.json", "/wrates.json", "/rejected.json", "/stale.json", "/chart5.json", "/uptimes.json", "/sps.json", "/miners.json"):
            self.send_error(404)
            return
        try:
            if path in ("/sessions.json", "/wc5.json", "/workers.json", "/shares.json", "/work.json", "/best.json", "/rejected.json", "/stale.json", "/chart5.json"):
                days = 3
                for kv in query.split("&"):
                    if kv.startswith("days="):
                        days = max(1, min(30, int(kv[5:])))
                data = {"/sessions.json": sess_history, "/wc5.json": wc5_history, "/workers.json": worker_history, "/shares.json": shares_history, "/work.json": work_history, "/best.json": best_history, "/rejected.json": rej_history, "/stale.json": stale_history, "/chart5.json": chart5}[path](days, ADDR)
            elif path == "/hscores.json":
                data = miners(query, True)
            elif path == "/wchart.json":
                data = wchart(query)
            elif path == "/wrates.json":
                data = wrates(query)
            elif path == "/wwork.json":
                data = wwork(query)
            elif path == "/blocks.json":
                data = blocks()
            elif path == "/uptimes.json":
                data = uptimes()
            elif path == "/sps.json":
                data = sps(3 if ADDR else 7, ADDR)
            elif path == "/miners.json":
                data = miners(query)
            elif path == "/rates.json":
                data = rates(ADDR)
            else:
                data = totals(ADDR)
            body = json.dumps(data).encode("utf-8")
            code = 200
        except Exception as e:
            body = json.dumps({"error": str(e)}).encode("utf-8")
            code = 500
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *args):
        pass


if __name__ == "__main__":
    collect()
    threading.Thread(target=uptime_loop, daemon=True).start()
    threading.Thread(target=loop, daemon=True).start()
    ThreadingHTTPServer(("0.0.0.0", PORT), Handler).serve_forever()
