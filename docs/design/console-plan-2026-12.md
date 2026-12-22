<!-- Saved verbatim from the approved plan (https://claude.ai/artifact/2Vk4bycZbPkVwXQK4TRmCt), 2026-12-20. Non approved all ten packages with the four recommended defaults; each merge still needs Non's yes. -->

# Demand and supply console: development plan

·

## What you are approving

The console becomes two instruments on one record: a monitor that says whether today’s service is being delivered, and a planner that projects what a timetable change would give riders and cost the operator.

The plan rests on one finding from reading the repository. The supply side is now measured: 75 service days, 2,376,273 GPS fixes, 53 buses. The demand side is still entirely modelled, because no passenger counter has ever read above zero. So the console today matches a measured supply against an assumed demand.

The plan therefore does three things, in this order:

- Build everything that needs no demand data first. Gaps between buses, rider waiting time, short runs and buses needed for a target frequency all come from the GPS record alone.

- Keep modelled demand, but show it as a range and label it. A single modelled figure reads like a measurement. A low, central and high band does not.

- Open a door for real demand data. Hand counts at the kerb, ticket sales or working counters can replace the assumptions the day they exist.

The work is ten packages, each one pull request, written so Sonnet 5.5 can carry them out in order. Nothing merges or deploys without your approval. Four decisions at the end are yours.

This plan comes from reading the code and documents on main at commit b06fe6a. Nothing was run against the live site and nothing was changed.

The monitor reads only the left side. The planner reads both, and keeps the two apart on screen.

## The first intention

The system was built to answer one operating question: are there enough seats where and when people want to ride, and if not, what should change?

The project file states it as a chain. Flights land, passengers reach the kerb, buses collect them, fares are earned. Its rule is that every number on screen must trace back to that chain, and that nothing is decorative.

The chain has two halves, and they have matured very differently since the project began.

The original promise was that plugging in real data would be “swapping an import”. That happened for supply. It has not happened for demand, and no amount of interface work can make it happen. Only data can.

## What the console does today

The console already holds the right parts. They are spread over eight screens, and the two roles are mixed inside them.

Five gaps follow from reading these against the first intention.

- The monitor watches buses, not the rider’s wait. It counts departures and arrivals. I did not find a line on the wall that says a long gap is open at a terminal right now.

- The paper’s findings stop at the PDF. Evening runs that end short of Rawai, and unpublished half-hour departures, are computed only in the paper’s own code. The console cannot show them for today.

- Every projection leans on assumed demand. DAY REPORT, Capacity, Insights and ROI all answer in riders and baht. None answers in something the record can prove.

- The planner can only add or remove whole buses. It cannot test a timetable: move a departure, fill a gap, extend a short run.

- Modelled figures appear as single numbers. They are labelled “modelled”, but a single figure still reads as more certain than eight assumed rates deserve.

The December layout audit (docs/design/msh-audit-2026-12-16.md) closed its eight layout items. One constraint from it shapes this plan: on the 1440 wall the right-hand rail cannot grow, because the map must keep 62% of the first screen. New monitor content must replace or tighten what is there, not add to it.

## Measured, modelled, missing

No figure in this system counts a passenger. That is the plain state of the demand data, and the plan is built around it.

What the record already says about the Airport line, from the paper’s 75 days:

- A median day has 17 complete trips each way, against 20 and 18 published.

- Median running times are 128 and 143 minutes, against 130 and 147 published. The road is not the problem.

- 325 evening departures from the airport ran 40 km or more and ended short of Rawai.

- Hour-long gaps recur at the same hours on many days.

These point to frequency and reliability of the timetable as the lever. That is good news for the planner, because frequency can be studied from GPS alone.

The system does not use cameras or computer vision, and nothing in this plan claims or adds it.

## Role one: the monitor

The monitor answers one question from real data only: is today’s service being delivered, and where is a rider waiting too long right now?

It changes the unit of attention from the bus to the wait. A dispatcher cannot see passengers, but can see how long it has been since a bus left each terminal. That gap is the nearest real measure of what a rider is living through.

The quoted lines show the intended wording. Their numbers are examples, not measurements.

Where it lives:

- The wall, /ops in LIVE. The existing SERVICE block gains the gap line for each direction. The rail keeps its width, so the block is tightened, not enlarged.

- /fleet. Short runs and unrecorded departures join the existing “needs a look” list, because that list is already where exceptions go.

- The phone briefing. One line per direction: gap now, and whether it is long.

One caveat travels with every reading. A tracker that goes quiet looks the same as a bus that did not leave. The screen says so beside the alert, as the service block already does for trips.

The monitor never shows riders, seats filled or baht against a real plate. That rule is already in the project file and stays.

## Role two: the planner

The planner answers: if the timetable changed, what would riders gain and what would it cost? It lives on one new screen, /plan, and gives its answer in two tiers that never share a label.

### Tier one: from the record, no demand data needed

The user picks a line, a direction and a weekday. The starting timetable is either the published one or the day as the buses ran it. Then they edit it.

The waiting-time formula is the standard one in transit planning. When buses come unevenly, the average wait is longer than half the average gap, because more people arrive during the long gaps than the short ones.

This is a measure of the timetable, not of any person’s wait. Airport passengers arrive in waves after flights, and riders using the app can time their walk. The screen says this beside the figure.

### Tier two: modelled demand, shown as a range

The same edited timetable is passed to the existing demand engine, which today can only add or remove whole buses. It reports riders gained and fares, at three levels of the capture assumption: low, central and high.

- The result is a band, such as “between X and Y riders a day, modelled”.

- Cost uses the assumed operating cost per bus, labelled as an assumption.

- The screen states when the verdict flips inside the band: “pays for itself at central and high capture, not at low”. That sentence is the most useful output for an owner.

### Tier three: calibration, when counts exist

Once real boardings exist for some departures, the planner compares them with the model for the same departures and fits the capture rates. The label changes from “assumed” to “calibrated on N counted departures”. Until then this tier is absent from the screen, not empty.

### Scope

The Airport line comes first, because the paper and the demand engine both cover it. Patong and Dragon follow with tier one only, since no demand model exists for them. The 24 town buses are outside the planner until their lines are known.

The screen’s main object is a time line of the day’s departures, before above and after below. It has no map, because the decision is about time, not place. That is a deliberate exception to the map-first rule and is recorded in STYLE.md when the screen is built.

## Work packages for the executor

Ten packages, run in order, one branch and one pull request each. Packages 1 to 3 deliver the monitor. Packages 4 to 6 deliver the planner. Packages 7 and 8 open the door for real demand data. Package 9 tidies up.

### Package 0: baseline

- Create the branch from main. Run npm ci.

- Run npm run verify. Record the result in the pull request. tasks/todo.md notes that server/app.test.ts can fail intermittently; list any such failure as pre-existing.

- Save this plan as docs/design/console-plan-2026-12.md.

- Done when: the pull request shows the baseline results and changes no behaviour.

### Package 1: shared service rules

- Read paper/src/stats.ts and paper/src/analysis.ts first. The paper already computes gaps, timetable matching and short runs.

- Create shared/serviceQuality.ts with pure functions: gaps between departures, average wait by the formula above, longest gap, the gap open at a given minute, usual gap by hour, short-run detection, timetable matching, buses needed for a target gap.

- Move the paper’s versions into this file and make the paper import them. Do not change any rule’s behaviour.

- Reuse the long-gap constants in shared/insights.ts. Do not define a second threshold.

- Add shared/serviceQuality.test.ts with hand-checked cases. Example: gaps of 30 and 30 minutes give a 15-minute wait. Gaps of 10 and 50 give 21.7 minutes.

- Done when: npm test and npm run typecheck pass, and the paper’s existing tests pass unchanged.

### Package 2: record endpoints

- Read functions/api/research/service.ts, pace.ts and _middleware.ts first.

- Add to each line in the service response: short runs today and published departures with no recorded departure. Raise the cache shape from v3 to v4.

- Add functions/api/research/baseline.ts. Per line, direction and weekday it returns: usual departures counted to each hour, usual gap by hour, median and slow-end running times, and the number of days behind each figure. Cache it per service day, as pace.ts does.

- Keep each response under 10 kB. A figure with fewer than 3 days behind it is returned as null, not as a number.

- Add tests beside src/engine/researchEndpoints.test.ts, using fixtures.

- Done when: tests pass. State in the pull request that these functions only run on the production deployment, so live verification waits for an approved deploy.

### Package 3: monitor on screen

- Extend src/engine/liveService.ts with the gap open now per direction, computed from the departures the service endpoint already returns.

- Update src/components/v2/LiveServiceBlock.tsx to show the gap line per direction and the today-against-usual line. Tighten the block. Do not widen the rail.

- Add short runs and unrecorded departures to the “needs a look” list in src/components/v2/FleetConsole.tsx.

- Add one gap line per direction to src/components/v2/OpsBriefing.tsx for phones.

- Add the demand evidence line. It counts buses whose counter has read above zero, from the live feed.

- Wording rules: “no departure recorded”, never “did not run”. Riders are “no counter”, never zero.

- Extend LiveServiceBlock.test.tsx and liveService.test.ts. Run npm run test:e2e:mocked. The test at e2e/mocked-ui.spec.ts:240 must still show the map at 62% or more.

- Done when: tests pass, screenshots at 390, 1024 and 1440 are attached, and an independent reviewer has checked them.

### Package 4: planner engine

- Read getFleetScenario in src/engine/demandSupplyEngine.ts first. It already re-runs a day with more or fewer buses.

- Before changing anything, add a test that records its current outputs for 2 fewer to 8 more buses on each weekday.

- Extract its core into a function that accepts any list of departures in both directions and a capture scale. Keep getFleetScenario as a thin caller. The recorded outputs must not change.

- Create src/engine/planner.ts: a scenario type, the four edits from the planner section, and tier-one results from shared/serviceQuality.ts.

- Add conservation tests: at every capture scale, boarded plus lost equals demand, in each direction.

- Done when: all tests pass and no screen has changed.

### Package 5: the /plan screen, tier one

- Write the five-line design brief that .non-slop/AGENTS.md requires, in the pull request.

- Create src/components/v2/Plan.tsx and its stylesheet. Add the route in src/App.tsx and a line in public/_redirects.

- Add /plan to the route lists in scripts/design/verify-design.sh and scripts/design/typeaudit2.mjs. The ship audit fails on a route that is served but not measured.

- Layout: the day’s departures as a time line, baseline above and edited below. Results as a ledger with hairlines between rows, no boxes. Single column at 390.

- Declare all eight type tokens in the screen’s scope. Use the existing faces and palette. English only, like /ops.

- States to build: loading, no record for that weekday (falls back to the published timetable and says so), record unreachable.

- Every result names its basis: “from N recorded days” or “published timetable”.

- Record the no-map exception in STYLE.md.

- Done when: the design gate and tests pass, screenshots at 390, 1024 and 1440 are attached, and an independent reviewer has checked them.

### Package 6: the /plan screen, tier two

- Add the modelled block under the record block, visually quieter, with “modelled” in its heading, its note and its ink.

- Show riders and fares as low, central and high. Show cost from the assumed operating cost. Show the net for each.

- Add the sentence that says whether the verdict holds across the band.

- Add an assumptions list: each assumption, its value, and where it is defined in the code.

- Done when: same gates as package 5.

### Package 7: demand evidence intake

Start only after decision 2. This package changes the production database, so its deploy needs a separate approval.

- Read functions/api/collect/gps.ts and functions/api/collect/revenue.ts first. Reuse what exists.

- Add migrations/0002_boardings.sql: date, line, direction, departure minute, boarded count, method, observer, note.

- Add a closed intake endpoint that accepts a CSV, refuses anything without the ingest token, and uses the constant-time compare in shared/secret.ts.

- Add a read endpoint behind the research gate.

- Write docs/field/boarding-count-protocol.md: one page for a person with a clipboard at the airport kerb. What to count, per departure, for how many days, and how to enter it.

- Draft a letter to the operator asking for counter activation and ticket sales per trip. Non sends it.

- Update the demand evidence line to count days with hand counts.

- Done when: tests pass and the protocol has been read by Non.

### Package 8: calibration

Start only when real counts exist for at least 30 departures.

- Compare counted boardings with modelled boardings for the same departures.

- Fit one overall scale first. Fit by region only when the data supports it.

- Show “calibrated on N counted departures” in place of “assumed”, and narrow the band accordingly.

- Done when: tests on synthetic counts pass and the screen shows nothing new when no counts exist.

### Package 9: consolidate

- In DAY REPORT and /capacity, replace the bus-count re-runs and extra-departure suggestions with a link to /plan carrying the same day and hour.

- Update CLAUDE.md, README.md and STYLE.md to describe the two roles and the new screen.

- Propose, but do not carry out, the retirement of duplicate screens. That is a separate decision.

- Done when: every route still passes the design gate at 390, 1024 and 1440.

## Standing rules for every package

These apply to each pull request. A package that cannot meet one stops and reports, it does not improvise.

Approval

- No merge and no deploy without Non’s approval, package by package.

- A push to main deploys the live site automatically, through .github/workflows/cloudflare-pages.yml. So merging is deploying, and the pull request stays open until Non says merge.

- Package 7 changes the production database. It needs its own approval for the migration.

Real data

- A real plate never carries a modelled value: no riders, seats, fares or missed money.

- Unknown is shown as unknown. A counter that has never read above zero is “no counter”, never 0 riders and never 0 baht.

- An absence in the record is described as an absence in the record. “No departure recorded”, never “did not run”.

- Every figure names its basis and the number of days behind it. A figure with fewer than 3 days behind it is not shown.

- Modelled figures appear only on planning surfaces, labelled in the heading, the note and the ink.

- No claim of camera or computer-vision detection, anywhere.

Layout

- Every changed screen holds at 390, 1024 and 1440, with screenshots attached to the pull request and saved to the project files.

- On the 1440 wall the map keeps 62% of the first screen. The right rail does not grow.

- Type floor on the wall is 13 px. No more than eight type sizes per screen. Existing faces and palette only.

- Follow STYLE.md and .non-slop/AGENTS.md. Where they disagree, STYLE.md wins.

Checks to run

- The last two apply to packages that change a screen.

- After a failure, re-run only what failed while fixing it.

- The builder never reviews its own screen. A different agent or Non checks the screenshots.

Do not touch

- The server/ directory.

- Published paper editions under public/papers/.

- The depa-usdot.nonarkara.org branch.

- The official route geometry. Never rebuild a line from tracker data.

When to stop and ask

- A step in this plan contradicts what the code actually does.

- A change would alter a number already published in the paper.

- A rule in STYLE.md seems to cause a real legibility or layout problem.

## Decisions that are yours

Packages 0 to 4 do not depend on any of these, so work can start on approval of the plan alone.

Three limits to keep in view when reading results from the finished console:

- Tier-one results describe the timetable. They do not prove riders will come.

- The record undercounts service whenever a tracker is silent, so gaps can look longer than they were.

- Until real counts exist, every rider and baht figure is an assumption carried through arithmetic.
