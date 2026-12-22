import { expect, test, type Page } from "@playwright/test";
import { installMockNetwork } from "./support/mockNetwork";

test.use({
  permissions: ["geolocation"],
  geolocation: {
    latitude: 7.55,
    longitude: 98.12
  }
});

test.beforeEach(async ({ page }) => {
  await installMockNetwork(page);
});

const open = (page: Page, path: string) =>
  page.goto(path, { waitUntil: "commit" });

test("rider front door labels modelled figures honestly", async ({ page }) => {
  await open(page, "/");

  if ((page.viewportSize()?.width ?? 0) < 768) {
    await expect(page.getByRole("heading", { name: /where the buses are and when the next one reaches your stop/i })).toBeVisible();
    await expect(page.getByText(/Next scheduled bus leaves in/i)).toBeVisible();
    await expect(page.getByText(/prototype does not charge a card/i)).toBeVisible();
  } else {
    await expect(page.getByRole("link", { name: /Ops Console/i })).toBeVisible();
    await expect(page.getByText(/buses on your line/i)).toBeVisible();
    // a board that counts real buses must not sit beside a map of simulated ones
    await expect(page.getByText(/model replay|timetable buses modelled|modelled riders/i)).toHaveCount(0);
  }
});

test("the toolkit puts the two front-door actions before its evidence note", async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const url = new URL(baseURL!);
  url.hostname = "depa-usdot.localhost";
  await open(page, url.href);
  const follow = page.getByRole("link", { name: "Follow the whole system" });
  const tryRider = page.locator(".lp-hero").getByRole("link", { name: "Try the passenger screen" });
  await expect(follow).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  for (const action of [follow, tryRider]) {
    const box = (await action.boundingBox())!;
    expect(box.y + box.height).toBeLessThanOrEqual(844);
  }
  await follow.focus();
  await page.keyboard.press("Enter");
  const chain = page.getByRole("list", { name: /handoffs from a passenger request/i });
  await expect(chain.getByRole("listitem")).toHaveCount(5);
  await expect(chain.getByRole("link", { name: "Observed GPS" })).toHaveAttribute("href", "https://bus.nonarkara.org/research");
  await chain.getByRole("link", { name: "Proposed pilot" }).click();
  await expect(page.getByRole("heading", { name: /more than a report/i })).toBeVisible();
  await page.goBack();
  await expect(chain).toBeVisible();
  await page.getByRole("link", { name: "Read the source register" }).click();
  await expect(page).toHaveURL(/#dp-title$/);
  await page.getByRole("tab", { selected: true }).focus();
  await page.keyboard.press("ArrowRight");
  await expect(page.getByRole("tab", { name: "Phuket" })).toBeFocused();
  await expect(page).toHaveURL(/#dp-title$/);
  await page.keyboard.press("Home");
  await expect(page.getByRole("tab", { selected: true })).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("tab", { name: "Phuket", selected: true })).toBeFocused();
  await expect(page).toHaveURL(/#phuket$/);
});

test("paper deep links explain a pending or unavailable manifest", async ({ page, baseURL }) => {
  const url = new URL(baseURL!);
  url.hostname = "depa-usdot.localhost";
  url.hash = "paper";
  let finishManifest!: () => void;
  const pending = new Promise<void>((resolve) => { finishManifest = resolve; });
  await page.route("**/papers/data-before-rail/manifest.json", async (route) => {
    await pending;
    await route.fulfill({ status: 404 });
  });
  await open(page, url.href);
  await expect(page.getByRole("status").filter({ hasText: "Checking for the published paper" })).toBeVisible();
  finishManifest();
  await expect(page.getByText("The paper is unavailable on this site.")).toBeVisible();
  await page.getByRole("link", { name: "Return to the toolkit overview" }).click();
  await expect(page.getByRole("heading", { name: /find the airport bus/i })).toBeVisible();
});

test("research clears old trips immediately and recovers a failed service day", async ({ page }) => {
  const first = "2026-12-09";
  const second = "2026-12-10";
  const mismatched = "2026-12-11";
  await page.clock.setFixedTime(new Date(`${first}T12:00:00+07:00`));
  const response = (date: string, duration: number) => {
    const departMs = Date.parse(`${date}T08:00:00+07:00`);
    return {
      ok: true, date, finished: date === first, computedAt: new Date(departMs).toISOString(), fixes: 5,
      unassigned: [], lines: [{
        routeId: "rawai-airport", name: "Airport ↔ Rawai", from: "Airport", to: "Rawai", loop: false, lengthM: 50000,
        stops: [{ name: "Airport", nameTh: "สนามบิน", alongM: 0 }, { name: "Rawai", nameTh: "ราไวย์", alongM: 50000 }],
        buses: [{ plate: "1001", feed: "test", points: [[480, 0], [481, 1]] }],
        trips: [{ plate: "1001", dir: "fwd", departMs, arriveMs: departMs + duration * 60_000, minutes: duration, avgKph: 30, stopMin: [0, duration] }],
      }],
    };
  };
  let releaseSecond!: () => void;
  const secondPending = new Promise<void>((resolve) => { releaseSecond = resolve; });
  let secondRequests = 0;
  await page.route("**/api/research/day?date=*", async (route) => {
    const date = new URL(route.request().url()).searchParams.get("date");
    if (date === second && secondRequests++ === 0) {
      await secondPending;
      await route.fulfill({ status: 503, json: { ok: false, error: "Archive temporarily unavailable" } });
    } else if (date === mismatched) {
      await route.fulfill({ json: response(first, 80) });
    } else if (date === first || date === second) {
      await route.fulfill({ json: response(date, date === first ? 80 : 105) });
    } else {
      await route.fulfill({ status: 404, json: { ok: false } });
    }
  });
  await open(page, "/research");
  const input = page.getByLabel("Day", { exact: true });
  const trips = page.locator(".rs-trip-data");
  await trips.getByText("Read the trip data (1)").click();
  await expect(trips.getByText("1 h 20", { exact: true })).toBeVisible();
  await input.fill(second);
  await expect(page.getByRole("status").filter({ hasText: /Loading the tracker record/ })).toBeVisible();
  await expect(trips).toHaveCount(0);
  releaseSecond();
  await expect(page.getByText(/Archive temporarily unavailable/)).toBeVisible();
  await page.getByRole("button", { name: "Retry the record" }).click();
  await expect(page.getByText(/Record still being collected or analysed/)).toBeVisible();
  await trips.getByText("Read the trip data (1)").click();
  await expect(trips.getByText("1 h 45", { exact: true })).toBeVisible();
  await page.getByLabel("Highlight bus").selectOption("1001");
  await expect(page.locator(".rs-trace.is-focus")).toHaveCount(1);
  await input.fill(mismatched);
  await expect(page.getByText(/archive returned a different or incomplete record/i)).toBeVisible();
  await expect(trips).toHaveCount(0);
});

test("legacy tourist shell keeps the map and info flow intact", async ({ page }) => {
  await open(page, "/tourist");

  await expect(page.getByRole("button", { name: "Map" })).toBeVisible();
  await expect(page.getByRole("button", { name: "More" })).toBeVisible();
  await expect(page.getByText("Next scheduled departure · Patong & Rawai", { exact: true })).toBeVisible();

  await page.getByRole("button", { name: /Plan a trip/i }).click();

  await expect(page.getByRole("heading", { name: "Welcome to Phuket" })).toBeVisible();
  await expect(page.getByPlaceholder("Beach, hotel, airport...")).toBeVisible();
});

test("mocked shell still supports the info and pass flow", async ({ page }) => {
  await open(page, "/tourist");

  await page.getByRole("button", { name: "More" }).click();

  await expect(page.getByRole("button", { name: "Stops" })).toBeVisible();
  await page.getByRole("button", { name: "Pass" }).click();

  await expect(page.getByRole("heading", { name: "My QR code" })).toBeVisible();
  await expect(page.getByText("QR boarding code")).toBeVisible();
  await page.getByRole("button", { name: "7-day pass" }).click();
  await expect(page.getByText("PKSB-WEEK-7-1124")).toBeVisible();
});

test("mocked shell updates copy when switching language", async ({ page }) => {
  await open(page, "/tourist");

  await page.getByRole("button", { name: /Plan a trip/i }).click();
  await page.getByRole("button", { name: "TH", exact: true }).click();

  await expect(page.getByText("ยินดีต้อนรับสู่ภูเก็ต")).toBeVisible();
  await expect(page.getByPlaceholder("ชายหาด, โรงแรม, สนามบิน...")).toBeVisible();
});


test("ops console separates the replay from the live fleet", async ({ page }) => {
  await open(page, "/ops?source=sim");

  await expect(page.locator(".v2-header__eyebrow")).toContainText("Investor");
  await expect(page.getByRole("button", { name: "SIMULATION", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("button", { name: /^LIVE/ })).toBeVisible();
});

test("Insights navigation, data source and tracker remain separate on a phone", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page, "/v2?view=insights&source=live");
  const tabs = page.getByRole("tablist", { name: "Dashboard views" });
  const source = page.getByRole("group", { name: "Data source" });
  const tracker = page.locator(".v2-livebar");
  await expect(tracker).toBeVisible();
  await page.evaluate(async () => { await document.fonts.ready; });
  const [tabBox, sourceBox, trackerBox] = await Promise.all([tabs.boundingBox(), source.boundingBox(), tracker.boundingBox()]);
  expect(tabBox!.y + tabBox!.height).toBeLessThanOrEqual(sourceBox!.y + 1);
  expect(sourceBox!.y + sourceBox!.height).toBeLessThanOrEqual(trackerBox!.y + 1);
  const capacity = source.getByRole("link", { name: "Capacity" });
  const capacityBox = (await capacity.boundingBox())!;
  expect(capacityBox.x + capacityBox.width).toBeLessThanOrEqual(390);
  await tracker.getByRole("button", { name: "Devices" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.getByRole("button", { name: "Close modal" }).click();
  await expect(page.getByRole("dialog")).not.toBeVisible();
  await source.getByRole("button", { name: "Replay" }).click();
  await expect(page.getByRole("slider", { name: "Simulation time" })).toBeVisible();
});

test("the phone preprint leads with the abstract and leaves page images available on request", async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() => Object.defineProperty(navigator, "pdfViewerEnabled", { value: false }));
  const url = new URL("/#paper", baseURL!);
  url.hostname = "depa-usdot.localhost";
  await open(page, url.href);
  const paper = page.locator(".paper");
  const abstract = paper.locator(".paper__abstract").locator("p").first();
  await expect(abstract).toBeVisible();
  await page.evaluate(async () => { await document.fonts.ready; });
  expect((await abstract.boundingBox())!.y).toBeLessThan(844);
  await expect(paper.getByRole("link", { name: /Download the PDF/ })).toHaveAttribute("href", /\.pdf$/);
  await expect(paper.getByRole("link", { name: "Trips", exact: true })).toHaveAttribute("href", /trips\.csv$/);
  await expect(paper.locator(".paper__pages img")).toHaveCount(0);
  await paper.getByText("Preview the paper", { exact: true }).click();
  await expect(paper.getByRole("link", { name: /^Page 1 of/ })).toBeVisible();
  await page.setViewportSize({ width: 1440, height: 900 });
  const title = (await paper.locator("h2").boundingBox())!;
  expect(Math.abs(title.x + title.width / 2 - 720)).toBeLessThan(3);
  await paper.getByRole("button", { name: "Open page images" }).press("Enter");
  await expect(paper.getByText("Preview the paper", { exact: true })).toBeFocused();
});

test("desktop ops gives the map the first screen without losing the flight chart", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await open(page, "/ops?source=sim");
  const map = page.getByRole("region", { name: "Fleet map", exact: true }).locator(".leaflet-container");
  await expect(map).toBeVisible();
  await page.evaluate(async () => { await document.fonts.ready; });
  const box = (await map.boundingBox())!;
  expect(box.y).toBeLessThanOrEqual(140);
  expect(box.width * Math.min(box.height, 900 - box.y) / (1440 * 900)).toBeGreaterThanOrEqual(0.62);
  const rail = page.locator(".v2-fleet__list");
  const status = rail.locator(".v2-fleet__row--clickable .v2-fleet__status").first();
  await expect(status).toBeVisible();
  expect(await status.evaluate((el) => {
    const list = el.closest(".v2-fleet__list")!;
    const row = el.closest(".v2-fleet__row")!;
    return el.getBoundingClientRect().right <= list.getBoundingClientRect().right &&
      row.scrollWidth <= row.clientWidth + 1;
  })).toBe(true);
  const disclosure = page.getByText("Flight timeline · modelled schedule", { exact: true });
  await disclosure.press("Enter");
  const chart = page.getByRole("region", { name: "Flight chart by hour" });
  await expect(chart).toBeVisible();
  await page.getByRole("button", { name: "Show current hour" }).click();
  await expect(chart).toBeFocused();
  expect(await chart.evaluate((el) => el.scrollLeft)).toBeGreaterThan(0);
  expect(await chart.evaluate((el) => el.scrollHeight - el.clientHeight)).toBeLessThanOrEqual(4);
  await disclosure.press("Enter");
  await expect(chart).not.toBeVisible();
});

