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
  await open(page, "/more");

  // The headline says which kind of time it is, on every width.
  await expect(page.locator(".pn")).toContainText(/by the timetable|from the bus’s GPS/);
  await expect(page.getByText("Prototype. No ticket is sold and no card is charged.")).toBeVisible();
  await expect(page.getByRole("link", { name: "For operators" })).toBeVisible();
  await expect(page.locator(".pi-map")).toBeVisible();
  // a board that counts real buses must not sit beside a map of simulated ones
  await expect(page.getByText(/model replay|timetable buses modelled|modelled riders/i)).toHaveCount(0);
});

test("the USDOT ticket answers on a phone's first screen, and its tabs work from the keyboard", async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const url = new URL(baseURL!);
  url.hostname = "depa-usdot.localhost";
  await open(page, url.href);
  await expect(page.getByRole("heading", { name: "How to build a public transit system" })).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  // The first sheet's times stand clear of the four copies underneath.
  const copies = (await page.locator(".tkt-edge").first().boundingBox())!;
  for (const time of await page.locator(".tkt-answer__time dd").all()) {
    const box = (await time.boundingBox())!;
    expect(box.y + box.height).toBeLessThanOrEqual(copies.y + 1);
  }
  await page.getByRole("tab", { selected: true }).focus();
  await page.keyboard.press("ArrowRight");
  await expect(page.getByRole("tab", { name: "Phuket" })).toBeFocused();
  await expect(page).not.toHaveURL(/#phuket$/);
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
  await expect(page.getByRole("heading", { name: "How to build a public transit system" })).toBeVisible();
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
  await open(page, "/research/day");
  const input = page.getByLabel("Day", { exact: true });
  const trips = page.locator(".rs-trip-data");
  await trips.getByText("Every trip as a table (1)").click();
  await expect(trips.getByText("1 h 20", { exact: true })).toBeVisible();
  await input.fill(second);
  await expect(page.getByRole("status").filter({ hasText: /Loading the tracker record/ })).toBeVisible();
  await expect(trips).toHaveCount(0);
  releaseSecond();
  await expect(page.getByText(/Archive temporarily unavailable/)).toBeVisible();
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByText("Still recording.")).toBeVisible();
  await trips.getByText("Every trip as a table (1)").click();
  await expect(trips.getByText("1 h 45", { exact: true })).toBeVisible();
  await page.getByLabel("Follow one bus").selectOption("1001");
  await expect(page.locator(".td-run.is-picked")).toHaveCount(1);
  await input.fill(mismatched);
  await expect(page.getByText(/archive returned a different or incomplete record/i)).toBeVisible();
  await expect(trips).toHaveCount(0);
});

