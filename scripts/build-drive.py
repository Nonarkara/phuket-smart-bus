"""
Builds public/data/drive.bin: the airport road and what stands beside it, for the
driver's-seat view (/opsim/drive).

  pip install numpy scipy shapely pillow pyarrow
  python3 scripts/build-drive.py dem-cache.npz trip.csv

  dem-cache.npz  the terrain cache that build-island.py writes
  trip.csv       one recorded trip, "fix_ms,lat,lng,speed_kph" and nothing else.
                 Take the plate off first: the page shows a trip, never whose it was.

Heights: AWS Terrain Tiles, zoom 12. Streets, buildings, shore, woods: Overture
Maps 2026-12-16.0 (OpenStreetMap, ODbL; some buildings Google and Microsoft).
Units: metres east (x) and south (z) of the airport stop, height y above the sea.
The file is gzip: a length, a JSON header, then the arrays the header lists.
"""
import csv, gzip, heapq, importlib.util, json, math, struct, sys
from collections import defaultdict
from pathlib import Path

import numpy as np
import shapely, shapely.wkb
from PIL import Image, ImageDraw
from scipy.ndimage import distance_transform_edt, gaussian_filter, gaussian_filter1d, map_coordinates, median_filter
from scipy.spatial import cKDTree

DEM, TRIP = sys.argv[1:3]
sys.argv = [sys.argv[0], "2026-12-16.0"]
HERE = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location("hotels", HERE / "build-hotels.py")
hotels = importlib.util.module_from_spec(spec)
spec.loader.exec_module(hotels)

LAT0, LNG0, KY, KX = 8.108179, 98.306599, 110570.0, 110250.0
CELL, GX0, GZ0, GW, GH = 40, -8000, -4000, 560, 1180  # the ground grid: 22.4 km by 47.2 km
STEP = 5  # metres between two stations of the road


def xz(lat, lng):
    return (np.asarray(lng) - LNG0) * KX, (LAT0 - np.asarray(lat)) * KY


def flat(geom):
    return shapely.transform(geom, lambda p: np.column_stack(xz(p[:, 1], p[:, 0])))


def rows(theme, kind):
    out = hotels.fetch(theme, kind)
    for r in out:
        r["shape"] = flat(shapely.wkb.loads(r["geometry"]))
    return out


def resample(p, step):
    d = np.r_[0, np.cumsum(np.hypot(*np.diff(p, axis=0).T))]
    s = np.arange(0, d[-1], step)
    return np.column_stack([np.interp(s, d, p[:, 0]), np.interp(s, d, p[:, 1])])


line = next(l for l in json.loads((HERE.parent / "shared/lineGeometry.json").read_text()) if l["routeId"] == "rawai-airport")
guide = np.column_stack(xz(*np.array(line["poly"]).T))

# ---- the road: the streets that follow the operator's own line, in its direction of travel
streets = [r for r in rows("transportation", "segment") if r["subtype"] == "road"]
tree = cKDTree(resample(guide, 4))
graph, at, ids, seg_of = defaultdict(list), [], {}, {}


def node(p):
    k = (round(p[0], 1), round(p[1], 1))
    if k not in ids:
        ids[k] = len(at)
        at.append(p)
    return ids[k]


for n, r in enumerate(streets):
    if r["class"] not in hotels.CAR_KMH:
        continue
    shut = {d["when"]["heading"] for d in r["access_restrictions"] or [] if d["access_type"] == "denied" and not d["between"] and d["when"] and d["when"]["heading"]}
    r["one_way"] = bool(shut)
    p = np.array(r["shape"].coords)[:, :2]
    off = tree.query(p)[0]
    if off.min() > 60:
        continue
    q = [node(tuple(c)) for c in p]
    minor = 1.6 if r["class"] in ("service", "track", "residential") else 1
    for i, (a, b) in enumerate(zip(q, q[1:])):
        cost = math.dist(at[a], at[b]) * (1 + (min(off[i], off[i + 1]) / 9) ** 2) * minor
        if "forward" not in shut:
            graph[a].append((b, cost))
            seg_of[a, b] = n
        if "backward" not in shut:
            graph[b].append((a, cost))
            seg_of[b, a] = n
