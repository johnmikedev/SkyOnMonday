"""Every arrival and departure within 75 km of a big airport, thinned to 120 m, in metres east and north of the runways."""
import duckdb, numpy as np, glob, gzip, json, sys
from numba import njit
WANT = sys.argv[1].split(",") if __name__ == "__main__" and len(sys.argv) > 1 else "LHR,ORD,DFW,DEN,ATL,JFK,CDG,AMS,MAD,HND,BKK,KUL,SIN,SYD,JNB,GRU".split(",")
R0 = 75.0; c = duckdb.connect()
ap = {r[0]: r for r in c.execute(f"SELECT iata,lat,lon,elev,id,city,name FROM 'Work/ap.parquet' WHERE iata IN {tuple(WANT)}").fetchall()}
F = c.execute("SELECT leg,o,d,t0,t1 FROM 'Work/flights.parquet' WHERE airline AND t1>0 AND t0<86400").df(); od = {l: (a, b) for l, a, b in zip(F.leg, F.o, F.d)}

@njit(cache=True)
def thin(x, y, z, t, tol):
    n = len(t); k = np.zeros(n, np.bool_); k[0] = k[-1] = True; st = [(0, n - 1)]
    while st:
        a, b = st.pop()
        if b - a < 2: continue
        dx, dy, dz = x[b] - x[a], y[b] - y[a], z[b] - z[a]; L = dx * dx + dy * dy + dz * dz + 1e-9; m = -1.0; mi = -1
        for i in range(a + 1, b):
            f = max(0.0, min(1.0, ((x[i] - x[a]) * dx + (y[i] - y[a]) * dy + (z[i] - z[a]) * dz) / L)); d = np.sqrt((x[i] - x[a] - f * dx) ** 2 + (y[i] - y[a] - f * dy) ** 2 + (z[i] - z[a] - f * dz) ** 2)
            if d > m: m = d; mi = i
        if m > tol: k[mi] = True; st.append((a, mi)); st.append((mi, b))
    return k

got = {k: [] for k in WANT}
for f in sorted(glob.glob("Work/T*.npz")):
    b = int(f[-7:-4]); z = np.load(f); leg, la, lo, al, t = z["leg"], z["lat"], z["lon"], z["alt"].astype("f4") * 25, z["t"]
    for k in WANT:
        _, A, O, E, ID, *_ = ap[k]; x = (lo - O) * 111.32 * np.cos(np.radians(A)); y = (la - A) * 111.13
        m = (x * x + y * y < R0 * R0) & (al < 24000) & (al > -3000) & (t > 0) & (t < 86400)
        if not m.any(): continue
        L = leg[m]; X, Y, H, T = x[m], y[m], np.maximum(al[m] - E, 0) * 0.0003048, t[m]; e = np.flatnonzero(np.r_[True, L[1:] != L[:-1], True])
        for a, q in zip(e[:-1], e[1:]):
            r = od.get(b * 100000 + int(L[a]))
            if r is None or q - a < 8 or ID not in r: continue
            arr = r[1] == ID; x_, y_, h_, t_ = X[a:q].astype("f8"), Y[a:q].astype("f8"), H[a:q].astype("f8"), T[a:q].astype("f8")
            if r[0] == r[1] or np.diff(t_).max() > 240: continue
            near = np.hypot(x_[-1], y_[-1]) if arr else np.hypot(x_[0], y_[0])
            if near > 12: continue
            # height counts five times, because that's how it's drawn
            s = thin(x_, y_, h_ * 5, t_, 0.18); got[k].append((arr, x_[s], y_[s], h_[s], t_[s]))
if __name__ == "__main__":
    import cv2
    S = 330; sheet = np.zeros(((len(WANT) + 7) // 8 * S, 8 * S, 3), "f4"); info = {}
    for i, k in enumerate(WANT):
        g = got[k]; na = sum(a for a, *_ in g); pts = sum(len(x) for _, x, *_ in g); info[k] = (len(g), na, pts); lay = np.zeros((S, S, 3), "f4")
        for arr, x, y, h, t in g:
            q = np.zeros((S, S), "u1"); cv2.polylines(q, [np.c_[(x / R0 + 1) * S / 2 * 16, (1 - y / R0) * S / 2 * 16].astype("i4")], False, 255, 1, cv2.LINE_AA, 4); lay += q[..., None] / 255 * np.array([1.0, .62, .2] if not arr else [.35, .75, 1.0], "f4") * 60 / max(len(g), 200)
        yy, xx = divmod(i, 8); sheet[yy * S:(yy + 1) * S, xx * S:(xx + 1) * S] = lay
    print(info); cv2.imwrite("/tmp/prints.png", ((1 - np.exp(-sheet * 1.6)) * 255).astype("u1")[..., ::-1])
