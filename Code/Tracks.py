"""Thin every airline flight to the few points that hold its shape, for drawing in the browser."""
import duckdb, numpy as np, glob, sys, time
from numba import njit
R = 6371.0
TOL = float(sys.argv[1]) if len(sys.argv) > 1 else 5.0; HT = float(sys.argv[2]) if len(sys.argv) > 2 else 2500.0
F = duckdb.connect().execute("SELECT f.*, a.lat ola, a.lon olo, b.lat dla, b.lon dlo FROM 'Work/flights.parquet' f LEFT JOIN 'Work/ap.parquet' a ON a.id=f.o LEFT JOIN 'Work/ap.parquet' b ON b.id=f.d WHERE airline AND t1>0 AND t0<86400 ORDER BY leg").df()

@njit(cache=True)
def vec(la, lo):
    p = np.pi / 180; return np.cos(la * p) * np.cos(lo * p), np.cos(la * p) * np.sin(lo * p), np.sin(la * p)
@njit(cache=True)
def dist(a, b, c, d):
    p = np.pi / 180; x = np.sin((c - a) * p / 2) ** 2 + np.cos(a * p) * np.cos(c * p) * np.sin((d - b) * p / 2) ** 2; return 2 * R * np.arcsin(min(1.0, np.sqrt(x)))
@njit(cache=True)
def arc(la0, lo0, la1, lo1, f):
    x0, y0, z0 = vec(la0, lo0); x1, y1, z1 = vec(la1, lo1); w = np.arccos(max(-1.0, min(1.0, x0 * x1 + y0 * y1 + z0 * z1)))
    if w < 1e-6: return la0, lo0
    a = np.sin((1 - f) * w) / np.sin(w); b = np.sin(f * w) / np.sin(w); x = a * x0 + b * x1; y = a * y0 + b * y1; z = a * z0 + b * z1
    return np.degrees(np.arctan2(z, np.hypot(x, y))), np.degrees(np.arctan2(y, x))
@njit(cache=True)
def runs(t, la, lo):
    """A plane whose GPS was fooled shows up in two places. Keep the longest chain that one plane could have flown."""
    n = len(t); br = [0]
    for i in range(1, n):
        if dist(la[i - 1], lo[i - 1], la[i], lo[i]) > 4 and dist(la[i - 1], lo[i - 1], la[i], lo[i]) / max(t[i] - t[i - 1], 1.0) * 3600 > 1350: br.append(i)
    br.append(n); k = len(br) - 1; keep = np.ones(n, np.bool_)
    if k == 1: return keep
    big = 0
    for j in range(k):
        if br[j + 1] - br[j] > br[big + 1] - br[big]: big = j
    keep[:] = False; keep[br[big]:br[big + 1]] = True; i = br[big]
    for j in range(big - 1, -1, -1):
        e = br[j + 1] - 1
        if dist(la[e], lo[e], la[i], lo[i]) / max(t[i] - t[e], 1.0) * 3600 < 1200: keep[br[j]:br[j + 1]] = True; i = br[j]
    i = br[big + 1] - 1
    for j in range(big + 1, k):
        b = br[j]
        if dist(la[i], lo[i], la[b], lo[b]) / max(t[b] - t[i], 1.0) * 3600 < 1200: keep[br[j]:br[j + 1]] = True; i = br[j + 1] - 1
    return keep
@njit(cache=True)
def thin(t, la, lo, h, tol, hole):
    """Douglas-Peucker on a sphere, with time, so a plane is never more than tol km from where it really was at that second."""
    n = len(t); keep = np.zeros(n, np.bool_); keep[0] = keep[-1] = True; st = [(0, 0)]; st.pop(); a = 0
    # both sides of a stretch nobody heard always stay
    for i in range(n - 1):
        if hole[i]: keep[i] = keep[i + 1] = True; st.append((a, i)); a = i + 1
    st.append((a, n - 1))
    while st:
        a, b = st.pop()
        if b - a < 2: continue
        x0, y0, z0 = vec(la[a], lo[a]); x1, y1, z1 = vec(la[b], lo[b]); T = max(t[b] - t[a], 1e-3); m = -1.0; mi = -1
        for i in range(a + 1, b):
            f = (t[i] - t[a]) / T; x, y, z = vec(la[i], lo[i]); X = x0 + (x1 - x0) * f; Y = y0 + (y1 - y0) * f; Z = z0 + (z1 - z0) * f; q = np.sqrt(X * X + Y * Y + Z * Z)
            d = R * np.sqrt((x - X / q) ** 2 + (y - Y / q) ** 2 + (z - Z / q) ** 2); dh = abs(h[i] - (h[a] + (h[b] - h[a]) * f)) / HT
            d = max(d / tol, dh)
            if d > m: m = d; mi = i
        if m > 1.0: keep[mi] = True; st.append((a, mi)); st.append((mi, b))
    return keep

