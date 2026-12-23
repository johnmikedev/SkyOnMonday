"""Wind, lost GPS, airport close-ups, the long way round, and the numbers quoted in the text."""
import duckdb, numpy as np, json, h3, sys, pandas as pd
from Pack import save, two, hv, OUT
c = duckdb.connect(); c.execute("SET threads=2; SET memory_limit='4GB'"); what = sys.argv[1:] or ["wind", "gps", "prints", "long"]

if "wind" in what:
    # One reading per plane per 2 degree square, so a plane that reports often doesn't count twice. Then smooth a little.
    q = c.execute("""WITH o AS (SELECT ac, floor(lat/2) y, floor(lon/2) x, median(ws::INT) ws, median(wd::INT) wd, avg(ws*sin(radians(wd))) s, avg(ws*cos(radians(wd))) k, max(ws)-min(ws) sp FROM 'Work/dayO*.parquet' WHERE ws BETWEEN 0 AND 260 AND alt BETWEEN 1200 AND 1680 GROUP BY 1,2,3 HAVING count(*)>=2)
      SELECT y, x, count(*) n, median(ws) ws, median(-s) u, median(-k) v FROM o WHERE sp<90 GROUP BY 1,2""").df()
    G = np.zeros((90, 180, 3)); 
    for y, x, n, u, v in zip(q.y, q.x, q.n, q.u, q.v): w = min(n, 12); G[int(y) + 45, int(x) + 90] = (w, u * w, v * w)
    out = np.zeros((90, 180, 3)); rad = 3
    for y in range(90):
        la = (y - 45) * 2 + 1; sx = max(1, int(round(rad / max(np.cos(np.radians(la)), .2))))
        for x in range(180):
            W = U = V = 0.0
            for dy in range(-rad, rad + 1):
                yy = y + dy
                if not 0 <= yy < 90: continue
                for dx in range(-sx, sx + 1):
                    d2 = dy * dy + (dx * np.cos(np.radians(la))) ** 2
                    if d2 > rad * rad: continue
                    g = np.exp(-d2 / 2.2); a = G[yy, (x + dx) % 180]; W += a[0] * g; U += a[1] * g; V += a[2] * g
            if W > 1.2: out[y, x] = (min(W, 40) / 40, U / W, V / W)
    raw = (np.clip(out[..., 0] * 255, 0, 255)).astype("u1").tobytes() + np.clip(np.round(out[..., 1] / 2), -127, 127).astype("i1").tobytes() + np.clip(np.round(out[..., 2] / 2), -127, 127).astype("i1").tobytes(); save("Wind", raw)
    sp = np.hypot(out[..., 1], out[..., 2]); y, x = np.unravel_index(sp.argmax(), sp.shape); print("strongest smoothed", round(sp.max()), "kt at", (y - 45) * 2 + 1, (x - 90) * 2 + 1, "| cells", (out[..., 0] > 0).sum())
    print(c.execute("SELECT count(*), count(DISTINCT ac) FROM 'Work/dayO*.parquet' WHERE ws BETWEEN 0 AND 260 AND alt BETWEEN 1200 AND 1680").fetchall())
    print(q.sort_values("ws", ascending=False)[q.n >= 20].head(5).to_string())

if "gps" in what:
    s = pd.read_parquet("Work/gps4.parquet"); s = s[(s.share > .02) & (s.planes >= 5)]; pts = []
    for h in s.cell: b = h3.cell_to_boundary(h3.int_to_str(int(h))); b = (list(b) + [b[-1]] * 6)[:6]; pts += [v for ll in b for v in ll]
    pts = np.array(pts).reshape(-1, 2); raw = np.array([len(s)], "<u4").tobytes() + np.round(pts[:, 0] / 90 * 32767).astype("<i2").tobytes() + np.round(pts[:, 1] / 180 * 32767).astype("<i2").tobytes() + (s.share.values * 255).round().astype("u1").tobytes() + np.minimum(s.planes.values, 65535).astype("<u2").tobytes() + s.lost.values.astype("<u2").tobytes(); save("Gps", raw); print("columns", len(s))

if "prints" in what:
    import Prints; info = {}
    for k in Prints.WANT:
        g = Prints.got[k]; g.sort(key=lambda r: r[4][0]); N = np.array([len(r[1]) for r in g]); q = lambda i, m: np.concatenate([np.diff(np.round(r[i] * m).astype("i8"), prepend=0) for r in g])
        # 5 m steps would be wasted on a phone, 20 m is plenty
        save(f"Air{k}", np.array([len(g), N.sum()], "<u4").tobytes() + two(N) + np.packbits([r[0] for r in g]).tobytes() + two(q(1, 50)) + two(q(2, 50)) + two(q(3, 50)) + two(q(4, 65535 / 86400)))
        a = Prints.ap[k]; info[k] = {"city": a[5], "name": a[6], "lat": round(a[1], 4), "lon": round(a[2], 4), "arr": int(sum(r[0] for r in g)), "dep": int(sum(not r[0] for r in g))}
    json.dump(info, open("Work/prints.json", "w")); print(json.dumps(info))

if "long" in what:
    z = np.load("Work/tracks.npz"); P = z["P"]; n = z["n"]; st = np.r_[0, np.cumsum(n)]
    F = c.execute("SELECT f.call, f.how0, f.how1, f.t0, f.t1, a.iata oi, b.iata di FROM 'Work/flights.parquet' f LEFT JOIN 'Work/ap.parquet' a ON a.id=f.o LEFT JOIN 'Work/ap.parquet' b ON b.id=f.d WHERE airline AND t1>0 AND t0<86400 ORDER BY leg").df(); out = []
    for call, o, d in [("JAL48", "HEL", "HND"), ("JAL47", "HND", "HEL"), ("FIN61", "HEL", "HND"), ("FIN62", "HND", "HEL"), ("FIN87", "HEL", "PVG"), ("DKH1608", "HEL", "PVG"), ("BAW7", "LHR", "HND"), ("BAW8", "HND", "LHR"), ("AFR279", "HND", "CDG"), ("LOT80", "NRT", "WAW")]:
        for i in np.flatnonzero((F.call == call) & (F.oi == o) & (F.di == d)):
            p = P[st[i]:st[i + 1]]; km = hv(p[:-1, 1], p[:-1, 2], p[1:, 1], p[1:, 2]); print(call, o, d, F.how0[i], F.how1[i], "from %.2f to %.2f h, %.1f h, %d km" % (p[0, 0] / 3600, p[-1, 0] / 3600, (p[-1, 0] - p[0, 0]) / 3600, km.sum()), "| wheels %.2f h" % ((F.t1[i] - F.t0[i]) / 3600))
            out.append({"call": call, "o": o, "d": d, "p": [[round(float(a[0])), round(float(a[1]), 2), round(float(a[2]), 2), int(a[3] / 100), int(a[4])] for a in p]})
    json.dump(out, open(f"{OUT}/Long.json", "w"), separators=(",", ":"))
