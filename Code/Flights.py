"""Join both days per aircraft, drop impossible jumps and cut each aircraft's record into flights.

Writes Work/legs.parquet (one row per flight) and Work/T*.npz (cleaned points, kept for drawing).
"""
import glob, sys, time, numpy as np, pyarrow as pa, pyarrow.parquet as pq, pyarrow.compute as pc
from numba import njit
from multiprocessing import Pool

R = 6371.0088
COLS = ["ac", "t", "lat", "lon", "alt", "gs", "trk", "fl", "src"]

@njit(cache=True)
def km(a, b, c, d):
    p = np.pi / 180; x = np.sin((c - a) * p / 2) ** 2 + np.cos(a * p) * np.cos(c * p) * np.sin((d - b) * p / 2) ** 2
    return 2 * R * np.arcsin(min(1.0, np.sqrt(x)))

@njit(cache=True)
def clean(t, la, lo, alt, gs):
    """Mark points no plane could have reached from the last good one. Six in a row that agree with each other win."""
    n = len(t); keep = np.ones(n, np.bool_); jumps = 0
    if n < 2: return keep, jumps
    g = 0; bad = 0; firstbad = -1
    for i in range(1, n):
        dt = max(t[i] - t[g], 1.0); d = km(la[g], lo[g], la[i], lo[i]); top = 1400.0 if alt[i] > 400 else 1000.0
        if d > 3.0 and d / dt * 3600 > top:
            keep[i] = False
            if bad == 0: firstbad = i; bad = 1
            else:
                q = i - 1; dq = km(la[q], lo[q], la[i], lo[i]); tq = max(t[i] - t[q], 1.0)
                if dq < 3.0 or dq / tq * 3600 <= top: bad += 1
                else: firstbad = i; bad = 1
            if bad >= 6 and t[i] - t[firstbad] > 60:
                for k in range(firstbad, i + 1): keep[k] = True
                g = i; bad = 0; jumps += 1
        else:
            g = i; bad = 0
    return keep, jumps

@njit(cache=True)
def cut(t, la, lo, alt, gs, fl, jet):
    """Start of every flight. -9999 is 'on the ground', heights are in steps of 25 ft."""
    n = len(t); s = np.zeros(n, np.bool_); s[0] = True; down = 0.0; ongr = alt[0] == -9999
    for i in range(1, n):
        dt = t[i] - t[i - 1]; gr = alt[i] == -9999
        if ongr and not gr:
            s[i] = True          # wheels up
        elif not gr and not ongr and dt > 900:
            d = km(la[i - 1], lo[i - 1], la[i], lo[i]); v = d / dt * 3600; a0 = alt[i - 1]; a1 = alt[i]
            low0 = -300 < a0 < 400; low1 = -300 < a1 < 400      # under 10,000 ft
            if v < (600 if jet and dt > 7200 else 330) or (low0 and dt > 1500) or (low1 and dt > 1500 and d < 600) or dt > 16.5 * 3600: s[i] = True
        elif (fl[i] & 2) and dt > 300: s[i] = True
        ongr = gr
    return s

@njit(cache=True)
def measure(t, la, lo, alt, a, b):
    """km heard, km in gaps over 10 minutes, seconds in gaps, highest point, longest gap"""
    h = 0.0; g = 0.0; gt = 0.0; top = -9999; lg = 0.0
    for i in range(a + 1, b):
        d = km(la[i - 1], lo[i - 1], la[i], lo[i]); dt = t[i] - t[i - 1]
        if dt > 600: g += d; gt += dt; lg = max(lg, d)
        else: h += d
        if alt[i] > top: top = alt[i]
    return h, g, gt, top, lg

HEX = None
def planes():
    out = {}
    for day in ("eve", "day"):
        for f in sorted(glob.glob(f"Work/{day}A*.parquet")):
            k = int(f[-11:-8]); T = pq.read_table(f).to_pydict()
            for ac, hx, ty, de, fg, ca in zip(T["ac"], T["hex"], T["type"], T["descr"], T["flags"], T["cat"]):
                o = out.setdefault(hx, {"type": "", "descr": "", "flags": 0, "cat": ""}); o[day] = (k, ac)
                o["type"] = ty or o["type"]; o["descr"] = de or o["descr"]; o["flags"] |= fg; o["cat"] = ca or o["cat"]
    return out

