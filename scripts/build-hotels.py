"""
Builds public/data/stays.json: every place to stay in Phuket that the open
Overture Maps "places" release lists, with how far it is from the airport by
road and how far it is on foot from the nearest stop of each of the three airport buses.

  pip install pyarrow
  python3 scripts/build-hotels.py 2026-12-16.0        # an Overture release

Sources (see CREDITS.md):
  places          Overture Maps places, CDLA-Permissive-2.0 (some rows Apache-2.0)
  transportation  Overture Maps transportation, from OpenStreetMap, ODbL-1.0
Distances are measured along those streets, not in a straight line. Only the
distances are published, never the street data.
"""
import heapq, json, math, os, re, struct, sys, unicodedata
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
RELEASE = sys.argv[1] if len(sys.argv) > 1 else "2026-12-16.0"
CACHE = Path(os.environ.get("OVERTURE_CACHE", "/tmp/overture")) / RELEASE
BOX = (98.24, 7.74, 98.48, 8.195)  # west, south, east, north: the island, not the mainland over the bridge

AIRPORT = (8.10862, 98.30690)
CAR_KMH = {"motorway": 70, "trunk": 55, "primary": 50, "secondary": 42, "tertiary": 35, "unclassified": 28, "residential": 22, "living_street": 12, "service": 14, "unknown": 18}
NO_FOOT = {"motorway"}
STAY = {"hotel", "resort", "private_lodging", "bed_and_breakfast", "inn", "lodging"}
MIN_CONFIDENCE = 0.6
SURE = 0.9
SNAP_M = 400
NOT_A_STAY = r"https?:|\b(real estate|for rent|for sale|property|properties|travel|tours?|agency|car rent|massage|restaurant|spa at|office|hr|staff|training|wedding|elephant hills|phi phi|koh yao|ko yao|khao lak|krabi)\b|^ตำบล|^หมู่บ้าน|^ชุมชน|^อำเภอ|สำนักงาน"
# A stay whose own record is pinned elsewhere or filed as something else, placed by
# another record of the same property in the same release.
BY_SIBLING = {"Trisara": "Trisara Beach", "Kata Rocks": "The Kata Rocks Clubhouse", "Le Meridien Phuket Beach Resort": "Le Meridien Phuket Beach Resort"}
# A name that says where it is must stand near there.
NAMED = {"west sand": "maikhao", "patong": "patong", "karon": "karon", "kata": "kata", "kamala": "kamala", "surin beach": "surin", "bang ?tao": "bangtao", "rawai": "rawai", "nai ?harn": "naiharn", "chalong": "chalong", "nai ?yang": "naiyang", "mai ?khao": "maikhao", "nai ?thon": "naithon", "layan": "layan", "panwa": "panwa", "kathu": "kathu", "phuket town": "oldtown", "old town": "oldtown"}
NAMED_KM = 5

# Name, latitude, longitude. A stay belongs to the nearest of these.
AREAS = json.loads((ROOT / "src/data/areas.json").read_text())["areas"]
TOWN_BUS = json.loads((ROOT / "src/data/areas.json").read_text())["townBus"]
# Bus 8580. Its 25 stops are not published, so these are the ones named in the reports of its opening.
INLAND_BUS = json.loads((ROOT / "src/data/areas.json").read_text())["inlandBus"]


def metres(a, b):
    k = math.cos(math.radians((a[0] + b[0]) / 2))
    return math.hypot((a[0] - b[0]) * 110570, (a[1] - b[1]) * 111320 * k)


def fetch(theme, kind):
    out = CACHE / f"{kind}.parquet"
    import pyarrow.parquet as pq
    if not out.exists():
        import pyarrow.compute as pc, pyarrow.dataset as ds, pyarrow.fs as fs
        ca = os.environ.get("SSL_CERT_FILE") or os.path.expanduser("~/.ccr/ca-bundle.crt")
        extra = {"tls_ca_file_path": ca} if os.path.exists(ca) else {}
        if os.environ.get("HTTPS_PROXY"):
            extra["proxy_options"] = os.environ["HTTPS_PROXY"]
        s3 = fs.S3FileSystem(anonymous=True, region="us-west-2", **extra)
        w, s, e, n = BOX
        f = lambda a, b: pc.field("bbox", a) if b is None else None
        where = (pc.field("bbox", "xmin") > w) & (pc.field("bbox", "xmin") < e) & (pc.field("bbox", "ymin") > s) & (pc.field("bbox", "ymin") < n)
        table = ds.dataset(f"overturemaps-us-west-2/release/{RELEASE}/theme={theme}/type={kind}/", filesystem=s3, format="parquet").to_table(filter=where)
        CACHE.mkdir(parents=True, exist_ok=True)
        pq.write_table(table, out)
    return pq.read_table(out).to_pylist()


