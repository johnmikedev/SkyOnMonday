"""Where planes said their own position had become unreliable. Same idea and same cut-offs as gpsjam.org."""
import duckdb, numpy as np, pandas as pd, h3, sys
RES = int(sys.argv[1]) if len(sys.argv) > 1 else 4
c = duckdb.connect(); c.execute("SET threads=2; SET memory_limit='4GB'")
q = c.execute("""WITH o AS (SELECT ac, t, lat, lon, nacp FROM 'Work/dayO*.parquet' WHERE nacp<=11 AND alt>400),
 good AS (SELECT ac FROM o GROUP BY ac HAVING avg((nacp>=8)::INT)>0.5)
 SELECT o.* FROM o JOIN good USING(ac)""").fetchnumpy()
print(len(q["ac"]), "reports from", len(np.unique(q["ac"])), "aircraft whose GPS normally works")
# H3 per report is slow in Python, so look the cell up once per 0.05 degree square
k = (np.floor((q["lat"] + 90) * 20).astype("i8") * 8000 + np.floor((q["lon"] + 180) * 20).astype("i8")); u, inv = np.unique(k, return_inverse=True)
cell = np.array([h3.str_to_int(h3.latlng_to_cell((x // 8000 + .5) / 20 - 90, (x % 8000 + .5) / 20 - 180, RES)) for x in u], dtype="u8")
r = pd.DataFrame({"ac": q["ac"], "cell": cell[inv], "bad": q["nacp"] < 8}); g = r.groupby(["cell", "ac"]).bad.agg(["max", "size"]).reset_index(); g = g[g["size"] >= 2]
s = g.groupby("cell")["max"].agg(["sum", "size"]).rename(columns={"sum": "lost", "size": "planes"}); s["share"] = (s.lost - 1).clip(lower=0) / s.planes
s = s[s.planes >= 4]; ll = [h3.cell_to_latlng(h3.int_to_str(int(x))) for x in s.index]; s["lat"] = [a for a, _ in ll]; s["lon"] = [b for _, b in ll]
print("cells", len(s), "| over 2%", (s.share > .02).sum(), "| over 10%", (s.share > .10).sum()); print(s[s.planes >= 8].sort_values("share", ascending=False).head(40).to_string())
lostplanes = g[(g["max"]) & g.cell.isin(s[s.share > .10].index)].ac.nunique(); print("planes that lost it inside the red cells:", lostplanes)
s.reset_index().to_parquet(f"Work/gps{RES}.parquet")