test("the USDOT hostname opens the toolkit and the journey distinguishes service from assumptions", async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const url = new URL(baseURL!);
  url.hostname = "depa-usdot.localhost";
  await open(page, url.href);
  await expect(page.locator(".hub-nav")).toBeVisible();
  await page.getByRole("tab", { name: "Phuket" }).click();
  const result = page.getByRole("region", { name: "Trip outcome" });
  const firstPrice = result.getByText("฿100", { exact: true });
  await expect(firstPrice).toBeVisible();
  await page.evaluate(async () => { await document.fonts.ready; });
  const priceBox = (await firstPrice.boundingBox())!;
  expect(priceBox.y + priceBox.height).toBeLessThanOrEqual(844);
  await page.getByRole("button", { name: /Somchai/ }).click();
  await expect(result.getByText("฿400", { exact: true })).toBeVisible();
  await expect(result).toContainText("Kata Palm");
  await page.getByRole("button", { name: /Chen/ }).click();
  await expect(result).toContainText("No direct Smart Bus trip to Phuket Old Town");
  await page.getByRole("button", { name: "Taxi / Grab" }).click();
  await expect(result.getByText("฿550", { exact: true })).toBeVisible();
  await expect(result).toContainText("฿275 / person");
  await page.getByRole("button", { name: /Liam/ }).click();
  await page.getByRole("button", { name: "Smart Bus", exact: true }).click();
  await expect(result).toContainText("Misses the 07:00 airport target");
});

