import assert from "node:assert/strict";
import { chromium } from "playwright";

const url = process.argv[2];
if (!url) throw new Error("Usage: check-toolkit-front-door.mjs <toolkit-origin>");

const browser = await chromium.launch();
try {
  for (const viewport of [{ width: 390, height: 844 }, { width: 1440, height: 900 }]) {
    const context = await browser.newContext({ viewport, serviceWorkers: "block" });
    try {
      const page = await context.newPage();
      const errors = [];
      page.on("pageerror", (error) => errors.push(error.message));
      const response = await page.goto(url, { waitUntil: "domcontentloaded", timeout: 25000 });
      assert.equal(response?.status(), 200);
      await page.locator(".hub-nav").waitFor({ timeout: 20000 });
      await page.getByRole("tab", { name: "Phuket", exact: false }).click({ timeout: 10000 });
      await page.getByRole("heading", { name: "Same island, different trip" }).waitFor({ timeout: 10000 });
      await page.getByRole("button", { name: /Chen/ }).click();
      await page.getByText(/No direct Smart Bus trip to Phuket Old Town/).waitFor({ timeout: 5000 });
      await page.getByRole("button", { name: "Taxi / Grab", exact: true }).click();
      await page.getByRole("region", { name: "Trip outcome" }).getByText("฿550", { exact: true }).waitFor({ timeout: 5000 });
      if (viewport.width === 390) {
        // An earlier release served the toolkit and tracker correctly while
        // its research requests went around the canonical gate and hit 403.
        const research = new URL("/research", url);
        const recordPath = "/api/research/day";
        const date = "2026-12-10";
        await page.goto(research.href, { waitUntil: "domcontentloaded", timeout: 25000 });
        const day = page.getByLabel("Day", { exact: true });
        await day.waitFor({ timeout: 15000 });
        const loaded = page.waitForResponse((response) => {
          const endpoint = new URL(response.url());
          return endpoint.pathname === recordPath && endpoint.searchParams.get("date") === date;
        });
        await day.fill(date);
        const record = await loaded;
        assert.equal(record.status(), 200);
        assert.equal(new URL(record.url()).hostname, "bus.nonarkara.org");
        const body = await record.json();
        assert.equal(body.date, date);
        assert.equal(body.finished, true);
        assert.ok(body.lines.some((line) => line.trips.length > 0));
        await page.getByRole("group", { name: "Line", exact: true }).waitFor();
      }
      assert.deepEqual(errors, []);
      console.log(`ok: toolkit root and Phuket journey at ${viewport.width}px`);
    } finally {
      await context.close();
    }
  }
} finally {
  await browser.close();
}
