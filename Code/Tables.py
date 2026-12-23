"""The small tables that go with the project, so the SQL runs without the 7 GB of raw tracks.
Airline flights only. Aircraft get a number, and registrations and transponder codes are left out."""
import duckdb, json, numpy as np, pandas as pd
c = duckdb.connect()
c.execute("""COPY (SELECT row_number() OVER (ORDER BY f.t0, f.leg) AS flight, dense_rank() OVER (ORDER BY f.plane) AS plane, left(f.call,3) AS airline, f.call AS number, f.type AS aircraft,
  round(f.t0)::INT AS first_heard, round(f.t1)::INT AS last_heard, a.iata AS origin, b.iata AS destination, f.how0=1 AS heard_leaving, f.how1=1 AS heard_landing, round(f.kmheard)::INT AS km_heard, round(f.kmgap)::INT AS km_quiet,
  round(f.lat0,3) AS lat0, round(f.lon0,3) AS lon0, round(f.lat1,3) AS lat1, round(f.lon1,3) AS lon1, f.leg
 FROM 'Work/flights.parquet' f LEFT JOIN 'Work/ap.parquet' a ON a.id=f.o LEFT JOIN 'Work/ap.parquet' b ON b.id=f.d WHERE f.airline AND f.t1>0 AND f.t0<86400) TO 'Work/FlightsLeg.parquet' (COMPRESSION zstd)""")
c.execute("COPY (SELECT * EXCLUDE leg FROM 'Work/FlightsLeg.parquet' ORDER BY flight) TO 'Data/Flights.parquet' (COMPRESSION zstd)")
c.execute("COPY (SELECT iata, icao, name, city, country, continent, round(lat,4) AS lat, round(lon,4) AS lon, sched AS scheduled FROM 'Work/ap.parquet' WHERE iata<>'') TO 'Data/AirportList.parquet' (COMPRESSION zstd)")

# where every flight crossed 30 degrees west
z = np.load("Work/tracks.npz"); P = z["P"].astype("f8"); n = z["n"]; f = np.repeat(np.arange(len(n)), n); s = f[1:] == f[:-1]; a, b, g = P[:-1][s], P[1:][s], f[:-1][s]
x = ((a[:, 2] < -30) != (b[:, 2] < -30)) & (abs(b[:, 2] - a[:, 2]) < 60); q = (-30 - a[x, 2]) / (b[x, 2] - a[x, 2]); y = a[x, 1] + (b[x, 1] - a[x, 1]) * q; t = a[x, 0] + (b[x, 0] - a[x, 0]) * q; east = b[x, 2] > a[x, 2]; ok = (y > 35) & (y < 67)
X = pd.DataFrame({"leg": z["leg"][g[x][ok]], "at": t[ok].round().astype(int), "lat": y[ok].round(2), "way": np.where(east[ok], "east", "west")}); c.register("X", X)
c.execute("COPY (SELECT f.flight, X.at, X.lat, X.way FROM X JOIN 'Work/FlightsLeg.parquet' f USING (leg) ORDER BY X.at) TO 'Data/AtlanticCrossings.csv' (HEADER)")

d = json.load(open("Raw/routes.json"))
pd.DataFrame([(k, r["iata"], r["km"], r["min"]) for k, v in d.items() for r in v["routes"]], columns=["origin", "destination", "km", "minutes"]).to_parquet("Data/Timetable.parquet")
pd.DataFrame([(k, v["name"], v["city_name"], v["country"], v["continent"], len(v["routes"])) for k, v in d.items()], columns=["iata", "name", "city", "country", "continent", "routes"]).to_parquet("Data/TimetableAirports.parquet")
