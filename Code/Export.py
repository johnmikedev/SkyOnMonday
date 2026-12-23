"""Everything the page needs, as small binary files. Run after Tracks.py."""
import csv, duckdb, glob, json, numpy as np
from Pack import save, two, hv, arc, R, OUT
c = duckdb.connect(); S = {}
# ---- tracks ---------------------------------------------------------------
z = np.load("Work/tracks.npz"); P = z["P"].astype("f8"); n = z["n"]; idx = z["idx"]; st = np.r_[0, np.cumsum(n)]
F = c.execute("SELECT * FROM 'Work/flights.parquet' WHERE airline AND t1>0 AND t0<86400 ORDER BY leg").df().iloc[idx].reset_index(drop=True)
rng = np.random.default_rng(21); order = rng.permutation(len(n)); used = np.unique(np.r_[F.o.values[F.o.values >= 0], F.d.values[F.d.values >= 0]])
rj = json.load(open("Raw/routes.json")); ap = c.execute("SELECT * FROM 'Work/ap.parquet' ORDER BY id").df()
place = {}; plist = []
def add(key, iata, city, country, la, lo):
    if key not in place: place[key] = len(plist); plist.append([iata, city, country, round(la, 3), round(lo, 3)])
    return place[key]
nice = {k: (a["city_name"], a["country"]) for k, a in rj.items()}
for i in used:
    r = ap.iloc[i]; k = r.iata or r.icao; ci, co = nice.get(r.iata, (str(r.city if r.city is not None else r["name"]).split("(")[0].strip(), r.country)); add(k, r.iata, ci, co, r.lat, r.lon)
idof = {i: place[(ap.iata.values[i] or ap.icao.values[i])] for i in used}
CH = 6; parts = np.array_split(order, CH); air = sorted(set(F.call.str[:3])); ai = {a: i for i, a in enumerate(air)}; total = 0
for k, ids in enumerate(parts):
    N, la, lo, tt, hh, sn, first = [], [], [], [], [], [], []
    for i in ids:
        p = P[st[i]:st[i + 1]]; keep = np.ones(len(p), bool)
        # points the browser can work out for itself (steps along a great circle) aren't sent
        t = p[:, 0]
        if t[0] < 0:
            j = max(int(np.searchsorted(t, 0.0, "right")) - 1, 0)
            if j + 1 < len(p): f = (0 - t[j]) / max(t[j + 1] - t[j], 1e-6); a, b = arc(p[j, 1], p[j, 2], p[j + 1, 1], p[j + 1, 2], f); p = np.vstack([[0, a, b, p[j, 3] + (p[j + 1, 3] - p[j, 3]) * f, p[j, 4]], p[j + 1:]])
        t = p[:, 0]
        if t[-1] > 86400:
            j = int(np.searchsorted(t, 86400.0, "right")) - 1
            if j >= 0 and j + 1 < len(p): f = (86400 - t[j]) / max(t[j + 1] - t[j], 1e-6); a, b = arc(p[j, 1], p[j, 2], p[j + 1, 1], p[j + 1, 2], f); p = np.vstack([p[:j + 1], [86400, a, b, p[j, 3] + (p[j + 1, 3] - p[j, 3]) * f, p[j, 4]]])
        # drop great circle steps: same 'heard' state, evenly on the arc between neighbours that stay
        if len(p) > 2:
            sg = np.full(len(p), True); a = 0
            for j in range(1, len(p) - 1):
                if p[j, 4] == p[a, 4] and p[j - 1, 4] == p[j, 4]:
                    fr = (p[j, 0] - p[a, 0]) / max(p[j + 1, 0] - p[a, 0], 1e-6); y, x = arc(p[a, 1], p[a, 2], p[j + 1, 1], p[j + 1, 2], fr)
                    if hv(y, x, p[j, 1], p[j, 2]) < 2.0 and abs(p[a, 3] + (p[j + 1, 3] - p[a, 3]) * fr - p[j, 3]) < 1500 and all(hv(*arc(p[a, 1], p[a, 2], p[j + 1, 1], p[j + 1, 2], (p[m, 0] - p[a, 0]) / max(p[j + 1, 0] - p[a, 0], 1e-6)), p[m, 1], p[m, 2]) < 3.0 for m in range(a + 1, j)): sg[j] = False; continue
                a = j
            p = p[sg]
        if len(p) < 2: p = np.vstack([p, p[-1:]])[:2]
        m = len(p); N.append(m); q = np.round(p[:, 1] / 90 * 32767).astype("i8"); w = np.round(p[:, 2] / 180 * 32767).astype("i8"); u = np.clip(np.round(p[:, 0] / 86400 * 65535), 0, 65535).astype("i8"); h = np.clip(np.round(p[:, 3] / 200), 0, 255).astype("i8")
        la.append(np.diff(q, prepend=0)); lo.append(np.diff(w, prepend=0)); tt.append(np.diff(u, prepend=0)); hh.append(np.diff(h, prepend=0)); sn.append(p[:, 4])
    N = np.array(N); total += N.sum(); la, lo, tt, hh, sn = map(np.concatenate, (la, lo, tt, hh, sn)); o = np.array([idof.get(x, 65535) for x in F.o.values[ids]]); d = np.array([idof.get(x, 65535) for x in F.d.values[ids]])
    raw = np.array([len(ids), N.sum()], "<u4").tobytes() + two(N) + two(la) + two(lo) + two(tt) + (hh & 255).astype("u1").tobytes() + np.packbits(sn.astype(bool)).tobytes() + two(o) + two(d) + two([ai[x[:3]] for x in F.call.values[ids]])
    save(f"Day{k}", raw);