def block(job):
    b, items = job; parts = []; calls = []
    for day in ("eve", "day"):
        need = {}
        for gid, o in items:
            if day in o: need.setdefault(o[day][0], {})[o[day][1]] = gid
        for k, m in need.items():
            lo_, hi_ = min(m), max(m); T = pq.read_table(f"Work/{day}P{k:03d}.parquet", columns=COLS, filters=[("ac", ">=", lo_), ("ac", "<=", hi_)])
            ac = T["ac"].to_numpy(); mp = np.full(hi_ - lo_ + 1, -1, "i4")
            for x, g in m.items(): mp[x - lo_] = g
            gid = mp[ac - lo_]; ok = gid >= 0; parts.append([gid[ok]] + [T[c].to_numpy()[ok] for c in COLS[1:]])
            Q = pq.read_table(f"Work/{day}O{k:03d}.parquet", columns=["ac", "t", "call"], filters=[("ac", ">=", lo_), ("ac", "<=", hi_)])
            a2 = Q["ac"].to_numpy(); g2 = mp[a2 - lo_]; c2 = np.array(Q["call"].to_pylist(), dtype=object); t2 = Q["t"].to_numpy()
            ch = np.r_[True, (g2[1:] != g2[:-1]) | (c2[1:] != c2[:-1])] if len(a2) else np.zeros(0, bool)
            for g, tt, c in zip(g2[ch], t2[ch], c2[ch]):
                if g >= 0 and c: calls.append((g, tt, c))
    if not parts: return []
    G = [np.concatenate([p[i] for p in parts]) for i in range(len(COLS))]; o = np.lexsort((G[1], G[0])); gid, t, la, lo, alt, gs, trk, fl, src = [x[o] for x in G]
    cl = {}
    for g, tt, c in calls: cl.setdefault(g, []).append((tt, c))
    edge = np.r_[0, np.flatnonzero(gid[1:] != gid[:-1]) + 1, len(gid)]; rows = []; kp = np.zeros(len(gid), bool); leg = np.full(len(gid), -1, "i4"); info = dict(items)
    for a, z in zip(edge[:-1], edge[1:]):
        k, jumps = clean(t[a:z], la[a:z], lo[a:z], alt[a:z], gs[a:z]); idx = np.arange(a, z)[k]
        # a ground reading at flying speed is a mistake, so it becomes 'height unknown'
        al = alt[idx].copy(); al[(al == -9999) & (gs[idx] < 65535) & (gs[idx] > 1700)] = -32768
        # and some park with their transponder still saying 'airborne'. No aeroplane flies at 45 knots, or a light one at 28.
        slow = {"A2": 450, "A3": 450, "A4": 450, "A5": 450, "A1": 280, "A0": 280}.get(info[gid[a]]["cat"], 0)
        if slow: al[(gs[idx] < slow) & (al > -9999) & (al < 600)] = -9999
        alt[idx] = al
        T, A, O, H = t[idx], la[idx], lo[idx], al
        g = gid[a]; c = sorted(cl.get(g, [])); st0 = cut(T, A, O, H, gs[idx], fl[idx], info[g]["cat"] in ("A3", "A5"))
        # out of range for a while and back under another flight number means it landed somewhere nobody was listening
        if c:
            ct = np.array([x for x, _ in c])
            for i in np.flatnonzero(np.diff(T) > 900) + 1:
                q0 = np.searchsorted(ct, T[i - 1] + 1, "right") - 1; q1 = np.searchsorted(ct, T[i] + 600, "right") - 1
                if q0 >= 0 and q1 > q0 and c[q0][1] != c[q1][1]: st0[i] = True
                elif st0[i] and q0 >= 0 and H[i] > -9999 and H[i - 1] > -9999 and not (-300 < H[i] < 400 and -300 < H[i - 1] < 400):
                    # same flight number on both sides and up high on at least one of them, so it's one flight with a quiet stretch
                    if T[i] - T[i - 1] < 21600 and km(A[i - 1], O[i - 1], A[i], O[i]) / (T[i] - T[i - 1]) * 3600 > 150: st0[i] = False
        s = np.r_[np.flatnonzero(st0), len(idx)]
        for i0, i1 in zip(s[:-1], s[1:]):
            air = H[i0:i1] > -9999
            if air.sum() < 8 or T[i1 - 1] - T[i0] < 240: continue
            # stop at the last airborne point, plus the first one on the ground
            last = i0 + np.flatnonzero(air)[-1]; landed = last + 1 < i1 and T[last + 1] - T[last] < 900; end = last + 2 if landed else last + 1; took = i0 > 0 and H[i0 - 1] == -9999 and T[i0] - T[i0 - 1] < 300; st = i0 - 1 if took else i0
            h, gap, gapt, top, lg = measure(T, A, O, H, st, end)
            nm = [x for tt, x in c if T[st] - 120 <= tt <= T[end - 1]] or [x for tt, x in c if tt < T[st]][-1:]; L = len(rows)
            rows.append((b * 100000 + L, int(g), info[g]["type"], info[g]["descr"], info[g]["flags"], info[g]["cat"], nm[-1] if nm else "", float(T[st]), float(T[end - 1]), float(A[st]), float(O[st]), int(H[i0]) * 25, float(A[end - 1]), float(O[end - 1]), int(H[last]) * 25, bool(took), bool(landed), h, gap, gapt, lg, int(top) * 25, int(end - st), int(jumps)))
            leg[idx[st:end]] = L; kp[idx[st:end]] = True
    np.savez(f"Work/T{b:03d}.npz", leg=leg[kp], t=t[kp].astype("f4"), lat=la[kp], lon=lo[kp], alt=alt[kp], gs=gs[kp], trk=trk[kp], src=src[kp])
    return rows

if __name__ == "__main__":
    t0 = time.time(); P = planes(); H = sorted(P); print(len(H), "aircraft over the two days", flush=True)
    items = [(i, P[h]) for i, h in enumerate(H)]; jobs = [(b, items[i:i + 700]) for b, i in enumerate(range(0, len(items), 700))]
    if len(sys.argv) > 1: jobs = jobs[:int(sys.argv[1])]
    rows = []
    with Pool(2) as pool:
        for r in pool.imap_unordered(block, jobs): rows += r
    n = ["leg", "plane", "type", "descr", "flags", "cat", "call", "t0", "t1", "lat0", "lon0", "alt0", "lat1", "lon1", "alt1", "tookoff", "landed", "kmheard", "kmgap", "secgap", "longgap", "top", "points", "jumps"]
    pq.write_table(pa.table(dict(zip(n, map(list, zip(*rows))))), "Work/legs.parquet"); print(len(rows), "flights,", round(time.time() - t0), "s")
