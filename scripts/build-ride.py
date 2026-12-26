"""
How the airport bus road goes up and down, and where the sea is close beside
it, for the ride on the arrival page. Writes src/data/ride.json.

    pip install numpy pillow
    python3 scripts/build-ride.py [path/to/dem-cache.npz]

Source: AWS Terrain Tiles, as in build-island.py. The road is the operator's
Airport to Rawai line in shared/lineGeometry.json. Run it again when that changes.
"""
import concurrent.futures as cf
import io
import json
import math
import os
import sys
import urllib.request

import numpy as np
from PIL import Image

ZOOM = 12
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
KM_LAT, KM_LNG = 110.57, 110.25
STEP_M = 200
# The sea counts when open water starts within this many metres of the road.
NEAR_SEA_M = 450
SMOOTH_M = 300


def pixel(lat, lng):
    n = 256 * 2**ZOOM
    r = math.radians(lat)
    return (lng + 180) / 360 * n, (1 - math.log(math.tan(r) + 1 / math.cos(r)) / math.pi) / 2 * n


class Ground:
    def __init__(self, poly, cache):
        if cache and os.path.exists(cache):
            z = np.load(cache)
            self.d, self.x0, self.y0 = z["d"], int(z["x0"]), int(z["y0"])
            return
        px = [pixel(*p) for p in poly]
        x0, x1 = (int(f(p[0] for p in px)) // 256 + e for f, e in ((min, -1), (max, 1)))
        y0, y1 = (int(f(p[1] for p in px)) // 256 + e for f, e in ((min, -1), (max, 1)))

        def tile(at):
            url = f"https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{ZOOM}/{at[0]}/{at[1]}.png"
            with urllib.request.urlopen(url, timeout=30) as r:
                a = np.array(Image.open(io.BytesIO(r.read())).convert("RGB")).astype(np.float32)
            return at, a[..., 0] * 256 + a[..., 1] + a[..., 2] / 256 - 32768

        self.d = np.zeros(((y1 - y0 + 1) * 256, (x1 - x0 + 1) * 256), np.float32)
        with cf.ThreadPoolExecutor(12) as pool:
            for (x, y), a in pool.map(tile, [(x, y) for x in range(x0, x1 + 1) for y in range(y0, y1 + 1)]):
                self.d[(y - y0) * 256:(y - y0 + 1) * 256, (x - x0) * 256:(x - x0 + 1) * 256] = a
        self.x0, self.y0 = x0, y0
        if cache:
            np.savez(cache, d=self.d, x0=x0, y0=y0)

    def at(self, lat, lng):
        x, y = pixel(lat, lng)
        x, y = x - self.x0 * 256 - 0.5, y - self.y0 * 256 - 0.5
        i, j = int(y), int(x)
        v, u = y - i, x - j
        q = self.d[i:i + 2, j:j + 2]
        return float((q[0, 0] * (1 - u) + q[0, 1] * u) * (1 - v) + (q[1, 0] * (1 - u) + q[1, 1] * u) * v)


def main():
    line = next(l for l in json.load(open(f"{ROOT}/shared/lineGeometry.json")) if l["routeId"] == "rawai-airport")
    poly = np.array(line["poly"])
    leg = np.hypot(np.diff(poly[:, 0]) * KM_LAT, np.diff(poly[:, 1]) * KM_LNG) * 1000
    cum = np.concatenate([[0], np.cumsum(leg)]) * line["lengthM"] / leg.sum()
    ground = Ground(line["poly"], sys.argv[1] if len(sys.argv) > 1 else None)

    def where(m):
        return np.interp(m, cum, poly[:, 0]), np.interp(m, cum, poly[:, 1])

    fine = np.arange(0, line["lengthM"], 25)
    raw = np.array([ground.at(*where(m)) for m in fine])
    heights, beside = [], []
    for m in range(0, line["lengthM"] + 1, STEP_M):
        w = np.exp(-(((fine - m) / SMOOTH_M) ** 2))
        heights.append(max(1, round(float((raw * w).sum() / w.sum()))))
        (la, na), (lb, nb) = where(max(0, m - 150)), where(m + 150)
        n, e = (lb - la) * KM_LAT, (nb - na) * KM_LNG
        size = math.hypot(n, e) or 1
        lat, lng = where(m)
        side = ""
        for name, sign in (("R", 1), ("L", -1)):  # facing along the road, right is east when going north
            def water(d):
                return ground.at(lat - sign * e / size * d / 1000 / KM_LAT, lng + sign * n / size * d / 1000 / KM_LNG) <= 0.3
            if any(all(water(d + k) for k in (0, 60, 120, 200, 300, 450)) for d in range(20, NEAR_SEA_M, 30)):
                side += name
        beside.append(side)
    # Runs of the same side, with single gaps closed and single points dropped.
    for i in range(1, len(beside) - 1):
        if beside[i - 1] == beside[i + 1] != beside[i]:
            beside[i] = beside[i - 1]
    sea, i = [], 0
    while i < len(beside):
        j = i
        while j < len(beside) and beside[j] == beside[i]:
            j += 1
        if beside[i] and j - i >= 2:
            sea.append([i * STEP_M, (j - 1) * STEP_M, beside[i]])
        i = j
    out = f"{ROOT}/src/data/ride.json"
    with open(out, "w") as f:
        json.dump({"source": "AWS Terrain Tiles, zoom 12", "stepM": STEP_M, "heights": heights, "sea": sea}, f, separators=(",", ":"))
        f.write("\n")
    print(os.path.getsize(out), "bytes; highest", max(heights), "m; sea", sea)
    print(heights)


if __name__ == "__main__":
    main()
