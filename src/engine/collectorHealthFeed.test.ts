import { describe, expect, it } from "vitest";
import { recordNotice, type RecordHealth } from "./collectorHealthFeed";

const base: RecordHealth = { state: "ok", because: null, lastRecordedAt: "2026-12-24T03:42:00.000Z", minutesSinceSave: 0, archiveFailures: 0 };

describe("what the wall says about the record", () => {
  it("says nothing when it is saving, or when the check itself could not be made", () => {
    expect(recordNotice(base)).toBeNull();
    expect(recordNotice(null)).toBeNull();
    expect(recordNotice({ ...base, state: "unknown" })).toBeNull();
  });

  it("names the Bangkok time of the last save and the reason, and calls the gap missing, not zero", () => {
    const text = recordNotice({ ...base, state: "silent", because: "trackers-not-answering", minutesSinceSave: 47 })!;
    expect(text).toContain("10:42"); // 03:42Z is 10:42 in Bangkok
    expect(text).toContain("the trackers are not answering");
    expect(text).toContain("missing, not zero");
  });

  it("a day with no save yet is not a clock time", () => {
    const text = recordNotice({ ...base, state: "silent", because: "collector-not-calling", lastRecordedAt: null, minutesSinceSave: null })!;
    expect(text).toContain("has not saved yet today");
    expect(text).not.toMatch(/\d\d:\d\d/);
  });

  it("running behind is softer than stopped", () => {
    expect(recordNotice({ ...base, state: "lagging", minutesSinceSave: 4 })).toMatch(/running behind: last saved 10:42/);
  });
});