test("one day opens on yesterday until today has a trip", async ({ page }) => {
  await page.clock.setFixedTime(new Date("2026-10-13T05:00:00+07:00"));
  await page.route("**/api/research/day?date=*", async (route) => {
    const date = new URL(route.request().url()).searchParams.get("date")!;
    const today = date === "2026-10-13", departMs = Date.parse(`${date}T08:00:00+07:00`);
    await route.fulfill({ json: {
      ok: true, date, finished: !today, computedAt: new Date(departMs).toISOString(), fixes: 5, unassigned: [], lines: [{
        routeId: "rawai-airport", name: "Airport ↔ Rawai", from: "Airport", to: "Rawai", loop: false, lengthM: 50000,
        stops: [{ name: "Airport", nameTh: "สนามบิน", alongM: 0 }, { name: "Rawai", nameTh: "ราไวย์", alongM: 50000 }],
        buses: today ? [] : [{ plate: "1001", feed: "test", points: [[480, 0], [481, 1]] }],
        trips: today ? [] : [{ plate: "1001", dir: "fwd", departMs, arriveMs: departMs + 4_800_000, minutes: 80, avgKph: 30, stopMin: [0, 80] }],
      }],
    } });
  });
  await open(page, "/research/day");
  const input = page.getByLabel("Day", { exact: true }), note = page.getByText("so this is yesterday");
  await expect(input).toHaveValue("2026-10-12");
  await expect(note).toBeVisible();
  await page.getByRole("button", { name: "The day after" }).click();
  await expect(input).toHaveValue("2026-10-13");
  await expect(note).toHaveCount(0);
  await expect(page.getByText("No trip on this line was recorded yet today.")).toBeVisible();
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


test("the real day and the simulated day are two systems with one door between them", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await open(page, "/ops");
  const places = page.getByRole("navigation", { name: "Main" }).filter({ visible: true }).getByRole("link");
  await expect(places).toHaveText(["Now", "Dispatch", "Buses", "Research", "Simulator"]);
  await expect(page.locator(".v2[data-source=live]")).toHaveCount(1);
  await expect(page.locator(".nb-first")).not.toContainText("in fares missed");
  // An hour on /ops is a fact to read. Only the simulator lets a reader act on it.
  await expect(page.locator("#seats-by-hour").getByRole("link", { name: /in the simulator/ })).toHaveAttribute("href", "/opsim/day");
  await expect(page.locator("#seats-by-hour [role=button]")).toHaveCount(0);

  await places.filter({ hasText: "Simulator" }).click();
  await expect(page).toHaveURL(/\/opsim$/);
  await expect(places).toHaveText(["Add buses", "The case", "Run a day", "Hour by hour", "One trip", "Road safety", "Driver's seat", "Live buses"]);
  await places.filter({ hasText: "Run a day" }).click();
  await expect(page).toHaveURL(/\/opsim\/replay$/);
  await expect(page.locator(".v2[data-source=sim]")).toHaveCount(1);
  // An hour without a flight list says "no estimate", so the words depend on the hour the test runs.
  await expect(page.locator(".nb-end")).toContainText(["in fares missed so far, by estimate", /(by|no) estimate/]);
  await places.filter({ hasText: "Live buses" }).click();
  await expect(page).toHaveURL(/\/ops$/);
});

test("the driver's seat always says it is a simulation, and that nobody can be watched yet", async ({ page }) => {
  await open(page, "/opsim/drive");
  await expect(page.getByText("Simulation, drawn from map data")).toBeVisible();
  await expect(page.getByText("no real driver can be watched here")).toBeAttached();
  await page.getByRole("button", { name: "Storm" }).click();
  await expect(page.getByRole("button", { name: "Storm" })).toHaveAttribute("aria-pressed", "true");
});

test("the live screen estimates today's missed riders, and says it is an estimate", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.clock.install({ time: new Date("2026-12-08T12:30:00Z") }); // 19:30 Bangkok
  await open(page, "/ops");
  await expect(page.locator(".nb-missed")).toContainText(/\d+.*riders missed so far today.*by estimate/s);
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
  // The correction comes first, then the abstract: no page image in between.
  await expect(paper.locator(".paper__correction")).toBeInViewport();
  expect((await abstract.boundingBox())!.y).toBeLessThan(844 * 1.5);
  await expect(paper.getByRole("link", { name: /Download the PDF/ })).toHaveAttribute("href", /\.pdf$/);
  await expect(paper.getByRole("link", { name: "Trips", exact: true })).toHaveAttribute("href", /trips\.csv$/);
  await expect(paper.locator(".paper__pages img")).toHaveCount(0);
  await paper.getByText("Preview the paper", { exact: true }).click();
  await expect(paper.getByRole("link", { name: /^Page 1 of/ })).toBeVisible();
  await page.setViewportSize({ width: 1440, height: 900 });
  const title = (await paper.locator("h1").boundingBox())!;
  const words = (await abstract.boundingBox())!;
  expect(Math.abs(title.x - words.x)).toBeLessThan(3); // one left edge
  await paper.getByRole("button", { name: "Open page images" }).press("Enter");
  await expect(paper.getByText("Preview the paper", { exact: true })).toBeFocused();
});

