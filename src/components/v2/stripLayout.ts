/** Where the labels go on a line strip. The mark stays at the bus's true place; only labels give way. */

export const LABEL_W = 98;
export const LABEL_H = 44;
const MARK = 11; // half a mark, with its padding

export type Lane<T> = { item: T; x: number; left: number; flip: boolean; lane: number };

/** Sideways strip: a label sits right of its mark, or left of it at the far end. Labels that would touch take the next lane. */
export function lanes<T>(items: readonly T[], share: (item: T) => number, width: number): Lane<T>[] {
  const ends: number[] = [];
  return items
    .map((item) => {
      const x = share(item) * width;
      const flip = x - MARK + LABEL_W > width + MARK;
      return { item, x, flip, left: flip ? x + MARK - LABEL_W : x - MARK };
    })
    .sort((a, b) => a.left - b.left)
    .map((p) => {
      let lane = ends.findIndex((end) => p.left >= end);
      if (lane < 0) lane = ends.length;
      ends[lane] = p.left + LABEL_W;
      return { ...p, lane };
    });
}

/** Upright strip: one column of labels in line order, none closer than a label's height, all inside `height`. */
export function column<T>(items: readonly T[], share: (item: T) => number, height: number): { item: T; at: number; y: number }[] {
  const out = [...items].sort((a, b) => share(a) - share(b)).map((item) => ({ item, at: share(item) * height, y: 0 }));
  out.forEach((p, i) => { p.y = Math.max(p.at, i ? out[i - 1]!.y + LABEL_H : LABEL_H / 2); });
  let floor = height - LABEL_H / 2;
  for (let i = out.length - 1; i >= 0; i--) { out[i]!.y = Math.min(out[i]!.y, floor); floor = out[i]!.y - LABEL_H; }
  return out;
}
