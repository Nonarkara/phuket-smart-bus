import { column, LABEL_H, LABEL_W, lanes } from "./stripLayout";

const id = (n: number) => n;

describe("line strip labels", () => {
  it("keeps every mark at its true place and no two labels touching", () => {
    const out = lanes([0, 0, 0.01, 0.4, 0.42, 0.99, 1, 1], id, 900);
    for (const p of out) {
      expect(p.x).toBeCloseTo(p.item * 900);
      expect(p.left + LABEL_W).toBeLessThanOrEqual(900 + 11);
      for (const q of out) if (q !== p && q.lane === p.lane) expect(Math.abs(q.left - p.left)).toBeGreaterThanOrEqual(LABEL_W);
    }
    expect(lanes([0, 0.5, 0.9], id, 900).map((p) => p.lane)).toEqual([0, 0, 0]);
  });

  it("upright, spreads a crowd at either end without leaving the strip or changing the order", () => {
    const height = 8 * LABEL_H;
    for (const crowd of [[0, 0, 0, 0.5], [0.3, 1, 1, 1, 1], [0, 0, 0, 0, 1, 1, 1, 1]]) {
      const ys = column(crowd, id, height).map((p) => p.y);
      ys.forEach((y, i) => {
        expect(y).toBeGreaterThanOrEqual(LABEL_H / 2);
        expect(y).toBeLessThanOrEqual(height - LABEL_H / 2);
        if (i) expect(y - ys[i - 1]!).toBeGreaterThanOrEqual(LABEL_H - 0.001);
      });
    }
  });
});