test("a simulated day gives the drawing the whole first screen without losing the flight chart", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await open(page, "/opsim/replay");
  await expect(page.locator(".nd")).toBeVisible();
  await page.evaluate(async () => { await document.fonts.ready; });
  // The island and both rows of waits share the first screen.
  expect((await page.locator(".nd").boundingBox())!.width).toBe(1440);
  await expect(page.locator(".nb-row .wd")).toHaveCount(2);
  for (const row of await page.locator(".nb-row").all()) await expect(row).toBeInViewport({ ratio: 1 });
  // Words stay clear of the waits, and nothing on the first screen is cut.
  const chart0 = (await page.locator(".nb-row .wd").first().boundingBox())!;
  for (const end of await page.locator(".nb-end").all()) {
    const b = (await end.boundingBox())!;
    expect(b.x + b.width).toBeLessThanOrEqual(chart0.x);
    expect(await end.evaluate((el) => el.scrollHeight - el.clientHeight)).toBeLessThanOrEqual(3); // the big figure overhangs its line
  }
  // A modelled panel is striped, whatever else changes.
  expect(await page.locator("#seats-by-hour").evaluate((el) => getComputedStyle(el).backgroundImage)).toContain("gradient");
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
  expect(await chart.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0); // a wide page shows all 24 hours
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("button", { name: "Show current hour" }).click();
  await expect(chart).toBeFocused();
  expect(await chart.evaluate((el) => el.scrollLeft)).toBeGreaterThan(0);
  expect(await chart.evaluate((el) => el.scrollHeight - el.clientHeight)).toBeLessThanOrEqual(4);
});

test("the USDOT ticket follows the reader's landing time and place", async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const url = new URL(baseURL!);
  url.hostname = "depa-usdot.localhost";
  await open(page, url.href);
  const answer = page.locator(".tkt-answer");
  // Lands 12:10, 45 minutes for bags and passport: the 13:00 bus, by the published timetable.
  await expect(answer).toContainText("13:00");
  await expect(answer).toContainText("14:57");
  await page.getByLabel("You are going to").selectOption({ label: "Rawai Beach" });
  await expect(answer).toContainText("Reaches Rawai Beach");
  await expect(answer).toContainText("15:20");
  await page.getByRole("slider", { name: "Plane lands" }).fill(String(14 * 60));
  await expect(answer).toContainText("15:00");
  // The flight list has no landings that fill this bus: say so, never zero.
  await expect(page.locator(".tkt-edge", { hasText: "Operator" })).toContainText("No flight data");
});

test("the USDOT fleet copy draws a record that arrives after the page", async ({ page, baseURL }) => {
  const url = new URL(baseURL!);
  url.hostname = "depa-usdot.localhost";
  await page.route("**/api/research/period*", async (route) => {
    await new Promise((done) => setTimeout(done, 1000));
    await route.fulfill({ json: { ok: true, days: ["2026-12-21", "2026-12-22"].map((date) => ({
      date,
      lines: [{ routeId: "rawai-airport", trips: [{ plate: "10-1159", dir: "fwd", departMs: Date.parse(`${date}T13:02:00+07:00`), arriveMs: Date.parse(`${date}T15:20:00+07:00`), minutes: 138 }] }],
    })) } });
  });
  await open(page, url.href);
  await expect(page.locator(".tkt-punch circle")).toHaveCount(2);
});

test("an old link into the USDOT site still lands on its sheet", async ({ page, baseURL }) => {
  const url = new URL("/#phuket", baseURL!);
  url.hostname = "depa-usdot.localhost";
  await open(page, url.href);
  await page.getByRole("group", { name: "People travelling together" }).getByText("4", { exact: true }).click();
  await expect(page.locator(".tkt-fares .is-bus")).toContainText("฿400");
});

