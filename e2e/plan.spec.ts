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

test("plan answers the three questions and labels riders as modelled", async ({ page }, info) => {
  await page.route("**/api/research/period*", (route) => route.fulfill({ json: recordedMondays() }));
  await page.goto("/plan", { waitUntil: "commit" });
  await page.getByRole("button", { name: "Mon" }).click();
  await expect(page.getByText(/regular buses/i).first()).toBeVisible();
  await expect(page.getByText(/riders missed on a Monday/i)).toBeVisible();
  await expect(page.getByText(/Typical of 5 recorded Mondays/i)).toBeVisible();
  await expect(page.getByText(/1 left out as incomplete/i)).toBeVisible();
  await expect(page.getByText(/Modelled: half to double/i).first()).toBeVisible();
  await expect(page.getByText(/Only trips the trackers recorded in full/i)).toBeVisible();
  await page.getByText("Hour-by-hour figures").click();
  await expect(page.getByRole("row", { name: /^14:00/ })).toBeVisible();
  await page.getByText("Hour-by-hour figures").click();
  await expect(page.getByRole("button", { name: "As ran" })).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "Timetable" }).click();
  await expect(page.getByText(/The published PKSB timetable/i)).toBeVisible();
  // No horizontal overflow at any width.
  const over = await page.evaluate(() => document.querySelector(".plan")!.scrollWidth - document.querySelector(".plan")!.clientWidth);
  expect(over).toBeLessThanOrEqual(0);
  await page.getByRole("button", { name: "As ran" }).click();
  // The planner scrolls inside its own frame, so grow the window to show the whole page for review.
  if (info.project.name.startsWith("desktop")) await page.setViewportSize({ width: 1440, height: 1500 });
  else await page.setViewportSize({ width: 390, height: 2600 });
  await page.screenshot({ path: `/mnt/project-files/console/pkg5/plan-${info.project.name}.png` });
});

test("plan falls back to the timetable, and says so, when the record cannot be reached", async ({ page }) => {
  await page.route("**/api/research/period*", (route) => route.fulfill({ status: 503, body: "no" }));
  await page.goto("/plan", { waitUntil: "commit" });
  await expect(page.getByText(/record could not be reached/i)).toBeVisible();
  await expect(page.getByRole("button", { name: "As ran" })).toBeDisabled();
});
