/**
 * A deploy replaces the hashed page files, so a tab opened before it can no
 * longer load the next page. One reload picks up the new build.
 *
 * The guard is a time, not a flag. The flag was never cleared, so the first
 * deploy in a tab's life reloaded the page and the second left it blank: a
 * wall screen or a phone tab that stays open for weeks meets many deploys.
 */
const KEY = "pksb-chunk-reload";
export const RELOAD_GAP_MS = 60_000;

/** True when a reload may be tried now; remembers that it was. */
export function claimChunkReload(open: () => Pick<Storage, "getItem" | "setItem">, nowMs: number): boolean {
  try {
    const storage = open(); // reading `sessionStorage` itself throws when cookies are blocked
    const last = Number(storage.getItem(KEY) ?? 0);
    // An older build stored "1" here; as a time that is long ago, which is right.
    if (nowMs - last < RELOAD_GAP_MS) return false;
    storage.setItem(KEY, String(nowMs));
    return true;
  } catch {
    return false; // no storage, no loop protection: the error screen handles it
  }
}