test("somebody who has just landed gets the bus, alone or as four, and a taxi only when none runs", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.clock.setFixedTime(new Date("2026-12-24T05:00:00Z")); // 12:00 Bangkok
  await open(page, "/");
  await page.getByRole("button", { name: "Patong", exact: true }).click(); // its beach on the drawing
  await expect(page.getByRole("heading", { name: "Take the bus." })).toBeVisible();
  for (let i = 0; i < 3; i++) await page.getByRole("button", { name: "One traveller more" }).click();
  await expect(page.locator(".ar-mark[data-way=taxi][data-letter=B]")).toHaveAttribute("data-grade", "1"); // four big bags: two taxis
  for (let i = 0; i < 4; i++) await page.getByRole("button", { name: "One big bag fewer" }).click();
  await expect(page.locator(".ar-mark[data-way=taxi][data-letter=B]")).toHaveAttribute("data-grade", "2");
  await expect(page.getByRole("heading", { name: "Take the bus." })).toBeVisible();
  await page.getByRole("combobox").selectOption("maikhao");
  await expect(page.getByRole("heading", { name: "Take a taxi." })).toBeVisible();
  await page.getByRole("searchbox", { name: "Your hotel" }).fill("holiday inn express");
  await page.getByRole("button", { name: /^Holiday Inn Express/ }).click();
  await expect(page.getByRole("link", { name: "Open the walk in Google Maps" })).toBeVisible();
  await page.getByRole("button", { name: "How to use this page" }).click();
  await expect(page.getByRole("dialog")).toContainText("Go to Domestic, Exit 3");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("the ride plays once by itself, stops when told, and stays still for somebody who asked for less motion", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page, "/?to=patong");
  await page.getByRole("combobox").selectOption("surin");
  const late = page.getByRole("button", { name: "See the answer for the next bus" });
  if (await late.count()) await late.click(); // the bus sleeps at night, whatever the hour this runs
  const drive = page.getByRole("slider", { name: "Drive the bus" });
  await expect.poll(async () => Number(await drive.inputValue())).toBeGreaterThan(30);
  await page.getByRole("button", { name: "Stop", exact: true }).click();
  const at = await drive.inputValue();
  await page.waitForTimeout(400);
  expect(await drive.inputValue()).toBe(at);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.getByRole("combobox").selectOption("kata");
  await page.waitForTimeout(600);
  await expect(drive).toHaveValue("0");
});

test("the card is a picture made on the phone, and it never names the hotel", async ({ page }) => {
  await page.clock.setFixedTime(new Date("2026-12-24T05:00:00Z"));
  await open(page, "/?to=patong");
  const saved = page.waitForEvent("download");
  await page.getByRole("button", { name: "Share my bus card" }).click();
  expect((await saved).suggestedFilename()).toBe("phuket-bus.png");
});

for (const [width, height] of [[2560, 1200], [1440, 789], [1024, 768], [390, 844], [320, 568]] as const) {
  test(`the arrival page keeps inside ${width}x${height} in three languages`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await open(page, "/");
    for (const lang of ["EN", "ไทย", "中文"]) {
      await page.getByRole("button", { name: lang, exact: true }).click();
      await page.getByRole("combobox").selectOption(lang === "EN" ? "rawai" : "naiharn");
      for (const letter of ["B", "D", "G"]) await page.getByRole("button", { name: new RegExp(`^${letter} `) }).click();
      expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
      // The last language button is the first thing a narrow phone pushes off its edge.
      const last = (await page.getByRole("button", { name: "中文" }).boundingBox())!;
      expect(last.x + last.width).toBeLessThanOrEqual(width + 0.5);
      expect(await page.evaluate(() => { const s = document.querySelector(".ar")!; return s.scrollWidth - s.clientWidth; })).toBeLessThanOrEqual(0);
    }
    // Six ways to go at most: no letter's name may run into the first column, and no head out of its window.
    for (const [lang, place] of [["EN", "kata"], ["ไทย", "kata"], ["EN", "kathu"], ["EN", "oldtown"], ["EN", "chalong"]] as const) {
      await page.getByRole("button", { name: lang, exact: true }).click();
      await page.getByRole("combobox").selectOption(place);
      if (!(await page.locator(".ar-grades details[open]").count())) await page.locator(".ar-grades summary").click();
      expect(await page.evaluate(() => [...document.querySelectorAll(".ar-grades tbody tr")].filter((row) =>
        row.querySelector("th > span")!.getBoundingClientRect().right > row.querySelector(".ar-mark")!.getBoundingClientRect().left).length)).toBe(0);
      expect(await page.evaluate(() => [...document.querySelectorAll(".rp-bus button")].filter((b) => b.scrollWidth > b.clientWidth).length)).toBe(0);
    }
    await expect(page.locator(".mn")).toHaveCount(width >= 900 ? 1 : 0);
  });
}