test("airport board shows boarding directions and the first ticket action", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page, "/");
  await expect(page.getByRole("heading", { name: "Toward Rawai" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Toward Airport" })).toHaveCount(0);
  await page.evaluate(async () => { await document.fonts.ready; });
  const action = page.getByText(/Try single ride/);
  const actionBox = (await action.boundingBox())!;
  expect(actionBox.y + actionBox.height).toBeLessThanOrEqual(844);
  await action.click();
  await expect(page.getByRole("button", { name: /Patong/ }).first()).toBeVisible();
});

test("rider compares the selected direction at a two-way stop, not the shorter wait", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.clock.setFixedTime(new Date("2026-12-01T08:30:00Z")); // 15:30 Bangkok
  await open(page, "/");
  await page.getByLabel("Your stop").selectOption({ label: "Surin Beach" });
  const direction = page.getByLabel("Which way are you going?");
  const verdict = page.locator(".pa-decision__verdict");
  await expect(verdict).toContainText("Choose a direction");
  await direction.selectOption("fwd");
  await expect(verdict).toContainText("Toward Rawai · about 5 min");
  await direction.selectOption("rev");
  await expect(verdict).toContainText("Toward Airport · about 47 min");
  await expect(verdict).not.toContainText("Take the bus");
  await page.getByLabel("Your stop").selectOption({ label: "Phuket Airport" });
  await expect(direction).toHaveCount(0);
  await expect(verdict).toContainText("Toward Rawai");
});

