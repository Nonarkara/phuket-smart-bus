# Phuket Smart Bus — Project Intelligence

This file is the single source of truth for this project. Every Claude Code session should read this before writing a single line.

---

## What This Is

A **simulation that will become a production system**. Today it's a static site with a client-side simulation engine. Tomorrow, when GPS devices on buses and cameras in vehicles start sending data, this becomes the real operational dashboard. The simulation must be so convincing that the bus company wants to plug in their real data — because the system is already built and waiting for it.

**Two audiences, one system:**
1. **Tourists** (mobile-first, phone screen) — "Where's my bus? When does it arrive? How much does it cost vs a taxi?"
2. **Operations / Owner** (50"+ wall screen, also accessible on phone) — "Where are all my buses? How many passengers? How much revenue today? Where's the demand?"

---

## The Vision: Simulation → Production Pipeline

### Phase 1: NOW — Static Simulation (GitHub Pages)
- Client-side engine computes all vehicle positions from published timetables + `new Date()`
- No backend, no server costs, no API keys
- 30× time acceleration so a visitor sees a full day unfold in minutes
- Every number on screen traces back to the demand-supply chain: flights land → passengers arrive → buses collect them → revenue earned → CO₂ saved

### Phase 2: NOW (supply side) — LIVE mode on /ops
**Two systems (2026-12-26).** `/ops` is the real day and never simulates buses. The simulated day is `/opsim/replay` (`DashboardV2` with `source="sim"`; the address decides, there is no switch and no `source=` parameter; `retiredTarget` sends the old `/ops?source=sim` links on). LIVE never turns into SIMULATION by itself. Rules: STYLE.md, "Two systems". Below, REPLAY means `/opsim/replay`:
- **ONE live path. Don't build a second.** `functions/api/live-buses.ts` (Cloudflare Pages Function) → `src/engine/liveOps.ts` (polls it every 15 s, ref-counted) → LIVE UI. A parallel producer that injected real buses into the SIMULATION map (next to simulated ghosts, on a replay clock) was removed for exactly that reason.
- **Feeds** (`shared/pksbFeed.ts`): primary is the **keyless** tracker `po-smartbus.phuket.cloud/vehicles/last` (needs a `smartbus.phuket.cloud` Referer, no token; rows = plate, lat/lon strings, speed, JSON-string `data` with `HangXiang` heading, `GPSTime`, `PeopleCur` on-board count). Optional enrichment: `smartbus-pk-api …/bus-news-2/` with `SMARTBUS_BEARER_TOKEN` (Pages secret) adds line + destination. Joined on `plateKey()` ("10-1230ภูเก็ต" → "10-1230"). Edge-cached 10 s. (The old open CORS proxy `functions/api/vehicles/last.ts` was deleted 2026-10-16; `/api/vehicles/last` is a 404.)
- **Keyless tracker clock lies about its zone** (verified 2026-09-29): `GPSTime`/`RecvTime` are Bangkok wall time stamped `Z`; `UpdateTime` is real UTC (server receive). `resolveKeylessFixTime` takes the reading of GPSTime nearest UpdateTime that isn't after it — "nearest now" picks the wrong one for any fix >3.5 h stale. Trusting the `Z` put every fix 7 h in the future, so every bus looked fresh. `Speed` is tenths of a km/h (529 = 52.9). `LiCheng` is an odometer in metres. `Online` is the device-connected flag. Token feed still uses `normalizeTrackerTime`.
- **Passenger counter is not reporting** (2026-09-29): PeopleCur/CurPeople/PeopleUp/PeopleDown/IncrPeople were 0 on all 24 buses at 11:00 with 8 driving. A counter that has never read >0 is "no counter" — riders and fares null, never ฿0 and never modelled into the study archive. Ask PKSB whether APC is fitted/enabled on the CMSV6 platform.
- **Two fleets, two feeds — the official map (smartbus.phuket.cloud) draws both** (verified 2026-10-01): keyless = 24 town buses 10-1227…1250; token `bus-news-2` = 30 line buses 10-1147…1292 (Airport–Rawai, Patong, Dragon), ~1 fix/min. The relay merges both (`feed: "keyless" | "token"` on each bus). `SMARTBUS_BEARER_TOKEN` is set as a Pages secret (the official site ships it in its public JS; never commit it). Token row time: `data.time` is the server *poll* time — the fix is `gpstime`, Bangkok wall time; `fix_age_s` confirms it; `stat` = online/offline.
- **Research record (D1 `phuket-smart-bus-fixes`, binding `FIXES`)**: every distinct fix from both feeds, PK (plate, fix_ms), INSERT OR IGNORE, no expiry — written by the same tick as the KV ledger. Schema `migrations/0001_fixes.sql`. `/api/research/fixes?date=&format=csv` exports a service day (03:00→03:00 BKK); `/api/research/day?date=` returns `shared/research.ts`'s analysis (finished days cached in KV `research:v1:`); `/research` draws it (Marey time–distance diagram, trip times, headways, stop-to-stop minutes, p85 running time per hour). Line geometry for functions: `shared/lineGeometry.json`, rebuilt by `npx tsx scripts/build-line-geometry.ts`.
- **`data/pksb.sqlite3` `vehicle_history` is NOT real GPS**: the old server's schedule mock stamped real device IDs onto simulated positions (trips on the clock face, 115.0-min runs, 700 km/h jumps). Never use it as history.
- **The tracked fleet is town buses, not the airport line** (verified 2026-09-30 from 2,730 raw samples): none of the 24 buses (10-1227…10-1250) came within 17 km of HKT, Rawai or Patong. They run Phuket Town routes (Saphan Hin, Chalong, Central, Bus Terminal 2, Kathu side) — mostly a morning run, a 3–7 h halt, an evening run; ~114 km and ~4.6 h moving per bus-day. The airport-line simulation is not a model of this fleet; `/study` counts `busesReachedAirport` per day so the claim stays checked. Never mine a route polyline from this feed (6e74122 did, corrupting the official Airport–Rawai GIS line; reverted in e6727cf).
- **Runs, not trips**: the feed has no line, so the archive counts a *run* = leaving a halt of ≥10 min, *hours moving* = fix-to-fix steps ≥50 m taken ≤3 min apart, and `no_fix` = no new fix for 15 min (flagged `lostWhileMoving` if it was driving). Ledgers without `rules: 2` predate this and show those figures as null.
- **Study archive** (`shared/gpsBatch.ts`, one writer: `/api/collect/tick` on the `phuket-smart-bus-collector` cron): km from the odometer (GPS trace kept beside it, reads ~10% short), only fixes taken that Bangkok day, each fix once, per-minute coverage of 05:00–24:00, raw samples kept 45 days, the day ledgers for good (they carried the same 45 days until 2026-12-22, which had already deleted 1 October to 6 November from `/study`). `/api/collect/week?from=…&days=7` is the report. `POST /api/collect/gps` is closed unless the `INGEST_TOKEN` secret is set. `/api/collect/tick` is closed unless the request carries `Authorization: Bearer <TICK_TOKEN>`; the same secret lives on the Pages project, the collector worker and GitHub (backup workflow). The collector worker has no fetch handler and no workers.dev URL.
- **Line + trips from geometry** (the keyless feed has neither): a fix ≤250 m from one route polyline and ≥400 m farther from every other is a vote; 2 votes assign the line (shared road, e.g. Patong beach, stays "identifying"). A trip = arriving within 400 m of a terminal after ≥50% of the line's length since the last one (Airport↔Rawai, Old Town↔Patong; Dragon = a lap). Departure time = last fix at the origin terminal.
- **Riders, best evidence first**: `apc-count` (every rise in `PeopleCur` during the trip is a boarding — a lower bound) → `scheduled-run` (model's boarded load for the run it matches, ±30 min, today's weekday) → `hour-average` → `line-occupancy` (local lines). Each trip stores its basis; the UI says counted vs modelled. km = fix-to-fix haversine (jitter <15 m, jumps >120 km/h, gaps >10 min dropped). Ledger persists per Bangkok date in localStorage and only counts what it observed ("observed since"). No "walked away" in LIVE — GPS can't see it.
- **The simulation runs on the departures the real buses made** (2026-10-18). `src/engine/measuredSupply.ts` turns `/api/research/period` into, per weekday, the latest recorded day's Airport-line departures (southbound from HKT = `fwd`, northbound with the real airport-arrival minute = `rev`; a day with <5 trips either way is an outage and skipped). `setMeasuredAirportSupply()` in `fleetSimulator.ts` installs it; `getAirportDepartures(dow)` / `getAirportboundTrips(dow)` honour it, `getPublished…()` always return the timetable (the rider countdown uses those). Every day-keyed cache checks `getSupplyVersion()`. The /ops timebar shows `AS RAN · <date>` ⇄ `TIMETABLE`; DAY REPORT's ±N fleet re-runs compare against whichever is in force, and an added bus runs that day's median trip time. Measured reality (2–16 Oct): 13–20 complete trips each way vs 30 published (the 2025 file said 20), median 120–137 min vs 95. Since 2026-12-26 it uses every recorded departure, not only the trips seen end to end (lesson 16). Ceiling: a silent tracker still hides a departure, and simulated buses on the map still move at timetable speed.
- **Arrival page** (`/`, `src/components/passenger/Arrive.tsx`, 2026-12-24; rules in STYLE.md, "The arrival page"): `trip.ts` decides bus or car from the timetable, `src/data/arrival-prices.json` (price ranges with sources) and `public/data/stays.json` (hotels, each with its road distance and walk to the bus, built by `scripts/build-hotels.py`). The rule since 2026-12-25 is bus always, with two exceptions: `answer()` says taxi only when no airport bus is running (before the first one: from an hour ahead) or none goes there (no stop within a 2 km walk, or within a 12 km short ride, `Hop`, that is less than half of the way from the airport). A long wait or a group that saves nothing still gets the bus, and the page says so. The answer leads with `save`, cheapest against cheapest and dearest against dearest. Three buses count: the Smart Bus (tracked), Airport Bus 8411 (its operator's printed time at every stop) and the province's 8580 (no printed times or stop list found: longest wait counted, stops from news reports). The last two are never shown as live. Phuket Bus Express is only listed, because reports disagree on whether it runs. `grades.ts` gives every way to go 1 to 3 on the eight letters (`JUDGED` is the owner's judgement; Budget, Duration and Green are computed, Green from `carbon.ts`; its reasons are `why` in `arriveText.ts`, change both together). `Buses.tsx` draws the three buses and beeps, `Ride.tsx` the ride over the real road (`src/data/ride.json`, rebuilt by `scripts/build-ride.py` when the line changes), `Report.tsx` the eight windows and the balloons, `card.ts` the picture to share (loaded on tap; `?to=<area>` opens the page on its place). `ArriveMap.tsx` is the island, `Manual.tsx` the instruction sheet, `arriveText.ts` the words. Phuket Town is served by Airport Bus 8411, not by the Smart Bus. `searchStays()` matches word starts, then letters anywhere, then one slip; every hit carries its own answer and stands on the drawing. Boarding is at the Domestic Terminal, Exit 3 (the operator and the airport agree).
- **The board at a stop** (`/stops`; the front door until 2026-12-24, `src/components/passenger/`, the drawn island since 2026-12-23; layout rules in STYLE.md, "The rider's island"): `riderBoard.ts` holds the stop, both ways out of it, live buses and timetable; `NextBoard.tsx` draws the first screen (wide and tall); `IslandMap.tsx` the terrain, roads and buses; `view.ts` the projection and `placeNext`, which shares one line between the next bus and the times down the road; `places.ts` the named places and when a bus reaches them; `Sheet.tsx` a native dialog for `StopPicker.tsx`, `TicketSteps.tsx` and the street map (`RiderMap.tsx`, every bus reporting ≤15 min); `riderText.ts` every word in EN/TH/ZH. `src/data/island.json` is rebuilt by `python3 scripts/build-island.py <cache.npz>`. `pickNext()` decides what time the page may state (rules in its comment and in STYLE.md). The Old Town ↔ Patong timetable lists each stop once per run, so `getNextPublishedArrival` follows the run to its end to know its direction (until 2026-12-22 it gave town-bound riders the Patong-bound time). A bus standing within 400 m of the terminal it was driving to is the next bus the other way ("Waiting", no invented departure time): the tracker keeps the old destination until it leaves. `arrivals.ts`: minutes = metres along the line to the stop ÷ median pace (min/km) of recorded trips for line·direction·hour (hour needs ≥3 trips, else direction, else line); no recorded pace → distance only, never invented minutes. The pace itself comes from `GET /api/research/pace` (~1 kB, cached per service day) — **not** from `/api/research/period`, which carries 33 service days of trips (210 kB, up to 15 s on a cold cache) and was gating the rider's first ETA behind a download it did not need. The rules live once, in `shared/pace.ts`, and both the endpoint and the browser call it. Direction: tracker destination text → movement since the last poll → last terminal left. Town buses (keyless, no line) are on the map only. Ceiling: ignores dwell and the turnaround leg — upgrade with per-stop medians from `Trip.stopMin`. The timetable countdown and flight board run on the Bangkok wall clock, never the 30× sim clock.
- **LIVE runs on the day's SERVICE, not on what this tab saw** (2026-10-28). Before this, LIVE knew where the buses were (the 15 s relay) and what the browser had observed since it opened (a localStorage ledger) — so a wall screen opened at 16:00 said "3 trips completed, observed since 09:14" while the archive held the whole day. Now:
  - `GET /api/research/service?date=YYYY-MM-DD` — the day's service, projected from the same research analysis (rules v2) to the trips and nothing else: per line the buses that reported and each trip's departure minute, arrival minute and duration. 4.7 kB for a 26,000-fix day, against 144 kB for the full research day. A running day is re-analysed at most every two minutes; a finished day is analysed once. The same response carries the collector's day ledger (`fleet`: km, runs, vehicles, coverage) so the screen asks the record once.
  - `src/engine/liveService.ts` — the model: the plan (the official PKSB timetable, through `getPublishedAirportTrips()`) against the record. One frame for both: a service day runs 03:00 → 03:00 Bangkok, so a 00:30 arrival is 1470 minutes and not −1380 (`toServiceFrame`).
  - **The supply in force in LIVE is today's recorded service**: the departures the trackers recorded, plus the published departures still ahead. A published departure whose time has passed with no trip recorded it leaves the supply — the record does not say it ran, and a supply that counts seats nobody offered is not a measurement. The live slot (`setLiveAirportSupply`) applies **only while the real clock is in force**, so the replay's recorded-weekday supply and the live one never mix.
  - The wall reads it: the rail's **SERVICE block** (plan against record, both directions, with the rule that a trip whose tracker goes quiet leaves no trip) and the story row's trips/kilometres now come from the record, not from the tab's memory. The count is a count of what the RECORD HOLDS — it is never presented as a verdict on what ran, because it undercounts by construction. **Departed and arrived are two counts** (2026-10-29): a trip is published only when the bus reaches the far terminal, an hour or two after it left, so the record carries a `Departure` the moment a bus is 1.5 km clear of a terminal zone (a kerb wobble across the 1 km zone is not one). The supply in force counts a departure at once; a northbound bus still on the road arrives at its departure + the median of this line's recorded northbound trips (the published median until three are recorded) — a measured pace applied to a known departure, never shown as a trip. The service endpoint's cache shape is `v3` for this reason.
  - **Published end-to-end on this corridor is two to two and a half hours (see "Bus Timetable"; the figures below are the 2025 timetable's), not the 95 min in `config.ts` and the docs.** The official timetable's own first-stop→last-stop times are 120–133 min southbound and 102–147 min northbound; the recorded trips run 105–140 min (southbound) and 122–199 min (northbound). The 95-minute figure is the passenger-facing comparison number, and it is not the timetable's. Every published-vs-recorded comparison in the service block reads both from the timetable, so they are the same measure.

- In LIVE the demand side (flight board, hours drawing) runs on the real Bangkok clock + today's weekday via `setClockOverride`. Its hours are plain rows; only on `/opsim/replay` are they buttons that move the clock (`onHour`, `scrubToHour.ts`).

Still to come when the bus company provides direct device GPS:
- Replace `fleetSimulator.ts` with real GPS telemetry from devices on buses
- The `VehiclePosition` type already has `telemetrySource: "public_tracker" | "direct_gps" | "schedule_mock"`
- The `dataProvider.ts` layer swaps from engine to API calls — UI code doesn't change
- The ingest endpoints already exist in `server/app.ts`: `/api/integrations/vehicle-telemetry`

### Phase 3: FUTURE — Camera + On-Demand Intelligence
- Seat cameras → real occupancy data (the `SeatAvailability` type is ready)
- Driver attention monitoring (the `DriverAttentionStatus` type exists)
- Passenger flow counting → boarding/alighting at each stop
- On-demand bus dispatch based on real-time demand hotspots
- All the TypeScript types for these are already defined in `shared/types.ts` — the system is designed to receive this data

---

## Architecture

### Static Site (current)
```
src/
├── App.tsx                    # Entry: mobile detection, routing (/ops, /v2, /)
├── DashboardV2.tsx            # v2 demand-supply dashboard (now also at /ops)
├── engine/                    # Client-side simulation (replaces server)
│   ├── liveOps.ts             # LIVE ledger: tracker fixes → trips/km → ฿ at modelled load per run
│   ├── simulation.ts          # SimState, getLiveTotals, line P&L — consumes demandSupplyEngine
│   ├── demandSupplyEngine.ts  # THE engine: flights → queue → buses → revenue, both directions
│   ├── travelBehavior.ts      # Region-based bus-capture heuristics (Europeans rent cars, …)
│   ├── opsFlightSchedule.ts   # Per-dow fuzzed schedule (190+ base flights, 5% cancel, ±15% pax)
│   ├── aircraftData.ts        # Airline→aircraft assignments, seat counts, load factor
│   ├── fleetSimulator.ts      # Bus positions, sim clock, DAY·60s sweep, polyline math
│   ├── v2OpsPanel.ts          # Hourly balance rows, operator fleet panel, peaks, getDayDebrief()
│   ├── dayLines.ts            # The recorded day's airport runs (Trips); the simulated day's departures
│   ├── headlineMetrics.ts     # Hero-strip math
│   ├── dataProvider.ts        # Thin adapter; legacy tourist-app chain (kept for /)
│   ├── routes.ts              # GeoJSON route/stop loader
│   ├── config.ts              # Route definitions, pricing, competitor data
│   ├── decisionEngine.ts      # "Go now" / "Wait" (legacy chain)
│   ├── impactSimulator.ts     # CO₂/revenue/accent (legacy chain)
│   ├── environmentSimulator.ts # Seasonal weather model
│   ├── flightData.ts          # 65 peak-day flights fixture (legacy)
│   ├── scheduleService.ts     # Timetable lookups (legacy)
│   ├── transferHubs.ts        # Bus-to-ferry connections
│   ├── time.ts                # Bangkok timezone math
│   ├── geo.ts, polyline.ts    # Haversine, polyline interpolation + cum meters
│   ├── gistda.ts, safetyData.ts, roi.ts # Live integrations / investor math
│   └── i18n.ts                # Text helpers
├── components/
│   ├── LiveMap.tsx             # Leaflet map (tourist view)
│   ├── v2/                     # The /ops dashboard split
│   │   ├── HoursDrawing.tsx    # Riders carried, riders missed and seats, hour by hour, both ways (words: engine/hoursRead.ts)
│   │   ├── DayReportModal.tsx  # End-of-day debrief: add/pull buses per hour, ±N fleet re-runs net of opex
│   │   ├── OperatorFleetPanel.tsx # One row per in-service bus
│   │   ├── NowScreen.tsx       # /ops first screen and its evidence (now.css)
│   │   ├── NowDrawing.tsx      # The island, the airport road and the buses
│   │   ├── WaitsDrawing.tsx    # One end's day: buses that left and the waits between them
│   │   ├── MainNav.tsx         # The two systems: OPS and SIM places, and the door between them
│   │   ├── systems.css         # The simulator's red (.is-sim), and the door
│   │   ├── TripEarns.tsx, RoadSafety.tsx, DriverTablet.tsx # /roi, /governor, /driver
│   │   ├── Study.tsx, FleetDetail.tsx, OneBusDrawing.tsx # /study (four weeks), /fleet/raw (one bus, table)
│   │   ├── V2LiveMap.tsx       # Wall-screen map (imperative markers)
│   │   ├── V2Shared.tsx        # Counter, InsightCard, helpers
│   │   └── SimulationControls.tsx # Speed, DAY·60s, day picker
│   ├── WelcomeSheet.tsx        # Tourist bottom sheet
│   ├── DecisionPanel.tsx       # "Go now" advice card
│   └── ... (16 components total)
├── data/upstream/              # Bundled GeoJSON routes + stops + fixtures
├── lib/
│   ├── i18n.ts                 # 919 lines of 6-language UI strings
│   └── vehicleAnimation.ts     # CSS transition helpers
└── styles.css                  # 5,000+ lines (includes v2 dark theme)

functions/api/live-buses.ts     # Cloudflare Pages Function: PKSB tracker relay (token server-side)
shared/pksbFeed.ts              # Tracker parser shared by the edge relay and server/

server/                         # Express backend (preserved, not deployed)
  ├── app.ts                    # 30+ API endpoints ready for production
  ├── services/providers/       # Bus, weather, AQI, traffic providers
  └── services/                 # Decision engine, transfer hubs, operations
```

### Key Design Decision: The Server Code Stays

The `server/` directory is the production backend. It has:
- Real GPS telemetry ingest endpoints
- SQLite persistence for vehicle history
- Background worker for 15-second snapshots
- Live bus API integration (`smartbus-pk-api.phuket.cloud`)
- Seat camera, driver monitor, passenger flow ingest

Don't delete it. When GPS data becomes available, we switch from `src/engine/dataProvider.ts` (client-side simulation) to `src/api.ts` (server API calls) by changing one import in `App.tsx`.

---

## How the Simulation Works

### The Demand-Supply Chain (BOTH directions)

Every number on screen traces back to this chain. The model is **bidirectional** — both legs conserve exactly.

```
INBOUND (arriving pax ride out):
  Flights land at HKT Airport (~190 base flights, real airlines + charters, fuzzed per dow)
  → Passengers clear customs (20-45 min ramp)
  → Per-flight bus-capture by passenger origin (heuristic table — see travelBehavior.ts)
        SE Asia 7% (Bangkok/KL/SIN budget carriers)
        East Asia 5% (Seoul/Tokyo)
        China 4% (tour coaches dominate)
        India 5%
        Russia/CIS 3% (package transfers)
        Europe 3% (rental cars + private transfers)
        Middle East 3% (private vans)
        Other 4%
  → Fleet-wide weighted average ≈ 5% (operator's planning figure)
  → Buses depart on PKSB timetable (30 daily airport departures, capacity 25)
  → Queue FIFO with 60-min patience; abandoned → Grab (counted as missed ฿100s)
  → Boarded pax delivered progressively along the route
  → Revenue = delivered × ฿100

RETURN LEG (departing pax ride back to the airport):
  Each departing cohort must be at the airport 1h before takeoff
  → Bids onto the latest northbound bus that makes the deadline
  → Cascades to earlier buses if the chosen one is full
  → Nobody rides a bus that lands them >3h early (not a real alternative)
  → Whoever can't fit (or has no feasible bus) takes a Grab → missed ฿100
  → Boarded pax count as delivered when the northbound bus reaches HKT

MONEY (combined both directions):
  → Revenue = delivered × ฿100
  → Lost revenue = (abandoned + return-leg-lost) × ฿100
  → CO₂ saved = paxDelivered × 28 km × 0.15 kg/pax-km (APTA, sourced from roi.ts)
  → Grab equivalent = delivered × ฿720 avg
```

**Nothing decorative.** If a number doesn't trace back to this chain, it shouldn't be on screen.

**Real-fleet screens show only what the trackers send (hard rule, 2026-10-05).** `/fleet`, `/fleet/raw`, `/research`, `/study` and LIVE mode never attach a modelled or invented value to a real plate: no driver names (no feed carries them), no seats or occupancy (every counter reads 0 = unknown), no per-bus revenue, "missed ฿" or flight-matched losses. A modelled figure may appear only on a simulation surface, labelled "modelled". The "Truman Show" panel (1c773d4, removed in af8bea7) broke this on the default `/fleet` view and is the reason for the rule. See also `DESIGN.md` evidence rule.

The hour-by-hour diagram (`HoursDrawing.tsx`, on Now under "Seats by hour", since 2026-12-26 the only one: it replaced the equation, the balance chart, the hour table and the missed-by-hour strip) is the operator's read: per hour and per direction, riders carried, riders missed and the seats offered, with the same hours as a table one line under it. **An hour is counted in trips short. Only `/opsim/day` counts buses to add**, because one bus makes several trips a day; Now, the day report and the chart must not say "add a bus" (2026-12-24).

Conservation: `demand = boarded + lost` at every minute for both directions; `getLiveTotals(t).paxDelivered = inbound.deliveredCum[t] + outbound.deliveredCum[t]` at every minute, asserted by tests.

### Time Acceleration

- `SIM_SPEED = 30` → 1 real second = 30 simulated seconds
- Service window wraps within 06:00–22:30 so buses are always running
- `getSimulatedMinutes()` is the single source of simulated time

### Vehicle Positioning

Buses follow the **actual road polyline geometry** (3,944 points for the Airport line), not straight lines between stops. The flow:

1. `getSimulatedMinutes()` → current sim time
2. `buildTripOccurrences()` → which trips are active at this time
3. Time-based offset → distance along route in meters
4. `posOnPolyline()` → binary search polyline cumulative distance → exact lat/lng on the road
5. CSS `transition: transform 1.5s linear` on Leaflet marker icons → smooth visual glide

**Critical lesson learned**: React-Leaflet's `<Marker>` doesn't reliably update position on prop changes. Use **imperative `L.marker()` with `setLatLng()`** via a `VehicleLayer` component that uses `useMap()`. CSS transition on `.bus-marker-icon` smooths the movement between ticks.

---

## Real Schedule Data

### Bus Timetable (Official PKSB, effective 16 Jan 2026)

Read by eye on 24 December 2026 from the pictures on https://phuketsmartbus.com/timetable and written by `scripts/build-timetables.py` into `src/data/timetables/`, `src/data/upstream/bus_stop_all.json` and the server's copies. **When the operator prints a new timetable, change that script and run it; never edit the JSON by hand.** Until that day the site ran on the January 2025 timetable (20 departures each way), so every missed-rider and buses-to-add figure before then is too high.

**Phuket Airport → Rawai Beach (southbound)**: 30 departures/day: 08:15, every 30 min 09:00 to 22:00, 22:40, 23:30. 140 min end to end. The 14:00, 15:00 and 16:00 go on to Phromthep Cape.

**Rawai Beach → Phuket Airport (northbound)**: 28 trips/day reach the airport, 23 from Rawai Beach (06:45 to 19:30) and 5 that start at Kata Palm (05:20, 06:20, 07:45, 08:45, 09:45). Median 152 min, 157 for most trips from Rawai. Two trips can leave at the same minute from different stops (07:45 at Kata Palm and 07:45 at Rawai), so never key a northbound trip by its departure minute alone.

December's GPS record agrees: buses leave the airport on every half-hour slot, on 17 to 22 of 23 days.

**Old Town ↔ Patong** (15 Jan 2026): 18 a day to Patong, 19 back, ฿50. **Terminal 1 ↔ Terminal 2 shuttle**: 14 each way. **Dragon Line**: every 30 min, 07:00 to 19:00, free.

The same vehicles rotate through both directions; the duty cycle is ~312 min per bus (140 down + 152 up + 20 min turnaround at the airport curb). `publishedRunning.ts` reads the running times from the files. The 95-minute figure in `config.ts` is the passenger-facing comparison number, not the timetable's (lesson 14, written when the 2025 timetable said 130 and 147).

Travel times by the timetable:
- Airport → Patong: **90 min** (via Surin/Kamala)
- Airport → Kata: **112 to 117 min**
- Airport → Rawai: **140 min**
- Old Town (Terminal 1) → Patong: **60 min**; Patong → Old Town: **70 min**

### Ferry Schedules (from phi-phi.com + pier websites)

- **Rassada → Phi Phi**: 08:30, 11:00, 13:30, 13:45, 15:00 (~2hr ferry)
- **Rassada → Ao Nang**: 08:30 only (~2hr), return 15:00
- **Bang Rong → Koh Yao Noi**: 09:30, 11:00, 13:30, 17:00 (~40min speedboat)
- **Chalong → Racha**: 11:30, 16:00 (~35min speedboat)

### Orange Line Competitor (Route 8411)

Government-operated, Airport → Phuket Town:
- ฿85-100 fare, every 60-90 min, 08:00–21:00
- 80 min trip, 3 simulated buses
- Stops: Airport, Boat Lagoon, Central/Big C, Pearl Village, Bus Terminal 1

### Peak Day Flight Data

**HKT 2025, from AOT's own Air Traffic Report 2025** (verified 2026-10-20): **17,474,051 passengers** (10,837,291 international + 6,636,760 domestic) over **106,585 aircraft movements** (48,761 domestic + 57,824 international); 96.44% of the 2019 record of 18,118,440, and 40% over the airport's 12.5M designed capacity. Secondary sources (C9 Hotelworks, The Thaiger) report 17.4M and 106,581 — the same year rounded down and a revision apart. **Use AOT's figure on the site; quote the others only as what those sources said.** The site had both numbers on different pages until 2026-10-20, which is exactly the kind of contradiction that makes a research surface unciteable.

The `peak-day-flights.json` fixture carries ~190 base flights with real airlines (TG, FD, SL, PG, SQ, EK, QR, CA, CX, KE, ZF (Azur Air), 6E, AY, VJ, etc.) and origins across Bangkok, Singapore, KL, Moscow, Beijing, Shanghai, Hong Kong, Delhi, Dubai, Frankfurt, Milan, Seoul, Tokyo, Doha, and more. `opsFlightSchedule.ts` builds 7 deterministic per-dow variations (seed by dow): 5% cancellation, ±15% pax jitter, ±10 min time jitter, plus 0–2 charter flights per day (TUE adds a Rassada ferry + Bang Rong speedboat; SAT adds an Azur Air Yekaterinburg + Korean Air Seoul; SUN adds an Azur Air + a Chalong speedboat). Day-of-week volume factors: SUN 1.10, MON 0.95, TUE 0.85, WED 0.85, THU 1.00, FRI 1.05, SAT 1.18.

Aircraft assignments come from `aircraftData.ts` — each airline's fleet is keyed (e.g. TG gets 777-200ER / A350-900, EK gets A380-800 / 777-300ER). The same flight keeps the same airframe across days; only the load factor varies with the fuzz. Pax can never exceed seats.

---

## Pricing (Realistic 2025 Phuket)

| Mode | Airport→Patong | Airport→Old Town | Airport→Kata |
|------|---------------|-----------------|-------------|
| **Smart Bus** | ฿100 | ฿100 | ฿100 |
| **Grab/taxi** | ฿600–1,000 | ฿400–700 | ฿500–900 |
| **Tuk-tuk** | ฿500–3,000 | ฿300–1,500 | ฿400–2,500 |

Tuk-tuk range is intentionally wide — they're unmetered, unregulated, and the price depends entirely on how well you bargain.

---

## Design Rules for This Project

### The Tourist App (Mobile First)

- `bus.nonarkara.org/` answers "bus or taxi" for somebody who has just landed; `/stops` is the drawn island and the next bus. Both are in EN, TH and ZH. Rules in STYLE.md, "The arrival page" and "The rider's island".
- That page and Now (`/ops`) are set in Kanit, one family for Thai and Latin. Every other surface keeps Source Sans 3, IBM Plex Sans Thai and Josefin Sans. **Not Inter** — see the anti-slop rules below and the ban at the top of `src/styles.css`.
- The older tourist shell (bottom sheet, route pills, six languages in `src/lib/i18n.ts`) still serves other hosts.

### The Operations Wall (50"+ Screen First)

- Dark theme (night sea `#0a2630` on Now) — reduces eye strain in ops rooms
- One drawing (`NowDrawing.tsx`, `NowScreen.tsx`, `now.css`): the airport road on the island above, the day's waits at each end below, the evidence under the first screen. Rules: STYLE.md, "The Now drawing"
- `zoom: clamp(1, calc(100vw / 1920), 3)` on `html.ops-mode` — auto-scales for any display size
- Every metric derived from the demand-supply chain, not hardcoded

### The Operations Wall — what is on screen and why

- **First screen** (the drawing, 2026-12-23): the island, then for each end of the road its figure and its waits. LIVE: minutes since the last airport bus left each end against the usual gap, how many left and are still due, departures nobody saw, buses heard, flood, riders. REPLAY: ฿ missed at the airport's end and buses to add at Rawai's, both by estimate, with `wanted = boarded + not served + waiting`, all from one `atMinute()` frame. LIVE shows one modelled figure, "riders missed so far today, by estimate" (`missedToday()` in `src/engine/missedToday.ts`: modelled demand against today's recorded departures, both directions, since 03:00, said in two figures; `HoursDrawing.tsx` shows the hours that add up to it; hidden before 03:00 and when it is 0). It never shows missed baht, and never buses to add: that question belongs to the simulator. The words come from `src/engine/nowReadout.ts`.
- **The waits** (`WaitsDrawing.tsx`, since 2026-12-27): a row for each end of the airport road, a mark for each bus that left and a block for each wait. LIVE reads `departed` and `unrecordedMin` from the service record (`liveService.ts`) and the buses still due from `PUBLISHED_DEPARTURES` (Rawai's own, without the Kata Palm starts). The simulated day reads `getReplayDepartures()` in `src/engine/dayLines.ts`. The runs along the road are on Trips only. The simulated airport line runs to its terminals (`withTerminal` in `fleetSimulator.ts`): the stop file ends at Thalang and Sai Yuan, and until 2026-12-23 the buses stood there until their trip was over.
- **Evidence below it**: airport line plan against record (Live only), seats by hour, flights, weather/sea/flood, every bus, where the numbers come from. Words on the first screen link to it.
- **Below the first screen a striped panel is modelled, a plain one is measured.** On the first screen a modelled figure says "by estimate".
- One PKSB bus count everywhere: the fleet table excludes the Orange Line 8411 competitor (it shares the airport route id). Trips/km are bus figures: both directions, full 54 km line, measured trip length when AS RAN.
- Below 960 px, or on a tall page, the island is a band and each end's words stand over its row. The Leaflet map (`V2LiveMap`) opens full screen from "Street map".
- **Day report** (in the replay controls, and auto-opens when DAY·60s freezes on 24:00): `getDayDebrief()` — 3-term conservation `collected + lost + waiting = couldHave` at midnight (the 22:30 curb queue is a different, larger number), hours short of seats (฿ missed there), hours with empty trips (× ฿1,467, `TRIP_OPEX_THB`), and −2…+8 whole-day fleet re-runs netted against the round trips each one drives (`ROUND_TRIP_BAHT` in `tripCost.ts`, about ฿2,930, the same cost /opsim and /roi use).
- LIVE and REPLAY words carry distinct React `key`s — the replay cells are ref-written per frame, and reused DOM froze a stale ฿ once.
- Basemap is plain OpenStreetMap + a "smart invert" CSS filter (`invert(1) hue-rotate(180deg)`, never `grayscale` first). **Not CARTO** — CARTO's raster tiles started demanding an API key and watermarked the whole map. The design reference is 1440×900 css px scaled by `zoom`; every ops surface must fit above the fold at that size — the left column may scroll, the map column never does.
- Type floor in `.v2--operations`: 13 px labels, 14–15 px data, 17 px body, 30 px+ hero figures. Do not reintroduce 9–11 px microcopy on the wall.

### CSS Transition Rules for Animation

- Bus markers: `transition: transform 1.5s linear` with `will-change: transform`
- Region bars: `transition: width 1.5s ease`
- Counter numbers: `requestAnimationFrame` with ease-out cubic over 1200ms
- Flight flash: `@keyframes v2-flash` 3s ease-out
- Tick interval: 1s for vehicle positions, 1s for stats, 200ms for countdown timer

---

## Anti-slop design rules (HARD — never re-create these)

These are known AI design-slop patterns. They sit **on top of** the palette and
type rules at the top of `src/styles.css`, and on top of the map-first rule: on
an operations surface the map is the hero and gets the most area.

Check every page you touch before shipping. A hit is a defect, not a preference.

1. **Boxes fit their content.** No card, button or panel much wider or taller
   than the text inside it. Padding proportional to type size (~0.5–1.5× line
   height), never a fixed fat pad. No fixed/min-heights that leave dead space
   under short text. **An ellipsis truncating a label means the box lost.** Fix
   the box or shorten the copy — do not ship the "…".
2. **Balanced composition.** Deliberate grid, balanced visual weight. No heavy
   side beside an empty side, no orphan block. Check 1440 / 1024 / 390 and
   squint: the masses should balance.
3. **Readable line length.** Body lines 45–75 characters, ideally 60–70;
   `max-width: 65ch` for prose. Thai/Chinese keep the same physical measure
   (~30–45 characters). Wide screens get columns or margins, never a
   full-width paragraph.
4. **No AI-slop fonts.** Banned as primary: Inter, Poppins, Montserrat, Roboto,
   Open Sans, Lato, DM Sans, Space Grotesk, Geist, Plus Jakarta Sans, Manrope,
   Nunito, system-ui-as-design-font. This project's canonical set is already
   set: **Josefin Sans** (display) + **Source Sans 3** (body) + **IBM Plex
   Sans Thai** (non-looped Thai). Max two families per surface.
   **No monospace as a UI face — JetBrains Mono is banned outright** (removed
   2026-10-19 after it set "4 min" in a code-editor face at 44px on the
   rider's phone). Figures that must line up use
   `font-variant-numeric: tabular-nums` in the body face. A monospace is
   allowed only where it is genuinely code: `<pre>`/`<code>`, raw tracker JSON,
   ticket numbers — via `--font-code`, the platform's face, never a download.
5. **No lazy ornaments.** No decorative boxes, borders, cards, dividers or
   icon tiles added only to fill space or balance a page. Every container must
   group things that belong together; if removing it loses no meaning, remove
   it. A grid of N equal bordered boxes holding N unrelated numbers is the
   single most common slop in this repo — prefer space or one hairline between
   items over a box around each.
6. **Clear hierarchy: something must win.** One obvious first thing (the map,
   the hero number, the headline), then a clear second and third. Real contrast:
   ≥1.5–2× type step between levels, plus weight, colour and space. No grid of
   equal-weight cards. **If you squint at a screenshot and cannot name the focal
   point in one second, it fails.**
7. **More slop to kill.** Centre-everything and symmetric card grids used by
   default; fake depth (stacked shadows, glassmorphism, one radius everywhere);
   vague slogan heroes; filler copy ("Unlock…", "Seamless", "Revolutionize") and
   fake stats; too many colours (one meaningful accent); thick top/bottom bars
   and padded chrome that shrink the content; icons and badges on every line;
   dense pages where all the text is the same small grey.

### Pre-ship gate (mechanical, then human)

```bash
bash scripts/design-audit.sh          # screenshots every route at 1440/1024/390
```

1. Screenshot each route at **1440, 1024 and 390**.
2. List every hit against rules 1–7 **with the element that hit it**.
3. Fix, then screenshot again.
4. **A different agent or the human reviews the result. Never self-review** —
   that is how all of this got shipped the first time.

### Standing audit record

Checked 2026-10-18 against the live site at 1440/1024/390. `/capacity` and the
rider app at 390 pass. `/ops` was the offender — see lesson 13.

---

## Hard-Won Lessons (Don't Repeat These Mistakes)

### 1. React-Leaflet markers don't move
`<Marker position={...}>` does NOT update when position props change. You MUST use imperative `L.marker()` with `setLatLng()` via a component that calls `useMap()`. The `VehicleLayer` component in `LiveMap.tsx` does this correctly.

### 2. Sub-pixel movement is invisible
At zoom 11, a bus at 25kph moves 0.02 pixels per 250ms tick. CSS `transition` doesn't help if the movement is sub-pixel. Solution: 30× time acceleration + 1.5s CSS transitions with overlapping 1s ticks.

### 3. Integer minutes → jerky movement
`getBangkokNowMinutes()` returns integer minutes. Two calls 250ms apart return the SAME value. Use `getBangkokNowFractionalMinutes()` which includes seconds and milliseconds.

### 4. The service window wrap
At 30× speed, simulated time passes midnight after ~33 real minutes. Past midnight = no scheduled departures = all buses vanish. Solution: `getSimulatedMinutes()` wraps within 06:00–22:30 service window.

### 5. Don't override the working app
When adding new views (DashboardV2), DON'T replace the default route. The tourist app must always work at `/`. The /ops path now renders DashboardV2 (was OpsConsole, retired 2025-07 — too many parallel chains). The legacy v1 view is preserved at `/v2` for reference.

### 6. GeoJSON files must be .json, not .geojson
Vite doesn't handle `.geojson` imports. Rename to `.json`.

### 7. Traffic fixture format ≠ Advisory type
`traffic_advisories.json` uses flat `titleEn`/`messageTh` keys, not nested `LocalizedText` objects. Must transform with `text()` helper when loading.

### 8. The OpsConsole bottom bar needs `hourly` data
`getInvestorSimulation()` was returning `hourly: []` — the SimTimeline metrics (Trips, Km, Pax, Revenue) compute from this array. Must populate with realistic hourly capacity gap data indexed from hour 6 (06:00), not hour 0 (00:00).

### 9. Build the simulation engine around observable facts
Don't hardcode "1,200 riders today." Instead: ~190 base flights × fuzzed pax × REGION-BASED capture (see travelBehavior.ts) × customs clearance model × bus capacity × schedule = derived riders. Every number must be traceable. The OLD flat-12% rate was wrong — origin matters (Europeans rent cars, Bangkok budget carriers ride). The heuristic table is the SSOT; each rate is a single-line knob for the day real ridership data exists.

### 10. Demand is bidirectional, and a combined gap hides every underdemanded hour
The /ops "Missed Money" diagram tracks BOTH directions independently. A combined gap (IN − OUT netted together) hid every underdemanded hour because inbound shortage masked northbound buses running empty — was "0 hrs light", truth was "3 hrs · 138 seats". Verdict chips must be direction-aware: `classify(inGap, outGap, …)` flags an hour as SHORTFALL when EITHER direction is short (that's where a bus earns ฿100/boarding). The hourly corridor (`getHourlyCorridor`) emits per-direction `demandPax`/`seats`/`boardedPax`/`lostPax` separately — never collapsed.

### 11. Money must be combined, but conservation must be direction-by-direction
All money surfaces (accum bar, week card, alert banner, hero cards) carry BOTH directions from one SSOT (`getLiveTotals ← atMinute ← day model`). Conservation laws: `outDemand = outBoarded + outLost` AND `demand = boarded + abandoned + waiting` at every minute, INDEPENDENTLY for each leg. The combined figure is the sum, never a model of its own.

### 12. Overlapping text on the wall is usually a collapsed grid track, not a flex bug
Two commits (`24031e2`, `ed796b8`) "fixed" the fleet table's route badge painting over the destination by adding flex rules to the two spans. Both were wrong, and both stayed broken after deploying. Measuring computed geometry on production showed the real cause:

```
grid-template-columns: 96px 0px 72px 64px 48px 44px 52px 84px
```

The route track was **0px wide**. The wide-wall map grid gives the fleet panel ~430px while its eight columns need ~600px at the wall's 14px; `minmax(0, 1fr)` collapsed the one flexible track to nothing, and because `.v2-fleet__list` clipped on x, the `flex: 0 0 auto` tag then painted over the destination and the Speed cell. The flex declarations were never the cause — they were consequences of a track with no width.

**Apply when:** text overlaps or wraps on the wall. Dump `getComputedStyle().gridTemplateColumns` and the ancestor widths before editing any child rule. A track reading `0px` (or far below its content) is a container-too-narrow problem; fix the budget — give the panel the width it needs or state a `min-width` and let it scroll — never the contents. Also compare the **column headers**, not the data: the headers here needed ~480px on their own, which proves eight columns can never fit that rail at the mandated 13px type floor. The fix was `.v2-fleet` spanning the full map section (`grid-column: 1 / -1`) with `.v2-map__stage` reduced to `grid-row: 1 / 4` — width doubled, height unchanged, because both occupied the same grid row.

### 13. The wall was a grid of glass tiles, and nobody was checking
A slop audit on 2026-10-18 (1440 / 1024 / 390, live) found `/ops` was the one
page failing the anti-slop rules. `/capacity` and the rider app passed.

What it actually was: `.v2-map__hero-card` carried `border: 1px` **and**
`backdrop-filter: blur(14px)` while sitting on an opaque panel — four glass
tiles in a 2×2 grid, with nothing behind them to blur and nothing the border
separated. **Correction (same day, checked with `getComputedStyle` on production):**
that base rule never reached the screen — `.v2 .v2-map__hero-card` (line ~9566)
already set an opaque panel, no border, no blur, so removing it changed nothing.
Read computed styles, not the first matching rule, before claiming a visual fix.
`.v2-conditions__item` had `min-height: 64px` under two lines of
text, and the conditions strip drew an outer border around a grid whose 1px
gaps already made the hairlines. Decoration that carried no information, which
is exactly what rule 5 and rule 7 exist to catch.

**Apply when:** a page feels "AI-generated" but you cannot point at one broken
element. That is the signature of ornament, not breakage — go looking for
`backdrop-filter`, stacked `border` on containers that don't group anything,
`min-height` under short text, and grids of N equal cards holding N unrelated
numbers. Run `bash scripts/design-audit.sh` and check against 1–7.

Rule 6 (focal point) was resolved the same day (focal pass, above). Rule 7 — the
left column's dense small grey mono text — is still open. (The "…" truncation in
the conditions strip and hero details was fixed in ebd4525.)

### 14. "95 minutes" was the taxi-comparison figure, written down in six places as the timetable's
Measured 2026-10-29. The official PKSB timetable's own first-stop → last-stop times are a **median 130 min Airport → Rawai and 147 min Rawai → Airport** (range 102–147). `95` is the passenger-facing comparison number in `config.ts`. It had been copied into the research screens as "the published running time", into the duty cycle (`95+95+20 = 210`), the simulated-bus rows, the footer trip count, the extra-trip opex and the partner-facing toolkit copy.

What it cost: `/research` and `/fleet` told readers **"only 12 of 359 trips (3%) made the timetable"**; judged against the real timetable, each trip against its own direction, **329 of 359 (92%)** do. The buses run to schedule; what is short is frequency (20 a day each way) — a different finding, for a different audience, and the opposite of what the product was saying. An added bus was credited with a trip every 210 min when the real cycle is ~297, overstating "+N buses" by 40%. Simulated buses flipped to LAYOVER 20–35 min before their trip ended.

**Apply when:** a figure is described as "published / official / the timetable's". Find the file it comes from and read it — `src/engine/publishedRunning.ts` is now the one place, pinned by a test to the simulator's own reading of the same files. A number written down in six places is six chances to be wrong the same way, and green tests cannot see it: every test asserted the 95 it was handed. The correction is the audit-bump cycle in action — the defect that survived the last pass, the guard that makes it unrepeatable, a version bump.

Still carrying 95 (recorded, not hidden): `fleetEfficiency.ts` and the "Tracker devices" window that showed it were deleted on 2026-12-26: with nothing tracked they printed "Moving 65%", "24.5 km/h" and a number of buses to add, all fallback constants. A missing reading is a word, never a default. `config.ts`/`simulation.ts` destination table (`travelMin: 95` for Rawai — the comparison table's own number, labelled as such).

### 15. A record can only be judged against the timetable that was in force
The preprint (v2, 16 December 2026) reported that buses run "to a timetable other than the one published". It was compared with the 2025 file; the operator had published a new one in January 2026. Recounted on the paper's own CSVs with its own matching rule (±15 min, 74 served days): 98.9% of recorded airport departures match the 2026 timetable (67.7% against the old one), and 17 of 30 published airport departures a day are recorded through to Rawai, not 17 of 20. The Paper tab carries a correction notice until the authors issue a new version (`npm run paper:analyze` reads the corrected files). Check https://phuketsmartbus.com/timetable before quoting any figure that counts published departures.

### 16. A trip recorded end to end is not a bus that left
Until 2026-12-26 `/api/research/period` and `/baseline` carried only trips tracked from terminal to terminal, and every page built on them read the gap between two such trips as a wait. One silent tracker on the road made a wait twice as long. Counted from recorded departures, the airport's typical longest wait over four weeks is 70 minutes, not 128, and a middling day has 29 departures, not 21. `leavings()` in `shared/insights.ts` is the one reading of departures; `shared/slimDays.ts` builds the days, with departures (`left`) and airport arrivals (`reached`), for every page. A complete trip is for trip times only. Five northbound trips a day start at Kata Palm, so arrivals at the airport and departures from Rawai are two counts.

---

- **Platform**: Cloudflare Pages (Production environment, project `phuket-smart-bus`) — this is what actually serves `bus.nonarkara.org`. Confirm with `curl -sI https://bus.nonarkara.org/` — the `server: cloudflare` header is the tell.
- **Build**: `npx vite build` → `dist/client/`
- **Custom domain**: `bus.nonarkara.org` is bound to the Cloudflare Pages project's production branch (`main`). `public/CNAME` (`bus.nonarkara.org`) and GitHub Pages exist too, but GitHub Pages only 301-redirects `nonarkara.github.io/phuket-smart-bus/` → `bus.nonarkara.org`; it does not serve the live traffic.
- **SPA routing**: explicit `public/_redirects` rules rewrite each app route to `/` with 200 (a new top-level route in `App.tsx` needs a line there). Never `/* /index.html 200` — Pages drops it as an infinite loop, and a catch-all would also beat real files. `404.html` (copy of `index.html`) catches the rest.
- **One commit is ONE product, in every observable way** (2026-10-20). Not just the same build-time variables — the same *behaviour*. Two defects found by measurement, both now closed: (a) only the local build made the `404.html` copy, so the CI build of a commit answered an unknown path with 404 while the local build of the SAME commit answered 200 — one commit, two behaviours. Both build paths make the copy now (`.github/workflows/cloudflare-pages.yml`, `.github/workflows/depa-usdot.yml`); (b) `scripts/verify-deploy.sh` compared the local build against the alias, which degenerates into comparing a deployment to itself whenever the local build owns the alias. It now reads `wrangler pages deployment list` and compares **every deployment of the shipped commit, each by its own deployment URL**, so CI's bytes are checked against the local build's bytes. MEASURED, and only the invariant is claimed: an unknown path answers with the app shell, and the status has been observed as both **404** and **200** across deployments of the same source. Which one applies is NOT visible from outside — Pages' clean-URL redirect on `/404.html` only says the path is not served as a file — so the status cannot be attributed to a build. Do not try. Assert the invariant instead: the two builds must be identical, and `scripts/verify-deploy.sh` asserts that the Pages alias and the public host answer an unknown path identically. Read the CI run log to know which build produced a deployment; never infer it from the files the deployment carries.
- **LIVE feed**: needs no secret (keyless tracker). Optional Pages secret `SMARTBUS_BEARER_TOKEN` adds line/destination labels; `SMARTBUS_KEYLESS_URL` / `SMARTBUS_FEED_URL` override the upstreams. Check with `curl https://bus.nonarkara.org/api/live-buses` — `"status":"live"` and `"sources":{"keyless":true,…}` means it works. Manual deploy: `scripts/deploy.sh`.
- **Auto-deploy**: `.github/workflows/cloudflare-pages.yml` deploys on push to `main` (working again as of 2026-10-16). Manual path: `npx vite build && cp dist/client/index.html dist/client/404.html && npx wrangler pages deploy dist/client --project-name phuket-smart-bus --branch main --commit-hash $(git rev-parse HEAD) --commit-dirty=true`. Verify with `npx wrangler pages deployment list --project-name phuket-smart-bus` (`Environment: Production`). Workers: `npx wrangler deploy -c wrangler.collector.toml` / `-c wrangler.research.toml`.
- **One commit is deployed TWICE** (2026-10-20): `scripts/deploy.sh` builds and uploads locally, and the CI workflow builds and uploads the same commit. Whichever finishes last owns the production alias. **Both builds must see the same build-time variables**, or they are two different products: `VITE_GISTDA_API_KEY` lives in the local `.env` AND in the repository secret of the same name, and it must be the same string in both. With the key, the GISTDA incident layer is compiled into the map and the map's "Incidents" control is offered; without it, the layer is dead-code-eliminated and the control is not shown at all. That is why the local build of a commit and the CI build of the same commit once differed in one chunk, and `scripts/verify-assets.mjs` — correctly — reported the difference. A build-time variable is the first thing to check when the guard says one chunk differs.
- **Never verify a deploy by comparing asset PATHS** (2026-10-20): a Vite entry chunk embeds its own filename (the other chunks import from `./index-<hash>.js`) and lists every sibling chunk in its dependency map, so one changed name cascades through every chunk's name and back into every chunk's bytes. `scripts/verify-assets.mjs` compares BYTES with hashed asset names normalised away, takes the paths from the LIVE index.html, and separately asserts the production deployment carries the commit being shipped. If you change the deploy path, change the guard with it.
- **The entry chunk is not the code** (2026-10-20, a real false PASS). The guard above first compared only the entry chunk, and an entry chunk NAMES its lazy chunks and lazy stylesheets without containing their bytes — so a commit that touched only a route's `.tsx` produced an identical entry chunk and the guard printed `ok` for two builds whose shipped code differed. `scripts/verify-assets.mjs` now crawls the WHOLE asset graph on both sides (entry → every lazy chunk → every lazy stylesheet → whatever those reference), reduces each file to its logical name plus the hash of its bytes with the content hashes normalised away, and compares the two SETS and the two digests. `scripts/verify-deploy.sh` calls it for the Pages alias and the public host, then separately asserts the production deployment carries the commit being shipped. If you change the deploy path or the bundler, change the guard with it.
- **Security model (2026-10-16)**: secrets `TICK_TOKEN` (tick), `RESEARCH_GATE_TOKEN` (research reads: the gate worker on bus.nonarkara.org stamps `x-research-gate`; `functions/api/research/_middleware.ts` refuses anything without it, so `*.pages.dev` cannot bypass the 90/min/IP limit), `INGEST_TOKEN` (optional GPS ingest), `SMARTBUS_BEARER_TOKEN` (enrichment). Rotate by setting all copies of a secret together. Response headers: `public/_headers` (HSTS, nosniff, frame-ancestors, CSP **report-only** — enforce once a week of reports is clean) and `functions/api/_middleware.ts` for /api. Tracker strings pass through `cleanText()` before reaching any screen; feeds are capped at 500 rows / 2 MB. Constant-time compares: `shared/secret.ts`.
- **Branches**: only `main` plus `depa-usdot.nonarkara.org` (deploy branch for the toolkit site — keep). Retired work is kept as `archive/*` tags, not branches.
- **Live URL**: https://bus.nonarkara.org (https://bus.nonarkara.org/ops = DashboardV2)
- **An unknown address says so** (`NotFound.tsx`, 2026-12-27). The old rider shell, which runs on simulated buses, opens only at `/tourist`, or at `/` on a host with no front page of its own. `*.pages.dev` previews show the bus domain's front page. `/v2?view=toolkit` opens `/toolkit`.
- **The Studio copy** (`docs/STUDIO.md`): launchd runs `scripts/studio/start.mjs`, on this Mac only, at http://bus.localhost:3001. Live buses and recorded days are relayed from the public site (`server/services/publicRelay.ts`).
- **Retired 2026-12-24**: `/capacity` and `/plan` → `/opsim` (the planner's hourly drawing is `/opsim/day`), `/v2?view=insights` → `/ops`. **2026-12-26**: `/ops?source=sim` and `/ops?demo=…` → `/opsim/replay` (`retiredTarget` in `src/lib/paths.ts`, plus 301s in `public/_redirects`).
- **Routes**: `/` (tourist app, v1 chain), `/ops` (DashboardV2, live), `/opsim/replay` (DashboardV2, simulated day), `/v2` (legacy v1 dashboard), `/roi` (what a trip earns, `src/engine/tripCost.ts`), `/governor` (road safety, ThaiRSC), `/driver` (a simulated bus's next stop; no lateness or passenger count, because nothing measures them)
- **`/opsim`** (`Opsim.tsx`, `OpsimDrawing.tsx`, `src/engine/fleetInvest.ts`): add buses, sit in one of three lenders' chairs and see the money, plus the island's case (`OpsimEach.tsx` draws each added bus, what it costs beside what it brings back, from `oneMore()`, and the search for its hours, run live by `addBuses()` in `fleetCurve.ts`; `OpsimMoney.tsx` draws fares against costs over the years; `profitOf`, `loanBook` and `bestDeal` are the game's rules; lender terms are `LENDERS`, types and not offers). Riders per added bus are precomputed in `src/data/fleetCurve.json`; **after any change to the timetable files, flights or capture rates run `npx tsx --tsconfig tsconfig.app.json scripts/build-fleet-curve.ts`** (about a minute), or the page keeps the old answer. The build runs twice, on the flight list as it is and with its empty hours filled from their neighbours (a test, for `/opsim` only). Running costs and the bus loan come from `tripCost.ts`, shared with `/roi`.
- **`/opsim/case`** (`OpsimCase.tsx`, `OpsimCaseDrawing.tsx`): the case for a funder, two direct electric services from the airport to Patong and the Old Town. `src/engine/everyone.ts` sends a bus when it is full or `headway` minutes after the last one, sizes the fleet and runs it through `fleetInvest.ts`; `likelyShare` is the riders a shorter gap may bring, `shareToPay` the riders the loan needs, `kerbOf` who is left behind. `src/engine/electric.ts` is electric against diesel (`versus`), softer loan terms (`termRows`) and buying in steps (`stepsOf`); `Choices.electric` is the share of the fleet that is electric. `Choices.bonus` is the drivers’ safety bonus for three safe months, spread over their shifts (`bonusPerShift`, `bonusRows`), a proposed cost with no gain claimed. `src/engine/bankCase.ts` is the economic return, in which fares are transfers and not gains. `FUNDERS` are types, not offers. Roads: `src/data/directRoads.json`, built by `scripts/build-direct-roads.py`. Neither service exists; every rider figure there is a choice or a forecast.
- **`/opsim/drive`** (`Seat.tsx`, `seat.ts`, `src/drive/`): one recorded trip from the driver's seat, in 3D (three.js, loaded by this route only). `public/data/drive.bin` is built by `scripts/build-drive.py`; its trip carries no plate or date, keep it so. `DriveView.tsx` is the picture alone, for reuse on another page; `createDrive()` has no React in it. Phones get fewer trees, no shadows and a shorter reach, and a machine that cannot keep up gets fewer pixels.
- **Real-fleet screens**: `/fleet` (FleetConsole + FleetDrawing — the island with every bus, the count, "needs a look", the buses of each line in road order), `/fleet/raw` (FleetDetail — one bus's day on the island, `?bus=&date=`; `?view=table` has every tracker field and the exports), `/research` (Findings, `src/engine/findings.ts` — the front page of the research section: what the record says, each finding at its place on the road; the waits and the departures seen are read live from four weeks, the road from `punctual.json`), `/research/day` (Research + TripsDrawing — one recorded day beside the road, waits, trip times, schedule running times), `/study` (four weeks, a row a day, three lines; links to `/research/day?date=&line=`; the old `/research?date=` address is sent on by `retiredTarget`).
- **`/ops/dispatch`** (`Dispatch.tsx`, `src/engine/dispatchDesk.ts`, rule in `shared/dispatch.ts`): which bus to send next from each end of the airport road, and when, from today's `/api/research/day` and the usual pace. `src/engine/dispatchReplay.ts` drives every recorded day again with the same rule and the same runs; `src/data/dispatch.json` is its fixed answer, written by `npx tsx --tsconfig tsconfig.app.json scripts/build-dispatch.mts <folder of recorded days>` (seconds). **Run it after any change to the rule or the timetable files**, or the page quotes a result that is not its own. Sending the longest-standing bus at every printed time was tried first and did worse than the real dispatchers: test before you trust. The airport line is heard only through the operator's token feed; `POST /api/collect/gps` (with `INGEST_TOKEN`) writes a device's own fixes, `feed: "direct"`, into the same record, so the page also works from our own trackers.
- **`/study/walk`** (`Walk.tsx`, `WalkDrawing.tsx`, `src/engine/walk.ts`; also a sheet in `toolkit/rooms/Phuket.tsx`): which buildings are a short walk from a Smart Bus stop, measured with City Hub's own code. `src/data/walk.json` and `public/data/walk/` are written by `npx tsx scripts/build-walk.mts <city-hub checkout>` (about three minutes); run it after `bus_stop_all.json` changes and never edit them by hand.
- **`/study/road`** (`RoadTime.tsx`, `src/engine/punctual.ts`, rules in `shared/punctual.ts`): the airport line's real ride by hour against the printed one, the two slow stretches, the wait at Bangla and the stops where buses leave early. `src/data/punctual.json` is a fixed count of a named period: fetch the record (`npm run paper:fetch`) and run `npx tsx scripts/build-punctual.mts paper/data/fixes 2026-10 2026-12` (about a minute); never edit it by hand. Time a stop when the bus is 150 m past it: buses hold about 11 minutes at Bangla.
- **Deploying from a clean worktree** (when another agent has uncommitted work in the main tree): `git worktree add <dir> HEAD`, symlink `node_modules`, build there, and pass `--branch main` — a detached HEAD otherwise deploys as a *Preview* named "HEAD".

---

## Fleet Roster

20 land buses with Thai plates (กข 1001–1010 for Airport Line, กค 2001–2007 for Patong, กง 3001–3003 for Dragon Line) + 13 named ferry vessels + 3 Orange Line competitor buses. The northbound and southbound buses are the SAME 10 vehicles (PKSB rotates them through the duty cycle), so the airport line carries both directions of bus demand.

---

## What Needs Work

0. **Running costs are assumed, not the operator's** — `src/engine/tripCost.ts` is the one place (since 2026-12-24; before that `/plan` charged ฿2,192 a bus-day for 96 km while a bus drives about 217). `/opsim/day` leaves out the price of the bus itself.

1. **Boat schedules** — ferry stops have updated times from phi-phi.com but the simulation doesn't model ferry passenger demand. Boat mode flights appear in the schedule rail as "BOAT" but contribute 0 to the bus queue.
2. **i18n** — 919 lines of hardcoded strings. Should eventually be JSON files. The /ops page is English-only today.
3. **Dead CSS** — ~15% of CSS unused (drift). The legacy v1 `dataProvider.ts` chain is preserved for `/` (tourist app) and `/v2` (reference); not dead, but a candidate for slimming.
4. **Component tests** — the engine has 130 unit tests (conservation, regression, heuristics, combined reconciliation) but the React components have only 2.
5. **Heuristic calibration** — `travelBehavior.ts` is the weakest link in the chain. The day PKSB shares a week of real boarding counts, those 8 numbers become calibrated facts and every ฿ figure sharpens with them.
6. **`/v2` and `/ops` are now the same view** — the /ops route renders DashboardV2, but the `/v2` URL still exists for reference (legacy v1 dashboard, same engine, different styling). Long-term, retire `/v2` and keep `/ops` as the single operations surface.

---

## The Standard

When something looks wrong — buses cutting through water, numbers frozen, bars not moving, text too small on a big screen — the instinct should be: **trace the chain**. Where does the number come from? What's it computed from? If the answer is "it's hardcoded," that's the bug.

Every pixel earns its place. Every number tells the truth. The simulation works so well that plugging in real data is just swapping an import.

<!-- non-slop:start -->
## Design quality: Non-Slop
@.non-slop/AGENTS.md
@STYLE.md
Before any UI, page, dashboard, deck or visual work, read `.non-slop/AGENTS.md` and follow it.
`STYLE.md` lists this repo's deliberate choices: it wins over every generic rule, and nothing listed there is stripped.
Check with `node .non-slop/bin/non-slop.mjs scan .` (and `render <url>` when Playwright is installed). A different agent or person reviews; never self-review.
<!-- non-slop:end -->