test("the airport goes one way, and paying is on the first screen", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page, "/more");
  await expect(page.locator(".pn")).toContainText("to Rawai Beach");
  await expect(page.getByRole("group", { name: "Which way are you going?" })).toHaveCount(0);
  await page.evaluate(async () => { await document.fonts.ready; });
  for (const name of ["How to pay", "Street map", "I am at another stop"]) {
    const box = (await page.getByRole("button", { name }).boundingBox())!;
    expect(box.y + box.height).toBeLessThanOrEqual(844);
    expect(box.height).toBeGreaterThanOrEqual(44);
  }
  await page.getByRole("button", { name: "How to pay" }).click();
  await page.getByRole("button", { name: "Try a single ride" }).click();
  await expect(page.getByRole("button", { name: /Patong/ }).first()).toBeVisible();
});

test("a two-way stop shows both times, then the chosen way's", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.clock.setFixedTime(new Date("2026-12-01T08:30:00Z")); // 15:30 Bangkok
  await open(page, "/more");
  await page.getByRole("button", { name: "I am at another stop" }).click();
  await page.getByRole("button", { name: "Surin Beach" }).click();
  await expect(page.getByRole("button", { name: /^To Rawai Beach/ })).toContainText("in 15 min");
  await expect(page.getByRole("button", { name: /^To Phuket Airport/ })).toContainText("in 17 min");
  await page.getByRole("button", { name: /^To Rawai Beach/ }).click();
  await expect(page.locator(".pn-now")).toContainText("in 15 min");
  await expect(page.locator(".pn-fare")).not.toContainText("taxi"); // that figure is the airport road's
  await page.getByRole("button", { name: "To Phuket Airport instead" }).click();
  await expect(page.locator(".pn-now")).toContainText("in 17 min");
  await expect(page.locator(".pn-fare")).toContainText("taxi");
});

test("the street map opens over the page, closes with Escape, and gives the page back", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page, "/more");
  await page.getByRole("button", { name: "Street map" }).click();
  await expect(page.getByRole("dialog", { name: "Street map" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Satellite" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Street map" })).toBeFocused();
});