const lineBus = (plate: string, lat: number, lng: number, speedKph: number, destination: string) => ({
  id: plate, plate, vehicleId: plate, lat, lng, heading: 0, speedKph, routeId: "rawai-airport", destination,
  paxOnBoard: null, updatedAt: new Date().toISOString(), feed: "token",
});

test("a bus waiting at the airport is on the airport board and on the desktop map, through the ticket steps", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.route("**/api/live-buses*", (route) => route.fulfill({ json: {
    status: "live", source: "pksb-tracker", fetchedAt: new Date().toISOString(), sources: { keyless: true, token: true },
    vehicles: [lineBus("10-1288", 8.108095, 98.306701, 0, "Phuket Airport"), lineBus("10-1207", 7.976, 98.2867, 32, "Rawai")],
  } }));
  await open(page, "/");
  await expect(page.locator(".pa-live__row")).toContainText("Bus 10-1288");
  await expect(page.locator(".pa-live__row")).toContainText("Waiting");
  await expect(page.getByText(/Timetable at this stop: /)).toBeVisible();
  await expect(page.locator(".pa-stage .pa-map__bus")).toHaveCount(2);
  await page.getByText(/Try single ride/).click();
  await expect(page.getByRole("heading", { name: "Where are you going?" })).toBeVisible();
  await expect(page.locator(".pa-stage .pa-map__bus")).toHaveCount(2);
});