use = [i for i in range(len(at)) if graph[i]]
ends = cKDTree(np.array(at)[use])
start, end = use[ends.query(guide[0])[1]], use[ends.query(guide[-1])[1]]
done, heap = {}, [(0.0, start, None)]
while heap and end not in done:
    c, n, before = heapq.heappop(heap)
    if n in done:
        continue
    done[n] = before
    for m, d in graph[n]:
        if m not in done:
            heapq.heappush(heap, (c + d, m, n))
assert end in done, "the streets do not connect"
path = [end]
while done[path[-1]] is not None:
    path.append(done[path[-1]])
path.reverse()
raw = np.array([at[i] for i in path])
d = np.r_[0, np.cumsum(np.hypot(*np.diff(raw, axis=0).T))]
s = np.arange(0, d[-1], STEP)
road = np.column_stack([gaussian_filter1d(np.interp(s, d, raw[:, k]), 1.7, mode="nearest") for k in (0, 1)])
own = [seg_of[path[i], path[i + 1]] for i in np.clip(np.searchsorted(d, s, "right") - 1, 0, len(path) - 2)]
one_way = np.array([streets[i]["one_way"] for i in own])
big = np.array([streets[i]["class"] in ("trunk", "primary", "secondary") for i in own])
N = len(road)
print("road", round(d[-1]), "m, furthest from the operator's line", round(tree.query(road)[0].max()), "m, one way", round(one_way.mean(), 2))
rt = cKDTree(road)

# ---- the ground
z = np.load(DEM)
dem, tx0, ty0 = z["d"], int(z["x0"]), int(z["y0"])
gx, gz = GX0 + np.arange(GW) * CELL, GZ0 + np.arange(GH) * CELL


def height(x, zz, src):
    lng, lat = LNG0 + np.asarray(x) / KX, np.radians(LAT0 - np.asarray(zz) / KY)
    n = 256 * 2**12
    c = (lng + 180) / 360 * n - tx0 * 256 - 0.5
    r = (1 - np.log(np.tan(lat) + 1 / np.cos(lat)) / math.pi) / 2 * n - ty0 * 256 - 0.5
    return map_coordinates(src, [r, c], order=1, mode="nearest")


def paint(shapes, scale):
    im = Image.new("L", (GW * scale, GH * scale))
    dr = ImageDraw.Draw(im)
    for g, v in shapes:
        for q in getattr(g, "geoms", [g]):
            if q.geom_type != "Polygon":
                continue
            for k, ring in enumerate([q.exterior, *q.interiors]):
                dr.polygon([((c[0] - GX0) / CELL * scale, (c[1] - GZ0) / CELL * scale) for c in ring.coords], fill=0 if k else v)
    return np.array(im)


land = rows("base", "land")
shore = paint([(r["shape"], 1) for r in land if r["subtype"] == "land" and r["class"] in ("island", "land", "islet")], 4) > 0
sd = ((distance_transform_edt(shore) - distance_transform_edt(~shore)) * CELL / 4)[2::4, 2::4]  # metres inside (+) the shore
X, Z = np.meshgrid(gx, gz)
H = height(X, Z, gaussian_filter(np.maximum(dem, 0), 0.7))
H = np.where(sd > 0, np.maximum(H, np.minimum(1.6, 0.35 + sd * 0.03)), np.maximum(-9, sd * 0.06))

# The road's own height: the terrain grid carries roofs and treetops, so take a running middle and smooth it.
ry = height(road[:, 0], road[:, 1], gaussian_filter(np.maximum(dem, 0), 1.0))
ry = np.maximum(gaussian_filter1d(median_filter(ry, 27, mode="nearest"), 13, mode="nearest"), 2.6)
STEEP = 0.13  # no hill on this road is drawn steeper
for _ in range(20000):
    over = np.diff(ry) - np.clip(np.diff(ry), -STEEP * STEP, STEEP * STEP)
    if np.abs(over).max() < 0.01:
        break
    ry[:-1] += over / 2
    ry[1:] -= over / 2
print("road height", ry.min().round(1), ry.max().round(1), "steepest", (np.abs(np.diff(ry)).max() / STEP * 100).round(1), "%")

