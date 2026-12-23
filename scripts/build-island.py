"""
Draw Phuket once, from real terrain, for the screens that use the island as
their map. Writes src/data/island.json.

    pip install numpy scipy shapely contourpy pillow
    python3 scripts/build-island.py [path/to/dem-cache.npz]

Source: AWS Terrain Tiles (terrarium PNG, zoom 12), credited in CREDITS.md.
Units: hundredths of a kilometre. x runs SOUTH from 8.108 N (the airport),
y runs WEST from 98.28 E, so a page that puts north on the left draws the paths
as they are, and a north-up page swaps the axes. src/components/passenger/view.ts
holds the same two constants pairs; change them together.
"""
import concurrent.futures as cf
import io
import json
import math
import os
import sys
import urllib.request

import contourpy
import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter
from shapely.geometry import Polygon
from shapely.ops import unary_union

ZOOM = 12
WEST, EAST, SOUTH, NORTH = 98.00, 98.75, 7.60, 8.35
KM_LAT, KM_LNG = 110.57, 110.25
LAT0, LNG0 = 8.108, 98.28
# height in metres, smoothing in pixels, smallest patch kept in square km
LAYERS = [(0.6, 0.8, 0.04), (35, 2, 0.05), (85, 2, 0.05), (150, 2, 0.05), (230, 2, 0.04), (320, 2, 0.03), (420, 2, 0.02)]
WATERLINES = 4
OUT = os.path.join(os.path.dirname(__file__), "..", "src", "data", "island.json")


def tile_x(lng):
    return (lng + 180) / 360 * 2**ZOOM


def tile_y(lat):
    r = math.radians(lat)
    return (1 - math.log(math.tan(r) + 1 / math.cos(r)) / math.pi) / 2 * 2**ZOOM


def load(cache):
    if cache and os.path.exists(cache):
        z = np.load(cache)
        return z["d"], int(z["x0"]), int(z["y0"])
    x0, x1, y0, y1 = int(tile_x(WEST)), int(tile_x(EAST)), int(tile_y(NORTH)), int(tile_y(SOUTH))

    def tile(at):
        url = f"https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{ZOOM}/{at[0]}/{at[1]}.png"
        with urllib.request.urlopen(url, timeout=30) as r:
            return at, np.array(Image.open(io.BytesIO(r.read())).convert("RGB")).astype(np.float32)

    out = np.zeros(((y1 - y0 + 1) * 256, (x1 - x0 + 1) * 256), np.float32)
    with cf.ThreadPoolExecutor(12) as pool:
        for (x, y), a in pool.map(tile, [(x, y) for x in range(x0, x1 + 1) for y in range(y0, y1 + 1)]):
            out[(y - y0) * 256:(y - y0 + 1) * 256, (x - x0) * 256:(x - x0 + 1) * 256] = a[..., 0] * 256 + a[..., 1] + a[..., 2] / 256 - 32768
    if cache:
        np.savez(cache, d=out, x0=x0, y0=y0)
    return out, x0, y0


def parts(g):
    return list(g.geoms) if hasattr(g, "geoms") else [g]


def main():
    dem, x0, y0 = load(sys.argv[1] if len(sys.argv) > 1 else None)
    n = 256 * 2**ZOOM
    lat = np.array([math.degrees(math.atan(math.sinh(math.pi * (1 - 2 * (y0 * 256 + r + 0.5) / n)))) for r in range(dem.shape[0])])
    lng = np.array([(x0 * 256 + c + 0.5) / n * 360 - 180 for c in range(dem.shape[1])])
    rows, cols = np.where((lat > 7.70) & (lat < 8.30))[0], np.where((lng > 98.18) & (lng < 98.50))[0]
    land = np.maximum(dem, -5)[rows[0]:rows[-1] + 1, cols[0]:cols[-1] + 1]
    xs, ys = (LAT0 - lat[rows]) * KM_LAT, (LNG0 - lng[cols]) * KM_LNG

    def layer(level, sigma, smallest):
        gen = contourpy.contour_generator(xs, ys, gaussian_filter(land, sigma).T, fill_type="OuterCode")
        kept = []
        for pts, codes in zip(*gen.filled(level, 1e5)):
            starts = [i for i, v in enumerate(codes) if v == 1] + [len(pts)]
            rings = [pts[a:b] for a, b in zip(starts, starts[1:])]
            shape = Polygon(rings[0], [r for r in rings[1:] if len(r) > 3]).buffer(0)
            if shape.area >= smallest:
                kept.append(shape)
        return unary_union(kept)

    def clean(g, smallest):
        """Drop specks and pinholes: the terrain grid makes both along a shore."""
        return unary_union([Polygon(q.exterior, [r for r in q.interiors if Polygon(r).area > 0.35]) for q in parts(g) if q.area >= smallest])

    shapes = [layer(*spec).simplify(0.012) for spec in LAYERS]
    shapes[0] = clean(shapes[0].buffer(0.09).buffer(-0.09), 0.22).simplify(0.012)
    shapes[1:] = [clean(g, 0.08) for g in shapes[1:]]
    # The first waterline sits 0.36 km off the shore and each next one a little further.
    water = [shapes[0].buffer(0.33 * i * (1 + i * 0.14)).simplify(0.03) for i in range(1, WATERLINES + 1)]

    def path(g):
        d = ""
        for q in parts(g):
            for ring in [q.exterior, *q.interiors]:
                pts = [(round(x * 100), round(y * 100)) for x, y in list(ring.coords)[:-1]]
                d += f"M{pts[0][0]} {pts[0][1]}l"
                d += " ".join(f"{b[0] - a[0]} {b[1] - a[1]}" for a, b in zip(pts, pts[1:]) if a != b) + "z"
        return d.replace(" -", "-")

    with open(OUT, "w") as f:
        json.dump({"source": "AWS Terrain Tiles, zoom 12", "heights": [spec[0] for spec in LAYERS],
                   "land": [path(g) for g in shapes], "water": [path(g) for g in water]}, f, separators=(",", ":"))
        f.write("\n")
    print(OUT, os.path.getsize(OUT), "bytes")


if __name__ == "__main__":
    main()