test("ops never changes itself to the simulation when the trackers fail", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.route("**/api/live-buses*", (route) => route.fulfill({ status: 503, body: "unavailable" }));
  await open(page, "/ops");
  await expect(page.locator(".v2-livebar__headline")).toHaveText("Tracker unreachable");
  await expect(page.locator(".v2[data-source=live]")).toHaveCount(1);
  await expect(page.getByText(/missed today/i)).toHaveCount(0);
  await page.getByRole("button", { name: "SIMULATION" }).click();
  await expect(page.locator(".v2[data-source=sim]")).toHaveCount(1);
});

test("an unavailable service record is not zero trips in desktop Ops", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.route("**/api/{live-buses,research/service}*", (route) => route.abort());
  await open(page, "/ops?source=live");
  await expect(page.locator(".v2-livebar__basis")).toContainText("Service: tracker record unavailable");
  const trips = page.locator(".v2-accum__item").filter({ hasText: "Trips · no record" });
  await expect(trips.locator(".v2-accum__val")).toHaveText("—");
  const distance = page.locator(".v2-accum__item").filter({ hasText: "Km · no record" });
  await expect(distance.locator(".v2-accum__val")).toHaveText("—");
});

test("live fleet readings fit the wall rail on both operations entry points", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const now = new Date("2026-12-08T08:40:00Z");
  await page.clock.setFixedTime(now);
  await page.route("**/api/live-buses*", (route) => route.fulfill({ json: {
    status: "live",
    source: "pksb-tracker",
    fetchedAt: now.toISOString(),
    vehicles: [{
      id: "1", vehicleId: "1", plate: "10-1230", lat: 7.98, lng: 98.3,
      heading: 10, speedKph: 52, routeId: "rawai-airport",
      destination: "Phuket International Airport Terminal 2", paxOnBoard: 13,
      updatedAt: now.toISOString(),
    }],
  } }));
  for (const entry of ["/ops", "/v2"]) {
    await open(page, entry);
    const list = page.locator(".v2[data-source=live]").getByRole("list", { name: "Live bus readings" });
    const bus = list.getByRole("listitem");
    await expect(bus).toContainText("10-1230");
    await expect(bus).toContainText("Phuket International Airport Terminal 2");
    await expect(bus).toContainText("52 km/h");
    await expect(bus).toContainText("On bus13");
    await expect(bus.locator("dt")).toHaveText(["Speed", "On bus", "Seen", "Trips", "Km"]);
    await page.evaluate(async () => { await document.fonts.ready; });
    expect(await list.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
    await bus.scrollIntoViewIfNeeded();
    await expect(bus).toBeInViewport({ ratio: 1 });
    await list.focus();
    await expect(list).toBeFocused();
  }
});

