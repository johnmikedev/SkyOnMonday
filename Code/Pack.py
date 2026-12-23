"""Small helpers shared by the export scripts."""
import numpy as np, zlib, base64, math, os
OUT = "docs/Data"; os.makedirs(OUT, exist_ok=True)
def save(name, raw, lvl=9):
    """Columns are deflated and written as one line of base64, because every web host serves .json and not all of them serve odd file types."""
    b = zlib.compress(raw, lvl); t = '"' + base64.b64encode(b).decode() + '"'; open(f"{OUT}/{name}.json", "w").write(t); print(f"{name:10s} {len(raw)/1e6:6.2f} MB -> {len(t)/1e6:5.2f} MB")
def two(x): return (np.asarray(x).astype("i8") & 0xFFFF).astype("<u2").view("u1").reshape(-1, 2).T.tobytes()
R = 6371.0
def hv(a, b, c_, d):
    p = np.pi / 180; return 2 * R * np.arcsin(np.sqrt(np.sin((c_ - a) * p / 2) ** 2 + np.cos(a * p) * np.cos(c_ * p) * np.sin((d - b) * p / 2) ** 2))
def arc(a, b, c_, d, f):
    p = np.pi / 180; v = lambda la, lo: np.array([math.cos(la * p) * math.cos(lo * p), math.cos(la * p) * math.sin(lo * p), math.sin(la * p)]); x, y = v(a, b), v(c_, d); w = math.acos(max(-1, min(1, float(x @ y))))
    if w < 1e-6: return a, b
    q = (math.sin((1 - f) * w) * x + math.sin(f * w) * y) / math.sin(w); return math.degrees(math.atan2(q[2], math.hypot(q[0], q[1]))), math.degrees(math.atan2(q[1], q[0]))