def line_of(wkb):
    order = "<" if wkb[0] else ">"
    kind, n = struct.unpack(order + "II", wkb[1:9])
    assert kind == 2
    flat = struct.unpack(f"{order}{2 * n}d", wkb[9:9 + 16 * n])
    return [(flat[i + 1], flat[i]) for i in range(0, 2 * n, 2)]


class Streets:
    """The street network as a graph of the vertices of every segment."""

    def __init__(self, segments):
        self.id, self.at = {}, []
        self.car, self.foot, self.back = defaultdict(list), defaultdict(list), None
        for s in segments:
            if s["subtype"] != "road":
                continue
            kind = s["class"]
            deny = [r for r in s["access_restrictions"] or [] if r["access_type"] == "denied" and not r["between"]]
            shut = lambda r: not r["when"] or not (r["when"]["mode"] or r["when"]["heading"] or r["when"]["vehicle"] or r["when"]["during"] or r["when"]["using"] or r["when"]["recognized"])
            closed = any(shut(r) for r in deny)
            one_way = {r["when"]["heading"] for r in deny if r["when"] and r["when"]["heading"]}
            nodes = [self.node(p) for p in line_of(s["geometry"])]
            kmh = CAR_KMH.get(kind)
            for a, b in zip(nodes, nodes[1:]):
                d = metres(self.at[a], self.at[b])
                if kmh and not closed:
                    cost = d / 1000 / kmh * 60
                    if "forward" not in one_way:
                        self.car[a].append((b, cost, d))
                    if "backward" not in one_way:
                        self.car[b].append((a, cost, d))
                if kind not in NO_FOOT and not closed:
                    self.foot[a].append((b, d, d))
                    self.foot[b].append((a, d, d))
        self.grid = {}
        for name, graph in (("car", self.car), ("foot", self.foot)):
            g = defaultdict(list)
            for i in graph:
                g[self.cell(self.at[i])].append(i)
            self.grid[name] = g

    # Segments share a vertex where they connect, so equal positions are one node.
    def node(self, p):
        key = (round(p[0], 7), round(p[1], 7))
        if key not in self.id:
            self.id[key] = len(self.at)
            self.at.append(p)
        return self.id[key]

    @staticmethod
    def cell(p):
        return int(p[0] * 500), int(p[1] * 500)

    def near(self, mode, p, allowed=None):
        cy, cx = self.cell(p)
        best = (SNAP_M, None)
        for dy in range(-2, 3):
            for dx in range(-2, 3):
                for i in self.grid[mode].get((cy + dy, cx + dx), ()):
                    if allowed is None or i in allowed:
                        d = metres(p, self.at[i])
                        if d < best[0]:
                            best = (d, i)
        return best

    def spread(self, mode, starts, limit=math.inf):
        """Cheapest cost, length and starting label of every node reachable from `starts` (cost, node, label)."""
        graph = getattr(self, mode)
        done, heap = {}, [(c, c if mode == "foot" else 0.0, n, label) for c, n, label in starts]
        heapq.heapify(heap)
        while heap:
            cost, length, n, label = heapq.heappop(heap)
            if n in done or cost > limit:
                continue
            done[n] = (cost, length, label)
            for m, c, d in graph[n]:
                if m not in done:
                    heapq.heappush(heap, (cost + c, length + d, m, label))
        return done


def key_of(name):
    s = unicodedata.normalize("NFKD", name).lower()
    s = "".join(c for c in s if not unicodedata.combining(c) or "\u0e00" <= c <= "\u0e7f")
    s = re.sub(r"\b(the|hotel|resort|spa|and|by|phuket|beach|thailand|villas?|at|&)\b", " ", s)
    return re.sub(r"[^a-z0-9\u0e00-\u0e7f\u0400-\u04ff\u4e00-\u9fff]+", "", s)


