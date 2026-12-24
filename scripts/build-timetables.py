"""
Writes the operator's published timetables into the repository.

Read by eye on 24 December 2026 from the pictures on
https://phuketsmartbus.com/timetable ("Start 16 January 2026", "Last update,
16 Jan 2026" for the airport line; 15 January 2026 for Patong), then checked
against December's GPS record: buses leave the airport on every slot below.

The pictures repeat one running pattern, so each trip is written here as its
departure and its pattern, and the exceptions stand on their own lines.
When the operator prints a new timetable, change this file and run it.
"""
import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "src/data"
SOURCE = {
    "operator": "Phuket Smart Bus Co., Ltd.",
    "url": "https://phuketsmartbus.com/timetable",
    "effective": "2026-01-16",
    "readOn": "2026-12-24",
}
m = lambda t: int(t[:2]) * 60 + int(t[3:])
hm = lambda v: f"{v // 60 % 24:02d}:{v % 60:02d}"


def write(name, label, direction, names, rows, note=None):
    path = DATA / "timetables" / name
    old = {s["name"]: s for s in json.loads(path.read_text())["stops"]}
    out = {"route": "rawai-airport", "direction": direction, "label": label, "source": SOURCE,
           **({"note": note} if note else {}), "stops": [old[n] for n in names],
           "departures": [{"trip": i + 1, "times": r} for i, r in enumerate(rows)]}
    lines = lambda items: "[\n" + ",\n".join("    " + json.dumps(i, ensure_ascii=False) for i in items) + "\n  ]"
    body = ",\n".join(f'  "{k}": ' + (lines(v) if k in ("stops", "departures") else json.dumps(v, ensure_ascii=False)) for k, v in out.items())
    path.write_text("{\n" + body + "\n}\n")


# Airport to Rawai ------------------------------------------------------------
SOUTH = ["Phuket Airport", "Thalang Public Health Office", "Baan Khian", "Cherngtalay School", "Lotus Cherngtalay", "Surin Beach", "Kubur Kamala", "Phuket FantaSea",
         "Big C Kamala", "PEA Patong", "Karon Circle", "Kata Night Plaza", "Kata Palm", "Sai Yuan", "Rawai Beach"]
USUAL = [0, 10, 20, 30, 40, 45, 50, 53, 58, 90, 102, 112, 117, 127, 140]
FIRST = [0, 10, 20, 30, 40, 45, 50, 53, 58, 80, 92, 102, 107, 117, 130]  # 08:15, ten minutes quicker to Patong
LATE = [0, 15, 25, 35, 45, 50, 55, 58, 63, 95, 107, 117, 122, 132, 145]  # 22:40
half_hours = [hm(t) for t in range(m("09:00"), m("22:00") + 1, 30)]
south = [[hm(m(d) + x) for x in p] for d, p in [("08:15", FIRST), *[(d, USUAL) for d in half_hours], ("22:40", LATE), ("23:30", USUAL)]]
write("airport-to-rawai.json", "Phuket Airport → Rawai Beach", "southbound", SOUTH, south,
      "The 14:00, 15:00 and 16:00 buses go on to Phromthep Cape.")

# Rawai to airport ------------------------------------------------------------
NORTH = ["Rawai Beach", "Sai Yuan", "Kata Palm", "Kata Night Plaza", "Karon Circle", "Bangla Police Box Patong", "Big C Kamala", "Phuket FantaSea",
         "Kubur Kamala", "Surin Beach", "Lotus Cherngtalay", "Cherngtalay School", "Baan Khian", "Thalang Public Health Office", "Phuket Airport"]
