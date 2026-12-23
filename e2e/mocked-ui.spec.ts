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

  // The headline says which kind of time it is, on every width.
  await expect(page.locator(".pa-next")).toContainText(/by the timetable|from the bus’s GPS/);
  await expect(page.getByText("Prototype. No ticket is sold and no card is charged.")).toBeVisible();
  await expect(page.getByRole("link", { name: "For operators" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Map of the buses" })).toBeVisible();
  // a board that counts real buses must not sit beside a map of simulated ones
  await expect(page.getByText(/model replay|timetable buses modelled|modelled riders/i)).toHaveCount(0);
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

  const source = page.getByRole("group", { name: "Data source" });
  await expect(source.getByRole("button", { name: "Replay a day" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".now-tile--answer")).toContainText("by estimate");
  await expect(page.getByText("Striped tiles are modelled.")).toBeVisible();
  await source.getByRole("button", { name: "Live", exact: true }).click();
  await expect(source.getByRole("button", { name: "Live", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".now-tile--answer")).not.toContainText("by estimate");
  // Four places, the same four on every screen size.
  await expect(page.getByRole("navigation", { name: "Main" }).filter({ visible: true }).getByRole("link")).toHaveText(["Now", "Buses", "Trips", "Plan"]);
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
  const chart = page.getByRole("region", { name: "Flight chart by hour" });
  await expect(chart).toBeVisible();
  await page.getByRole("button", { name: "Show current hour" }).click();
  await expect(chart).toBeFocused();
  expect(await chart.evaluate((el) => el.scrollLeft)).toBeGreaterThan(0);
  expect(await chart.evaluate((el) => el.scrollHeight - el.clientHeight)).toBeLessThanOrEqual(4);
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

test("the airport pass goes one way and its ticket action is on the first screen", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page, "/");
  await expect(page.locator(".pa-pass__facts")).toContainText("Rawai Beach");
  await expect(page.getByText("Which way are you going?")).toHaveCount(0);
  await page.evaluate(async () => { await document.fonts.ready; });
  for (const name of ["See ticket options", "Open live map"]) {
    const box = (await page.getByRole("button", { name }).boundingBox())!;
    expect(box.y + box.height).toBeLessThanOrEqual(844);
  }
  await page.getByRole("button", { name: "See ticket options" }).click();
  await page.getByRole("button", { name: "Try a single ride" }).click();
  await expect(page.getByRole("button", { name: /Patong/ }).first()).toBeVisible();
});

test("a two-way stop gives no time until a direction is chosen, then that direction's", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.clock.setFixedTime(new Date("2026-12-01T08:30:00Z")); // 15:30 Bangkok
  await open(page, "/");
  await page.getByRole("button", { name: "Change stop" }).click();
  await expect(page.getByLabel("Your stop")).toBeFocused();
  await page.getByLabel("Your stop").selectOption({ label: "Surin Beach" });
  const next = page.locator(".pa-next");
  const verdict = page.locator(".pa-compare__verdict");
  await expect(next).toHaveCount(0);
  await expect(verdict).toHaveCount(0);
  await page.getByRole("button", { name: "To Rawai Beach" }).click();
  await expect(next).toContainText("in 5 min");
  await expect(verdict).toHaveCount(0); // the taxi figure is the airport road's
  await page.getByRole("button", { name: "To Phuket Airport" }).click();
  await expect(next).toContainText("in 47 min");
  await expect(verdict).toContainText("47 min");
  await expect(verdict).not.toContainText("Take the bus");
  await page.getByLabel("Your stop").selectOption({ label: "Phuket Airport" });
  await expect(page.getByText("Which way are you going?")).toHaveCount(0);
  await expect(next).toBeVisible();
});

test("the phone map opens full screen, closes with Escape, and gives the page back", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page, "/");
  await page.getByRole("button", { name: "Open live map" }).click();
  const map = page.locator(".pa-maptile");
  await expect.poll(async () => (await map.boundingBox())!.height).toBe(844);
  await expect(page.getByRole("button", { name: "Satellite" })).toBeVisible();
  await expect(page.locator(".pa-pass")).toHaveJSProperty("inert", true);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: "Open live map" })).toBeFocused();
  await expect(page.locator(".pa-pass")).toHaveJSProperty("inert", false);
});

const lineBus = (plate: string, lat: number, lng: number, speedKph: number, destination: string) => ({
  id: plate, plate, vehicleId: plate, lat, lng, heading: 0, speedKph, routeId: "rawai-airport", destination,
  paxOnBoard: null, updatedAt: new Date().toISOString(), feed: "token",
});

