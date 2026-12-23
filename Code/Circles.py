"""How many arrivals had to fly at least one full circle within 75 km of the airport before they could land."""
import numpy as np, json, Prints
out = {}
for k in Prints.WANT:
    n = c = 0; late = []
    for arr, x, y, h, t in Prints.got[k]:
        if not arr or len(x) < 6: continue
        dx, dy = np.diff(x), np.diff(y); m = np.hypot(dx, dy) > 0.15; hd = np.unwrap(np.arctan2(dx[m], dy[m])); n += 1
        if len(hd) < 4: continue
        # the biggest turn in one direction, start to finish
        up = np.max(hd - np.minimum.accumulate(hd)); dn = np.max(np.maximum.accumulate(hd) - hd)
        if max(up, dn) >= 2 * np.pi * 0.98: c += 1
    out[k] = (n, c, round(100 * c / n, 1))
print(sorted(out.items(), key=lambda r: -r[1][2])); json.dump(out, open("Work/circles.json", "w"))