def build():
    t0 = time.time(); blocks = {}; 
    for i, l in enumerate(F.leg.values): blocks.setdefault(l // 100000, []).append((l % 100000, i))
    out = [None] * len(F); C = {k: F[k].values for k in ["how0", "how1", "o", "d", "ola", "olo", "dla", "dlo"]}
    for b, items in blocks.items():
        z = np.load(f"Work/T{b:03d}.npz"); leg = z["leg"]; T, A, O, H = z["t"].astype("f8"), z["lat"].astype("f8"), z["lon"].astype("f8"), z["alt"].astype("f8") * 25
        e = np.flatnonzero(np.r_[True, leg[1:] != leg[:-1], True]); where = {leg[s]: (s, x) for s, x in zip(e[:-1], e[1:])}
        for l, i in items:
            s, x = where[l]; t, la, lo, h = T[s:x], A[s:x], O[s:x], H[s:x].copy(); h[h < -5000] = np.nan
            if np.isnan(h).all(): h[:] = 30000
            else: q = np.arange(len(h)); g = ~np.isnan(h); h = np.interp(q, q[g], h[g])
            k = runs(t, la, lo); t, la, lo, h = t[k], la[k], lo[k], h[k]
            if len(t) < 5: continue
            hole = np.r_[(np.diff(t) > 600) & (np.hypot(np.diff(la), np.diff(lo) * np.cos(np.radians(la[1:]))) * 111.2 > 60), False]
            k = thin(t, la, lo, h, TOL, hole); t, la, lo, h, hole = t[k], la[k], lo[k], np.maximum(h[k], 0), hole[k]; P = []
            def leap(ta, a, oa, ha, tb, b_, ob, hb, seen):
                d = dist(a, oa, b_, ob); n = max(1, int(np.ceil(d / 330)))
                for j in range(1, n): f = j / n; y, x_ = arc(a, oa, b_, ob, f); P.append((ta + (tb - ta) * f, y, x_, ha + (hb - ha) * f, seen))
            if C["how0"][i] == 2:
                d = dist(C["ola"][i], C["olo"][i], la[0], lo[0]); ts = t[0] - d / 820 * 3600 - 420
                P.append((ts, C["ola"][i], C["olo"][i], 0.0, 0)); 
                if d > 400: y, x_ = arc(C["ola"][i], C["olo"][i], la[0], lo[0], 200 / d); P.append((ts + 1100, y, x_, 33000.0, 0)); leap(ts + 1100, y, x_, 33000.0, t[0], la[0], lo[0], h[0], 0)
            for j in range(len(t)):
                gap = bool(hole[j])
                P.append((t[j], la[j], lo[j], h[j], 0 if gap else 1))
                if j + 1 < len(t): leap(t[j], la[j], lo[j], h[j], t[j + 1], la[j + 1], lo[j + 1], h[j + 1], 0 if gap else 1)
            if t[-1] > 86400 - 420 and h[-1] > 6000 and C["how1"][i] != 2:     # still flying when the day's record ends
                P[-1] = (*P[-1][:4], 1); P.append((86460.0, la[-1], lo[-1], h[-1], 1))
            if C["how1"][i] == 2:
                d = dist(la[-1], lo[-1], C["dla"][i], C["dlo"][i]); te = t[-1] + d / 820 * 3600 + 420; P[-1] = (*P[-1][:4], 0)
                if d > 400: y, x_ = arc(la[-1], lo[-1], C["dla"][i], C["dlo"][i], 1 - 220 / d); leap(t[-1], la[-1], lo[-1], h[-1], te - 1200, y, x_, 33000.0, 0); P.append((te - 1200, y, x_, 33000.0, 0))
                P.append((te, C["dla"][i], C["dlo"][i], 0.0, 0))
            out[i] = np.array(P)
    n = sum(len(p) for p in out if p is not None); print(sum(p is not None for p in out), "flights", n, "points", round(time.time() - t0), "s"); return out

if __name__ == "__main__":
    out = build(); ok = [i for i, p in enumerate(out) if p is not None]; P = np.concatenate([out[i] for i in ok]); n = np.array([len(out[i]) for i in ok])
    np.savez("Work/tracks.npz", P=P.astype("f4"), n=n, idx=np.array(ok), leg=F.leg.values[ok])
