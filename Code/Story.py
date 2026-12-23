"""Every number the page quotes, in one place."""
import duckdb, numpy as np, json
from Pack import hv, arc
c = duckdb.connect(); z = np.load("Work/tracks.npz"); P = z["P"].astype("f8"); n = z["n"]; f = np.repeat(np.arange(len(n)), n); s = f[1:] == f[:-1]; a, b = P[:-1][s], P[1:][s]; S = {}
d = hv(a[:, 1], a[:, 2], b[:, 1], b[:, 2]); T0, T1 = np.clip(a[:, 0], 0, 86400), np.clip(b[:, 0], 0, 86400); w = np.where(b[:, 0] > a[:, 0], (T1 - T0) / np.maximum(b[:, 0] - a[:, 0], 1e-6), 0); heard = a[:, 4] > 0
S["flights"] = int(len(n)); S["planes"] = c.execute("SELECT count(DISTINCT plane) FROM 'Work/flights.parquet' WHERE airline AND t1>0 AND t0<86400").fetchone()[0]
# km that were heard come straight from the raw positions, km that weren't are the shortest line across the gap
import glob
ok = c.execute("SELECT leg FROM 'Work/FlightsLeg.parquet'").fetchnumpy()["leg"]; raw = 0.0
for g in sorted(glob.glob("Work/T*.npz")):
    q = np.load(g); leg = q["leg"].astype("i8") + int(g[-7:-4]) * 100000; t = q["t"].astype("f8"); k = (leg[1:] == leg[:-1]) & np.isin(leg[1:], ok) & (t[1:] > 0) & (t[:-1] < 86400) & (np.diff(t) <= 600)
    m = hv(q["lat"][:-1].astype("f8"), q["lon"][:-1].astype("f8"), q["lat"][1:].astype("f8"), q["lon"][1:].astype("f8")); raw += m[k & (m / np.maximum(np.diff(t), 1) * 3600 < 1500)].sum()
S["kmHeard"] = round(raw / 1e6, 1); S["km"] = round(raw / 1e6 + (d * w)[~heard].sum() / 1e6, 1)
st = np.r_[0, np.cumsum(n)[:-1]]; t0, t1 = np.minimum.reduceat(P[:, 0], st), np.maximum.reduceat(P[:, 0], st); m = np.array([((t0 <= x * 60) & (t1 >= x * 60)).sum() for x in range(1440)])
S["up"] = [int(v) for v in m[::10]]; S["upTop"] = int(m.max()); S["peak"] = int(m.max()); S["peakAt"] = "%02d:%02d" % divmod(int(m.argmax()), 60); S["low"] = int(m[:1380].min()); S["lowAt"] = "%02d:%02d" % divmod(int(m[:1380].argmin()), 60)
x = ((a[:, 2] < -30) != (b[:, 2] < -30)) & (abs(b[:, 2] - a[:, 2]) < 60); q = (-30 - a[x, 2]) / (b[x, 2] - a[x, 2]); y = a[x, 1] + (b[x, 1] - a[x, 1]) * q; t = a[x, 0] + (b[x, 0] - a[x, 0]) * q; e = b[x, 2] > a[x, 2]; ok = (y > 35) & (y < 67) & (t >= 0) & (t < 86400); h = (t[ok] // 1800).astype(int)
E, W = np.bincount(h[e[ok]], minlength=48), np.bincount(h[~e[ok]], minlength=48); S["east"], S["west"] = E.tolist(), W.tolist(); S["tideTop"] = int((E + W).max()); S["atlantic"] = int(ok.sum()); S["eastNight"] = [int(E[4:14].sum()), int(W[4:14].sum())]; S["westDay"] = [int(W[24:34].sum()), int(E[24:34].sum())]
r = c.execute("SELECT count(*), count(DISTINCT ac) FROM 'Work/dayO*.parquet' WHERE ws BETWEEN 0 AND 260 AND alt BETWEEN 1200 AND 1680").fetchone(); S["windReports"], S["windPlanes"] = r
r = c.execute("SELECT count(*), count(DISTINCT ac) FROM 'Work/dayP*.parquet'").fetchone(); S["points"], S["heardAircraft"] = r
json.dump(S, open("Work/story.json", "w")); json.dump({k: S[k] for k in ("up", "upTop", "east", "west", "tideTop")}, open("docs/Data/Story.json", "w"), separators=(",", ":")); print({k: v for k, v in S.items() if not isinstance(v, list) or len(v) < 4})