print("points sent", total, "for", len(order), "flights")

# ---- every scheduled route, whether anyone heard it or not ----------------
pairs = set()
for k, a in rj.items():
    if not a.get("latitude"): continue
    i = add(k, k, a["city_name"], a["country"], float(a["latitude"]), float(a["longitude"]))
    for r in a["routes"]:
        b = rj.get(r["iata"])
        if b and b.get("latitude"): j = add(r["iata"], r["iata"], b["city_name"], b["country"], float(b["latitude"]), float(b["longitude"])); pairs.add((min(i, j), max(i, j)))
seen = {(min(idof[a], idof[b]), max(idof[a], idof[b])) for a, b in zip(F.o.values, F.d.values) if a >= 0 and b >= 0 and a != b}
pr = np.array(sorted(pairs)); hs = np.array([tuple(x) in seen for x in pr]); save("Routes", np.array([len(pr)], "<u4").tobytes() + two(pr[:, 0]) + two(pr[:, 1]) + np.packbits(hs).tobytes()); S["pairs"] = len(pr); S["pairsHeard"] = int(hs.sum())
an = {}
for f in glob.glob("Raw/VRS/airlines/schema-01/**/*.csv", recursive=True):
    for r in csv.DictReader(open(f, encoding="utf-8-sig")): an[r.get("ICAO") or r.get("Code")] = r["Name"]
zone = {k: a.get("timezone") for k, a in rj.items() if a.get("timezone")}; zones = sorted(set(zone.values())); la, lo = np.array([p[3] for p in plist]), np.array([p[4] for p in plist]); known = np.array([p[0] in zone for p in plist])
for i, p in enumerate(plist): p.append(zones.index(zone[p[0]] if known[i] else zone[plist[np.flatnonzero(known)[hv(la[i], lo[i], la[known], lo[known]).argmin()]][0]]))
with open(f"{OUT}/Places.json", "w") as fh:   # one place per line, so it can be read and checked
    fh.write('{"places":[\n' + ",\n".join(json.dumps(x, ensure_ascii=False, separators=(",", ":")) for x in plist) + '\n],\n"zones":' + json.dumps(zones, separators=(",", ":")) + ',\n"airlines":' + json.dumps([an.get(a, a) for a in air], ensure_ascii=False, separators=(",", ":")) + "}\n")
json.dump(S, open("Work/export.json", "w"))
