import { describe, expect, it } from "vitest";
import { retiredTarget } from "./paths";

describe("retiredTarget", () => {
  it.each([
    ["/ops", "?source=sim", "/opsim/replay"],
    ["/ops", "?demo=2", "/opsim/replay?demo=2"],
    ["/v2", "?view=insights&source=sim", "/opsim/replay"],
    ["/v2", "?view=insights", "/ops"],
    ["/plan", "", "/opsim"],
    ["/v2", "?view=toolkit", "/toolkit"],
    ["/v2/", "?view=toolkit", "/toolkit"],
  ])("sends %s%s to %s", (path, search, to) => expect(retiredTarget(path, search)).toBe(to));

  it.each([["/ops", ""], ["/ops", "?source=live"], ["/opsim/replay", "?demo=2"], ["/v2", ""]])(
    "leaves %s%s where it is", (path, search) => expect(retiredTarget(path, search)).toBeNull());
});
