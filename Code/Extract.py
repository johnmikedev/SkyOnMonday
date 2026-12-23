"""Read one day of adsb.lol traces and save them as compact columns.

python3 Code/Extract.py day     21 December, seconds counted from 00:00 UTC that day
python3 Code/Extract.py eve     20 December, so its seconds come out negative
"""
import os, sys, zlib, time, numpy as np, orjson, pyarrow as pa, pyarrow.parquet as pq
from multiprocessing import Pool

DAY = sys.argv[1]
PARTS = [f"Raw/{DAY}.aa", f"Raw/{DAY}.ab"]
SIZES = [os.path.getsize(p) for p in PARTS]
SRC = {"adsb_icao": 1, "adsb_icao_nt": 2, "adsr_icao": 3, "mlat": 4, "tisb_icao": 5, "adsc": 6}

def read(fds, off, n):
    out = b""
    for fd, size in zip(fds, SIZES):
        if off < size and n:
            b = os.pread(fd, min(n, size - off), off); out += b; n -= len(b); off += len(b)
            if n and off < size: raise IOError("short read")
        off -= size
        if off < 0 and not n: break
        off = max(off, 0)
    return out

def index():
    """Where every aircraft's file starts inside the archive."""
    fds = [os.open(p, os.O_RDONLY) for p in PARTS]; total = sum(SIZES); off = 0; found = []
    while off + 512 <= total:
        h = read(fds, off, 512)
        if h[:1] == b"\0": break
        name = h[:100].rstrip(b"\0").decode("latin1"); size = int(h[124:136].strip(b"\0 ") or b"0", 8)
        if "/trace_full_" in name and "~" not in name: found.append((name[-11:-5], off + 512, size))
        off += 512 + (size + 511) // 512 * 512
    return found

FDS = None
def work(job):
    global FDS
    if FDS is None: FDS = [os.open(p, os.O_RDONLY) for p in PARTS]
    k, files = job; planes, P, O = [], [], []
    for ac, (hexid, off, size) in files:
        b = read(FDS, off, size)
        try: d = orjson.loads(zlib.decompress(b, 31) if b[:2] == b"\x1f\x8b" else b)
        except Exception: continue
        tr = d.get("trace") or []; base = d["timestamp"] - 1797811200.0
        n = len(tr); a = np.zeros(n, dtype=[("t", "f8"), ("lat", "f4"), ("lon", "f4"), ("alt", "i2"), ("gs", "u2"), ("trk", "u2"), ("fl", "u1"), ("src", "u1")])
        calls, cat, last = {}, None, None; ob = []
        for i, p in enumerate(tr):
            h = p[3]; alt = -9999 if h == "ground" else (-32768 if h is None else int(round(h / 25)))
            a[i] = (base + p[0], p[1], p[2], alt, 65535 if p[4] is None else min(int(p[4] * 10), 65000), 65535 if p[5] is None else int(p[5] * 10), p[6], SRC.get(p[9], 0))
            o = p[8]
            if o:
                f = o.get("flight")
                if f: f = f.strip()
                if f and f != last: calls.setdefault(f, base + p[0]); last = f
                cat = o.get("category") or cat
                if alt >= -9999: ob.append((base + p[0], p[1], p[2], alt, o.get("nic", 255), o.get("nac_p", 255), o.get("ws", -1), o.get("wd", -1), o.get("oat", -999), o.get("tas", -1), int(o.get("mach", 0) * 1000), last or ""))
        planes.append((ac, hexid, d.get("t") or "", d.get("desc") or "", int(d.get("dbFlags") or 0), cat or "", n))
        P.append((ac, a)); O.append((ac, ob))
    if not planes: return 0, 0, 0
    pts = np.concatenate([a for _, a in P]); acs = np.concatenate([np.full(len(a), ac, "i4") for ac, a in P])
    pq.write_table(pa.table({"ac": acs, **{c: pts[c] for c in pts.dtype.names}}), f"Work/{DAY}P{k:03d}.parquet", compression="zstd", compression_level=1)
    rows = [(ac, *r) for ac, ob in O for r in ob]
    cols = list(zip(*rows)) if rows else [[]] * 13
    ty = [("ac", pa.int32()), ("t", pa.float64()), ("lat", pa.float32()), ("lon", pa.float32()), ("alt", pa.int16()), ("nic", pa.uint8()), ("nacp", pa.uint8()), ("ws", pa.int16()), ("wd", pa.int16()), ("oat", pa.int16()), ("tas", pa.int16()), ("mach", pa.int16()), ("call", pa.string())]
    pq.write_table(pa.table({n: pa.array(list(c), t) for (n, t), c in zip(ty, cols)}), f"Work/{DAY}O{k:03d}.parquet", compression="zstd", compression_level=1)
    c = list(zip(*planes))
    pq.write_table(pa.table(dict(zip(["ac", "hex", "type", "descr", "flags", "cat", "points"], c))), f"Work/{DAY}A{k:03d}.parquet")
    return len(planes), len(pts), len(rows)

if __name__ == "__main__":
    t0 = time.time(); f = index(); f.sort(key=lambda x: x[0]); print(len(f), "aircraft files,", round(time.time() - t0, 1), "s to index", flush=True)
    f = list(enumerate(f)); step = 500; jobs = [(k, f[i:i + step]) for k, i in enumerate(range(0, len(f), step))]
    if len(sys.argv) > 2: jobs = jobs[:int(sys.argv[2])]
    s = np.zeros(3, "i8")
    with Pool(2) as pool:
        for r in pool.imap_unordered(work, jobs): s += r
    print("aircraft, points, reports:", s, round(time.time() - t0), "s")