test("a new-day archive outage keeps the last tracker date and uses the timetable", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.clock.install({ time: new Date("2026-12-07T19:59:00Z") }); // 02:59 Bangkok
  await page.route("**/api/live-buses*", (route) => route.fulfill({ status: 503, body: "unavailable" }));
  await page.route("**/api/research/service*", (route) => {
    const date = new URL(route.request().url()).searchParams.get("date");
    return date === "2026-12-07"
      ? route.fulfill({ json: { date, lines: [{ routeId: "rawai-airport", trips: [{
        plate: "test", dir: "rev", departMin: 406, arriveMin: 534, minutes: 128
      }] }] } })
      : route.fulfill({ status: 503, body: "unavailable" });
  });
  await open(page, "/ops?source=live");
  const evidence = page.locator(".v2-livebar__basis");
  await expect(evidence).toContainText("Service: today’s tracker record");
  await page.clock.fastForward(121_000);
  await expect(evidence).toContainText("Service: last tracker record · 2026-12-07");
  await expect(page.locator(".v2-service__head")).toContainText("2026-12-07");
  await expect(page.locator(".v2-accum__label").filter({ hasText: "Trips ·" })).toContainText("last tracker record · 2026-12-07");
  await expect(page.locator(".v2-equation__term--supply")).toContainText("published timetable · live record unavailable");
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.locator(".v2-brief__totals")).toContainText("Trips · last tracker record · 2026-12-07");
});

