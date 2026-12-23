"""Give every flight a start and an end airport, from its own track first and from its flight number second."""
import duckdb, numpy as np, glob, re, csv
from scipy.spatial import cKDTree
c = duckdb.connect(); c.execute("SET threads=2")
ap = c.execute("""SELECT ident, coalesce(iata_code,'') iata, coalesce(icao_code, gps_code, ident) icao, name, municipality city, iso_country country, continent, latitude_deg lat, longitude_deg lon,
  coalesce(elevation_ft,0) elev, type, scheduled_service sched FROM read_csv('Raw/airports.csv') WHERE type IN ('large_airport','medium_airport','small_airport') AND (type<>'small_airport' OR scheduled_service)""").df()
xyz = lambda la, lo: np.c_[np.cos(np.radians(la)) * np.cos(np.radians(lo)), np.cos(np.radians(la)) * np.sin(np.radians(lo)), np.sin(np.radians(la))] * 6371.0
L = c.execute("SELECT leg,type,flags,cat,call,t0,t1,lat0,lon0,alt0,tookoff,lat1,lon1,alt1,landed,kmheard,kmgap,secgap,longgap,top,plane,descr,points FROM 'Work/legs.parquet' WHERE t1>t0").df()
w = np.where(ap.type == "large_airport", 0.0, np.where(ap.sched, 1.5, 4.0))   # a busy airport wins a near tie with a small one
tree = cKDTree(xyz(ap.lat, ap.lon))
def near(la, lo, alt, ground):
    d, i = tree.query(xyz(la, lo), k=4); s = d + w[i]; j = s.argmin(1); r = np.arange(len(la)); d, i = d[r, j], i[r, j]; up = np.maximum(alt - ap.elev.values[i], 0)
    ok = (ground & (d < 12)) | (~ground & (up < 5000) & (d < 9 + up / 200))
    return np.where(ok, i, -1)
a0 = near(L.lat0.values, L.lon0.values, L.alt0.values, L.tookoff.values); a1 = near(L.lat1.values, L.lon1.values, L.alt1.values, L.landed.values)
by = {k: i for i, k in enumerate(ap.icao)}; by.update({k: i for i, k in enumerate(ap.ident) if k not in by})
routes = {}
for f in glob.glob("Raw/VRS/routes/schema-01/*/*.csv"):
    for r in csv.DictReader(open(f, encoding="utf-8-sig")): routes[r["Callsign"]] = r["AirportCodes"].split("-")
air = L.call.str.match(r"^[A-Z]{3}[0-9]").values; how0 = np.where(a0 >= 0, 1, 0); how1 = np.where(a1 >= 0, 1, 0); hav = lambda i, la, lo: 12742 * np.arcsin(np.sqrt(np.sin(np.radians(ap.lat.values[i] - la) / 2) ** 2 + np.cos(np.radians(la)) * np.cos(np.radians(ap.lat.values[i])) * np.sin(np.radians(ap.lon.values[i] - lo) / 2) ** 2))
hit = clash = 0
for k in np.flatnonzero(air & ((a0 < 0) | (a1 < 0))):
    m = re.match(r"^([A-Z]{3})0*([0-9]+[A-Z]*)$", L.call.values[k]); r = routes.get(m.group(1) + m.group(2)) if m else None
    if not r: continue
    q = [by.get(x, -1) for x in r]
    if min(q) < 0: continue
    if a0[k] >= 0:
        if a0[k] in q[:-1]: a1[k] = q[q.index(a0[k]) + 1]; how1[k] = 2; hit += 1
        else: clash += 1
    elif a1[k] >= 0:
        if a1[k] in q[1:]: a0[k] = q[q.index(a1[k], 1) - 1]; how0[k] = 2; hit += 1
        else: clash += 1
    elif len(q) == 2: a0[k], a1[k] = q; how0[k] = how1[k] = 2; hit += 1
print("filled from the flight number", hit, "| number says something else", clash)
L["o"] = a0; L["d"] = a1; L["how0"] = how0; L["how1"] = how1; # An airline flight here means a flight number, an airliner or a freighter, and an owner who hasn't asked for privacy.
BIG = set("""A124 A140 A148 A158 A19N A20N A21N A306 A30B A310 A318 A319 A320 A321 A332 A333 A337 A338 A339 A342 A343 A345 A346 A359 A35K A388 A3ST AJ27 AN12 AN24 AN26 AT43 AT44 AT45 AT46 AT72 AT73 AT75 AT76
B190 B37M B38M B39M B3XM B461 B462 B463 B712 B721 B722 B732 B733 B734 B735 B736 B737 B738 B739 B741 B742 B743 B744 B748 B74S B752 B753 B762 B763 B764 B772 B773 B778 B779 B77L B77W B788 B789 B78X BCS1 BCS3 BLCF C408 C919
CRJ1 CRJ2 CRJ7 CRJ9 CRJX CVLP CVLT D228 D328 DC10 DC93 DH8A DH8B DH8C DH8D DHC6 DHC7 E110 E120 E135 E145 E170 E190 E195 E290 E295 E45X E75L E75S F100 F27 F28 F50 F70 IL62 IL76 IL96 J328 JS31 JS32 JS41 MA60 MD11 MD80 MD81
MD82 MD83 MD87 MD88 MD90 RJ1H RJ70 RJ85 SB20 SF34 SH33 SH36 SU95 SW4 T134 T154 T204 Y12 YK40 YK42""".split())
big = L.type.isin(BIG).values; code = L.call.str[:3]; often = code[big & air].value_counts(); known = code.isin(often[often >= 10].index).values
L["airline"] = air & ((L["flags"].values & 13) == 0) & (big | ((L.type.values == "") & known))
ap["id"] = np.arange(len(ap)); c.register("L", L); c.register("ap", ap)
c.execute("COPY (SELECT * FROM ap) TO 'Work/ap.parquet'"); c.execute("COPY (SELECT * FROM L) TO 'Work/flights.parquet'")
print(c.execute("""SELECT airline, count(*) n, avg((o>=0)::int) o, avg((d>=0)::int) d, avg((o>=0 AND d>=0)::int) allk, avg((how0=1 AND how1=1)::int) heardboth, sum(kmheard+kmgap)/1e6 mkm FROM L WHERE t1>0 AND t0<86400 GROUP BY 1""").df())
print(c.execute("""SELECT a.iata, a.city, count(*) n FROM L JOIN ap a ON a.id=L.o WHERE airline AND t0 BETWEEN 0 AND 86400 AND how0=1 GROUP BY 1,2 ORDER BY 3 DESC LIMIT 25""").df().T.to_string())
print(c.execute("""SELECT a.continent, count(*) n, count(DISTINCT L.o) FROM L JOIN ap a ON a.id=L.o WHERE airline AND t0 BETWEEN 0 AND 86400 GROUP BY 1 ORDER BY 2 DESC""").fetchall())
