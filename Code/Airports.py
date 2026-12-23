"""Names, runways and the circling counts for the close-ups."""
import duckdb, json, math
NAMES = {"LHR": ("London", "Heathrow"), "ORD": ("Chicago", "O’Hare"), "DFW": ("Dallas", "Dallas Fort Worth"), "DEN": ("Denver", "Denver"), "ATL": ("Atlanta", "Hartsfield-Jackson"), "JFK": ("New York", "John F. Kennedy"), "CDG": ("Paris", "Charles de Gaulle"), "AMS": ("Amsterdam", "Schiphol"),
         "MAD": ("Madrid", "Barajas"), "HND": ("Tokyo", "Haneda"), "BKK": ("Bangkok", "Suvarnabhumi"), "KUL": ("Kuala Lumpur", "Kuala Lumpur International"), "SIN": ("Singapore", "Changi"), "SYD": ("Sydney", "Kingsford Smith"), "JNB": ("Johannesburg", "O.R. Tambo"), "GRU": ("São Paulo", "Guarulhos")}
c = duckdb.connect(); P = json.load(open("Work/prints.json")); C = json.load(open("Work/circles.json")); ids = dict(c.execute("SELECT iata, ident FROM 'Work/ap.parquet' WHERE iata IN " + str(tuple(P))).fetchall()); out = {}
for k, v in P.items():
    rows = c.execute("""SELECT le_latitude_deg, le_longitude_deg, he_latitude_deg, he_longitude_deg FROM read_csv('Raw/runways.csv') WHERE airport_ident=? AND closed=0 AND le_latitude_deg IS NOT NULL AND he_latitude_deg IS NOT NULL""", [ids[k]]).fetchall()
    km = lambda la, lo: (round((lo - v["lon"]) * 111.32 * math.cos(math.radians(v["lat"])), 3), round((la - v["lat"]) * 111.13, 3))
    out[k] = {"city": NAMES[k][0], "name": NAMES[k][1], "lat": v["lat"], "lon": v["lon"], "arr": v["arr"], "dep": v["dep"], "circled": C[k][1], "runways": [[*km(a, b), *km(x, y)] for a, b, x, y in rows]}
json.dump(out, open("docs/Data/Airports.json", "w"), ensure_ascii=False, separators=(",", ":")); print(len(out), "airports")
c.execute("CREATE TABLE t(airport VARCHAR, landed INT, circled_first INT, percent DOUBLE)"); c.executemany("INSERT INTO t VALUES (?,?,?,?)", [(NAMES[k][1], *v) for k, v in C.items()]); c.execute("COPY (FROM t ORDER BY percent DESC) TO 'Outputs/CirclingBeforeLanding.csv' (HEADER)")