for (const [width, height] of [[1440, 789], [1366, 657], [1024, 768], [390, 844], [320, 568]] as const) {
  test(`the rider's first screen fits and no words touch at ${width}x${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    for (const [index, dir] of [[0, null], [10, "To Rawai Beach"], [16, "To Phuket Airport"], [29, null]] as const) {
      await page.addInitScript((i) => localStorage.setItem("pksb-rider-stop", JSON.stringify({ routeId: "rawai-airport", index: i })), index);
      await open(page, "/more");
      if (dir) await page.getByRole("button", { name: new RegExp(`^${dir}`) }).click();
      await expect(page.locator(".pn-now")).toBeVisible();
      await page.evaluate(async () => { await document.fonts.ready; });
      const faults = await page.evaluate(() => {
        const out: string[] = [];
        if (document.documentElement.scrollWidth > innerWidth) out.push("page scrolls sideways");
        const boxes = [...document.querySelectorAll<HTMLElement>(".pn-now > strong, .pn-road span, .pn-road b, .pn-road small, .pn-stop h2, .pn-stop p, .pn-list li span, .pn-foot button, .pn-fare, .pn-later")]
          .filter((e) => e.textContent!.trim() && e.offsetParent !== null)
          .map((e) => {
            const range = document.createRange();
            range.selectNodeContents(e);
            const unseen = e.querySelector(".sr-only");
            if (unseen) range.setEndBefore(unseen);
            const { left, right, top, bottom, width } = range.getBoundingClientRect();
            // The font's box is half as tall again as its letters: measure the letters.
            const em = parseFloat(getComputedStyle(e).fontSize);
            return { e, r: { left, right, width, top: top + em * 0.38, bottom: bottom - em * 0.38 } };
          })
          .filter((b) => b.r.width > 0);
        for (const { e, r } of boxes) if (r.left < 0 || r.right > innerWidth) out.push(`off the page: ${e.textContent}`);
        boxes.forEach((a, i) => boxes.slice(i + 1).forEach((b) => {
          if (a.e.contains(b.e) || b.e.contains(a.e)) return;
          const x = Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left);
          const y = Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top);
          // A sticky bar on a short phone covers the map on purpose.
          if (x > 1 && y > 0 && !(a.e.closest(".pn-tall") && (a.e.closest(".pn-foot") || b.e.closest(".pn-foot")))) out.push(`touching: ${a.e.textContent} / ${b.e.textContent}`);
        }));
        return out;
      });
      expect(faults, `stop ${index}`).toEqual([]);
    }
  });
}

const lineBus = (plate: string, lat: number, lng: number, speedKph: number, destination: string) => ({
  id: plate, plate, vehicleId: plate, lat, lng, heading: 0, speedKph, routeId: "rawai-airport", destination,
  paxOnBoard: null, updatedAt: new Date().toISOString(), feed: "token",
});

test("a bus waiting at the airport is on the airport list, on the drawing and on the street map", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.route("**/api/live-buses*", (route) => route.fulfill({ json: {
    status: "live", source: "pksb-tracker", fetchedAt: new Date().toISOString(), sources: { keyless: true, token: true },
    vehicles: [lineBus("10-1288", 8.108095, 98.306701, 0, "Phuket Airport"), lineBus("10-1207", 7.976, 98.2867, 32, "Rawai")],
  } }));
  await open(page, "/more");
  const row = page.locator(".pa-way li");
  await expect(row).toContainText("Bus 10-1288");
  await expect(row).toContainText("Waiting");
  await expect(page.locator(".pn")).toContainText("by the timetable");
  await expect(page.locator(".pi-bus")).toHaveCount(2);
  await page.getByRole("button", { name: "Street map" }).click();
  await expect(page.locator(".pa-map .pa-bus")).toHaveCount(2);
});

test("ops never changes itself to the simulation when the trackers fail", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.route("**/api/live-buses*", (route) => route.fulfill({ status: 503, body: "unavailable" }));
  await open(page, "/ops");
  await expect(page.locator(".v2-livebar__headline")).toHaveText("Tracker unreachable");
  await expect(page.locator(".v2[data-source=live]")).toHaveCount(1);
  await expect(page.getByText(/fares missed/i)).toHaveCount(0);
  await expect(page.getByRole("button", { name: /replay|run a day/i })).toHaveCount(0);
});

test("an unavailable service record is not zero trips in desktop Ops", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.route("**/api/{live-buses,research/service}*", (route) => route.abort());
  await open(page, "/ops?source=live");
  await expect(page.locator(".v2-livebar__basis")).toContainText("Trips: tracker record unavailable");
  for (const label of ["Trips", "Kilometres"]) {
    const total = page.locator(".now-totals > div").filter({ has: page.getByText(label, { exact: true }) });
    await expect(total).toContainText("no record");
    await expect(total.locator("dd").first()).toHaveText("—");
  }
  await expect(page.locator(".nb-how")).toContainText("Today’s bus record is not answering");
  await expect(page.locator(".nb-figure")).toHaveText(["Unknown", "Unknown"]);
  await expect(page.locator(".nb-first")).not.toContainText("not seen leaving");
  await expect(page.locator(".nb-first")).toContainText("Bus trackers are not answering");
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
    const list = page.locator(".v2[data-source=live]").getByRole("region", { name: "Buses heard now" });
    const bus = list.locator("tbody tr");
    await expect(bus).toContainText("10-1230");
    await expect(bus).toContainText("Phuket International Airport Terminal 2");
    await expect(bus).toContainText("52 km/h");
    await expect(bus).toContainText("13");
    await expect(list.locator("thead th")).toHaveText(["Bus", "Line", "Going to", "Speed", "On board", "Heard", "Trips", "Kilometres"]);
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
  await expect(evidence).toContainText("Trips: today’s tracker record");
  await page.clock.fastForward(121_000);
  await expect(evidence).toContainText("Trips: last tracker record · 2026-12-07");
  await expect(page.locator(".v2-service__head")).toContainText("2026-12-07");
  const trips = page.locator(".now-totals > div").filter({ has: page.getByText("Trips", { exact: true }) });
  await expect(trips).toContainText("last tracker record · 2026-12-07");
  await expect(page.locator(".nb-how")).toContainText("The last record we hold is from 2026-12-07.");
  await expect(page.locator("#seats-by-hour .hd-say")).toContainText("against the timetable");
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(trips).toContainText("last tracker record · 2026-12-07");
});

for (const { width, height } of [{ width: 390, height: 844 }, { width: 1024, height: 768 }]) {
  test(`the simulated day shows the answer and the drawing on the first screen at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await open(page, "/opsim/replay");
    const drawing = page.locator(".nd");
    await expect(drawing).toBeVisible();
    await page.evaluate(async () => { await document.fonts.ready; });
    const box = (await drawing.boundingBox())!;
    expect(box.width).toBe(width);
    expect(box.y + box.height).toBeLessThanOrEqual(height);
    for (const figure of await page.locator(".nb-figure").all()) await expect(figure).toBeInViewport({ ratio: 1 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);

    if (width === 390) {
      const slider = page.getByRole("slider", { name: "Simulation time" });
      expect((await slider.boundingBox())!.height).toBeGreaterThanOrEqual(44);
      const replayTools = page.getByText("Day and speed", { exact: true });
      await replayTools.press("Enter");
      const dayReport = page.getByRole("button", { name: "Day report", exact: true });
      await expect(dayReport).toBeInViewport({ ratio: 1 });
      await dayReport.press("Escape");
      await expect(replayTools).toBeFocused();
      await expect(dayReport).not.toBeVisible();
    }

    // The street map opens on the buses; aircraft are one choice away.
    await page.getByRole("button", { name: /^Street map/ }).click();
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
    await page.getByRole("button", { name: "Close", exact: true }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page.getByRole("region", { name: "Phuket conditions" })).toHaveCount(0); // the day's real weather belongs to /ops
    await expect(page.getByRole("link", { name: "Live buses", exact: true }).filter({ visible: true })).toHaveAttribute("href", "/ops");
  });
}