test("a bus waiting at the airport is on the airport list and on the desktop map, through the ticket steps", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.route("**/api/live-buses*", (route) => route.fulfill({ json: {
    status: "live", source: "pksb-tracker", fetchedAt: new Date().toISOString(), sources: { keyless: true, token: true },
    vehicles: [lineBus("10-1288", 8.108095, 98.306701, 0, "Phuket Airport"), lineBus("10-1207", 7.976, 98.2867, 32, "Rawai")],
  } }));
  await open(page, "/");
  const row = page.locator(".pa-way li");
  await expect(row).toContainText("Bus 10-1288");
  await expect(row).toContainText("Waiting");
  await expect(page.locator(".pa-next")).toContainText("by the timetable");
  await expect(page.locator("#rider-map .leaflet-marker-icon.bus-mark")).toHaveCount(2);
  await page.getByRole("button", { name: "See ticket options" }).click();
  await page.getByRole("button", { name: "Try a single ride" }).click();
  await expect(page.getByRole("heading", { name: "Where are you going?" })).toBeVisible();
  await expect(page.locator("#rider-map .leaflet-marker-icon.bus-mark")).toHaveCount(2);
});

test("ops never changes itself to the simulation when the trackers fail", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.route("**/api/live-buses*", (route) => route.fulfill({ status: 503, body: "unavailable" }));
  await open(page, "/ops");
  await expect(page.locator(".v2-livebar__headline")).toHaveText("Tracker unreachable");
  await expect(page.locator(".v2[data-source=live]")).toHaveCount(1);
  await expect(page.getByText(/fares missed/i)).toHaveCount(0);
  await page.getByRole("button", { name: "Replay a day" }).click();
  await expect(page.locator(".v2[data-source=sim]")).toHaveCount(1);
});

test("an unavailable service record is not zero trips in desktop Ops", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.route("**/api/{live-buses,research/service}*", (route) => route.abort());
  await open(page, "/ops?source=live");
  await expect(page.locator(".v2-livebar__basis")).toContainText("Service: tracker record unavailable");
  for (const label of ["Trips", "Km"]) {
    const total = page.locator(".now-totals > div").filter({ has: page.getByText(label, { exact: true }) });
    await expect(total).toContainText("no record");
    await expect(total.locator("dd").first()).toHaveText("—");
  }
  await expect(page.locator(".now-tile--answer")).toContainText("Today’s bus record is not answering");
  await expect(page.getByRole("region", { name: "Departures to check" })).toContainText("No departure check right now");
  await expect(page.locator(".now-tiles")).toContainText("No signal");
});

test("live fleet readings fit their tile on both operations entry points", async ({ page }) => {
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
  const trips = page.locator(".now-totals > div").filter({ has: page.getByText("Trips", { exact: true }) });
  await expect(trips).toContainText("last tracker record · 2026-12-07");
  await expect(page.locator(".now-tile--answer")).toContainText("The last record we hold is from 2026-12-07.");
  await expect(page.locator(".v2-equation__term--supply")).toContainText("published timetable · live record unavailable");
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(trips).toContainText("last tracker record · 2026-12-07");
});

