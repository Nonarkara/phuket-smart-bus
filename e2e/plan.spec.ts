import { expect, test } from "@playwright/test";
import { installMockNetwork } from "./support/mockNetwork";

/** Five recorded Mondays (Bangkok), twelve trips each way on the Airport line — and one thin Monday, which must be left out. */
function recordedMondays() {
  const make = (day: string, n: number) => {
    const at = (min: number) => Date.parse(`${day}T00:00:00+07:00`) + min * 60_000;
    const fwd = Array.from({ length: n }, (_, i) => ({ dir: "fwd", departMs: at(495 + i * 75), arriveMs: at(495 + i * 75 + 132), minutes: 132 }));
    const rev = Array.from({ length: n }, (_, i) => ({ dir: "rev", departMs: at(330 + i * 80), arriveMs: at(330 + i * 80 + 145), minutes: 145 }));
    return { date: day, lines: [{ routeId: "rawai-airport", trips: [...fwd, ...rev] }] };
  };
  return { days: [make("2026-11-16", 12), make("2026-11-23", 12), make("2026-11-30", 11), make("2026-12-07", 12), make("2026-12-14", 12), make("2026-12-21", 6)] };
}

test.beforeEach(async ({ page }) => {
  await installMockNetwork(page);
});

test("plan answers the three questions and labels riders as modelled", async ({ page }) => {
  await page.route("**/api/research/period*", (route) => route.fulfill({ json: recordedMondays() }));
  await page.goto("/opsim/day", { waitUntil: "commit" });
  await page.getByRole("button", { name: "Mon" }).click();
  await expect(page.getByText(/\+\d+ buses \(\d+ to \d+\)/).first()).toBeVisible();
  await expect(page.getByRole("img", { name: /^A typical Monday:.*Modelled\.$/ })).toBeVisible();
  await expect(page.getByText(/Typical of 5 recorded Mondays/i)).toBeVisible();
  await expect(page.getByText(/1 recorded Monday is left out/i)).toBeVisible();
  await expect(page.getByText(/modelled.*half to double/i).first()).toBeVisible();
  await expect(page.getByText(/Only trips recorded in full count/i)).toBeVisible();
  await page.getByText("Hour-by-hour figures").click();
  await expect(page.getByRole("row", { name: /^14:00/ })).toBeVisible();
  await page.getByText("Hour-by-hour figures").click();
  await expect(page.getByRole("button", { name: "As ran" })).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "Timetable" }).click();
  await expect(page.getByText(/The published PKSB timetable/i)).toBeVisible();
  // No horizontal overflow at any width.
  const over = await page.evaluate(() => document.querySelector(".plan")!.scrollWidth - document.querySelector(".plan")!.clientWidth);
  expect(over).toBeLessThanOrEqual(0);
});

test("plan falls back to the timetable, and says so, when the record cannot be reached", async ({ page }) => {
  await page.route("**/api/research/period*", (route) => route.fulfill({ status: 503, body: "no" }));
  await page.goto("/opsim/day", { waitUntil: "commit" });
  await expect(page.getByText(/record could not be reached/i)).toBeVisible();
  await expect(page.getByRole("button", { name: "As ran" })).toBeDisabled();
});

test("the funding case follows its levers, and keeps the bank's money apart from the country's", async ({ page }) => {
  await page.goto("/opsim/case", { waitUntil: "commit" });
  await expect(page.getByText(/The next bus is just 8.minutes/)).toBeVisible();
  await expect(page.getByRole("heading", { name: "Would people come for a bus every 8 minutes?" })).toBeVisible();
  await page.getByLabel(/^A bus every/).fill("15");
  await expect(page.getByRole("heading", { name: "Would people come for a bus every 15 minutes?" })).toBeVisible();
  await page.getByRole("button", { name: "Low", exact: true }).click();
  await expect(page.getByLabel("The passengers")).toContainText("5% of an average day");
  await page.getByRole("button", { name: "Everyone", exact: true }).click();
  await expect(page.getByText(/The outer limit, not a forecast/)).toBeVisible();
  await page.getByRole("button", { name: "Foreign partner" }).click();
  await expect(page.getByRole("button", { name: "Foreign partner" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("rowheader", { name: "Cash: what repays the loan" })).toBeVisible();
  await expect(page.getByRole("rowheader", { name: "The country: worth something, but not cash" })).toBeVisible();
  const over = await page.evaluate(() => document.querySelector(".os")!.scrollWidth - document.querySelector(".os")!.clientWidth);
  expect(over).toBeLessThanOrEqual(0);
});