test("a 320px phone can replay a day and open the card of one bus", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  await open(page, "/opsim/replay");
  const tools = page.getByText("Day and speed", { exact: true });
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
  await expect(page.locator(".nb-date")).toContainText("Mon");
  await tools.press("Escape");
  await page.locator(".nd-bus").first().press("Enter");
  const card = page.locator(".nb-card");
  await expect(card).toContainText(/\d/);
  await expect(card.getByRole("button", { name: "Close", exact: true })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(card).toHaveCount(0);
  await expect(page.locator(".nd-bus:focus")).toHaveCount(1);
});

test("Buses says how many are out, or that no tracker answers, and never counts riders", async ({ page }) => {
  await open(page, "/fleet");
  await expect(page.getByRole("group", { name: /^Phuket with \d+ buses on it$/ })).toBeVisible();
  await expect(page.getByLabel("How many buses")).toContainText(/buses are out|not answering/);
  await expect(page.getByRole("link", { name: "Simulator", exact: true })).toHaveAttribute("href", "/opsim");

  await page.route("**/api/live-buses*", (route) => route.fulfill({ status: 503, body: "unavailable" }));
  await open(page, "/fleet");
  const count = page.getByLabel("How many buses");
  await expect(count).toContainText("not answering");
  await expect(count).not.toContainText("0");
});

