# Waves 0–1: Capacity checkpoint

## Brief

- Reader: dispatcher or planner reading a Phuket airport-corridor departure sheet.
- Job: select an hour and see which direction is short against the published timetable.
- Column grid. First read: extra departures and selected hour. Then the two direction rows, then the forecast and tracker evidence. The hour control stays with the decision.
- Phone and laptop show the recommendation and directions without horizontal scrolling; only the detailed tables and 24-hour chart may scroll inside their own boundaries. At 390px the Fleet link must not extend past the viewport (previously x405). The first direction read must fit on the first screen at 390 and 1440.
- Keep the forecast, fleet snapshot, next-hours table, Ops/Study/Fleet links and modelled financial diagnostics. Do not touch the route map, marker physics, depot model, API payloads or production collection. No occupancy claim from unvalidated counters.

## Release baseline

- `39f5789` reached both domains. CI passed; Cloudflare's design gate failed on the Insights source switcher, declared a band after it moved into the right-hand header cluster. All 25 route geometry scans at 390 and 1440 returned zero mechanical findings. CSP was skipped, not passed. [Release run](https://github.com/Nonarkara/phuket-smart-bus/actions/runs/46609505032).
- The [25-route audit](msh-audit-2026-12-01.md) is the route inventory and task-level ledger; the [follow-up](msh-followup-2026-12-01.md) supersedes its Rider, Insights and Paper findings where verified. Geometry automation does not close an interaction finding. Legacy links, Fleet layout, toolkit tables, and untested language/zoom cases remain open for their approved waves. Do not change either front door in this checkpoint.
- Capacity reproduction: 390px Fleet link right edge x405. A missing feed says “0 of 0 observed buses”. The old headline divided the entire waiting queue by 25, while the equation netted demand and seats across directions. Neither answers the number of additional departures by direction in the selected hour.

### Blocking findings, carried forward

| Surface | Status at this checkpoint |
| --- | --- |
| Rider front door, Insights controls and paper on phone | Fixed in `39f5789`. Keep the prior browser evidence; exercise again as regressions. |
| Insights desktop alignment gate | Fixed in the candidate: source selector is an inline cluster; replay toolbar is still tested as a band. Fault fixtures still fail when it drifts or the cluster escapes its row. |
| Capacity | Fixed in the candidate: directional departures, missing-evidence state, keyboard hour selection, and narrow header. |
| Six rider links | Open for Wave 2. Source still resolves a shared Stops/Pass view; a 200 and a geometry pass do not close the route-intent defect. |
| Governor | Model labelling fixed before this wave. Blank embedded frame layout remains open for Wave 3. |
| Driver | Fixed before this wave. Preserve phone gauge/stop-list layout and real plate error behaviour. |
| Fleet, Research, Study, ROI, toolkit chrome and tables | Open design work in Waves 3–4. No visual or language claims for those surfaces here. |
| Whole-site CSP | The original workflow skipped it. A separate read-only production spot check passed on /, /capacity and /ops?view=insights at two widths. Full rerun belongs to the next release. |

## Evidence contract

- Capacity compares a weekday's model with **published** departures; the live view selects the Bangkok clock, and the replay freezes the selected hour at its midpoint. These are departures, not buses to buy or dispatch orders.
- Ops and Insights use the same hourly engine. In live mode those views may replace elapsed scheduled supply with recorded service and keep still-due departures. Their total may legitimately differ from Capacity's publication-based scenario. A toolkit slider uses different inputs again; it is not a second source of observed demand.
- Wave 4 follow-up: `AddBusCalculator` gives both directions 25 extra seats in the same hour and describes them as the same vehicle. Keep the scenario, but present those as two departure allocations, and test the actual duty-cycle feasibility before turning them into a vehicle count.
- Tracker fixes describe the reporting subset, not the whole fleet. Zero moving is known only among fresh reports. Relay success does not imply fresh fixes. Missing or stale data does not provide passenger load or evidence of a stationary fleet.

### Candidate verification

- Independent Chromium at 320/390/1024/1440/2400: the first decision fits, Fleet is reachable, no document overflow, and the detailed table fits its 681px desktop panel. 390px checked at 150% text size. Lens: put the first direction verdict and the hour control together, not just a large number. No translation claim for this English operator view.
- A fresh stationary fix plus a stale fast fix reads “0 moving · 1 reporting”; after the fresh fix ages out it reads “Unknown”. The replay excludes real tracker plates and holds the selected weekday/hour across midnight. Live returns to Bangkok time.
- Browser frame probe on otherwise identical unavailable-feed views: 265 requested frames in 2.2s on the previous live Capacity, zero in the candidate. Only this text/table instrument changed cadence; the map animation loop did not.
- Non-Slop's static scan was OK (existing optional paper image advisory). The Capacity render returned zero sampled contrast, small-target and invisible-focus warnings. Its REVIEW geometry heuristics treat repeated chart marks as tiles and an open evidence column as a void; the independent reviewer examined the pixels and confirmed the displayed task and preserved forecast. The mechanical space check measured zero findings on Capacity and Insights.
- Rollback target for this slice: `39f5789` on the main production branch; use the previous known deployed Pages release if a critical live task or evidence regression is verified. The toolkit preview branch and its router are outside this slice.
