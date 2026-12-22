import { describe, expect, it } from "vitest";
import { claimChunkReload, RELOAD_GAP_MS } from "./chunkReload";

const store = (initial?: string) => {
  let value = initial ?? null;
  return { getItem: () => value, setItem: (_k: string, v: string) => { value = v; } };
};

describe("reload after a deploy", () => {
  const now = Date.UTC(2026, 11, 22, 3);

  it("survives a second deploy in the same tab, but never loops", () => {
    const s = store();
    expect(claimChunkReload(() => s, now)).toBe(true);
    expect(claimChunkReload(() => s, now + 1_000)).toBe(false);
    expect(claimChunkReload(() => s, now + RELOAD_GAP_MS)).toBe(true);
  });

  it("treats the old build's permanent flag as expired", () => {
    expect(claimChunkReload(() => store("1"), now)).toBe(true);
  });

  it("does not reload when storage is blocked", () => {
    const blocked = () => { throw new Error("blocked"); };
    expect(claimChunkReload(blocked, now)).toBe(false);
  });
});
