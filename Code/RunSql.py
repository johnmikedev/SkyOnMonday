"""Runs every query in Sql/ and writes its answer to Outputs/ as a csv."""
import duckdb, glob, os
for f in sorted(glob.glob("Sql/*.sql")):
    r = duckdb.sql(open(f).read()); n = os.path.basename(f)[:-4]; r.write_csv(f"Outputs/{n}.csv"); print("\n" + n); print(r.limit(9))