# Leaves Rawai (None: starts at Kata Palm), Kata Palm, Patong. Everything else follows from these.
RUNS = """
-     05:20 06:00
-     06:20 06:45
06:45 07:12 07:45
-     07:45 08:20
07:45 08:12 08:50
-     08:45 09:20
08:45 09:12 09:50
-     09:45 10:20
09:45 10:12 10:50
10:20 10:47 11:20
10:45 11:12 11:50
11:20 11:47 12:20
11:45 12:12 12:50
12:20 12:47 13:20
12:45 13:12 13:50
13:20 13:47 14:20
13:45 14:12 14:50
14:20 14:47 15:20
14:45 15:12 15:50
15:20 15:47 16:20
15:45 16:12 16:50
16:20 16:47 17:20
16:45 17:12 17:50
17:20 17:47 18:20
17:45 18:12 18:50
18:20 18:47 19:20
18:40 19:07 19:40
19:30 19:57 20:20
"""
north = []
for rawai, kata, patong in (r.split() for r in RUNS.strip().splitlines()):
    k, p = m(kata), m(patong)
    north.append([*([None, None] if rawai == "-" else [rawai, hm(m(rawai) + 5)]), *[hm(k + x) for x in (0, 5, 10)],
                  *[hm(p + x) for x in (0, 15, 20, 22, 27, 37, 47, 57, 67, 92)]])
write("rawai-to-airport.json", "Rawai Beach → Phuket Airport", "northbound", NORTH, north,
      "The picture prints 18:17 at Cherngtalay School for the 16:20 bus, the same minute as Baan Khian after it. Every other trip is ten minutes earlier there, so it is written here as 18:07.")

# The stop file: the town lines, and the airport line's own copy --------------
path = DATA / "upstream/bus_stop_all.json"
raw = json.loads(path.read_text())
hourly = lambda a, b: [f"{h:02d}:00" for h in range(a, b + 1)]
TOWN = {
    ("Bus to Patong", 68): sorted(hourly(6, 20) + ["15:30", "16:30", "17:30"]),
    ("Bus to Terminal 1", 83): sorted(hourly(6, 21) + ["14:30", "16:30", "17:30"]),
    ("Bus to Terminal 2", 98): hourly(5, 11) + hourly(13, 19),
    ("Bus to Terminal 1", 107): [t[:3] + "30" for t in hourly(5, 11) + hourly(13, 19)],
}
STARTS = sorted((no, deps) for (_, no), deps in TOWN.items())
ampm = lambda v: f"{(v // 60 % 24 + 11) % 12 + 1:02d}:{v % 60:02d}{'AM' if v // 60 % 24 < 12 else 'PM'}"


def first(text):
    clock = text.split(",")[0].strip()
    return m(clock[:5]) % 720 + (720 if clock.endswith("PM") else 0)


SAME = {"Kamala Muslim Cemetery": "Kubur Kamala", "Phuket Fantasea": "Phuket FantaSea", "Patong PEA": "PEA Patong", "Bangla Patong": "Bangla Police Box Patong"}
props = [f["properties"] for f in raw["features"]]
starts = {p["no"]: first(p["time"]) for p in props if p["no"] in dict(STARTS)}
for p in props:
    if p["route"] == "dragon_line":
        p["time"] = p["time"].replace("10:00AM ~ 9:00PM", "7:00AM ~ 7:00PM").replace("10:20AM ~ 9:20PM", "7:20AM ~ 7:20PM").replace("Every 15", "Every 30")
    elif p["route"] == "patong_line":
        origin, deps = [s for s in STARTS if s[0] <= p["no"]][-1]
        p["time"] = ",".join(ampm(m(d) + first(p["time"]) - starts[origin]) for d in deps)
    elif p["route"] == "main_line":
        names, rows = (SOUTH, south) if p["direction"] == "Bus to Rawai" else (NORTH, north)
        name = p["stop_name_eng"].strip()
        name = SAME.get(name, name)
        if name in names:
            p["time"] = ",".join(ampm(m(r[names.index(name)])) for r in rows if r[names.index(name)])
times = iter(p["time"] for p in props)
text, n = re.subn(r'("time":\s*)"(?:[^"\\]|\\.)*"', lambda hit: hit[1] + json.dumps(next(times)), path.read_text())
assert n == len(props) and json.loads(text) == raw  # only the times changed
path.write_text(text)
print(len(south), "from the airport,", len(north), "to it,", sum(1 for r in north if r[0]), "of them from Rawai")

# The home server keeps its own copies of the same files ----------------------
for ours, theirs in [("timetables/airport-to-rawai.json", "timetables/airport-to-rawai.json"),
                     ("timetables/rawai-to-airport.json", "timetables/rawai-to-airport.json"),
                     ("upstream/bus_stop_all.json", "upstream/bus_stop_all.geojson")]:
    (ROOT / "server/data" / theirs).write_text((DATA / ours).read_text())
