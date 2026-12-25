"""
Builds src/data/directRoads.json: the quickest road from the airport to Patong
and to the Old Town, for the drawing on /opsim/case. No bus runs these two
roads non-stop today.

  pip install pyarrow
  python3 scripts/build-direct-roads.py 2026-12-16.0

Same streets, speeds and place centres as build-hotels.py, so the kilometres
and minutes agree with public/data/stays.json. Streets: Overture Maps, from
OpenStreetMap, ODbL-1.0.
"""
import heapq, importlib.util, json
from pathlib import Path

HERE = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location("hotels", HERE / "build-hotels.py")
hotels = importlib.util.module_from_spec(spec)
spec.loader.exec_module(hotels)


def quickest(streets, start, end):
    done, heap = {}, [(0.0, 0.0, start, None)]
    while heap:
        minutes, metres, n, before = heapq.heappop(heap)
        if n in done:
            continue
        done[n] = before
        if n == end:
            path = [n]
            while done[path[-1]] is not None:
                path.append(done[path[-1]])
            return minutes, metres, [streets.at[i] for i in reversed(path)]
        for m, c, d in streets.car[n]:
            if m not in done:
                heapq.heappush(heap, (minutes + c, metres + d, m, n))
    raise SystemExit("no road")


def thin(path, metres=25):
    """Douglas-Peucker: drop the points a drawing cannot show."""
    if len(path) < 3:
        return path
    (ay, ax), (by, bx) = path[0], path[-1]
    dx, dy = (bx - ax) * 110250, (by - ay) * 110570
    length = (dx * dx + dy * dy) ** 0.5 or 1
    off = [abs(dy * (x - ax) * 110250 - dx * (y - ay) * 110570) / length for y, x in path]
    k = max(range(len(path)), key=off.__getitem__)
    return [path[0], path[-1]] if off[k] < metres else thin(path[: k + 1], metres)[:-1] + thin(path[k:], metres)


streets = hotels.Streets(hotels.fetch("transportation", "segment"))
centre = {a["id"]: (a["lat"], a["lng"]) for a in hotels.AREAS}
start = streets.near("car", hotels.AIRPORT)[1]
out = {}
for place in ("patong", "oldtown"):
    minutes, metres, path = quickest(streets, start, streets.near("car", centre[place])[1])
    out[place] = {"km": round(metres / 1000, 1), "freeFlowMin": round(minutes, 1), "poly": [[round(y, 5), round(x, 5)] for y, x in thin(path)]}
    print(place, out[place]["km"], out[place]["freeFlowMin"], len(out[place]["poly"]))
(hotels.ROOT / "src/data/directRoads.json").write_text(json.dumps({"source": f"Overture Maps {hotels.RELEASE}, streets from OpenStreetMap (ODbL)", **out}, separators=(",", ":")) + "\n")