def main():
    with ThreadPoolExecutor(2) as pool:
        places, segments = pool.map(lambda a: fetch(*a), [("places", "place"), ("transportation", "segment")])
    streets = Streets(segments)

    line = json.loads((ROOT / "src/data/riderStops.json").read_text())
    drive = streets.spread("car", [(0, streets.near("car", AIRPORT)[1], 0)])
    foot = lambda stops: streets.spread("foot", [(d, n, i) for i, p in enumerate(stops) for d, n in [streets.near("foot", p)] if n is not None], 12_000)
    walks = [foot([(s["lat"], s["lng"]) for s in stops]) for stops in (line, TOWN_BUS["stops"], INLAND_BUS["stops"])]

    def measure(p):
        d, n = streets.near("car", p, drive)
        if n is None:
            return None
        out = [round((drive[n][1] + d) / 100) / 10, round(drive[n][0], 1)]
        for walk in walks:
            wd, wn = streets.near("foot", p, walk)
            out += [walk[wn][2], int(round((walk[wn][0] + wd) / 10) * 10)] if wn is not None else [-1, -1]
        return out

    centres = [(a["lat"], a["lng"]) for a in AREAS]
    centre = {a["id"]: (a["lat"], a["lng"]) for a in AREAS}
    named = lambda r: re.sub(r"\s+", " ", ((r["names"] or {}).get("primary") or "")).strip(" -|,")
    at = lambda r: (r["bbox"]["ymin"], r["bbox"]["xmin"])
    sure = lambda r: r["confidence"] or 0

    def postcode(r):
        code = ((r["addresses"] or [{}])[0].get("postcode") or "")[:5]
        return code if re.match(r"83(000|1[0-5]0)$", code) else None

    places.sort(key=lambda r: -sure(r))
    siblings = {}
    for r in places:
        siblings.setdefault(named(r), at(r))
    rows, seen, dropped = [], set(), defaultdict(int)

    def add(name, p):
        m = measure(p)
        if m is None:
            dropped["not reachable by road"] += 1
            return
        seen.add(key_of(name) or name.lower())
        area = min(range(len(centres)), key=lambda i: metres(p, centres[i]))
        rows.append([name, area, round(p[0], 5), round(p[1], 5), *m])

    for name, sibling in BY_SIBLING.items():
        add(name, siblings[sibling])

    stays = [r for r in places if r["basic_category"] in STAY and sure(r) >= MIN_CONFIDENCE and r["operating_status"] in (None, "open")]
    # One pin under many different names is a map's default pin for a town, not a building.
    pins = defaultdict(set)
    for r in stays:
        pins[tuple(round(v, 5) for v in at(r))].add(key_of(named(r)))
    trusted = [(at(r), postcode(r)) for r in stays if sure(r) >= 0.95 and postcode(r)]

    def agrees(r):
        """The postcode in its address is one its ten nearest trusted neighbours have."""
        code = postcode(r)
        return code is not None and code in {c for _, c in heapq.nsmallest(10, trusted, key=lambda t: metres(at(r), t[0]))}

    for r in stays:
        name, p = named(r), at(r)
        if not 3 <= len(name) <= 70 or re.search(NOT_A_STAY, name, re.I):
            dropped["not a stay by its name"] += 1
        elif len(pins[tuple(round(v, 5) for v in p)]) >= 4:
            dropped["on a pin shared by many names"] += 1
        elif (key_of(name) or name.lower()) in seen:
            dropped["listed twice"] += 1  # the more certain record came first
        elif sure(r) < SURE and not agrees(r):
            dropped["position not confirmed by its address"] += 1
        elif any(re.search(rf"\b{word}\b", name, re.I) for word in NAMED) and not any(
            re.search(rf"\b{word}\b", name, re.I) and metres(p, centre[area]) < NAMED_KM * 1000 for word, area in NAMED.items()):
            dropped["name and position disagree"] += 1
        else:
            add(name, p)
    rows.sort(key=lambda r: r[0].lower())
    areas = []
    for a in AREAS:
        m = measure((a["lat"], a["lng"]))
        areas.append([a["id"], *m])
    out = {
        "source": f"Overture Maps places {RELEASE}", "release": RELEASE,
        "columns": ["name", "area", "lat", "lng", "driveKm", "freeFlowMin", "stop", "walkM", "townStop", "townWalkM", "inlandStop", "inlandWalkM"],
        "areas": areas, "stays": rows,
    }
    target = ROOT / "public/data/stays.json"
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")))
    print(len(rows), "stays,", target.stat().st_size // 1024, "kB; left out:", dict(dropped))
    for a in areas:
        print(a)

    # The page needs the areas before anybody searches for a hotel, so they are also in its own bundle.
    path = ROOT / "src/data/areas.json"
    bundle = json.loads(path.read_text()) | {"reach": areas}
    path.write_text(json.dumps(bundle, ensure_ascii=False, separators=(",", ":")) + "\n")


if __name__ == "__main__":
    main()
