# Agent recovery: Smart Bus and toolkit

## Evidence and order of work

1. Start from the clean, CI-deployed `main` at `41c80c8`. Preserve `overhaul/usdot` and its uncommitted draft. It predates 39 main commits and its CSS draft removes 1,371 lines across the diff, including shared evidence layouts. Neither wholesale merge nor deletion is the recovery plan.
2. Refresh only affected dependency lines and re-run the audit. Keep known historical credentials out of diagnostics; rotation belongs with the credential owner.
3. Recover the compact traveller experiment on current toolkit code. Test each profile, unavailable direct service, total/per-person cost, and timetable interpretation. Keep the tabletop study distinct from the live rider app.
4. Bring the wall map forward while keeping the flight chart, demand/supply equation, fleet and replay. Test actual pixels and interactions before deploy.
5. Check the public domains separately. The dedicated USDOT host returned 200 but mounted the rider shell. The release branch is a direct ancestor of main, so fast-forward it after testing the restored host-specific entry, then deploy and verify both origins. Do not merge the separate `overhaul/usdot` draft.

## Toolkit brief

- Reader: a researcher or partner comparing four traveller situations on the Phuket tab.
- One job: change traveller or mode and immediately see cost, wait and what makes that option workable.
- Column grid: profile → option → result, then the existing journey diagram. The numbers are the visual entry; the controls sit just above them.
- Keep the project research typography, logos, full evidence chapters, and screen-reader labels. Fictional profiles and unverified costs cannot be mistaken for measurements, booking or a fare quote.
- Direction: a departure-board exercise, not a set of identical feature cards. No added animation.

## Wall brief

- Reader: an operator following buses on the airport corridor on a fixed desktop display.
- One job: see the geography and the current demand, supply and fleet decision at a glance.
- Column grid: map first, decision rail at its right edge, modelled flight timing on demand. All replay controls remain in the header.
- Keep the simulation and live service separate; preserve the flight chart and keyboard order. Never squeeze map controls under the rail.
- Direction: the same dark operating board with a larger working canvas. At 1440 × 900 the baseline map starts at 320 px and occupies about 38% of the screen. It should start within 140 px and gain at least 15 percentage points; target 60% where the rail still reads.

## Independent review and next work

- Wide wall at 1440 × 900: map starts at y98 and occupies 60.9%. At 1200 × 800 it occupies 59.6%; the fleet table can scroll horizontally to ETA. The chart opens by keyboard, and its manual “Show current hour” control no longer interrupts a reader's scroll.
- Render-scan review items: the phone simulation controls intentionally wrap into two groups (scrub/play, day/report); the comparison's gap term aligns with the longer demand term; totals are a data strip; desktop header combines two functional bands. Remaining long labels should be reviewed when the wall's rail is next changed, not truncated to make a scanner green.
- Toolkit at 390 × 844: first fare moved from below the first screen to y782–817 after reducing the profile grid from 199 to 142 px. The review exercised all 12 combinations down to 320px, including midnight rollover, the direct-line gap for Old Town, and the missed airport target for a Rawai departure.
- Rider at 390 × 844: first ticket action at y647–665. Terminal arrivals that end a run no longer feed the boarding recommendation. Both ticket previews declare that they cannot book travel, take payment or send the driver a destination. The checkout does not have editable payment fields.
- Dependency audit: four production and two dev-chain findings reduced to zero with updates in the same major versions. A redacted historical scan identified the previously documented tracker credential; confirm rotation with the provider. Public references, local storage keys and seeded scanner fixtures are not active credentials.
- Next: align toolkit metadata at the edge as well as after React hydration; calibrate demand and fare claims from actual boardings; obtain a licensed live flight schedule before presenting flight timetables as live; validate ETA against intermediate-stop dwell. Keep payments, dispatch and financial projections as proposals until the underlying operator integrations exist.