for (const { width, height } of [{ width: 390, height: 844 }, { width: 1024, height: 768 }]) {
  test(`compact ops keeps the working map and modelled dispatch together at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await open(page, "/ops?source=sim");
    const briefing = page.getByRole("main", { name: "Mobile operations briefing" });
    const map = briefing.locator(".leaflet-container");
    const flightStatus = briefing.locator(".v2-map__flight-badge");
    const flightToggle = briefing.getByRole("button", { name: "Flights", exact: true });
    const decision = briefing.locator(".v2-brief__decision h2");
    await expect(map).toBeVisible();
    await expect(flightStatus).toBeVisible();
    await page.evaluate(async () => { await document.fonts.ready; });

    const mapBox = (await map.boundingBox())!;
    const decisionBox = (await decision.boundingBox())!;
    expect(mapBox.y, "weather, decision and evidence cannot push down the map").toBeLessThanOrEqual(225);
    const visibleMapArea = mapBox.width * Math.min(mapBox.height, height - mapBox.y);
    expect(visibleMapArea / (width * height)).toBeGreaterThanOrEqual(0.61);
    const mapControls = briefing.getByRole("region", { name: "Map controls and key" });
    expect((await mapControls.boundingBox())!.y).toBeGreaterThanOrEqual(mapBox.y + mapBox.height);
    await expect(mapControls.getByRole("button", { name: "Flights", exact: true })).toBeVisible();
    expect(decisionBox.y - (mapBox.y + mapBox.height)).toBeLessThanOrEqual(80);
    expect(decisionBox.y + decisionBox.height).toBeLessThanOrEqual(height);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    if (width === 390) {
      const slider = page.getByRole("slider", { name: "Simulation time" });
      expect((await slider.boundingBox())!.height).toBeGreaterThanOrEqual(44);
      const replayTools = page.getByText("Replay tools", { exact: true });
      await replayTools.press("Enter");
      const dayReport = page.getByRole("button", { name: "DAY REPORT", exact: true });
      await expect(dayReport).toBeVisible();
      await dayReport.press("Escape");
      await expect(replayTools).toBeFocused();
      await expect(page.getByRole("button", { name: "DAY REPORT", exact: true })).not.toBeVisible();
    }

    // An overlapping badge used to intercept this pointer action on phones.
    await flightToggle.click();
    await expect(flightToggle).toHaveAttribute("aria-pressed", "false");
    await expect(flightStatus).toHaveCount(0);
    await flightToggle.press("Space");
    await expect(flightStatus).toBeVisible();
    await expect(briefing.getByRole("region", { name: "Phuket conditions" })).toContainText("MODEL ONLY");

    await page.getByRole("link", { name: "CAPACITY", exact: true }).focus();
    expect((await page.locator(".v2-header").boundingBox())!.x).toBe(0);
  });
}

test("fleet monitor leads with evidence and states its blind spot", async ({ page }) => {
  await open(page, "/fleet");

  await expect(page.getByText("Phuket Mobility Observatory")).toBeVisible();
  await expect(page.getByRole("heading", { name: /fleet is outside our field of view|buses are visible on the road/i })).toBeVisible();
  await expect(page.getByText("Passenger load not measured")).toBeVisible();
  await expect(page.getByText(/does not claim occupancy, ridership, revenue, or demand/i)).toBeVisible();
});

test("compact live ops does not turn an unavailable feed into observed zeroes", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route("**/api/live-buses", (route) => route.fulfill({ status: 503, body: "unavailable" }));
  await open(page, "/ops?source=live");
  const map = page.getByRole("region", { name: "Fleet map · GPS unavailable" });
  await expect(map.getByRole("heading", { name: "Fleet map · GPS unavailable" })).toBeVisible();
  await expect(map.getByText("Tracker unreachable", { exact: true })).toBeVisible();
  const totals = page.getByRole("region", { name: "Today's live totals" });
  await expect(totals.getByText("—", { exact: true })).toHaveCount(4);
});

test("capacity monitor keeps modelled demand separate from live telemetry", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route("**/api/live-buses*", (route) => route.fulfill({ status: 503, body: "unavailable" }));
  await page.clock.install({ time: new Date("2026-12-01T08:30:00Z") });
  await open(page, "/capacity?source=live");

  await expect(page.getByText("Modelled airport queue")).toBeVisible();
  await expect(page.getByText("Unknown · no fresh fixes", { exact: true })).toBeVisible();
  const fleet = (await page.getByRole("link", { name: /^fleet$/i }).boundingBox({ timeout: 5000 }))!;
  expect(fleet.x + fleet.width).toBeLessThanOrEqual(390);
  await page.getByLabel("Inspect hour").selectOption("13");
  await expect(page.getByRole("button", { name: /^replay$/i })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("heading", { name: "Capacity at 13:00" })).toBeVisible();
  await expect(page.getByRole("rowheader", { name: "Toward airport" })).toBeVisible();
  await page.clock.fastForward(90_000);
  await expect(page.getByRole("heading", { name: "Capacity at 13:00" })).toBeVisible();
  await page.getByRole("button", { name: /^live fleet$/i }).click();
  await expect(page.getByRole("heading", { name: "Capacity at 15:00" })).toBeVisible();
});

test("capacity counts only fresh fixes and rolls over at Bangkok midnight", async ({ page }) => {
  // Leave two minutes for a cold browser to hydrate before midnight;
  // pausing the browser clock before navigation can stall app startup.
  const now = new Date("2026-12-01T16:58:00Z");
  await page.clock.install({ time: now });
  await page.route("**/api/live-buses*", (route) => route.fulfill({ json: {
    status: "live", source: "pksb-tracker", fetchedAt: now.toISOString(),
    vehicles: [
      { id: "1", vehicleId: "1", plate: "10-1230", lat: 7.98, lng: 98.3, heading: 10, speedKph: 0, routeId: "rawai-airport", destination: "", paxOnBoard: 0, updatedAt: now.toISOString() },
      { id: "2", vehicleId: "2", plate: "10-1231", lat: 7.99, lng: 98.3, heading: 12, speedKph: 50, routeId: null, destination: "", paxOnBoard: null, updatedAt: new Date(+now - 181_000).toISOString() },
    ],
  } }));
  await open(page, "/capacity");
  await expect(page.getByText("0 moving · 1 reporting", { exact: true })).toBeVisible();
  await expect(page.getByRole("row", { name: /10-1231/ })).toContainText("stale");
  await page.clock.fastForward(181_000);
  await expect(page.getByText("Unknown · no fresh fixes", { exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Capacity at 00:00" })).toBeVisible();
  await expect(page.locator(".capacity__meta")).toContainText(/wed/i);
});

test("live ops shows the gap open now and absences as no departure recorded, with the map still the first screen", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.clock.install({ time: new Date("2026-12-08T05:30:00Z") }); // 12:30 Bangkok
  await page.route("**/api/live-buses*", (route) => route.fulfill({ status: 503, body: "unavailable" }));
  await page.route("**/api/research/baseline*", (route) => route.fulfill({ json: {
    ok: true, dow: 2, days: 6, basis: "recorded complete trips", lines: [{ routeId: "rawai-airport", dirs: {
      fwd: { days: 6, runMin: { median: 128, p85: 140, trips: 80 }, hours: [8, 9, 10, 11].map((hour) => ({ hour, days: 6, perDay: 1, gapMin: 60 })) },
      rev: { days: 6, runMin: null, hours: [] },
    } }],
  } }));
  await page.route("**/api/research/service*", (route) => route.fulfill({ json: {
    ok: true, date: "2026-12-08", finished: false, computedAt: new Date().toISOString(), fixes: 9000, unassigned: 0,
    lines: [{
      routeId: "rawai-airport", name: "Airport – Rawai", from: "Airport", to: "Rawai", loop: false, lengthM: 54252, buses: 2, trips: [],
      departures: [{ plate: "10-1204", dir: "fwd", departMin: 495 }, { plate: "10-1204", dir: "fwd", departMin: 540 }],
      shortRuns: [{ plate: "10-1204", departMin: 495, maxKm: 45 }],
      unrecorded: { fwd: [600, 660], rev: [], windowMin: 15 },
    }],
    fleet: { date: "2026-12-08", countersReporting: 0, vehicles: 24 },
  } }));
  await open(page, "/ops?source=live");
  const block = page.locator(".v2-service");
  await expect(block.locator(".v2-service__gap").first()).toContainText("since last");
  await expect(block).toContainText("No departure recorded for 2 published departures");
  await expect(block).toContainText("stopped short of Rawai");
  await block.getByText("Record note: departed vs arrived").click();
  await expect(block).toContainText("No counter, so riders stay unknown");
  await expect(block).not.toContainText(/did not run/i);
  const map = page.getByRole("region", { name: "Fleet map", exact: true }).locator(".leaflet-container");
  const box = (await map.boundingBox())!;
  expect(box.width * Math.min(box.height, 900 - box.y) / (1440 * 900)).toBeGreaterThanOrEqual(0.62);
});

test("the base map defaults to street, offers satellite on request, and remembers the choice", async ({ page }) => {
  const asked: string[] = [];
  page.on("request", (req) => { const u = req.url(); if (/tile\.openstreetmap|arcgisonline/.test(u)) asked.push(new URL(u).hostname); });
  await page.setViewportSize({ width: 1440, height: 900 });
  await open(page, "/ops?source=sim");
  const toggle = page.getByRole("button", { name: "Switch to satellite imagery" });
  await expect(toggle).toBeVisible();
  expect((await toggle.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await expect.poll(() => asked.some((h) => h.endsWith("tile.openstreetmap.org"))).toBe(true);
  expect(asked.some((h) => h.includes("arcgisonline"))).toBe(false); // nothing goes to Esri until asked
  await toggle.click();
  await expect(page.getByRole("button", { name: "Switch to the street map" })).toHaveAttribute("aria-pressed", "true");
  await expect.poll(() => asked.some((h) => h.includes("arcgisonline"))).toBe(true);
  await page.reload({ waitUntil: "commit" });
  await expect(page.getByRole("button", { name: "Switch to the street map" })).toBeVisible();
  await page.getByRole("button", { name: "Switch to the street map" }).click();
  await expect(page.getByRole("button", { name: "Switch to satellite imagery" })).toBeVisible();
});
