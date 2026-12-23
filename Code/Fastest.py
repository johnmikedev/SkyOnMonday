"""The fastest airliners over the ground. A flight only counts when the speed it reported and the speed worked out from where it was agree,
and only if its position never jumped. One plane over Romania seemed to do 1,353 km/h, but its GPS had been fooled and put it in Hungary."""
import duckdb, numpy as np, glob
c = duckdb.connect(); F = c.execute("SELECT f.leg, number, coalesce(aircraft, '') AS aircraft, coalesce(origin, '') AS origin, coalesce(destination, '') AS destination FROM 'Work/FlightsLeg.parquet' f JOIN 'Work/legs.parquet' l USING (leg) WHERE l.jumps = 0").df().set_index("leg"); out = []
for f in sorted(glob.glob("Work/T*.npz")):
    b = int(f[-7:-4]); z = np.load(f); leg = z["leg"]; gs = z["gs"].astype("f4") / 10; t = z["t"].astype("f8"); la, lo = np.radians(z["lat"].astype("f8")), np.radians(z["lon"].astype("f8")); m = (gs > 600) & (gs < 900) & (t > 0) & (t < 86400) & (z["alt"] > 1000)
    for L in np.unique(leg[m]):
        g = b * 100000 + int(L)
        if g not in F.index: continue
        i = np.flatnonzero((leg == L) & m); best = 0
        if len(i) < 8: continue
        for s in range(len(i) - 4):
            j = np.searchsorted(t[i], t[i[s]] + 240)             # at least four minutes of flying
            if j >= len(i): break
            p, q = i[s], i[j]
            if t[q] - t[p] > 600: continue
            v = 2 * 6371.0088 * np.arcsin(np.sqrt(np.sin((la[q] - la[p]) / 2) ** 2 + np.cos(la[p]) * np.cos(la[q]) * np.sin((lo[q] - lo[p]) / 2) ** 2)) / (t[q] - t[p]) * 3600; said = np.median(gs[i[s]:i[j] + 1]) * 1.852
            if v > best and abs(v / said - 1) < 0.02: best = v; w = (said, t[p], np.degrees(la[p]), np.degrees(lo[p]))
        if best > 1200: r = F.loc[g]; out.append((r.number, r.aircraft, r.origin, r.destination, round(best), round(w[0]), "%02d:%02d" % divmod(int(w[1] // 60), 60), round(w[2], 1), round(w[3], 1)))
out.sort(key=lambda r: -r[4]); c.execute("CREATE TABLE t(flight VARCHAR, aircraft VARCHAR, origin VARCHAR, destination VARCHAR, kmh_from_positions INT, kmh_it_reported INT, at_utc VARCHAR, lat DOUBLE, lon DOUBLE)"); c.executemany("INSERT INTO t VALUES (?,?,?,?,?,?,?,?,?)", out[:50]); c.execute("COPY t TO 'Outputs/FastestFlights.csv' (HEADER)"); print(out[:4])