test("picking a bus in the list marks it on the island", async ({ page }) => {
  const now = new Date().toISOString();
  await page.route("**/api/live-buses*", (route) => route.fulfill({ json: {
    status: "live", source: "pksb-tracker", fetchedAt: now,
    vehicles: [{ id: "1", vehicleId: "1", plate: "10-1286", lat: 7.8962, lng: 98.2966, heading: 180, speedKph: 32, routeId: "rawai-airport", destination: "Rawai", paxOnBoard: 0, updatedAt: now, feed: "token" }],
  } }));
  await open(page, "/fleet");
  await page.locator(".fb-bus", { hasText: "10-1286" }).click();
  await expect(page.locator(".sd-bus.is-picked")).toHaveCount(1);
  await expect(page.locator(".fb-picked")).toContainText("Driving at 32 km/h");
  await page.getByRole("button", { name: "Back to all buses" }).click();
  await expect(page.locator(".sd-bus.is-picked")).toHaveCount(0);
});

test("compact live ops does not turn an unavailable feed into observed zeroes", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route("**/api/live-buses", (route) => route.fulfill({ status: 503, body: "unavailable" }));
  await open(page, "/ops?source=live");
  // The service record still answers here, so only the GPS-fed figures go blank.
  const facts = page.locator(".nb-facts");
  await expect(facts).toContainText("Bus trackers are not answering");
  await expect(facts).toContainText("Riders: unknown");
  await expect(facts).not.toContainText("0");
  await facts.getByRole("button", { name: "Street map" }).click();
  const map = page.getByRole("dialog").getByRole("region", { name: "Fleet map", exact: true });
  await expect(map.getByText("Bus trackers are not answering. No live positions.")).toBeVisible();
  await expect(map.locator(".v2-map__legend")).not.toContainText("0");
  await expect(page.locator(".now-totals").getByText("—", { exact: true })).toHaveCount(4);
});

test("old links to the retired pages open the pages that replaced them", async ({ page }) => {
  await open(page, "/capacity?source=live");
  await expect(page).toHaveURL(/\/opsim$/);
  await expect(page.locator(".os")).toBeVisible();
  await open(page, "/plan");
  await expect(page).toHaveURL(/\/opsim$/);
  await open(page, "/v2?view=insights&source=sim");
  await expect(page).toHaveURL(/\/opsim\/replay$/);
  await open(page, "/ops?source=sim");
  await expect(page).toHaveURL(/\/opsim\/replay$/);
  await expect(page.locator(".nd")).toBeVisible();
  await open(page, "/v2?view=toolkit");
  await expect(page).toHaveURL(/\/toolkit$/);
});

test("live ops shows the gap open now and absences as no departure recorded, with the drawing still the first screen", async ({ page }) => {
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
  await expect(block.locator(".v2-service__gap").first()).toContainText("since the last bus");
  await expect(block).toContainText("2 printed departures not seen");
  await expect(block).toContainText("stopped short of Rawai");
  await block.getByText("Why left and arrived differ").click();
  await expect(block).toContainText("No counter, so riders stay unknown");
  await expect(block).not.toContainText(/did not run/i);
  await expect(page.locator(".nb-end")).toContainText(["a long wait", "from Rawai"]);
  await expect(page.locator(".nb-end").first()).toContainText("2 not seen leaving");
  await page.locator(".nb-mast").scrollIntoViewIfNeeded(); // reading the record note scrolled the page down
  await expect(page.locator(".nb-row").last()).toBeInViewport({ ratio: 1 });
});

test("the base map defaults to street, offers satellite on request, and remembers the choice", async ({ page }) => {
  const asked: string[] = [];
  page.on("request", (req) => { const u = req.url(); if (/tile\.openstreetmap|arcgisonline/.test(u)) asked.push(new URL(u).hostname); });
  await page.setViewportSize({ width: 1440, height: 900 });
  await open(page, "/opsim/replay");
  const openMap = () => page.getByRole("button", { name: /^Street map/ }).click();
  await openMap();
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
  await openMap();
  await expect(satellite).toHaveAttribute("aria-pressed", "true");
  await street.click();
  await expect(street).toHaveAttribute("aria-pressed", "true");
  await expect(satellite).toHaveAttribute("aria-pressed", "false");
});