# ---- what covers the ground: 0 grass, 1 wood, 2 town, 3 sand, 4 water, 5 rubber and orchard, 6 mangrove
cover = [(r["shape"], {"forest": 1, "urban": 2, "mangrove": 6, "crop": 5, "shrub": 1}.get(r["subtype"], 0)) for r in rows("base", "land_cover")]
C = paint([q for q in sorted(cover, key=lambda q: -q[0].area) if q[1]], 2)
KIND = {"wood": 1, "forest": 1, "scrub": 1, "beach": 3, "sand": 3, "residential": 2, "commercial": 2, "retail": 2, "orchard": 5, "aquaculture": 4, "industrial": 2, "resort": 2}
named = [(r["shape"], KIND[r["class"]]) for r in rows("base", "land_use") + land if r["class"] in KIND]
wet = [(r["shape"], 4) for r in rows("base", "water") if r["subtype"] in ("pond", "water", "reservoir") and r["shape"].area > 1500]
top = paint(sorted(named, key=lambda q: q[1] == 3) + wet, 2)
C = np.where(top > 0, top, C)
double = lambda a: np.repeat(np.repeat(a, 2, 0), 2, 1)
hill = (double(np.hypot(*np.gradient(H, CELL))) > 0.13) | (double(H) > 60)
C = np.where((C == 0) & hill, 1, C).astype(np.uint8)

# ---- buildings: a rectangle, a turn and a number of floors
B = []
for r in hotels.fetch("buildings", "building"):
    b = r["bbox"]
    c = xz((b["ymin"] + b["ymax"]) / 2, (b["xmin"] + b["xmax"]) / 2)
    wide = max((b["xmax"] - b["xmin"]) * KX, (b["ymax"] - b["ymin"]) * KY)
    if wide < 4 or rt.query(c)[0] > (520 if wide > 28 or (r["num_floors"] or 0) > 4 else 230):
        continue
    g = flat(shapely.wkb.loads(r["geometry"]))
    box = g.minimum_rotated_rectangle
    if box.geom_type != "Polygon":
        continue
    c = np.array(box.exterior.coords)[:3, :2]
    w, dd = math.dist(c[0], c[1]), math.dist(c[1], c[2])
    turn = math.atan2(c[1][1] - c[0][1], c[1][0] - c[0][0])
    m = c[[0, 2]].mean(axis=0)
    fill = math.sqrt(max(0.45, g.area / max(1, box.area)))  # an L-shaped house keeps its true area
    w, dd = w * fill, dd * fill
    clear, i = rt.query(m)
    if clear < math.hypot(w, dd) / 2 + 5.5:
        t = road[max(0, i - 24): i + 24] - m
        u, v = t @ [math.cos(turn), math.sin(turn)], t @ [-math.sin(turn), math.cos(turn)]
        if (np.hypot(np.maximum(np.abs(u) - w / 2, 0), np.maximum(np.abs(v) - dd / 2, 0)) < 5.6).any():
            continue
    floors = r["num_floors"] or (round(r["height"] / 3.2) if r["height"] else 0)
    known = floors > 0
    if not known:  # no recorded height: a small house is low, a wide block is higher
        a, k = w * dd, int(abs(m[0]) * 7 + abs(m[1]) * 13) % 10
        floors = (1 if k < 6 else 2) if a < 90 else 2 if a < 260 else (3 if k < 7 else 4) if a < 900 else 2
    B.append((m[0], m[1], w, dd, turn % math.pi, min(40, floors), known, i))
B = np.array(sorted(B, key=lambda b: b[7]), float)
print("buildings", len(B), "with a recorded height", int(B[:, 6].sum()))

# ---- the other streets, as ribbons
WIDTH = {"trunk": 7, "primary": 7, "secondary": 6.5, "tertiary": 6, "unclassified": 5, "residential": 5, "service": 3.6, "living_street": 4}
near = shapely.LineString(road[::4]).buffer(260)
sides = []
for r in streets:
    if r["class"] not in WIDTH or not r["shape"].intersects(near) or any(f and "is_tunnel" in f["values"] for f in r["road_flags"] or []):
        continue
    p = resample(np.array(r["shape"].simplify(0.8).coords)[:, :2], 9)
    keep = rt.query(p)[0]
    keep = (keep > 5.5) & (keep < 300)  # nearer than that it is the road itself
    major = r["one_way"] and r["class"] in ("trunk", "primary", "secondary", "tertiary")
    k = 0
    while k < len(p):
        e = k
        while e < len(p) and keep[e]:
            e += 1
        if e > k + 1:
            sides.append((p[max(0, k - 1): e + 1], WIDTH[r["class"]], major))
        k = max(e, k + 1)
