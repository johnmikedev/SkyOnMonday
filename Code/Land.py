"""Turns Natural Earth's land shapes into the small picture the globe is shaded with. Needs land-50m.json from the world-atlas package in Raw/."""
import json, numpy as np, cv2
t = json.load(open("Raw/land-50m.json")); s, o = t["transform"]["scale"], t["transform"]["translate"]; arcs = [np.cumsum(np.array(a), 0) * s + o for a in t["arcs"]]; W, H = 8192, 4096; m = np.zeros((H, W), "u1")
def ring(ids):
    out = []
    for i in ids: a = arcs[i] if i >= 0 else arcs[~i][::-1]; out.append(a if not out else a[1:])
    return np.concatenate(out)
land = t["objects"]["land"]
for g in land.get("geometries", [land]):
    for poly in (g["arcs"] if g["type"] == "MultiPolygon" else [g["arcs"]]):
        q = np.zeros_like(m); rs = [np.c_[(r[:, 0] + 180) * W / 360, (90 - r[:, 1]) * H / 180] for r in map(ring, poly)]; cv2.fillPoly(q, [np.round(r * 16).astype("i4") for r in rs], 255, cv2.LINE_AA, 4); m = np.maximum(m, q)
cv2.imwrite("docs/Data/Land.png", cv2.resize(m, (2048, 1024), interpolation=cv2.INTER_AREA), [cv2.IMWRITE_PNG_COMPRESSION, 9])