for (const { width, height } of [{ width: 390, height: 844 }, { width: 1024, height: 768 }]) {
  test(`stacked ops leads with the working map and the answer at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await open(page, "/ops?source=sim");
    const map = page.getByRole("region", { name: "Fleet map", exact: true }).locator(".leaflet-container");
    const answer = page.locator(".now-tile--answer");
    await expect(map).toBeVisible();
    await page.evaluate(async () => { await document.fonts.ready; });

    // What the reader can see of the map: controls and key cover some of it.
    const mapBox = (await map.boundingBox())!;
    let covered = 0;
    for (const part of await page.locator(".now-mapctl > *, .v2-map__legend").all()) {
      const box = await part.boundingBox();
      if (box) covered += box.width * box.height;
    }
    const seen = mapBox.width * Math.min(mapBox.height, height - mapBox.y) - covered;
    expect(seen / (width * height)).toBeGreaterThanOrEqual(0.6);
    const figure = (await answer.locator(".now-tile__hero").boundingBox())!;
    expect(figure.y + figure.height).toBeLessThanOrEqual(height);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);

    if (width === 390) {
      const slider = page.getByRole("slider", { name: "Simulation time" });
      expect((await slider.boundingBox())!.height).toBeGreaterThanOrEqual(44);
      const replayTools = page.getByText("Replay tools", { exact: true });
      await replayTools.press("Enter");
      const dayReport = page.getByRole("button", { name: "Day report", exact: true });
      await expect(dayReport).toBeInViewport({ ratio: 1 });
      await dayReport.press("Escape");
      await expect(replayTools).toBeFocused();
      await expect(dayReport).not.toBeVisible();
    }

    // The map opens on the buses; aircraft are one choice away.
    const flightStatus = page.locator(".v2-map__flight-badge");
    const layers = page.getByRole("button", { name: "Map layers", exact: true });
    await expect(flightStatus).toHaveCount(0);
    await layers.click();
    const flights = page.getByRole("group", { name: "Map layers", exact: true }).getByRole("button", { name: "Flights", exact: true });
    await expect(flights).toHaveAttribute("aria-pressed", "false");
    await flights.click();
    await expect(flights).toHaveAttribute("aria-pressed", "true");
    await expect(flightStatus).toBeVisible();
    await flights.press("Space");
    await expect(flightStatus).toHaveCount(0);
    await flights.press("Escape");
    await expect(layers).toBeFocused();
    await expect(page.getByRole("region", { name: "Phuket conditions" })).toContainText("Modelled sea and weather");
    await expect(page.getByRole("link", { name: "Plan", exact: true }).filter({ visible: true })).toHaveAttribute("href", "/capacity");
  });
}

test("a 320px phone can replay a day and open the card of one bus", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  await open(page, "/ops?source=sim");
  const tools = page.getByText("Replay tools", { exact: true });
  await expect(tools).toBeVisible();
  await page.evaluate(async () => { await document.fonts.ready; });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  await tools.press("Enter");
  for (const name of ["Mon", "Sun", "30×"]) {
    const box = (await page.getByRole("button", { name, exact: true }).boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(320);
  }
  await page.getByRole("button", { name: "Mon", exact: true }).click();
  await expect(page.locator(".now-head__clock")).toContainText("Mon");
  await tools.press("Escape");
  const map = page.getByRole("region", { name: "Fleet map", exact: true });
  await map.locator(".v2-bus-icon[aria-label^='Bus ']:not(.is-clustered)").first().press("Enter");
  await map.getByRole("button", { name: "Close", exact: true }).click();
  await expect(map.locator(".v2-plan.is-pinned")).toHaveCount(0);
});

const liveBus = (plate: string, over: Record<string, unknown> = {}) => ({
  id: plate, vehicleId: plate, plate, lat: 7.8963, lng: 98.2954, heading: 180, speedKph: 30, routeId: "rawai-airport",
  destination: "Rawai", paxOnBoard: 0, feed: "token", updatedAt: new Date().toISOString(), ...over,
});
const answerWith = (page: Page, vehicles: unknown[]) => page.route("**/api/live-buses*", (route) =>
  route.fulfill({ json: { status: "live", source: "pksb-tracker", fetchedAt: new Date().toISOString(), sources: { keyless: true, token: true }, vehicles } }));

test("buses: find one by plate, follow it, and go back to the silent ones", async ({ page }) => {
  await answerWith(page, [
    liveBus("10-1212"),
    liveBus("10-1230", { feed: "keyless", routeId: null, destination: "", speedKph: 0 }),
    liveBus("10-1249", { updatedAt: new Date(Date.now() - 16 * 60_000).toISOString() }),
  ]);
  await open(page, "/fleet");

  await expect(page.getByText("2 of 3 buses are sending a position.")).toBeVisible();
  await expect(page.getByRole("heading", { name: "1 bus has no signal" })).toBeVisible();
  await expect(page.getByRole("button", { name: /10-1249.*silent for 16 min/ })).toBeVisible();

  const plate = page.getByRole("searchbox", { name: "Bus plate" });
  await plate.fill("1212");
  await expect(page.getByRole("heading", { name: "1 bus matches" })).toBeVisible();
  await plate.press("Enter");
  const card = page.getByRole("region", { name: "Bus 10-1212" });
  await expect(card).toContainText("Moving, 30 km/h");
  await expect(card).toContainText("Unknown, no counter has counted anyone");
  await card.getByRole("button", { name: "Close" }).click();
  await expect(page.getByRole("heading", { name: "1 bus has no signal" })).toBeVisible();
  await expect(page.getByRole("button", { name: /^Bus 10-1212, to Rawai/ })).toBeFocused();

  await plate.fill("9999");
  await expect(page.getByRole("heading", { name: "No bus has 9999 in its plate" })).toBeVisible();
  await expect(page.getByText(/says nothing about riders, fares or how full a bus is/)).toBeVisible();
});

test("buses: a link can name the bus, and a dead feed is not an empty fleet", async ({ page }) => {
  await answerWith(page, [liveBus("10-1212")]);
  await open(page, "/fleet?bus=10-1212");
  await expect(page.getByRole("region", { name: "Bus 10-1212" })).toBeVisible();

  await page.unroute("**/api/live-buses*");
  await page.route("**/api/live-buses*", (route) => route.fulfill({ status: 503, body: "unavailable" }));
  await open(page, "/fleet");
  await expect(page.getByRole("heading", { name: "The bus trackers are not answering" })).toBeVisible();
  // Our outage must not read as an empty fleet, or as something the buses did.
  await expect(page.getByText(/0 of 0|0 buses|every bus has a signal|is sending a position right now|stopped reporting/i)).toHaveCount(0);
  await expect(page.locator(".bz-town dd")).toHaveCount(0);
});

test("buses: one tracker down is not a fleet that went silent", async ({ page }) => {
  const old = new Date(Date.now() - 5 * 60_000).toISOString();
  await page.route("**/api/live-buses*", (route) => route.fulfill({ json: {
    status: "live", source: "pksb-tracker", fetchedAt: new Date().toISOString(), sources: { keyless: true, token: false },
    vehicles: [liveBus("10-1212", { updatedAt: old }), liveBus("10-1230", { feed: "keyless", routeId: null, destination: "" })],
  } }));
  await open(page, "/fleet");
  await expect(page.getByRole("region", { name: "Airport and Rawai line" })).toContainText("The line buses' tracker is not answering.");
  await expect(page.getByRole("region", { name: "Town buses" }).locator("dd").first()).toHaveText("1");
  await expect(page.getByText(/silent for|have no signal|has no signal|every bus has a signal|stopped reporting/i)).toHaveCount(0);
  await expect(page.getByRole("row", { name: /10-1212/ })).toContainText("Tracker not answering");
});

test("buses: a destination that names neither end is not placed on the strip", async ({ page }) => {
  await answerWith(page, [liveBus("10-1212"), liveBus("10-1213", { destination: "Central Phuket" }), liveBus("10-1214", { updatedAt: "nonsense" })]);
  await open(page, "/fleet?bus=99-9999");
  const line = page.getByRole("region", { name: "Airport and Rawai line" });
  await expect(line.locator(".fc-line__bus")).toHaveCount(1);
  await expect(line).toContainText("moving, no direction given");
  await expect(page.getByRole("heading", { name: "No bus has 99-9999 in its plate" })).toBeVisible();
  await page.getByRole("button", { name: "Clear the search" }).click();
  await expect(page.getByRole("button", { name: /10-1214.*gives no time/ })).toBeVisible();
  await expect(page).not.toHaveURL(/bus=/);
});

test("compact live ops does not turn an unavailable feed into observed zeroes", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route("**/api/live-buses", (route) => route.fulfill({ status: 503, body: "unavailable" }));
  await open(page, "/ops?source=live");
  const map = page.getByRole("region", { name: "Fleet map", exact: true });
  await expect(map.getByText("Bus trackers are not answering. No live positions.")).toBeVisible();
  await expect(map.locator(".v2-map__legend")).not.toContainText("0");
  // The service record still answers here, so only the GPS-fed figures go blank.
  const tiles = page.locator(".now-tiles");
  await expect(tiles).toContainText("No signal");
  await expect(tiles).toContainText("Riders: unknown");
  await expect(tiles).not.toContainText("0 reporting");
  await expect(page.locator(".now-totals").getByText("—", { exact: true })).toHaveCount(4);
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
  const base = page.getByRole("group", { name: "Base map" });
  const street = base.getByRole("button", { name: "Street", exact: true });
  const satellite = base.getByRole("button", { name: "Satellite", exact: true });
  await expect(street).toHaveAttribute("aria-pressed", "true");
  expect((await satellite.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await expect.poll(() => asked.some((h) => h.endsWith("tile.openstreetmap.org"))).toBe(true);
  expect(asked.some((h) => h.includes("arcgisonline"))).toBe(false); // nothing goes to Esri until asked
  await satellite.click();
  await expect(satellite).toHaveAttribute("aria-pressed", "true");
  await expect(street).toHaveAttribute("aria-pressed", "false");
  await expect.poll(() => asked.some((h) => h.includes("arcgisonline"))).toBe(true);
  await page.reload({ waitUntil: "commit" });
  await expect(satellite).toHaveAttribute("aria-pressed", "true");
  await street.click();
  await expect(street).toHaveAttribute("aria-pressed", "true");
  await expect(satellite).toHaveAttribute("aria-pressed", "false");
});