print("other streets", len(sides), "pieces", sum(len(q) for q, _, _ in sides), "points")


# ---- stops, signals, and the recorded trip, by metres along the road
def along(p, lo=0, hi=None):
    d2 = ((road[lo:hi] - np.asarray(p)) ** 2).sum(1)
    k = int(d2.argmin())
    return (lo + k) * STEP, math.sqrt(d2[k])


stops = []
for q in line["stops"]:
    m, off = along(xz(q["lat"], q["lng"]))
    if off < 90:
        stops.append({"name": q["name"].strip(), "th": q["nameTh"].strip(), "m": m})
things = [(r["class"], r["shape"].centroid.coords[0][:2]) for r in rows("base", "infrastructure") if r["class"] in ("traffic_signals", "crossing")]
lights = sorted({along(p)[0] for k, p in things if k == "traffic_signals" and rt.query(p)[0] < 14})
cross = sorted({along(p)[0] for k, p in things if k == "crossing" and rt.query(p)[0] < 9})

trip, last, away = [], 0, 0
fixes = [(int(r["fix_ms"]), float(r["lat"]), float(r["lng"]), float(r["speed_kph"] or 0)) for r in csv.DictReader(open(TRIP))]
for ms, la, ln, v in fixes:
    # A bus drives on: look from a little behind the last position to 2.4 km ahead of it.
    m, off = along(xz(la, ln), max(0, last // STEP - 20), last // STEP + 480)
    if off > 60:
        away += 1
        continue
    last = max(last, m)
    trip.append((round((ms - fixes[0][0]) / 1000), last, round(v)))
print("trip", len(trip), "positions used,", away, "off this road,", trip[0], trip[-1])

# ---- write
parts, head = [], {}


def put(name, a, kind):
    a = np.asarray(a)
    info = np.iinfo(np.dtype(kind))
    assert a.min() >= info.min and a.max() <= info.max, name
    a = np.ascontiguousarray(a).astype(kind)
    head[name] = [kind, int(a.size)]
    parts.append(a.tobytes() + b"\0" * (-a.nbytes % 4))


def step(a):
    """First differences pack small."""
    return np.diff(np.r_[0, np.round(a).astype(np.int64)])


put("ground", step(H.ravel() * 4), "<i2")
put("cover", C.ravel(), "|u1")
put("roadX", step(road[:, 0] * 10), "<i2")
put("roadZ", step(road[:, 1] * 10), "<i2")
put("roadY", step(ry * 100), "<i2")
put("roadKind", one_way * 1 + big * 2, "|u1")
put("bx", step(B[:, 0] * 10), "<i4")
put("bz", step(B[:, 1] * 10), "<i4")
put("bw", B[:, 2] * 5, "<u2")
put("bd", B[:, 3] * 5, "<u2")
put("bt", B[:, 4] / math.pi * 255, "|u1")
put("bf", B[:, 5], "|u1")
put("sn", [len(q) for q, _, _ in sides], "<u2")
put("sw", [w * 10 for _, w, _ in sides], "|u1")
put("so", [int(o) for _, _, o in sides], "|u1")
points = np.vstack([q for q, _, _ in sides])
put("sx", step(points[:, 0] * 5), "<i4")
put("sz", step(points[:, 1] * 5), "<i4")
meta = {"cell": CELL, "gx0": GX0, "gz0": GZ0, "gw": GW, "gh": GH, "step": STEP, "stops": stops, "lights": lights, "crossings": cross, "trip": trip, "arrays": head}
h = json.dumps(meta, ensure_ascii=False, separators=(",", ":"), default=int).encode()
h += b" " * (-(len(h) + 4) % 4)
out = HERE.parent / "public/data/drive.bin"
out.write_bytes(gzip.compress(struct.pack("<I", len(h)) + h + b"".join(parts), 9, mtime=0))
print(out.name, out.stat().st_size, "bytes")
