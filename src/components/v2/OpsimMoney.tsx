/**
 * The main graph of /opsim: everything earned against everything spent, year by
 * year, from the day the buses are bought. The costs are stacked by kind; the
 * fares are one line that starts under them. Where the line comes out on top,
 * the buses have paid for themselves.
 */
import { COST_PARTS, type CostPart, type Profit } from "../../engine/fleetInvest";

export const COST_NAMES: Record<CostPart, string> = {
  purchase: "Buses", energy: "Energy", driver: "Drivers", repairs: "Repairs", insurance: "Insurance", interest: "Interest", tax: "Tax",
};
/** Dark to light, in the order they are stacked. */
export const COST_INK: Record<CostPart, string> = {
  purchase: "#8f3a4d", energy: "#ad5563", driver: "#c47078", repairs: "#d68c8f", insurance: "#e3a8a6", interest: "#efc5bd", tax: "#f9e0d5",
};

const million = (n: number) => (Math.abs(n) >= 1e7 ? `${Math.round(n / 1e6)}` : (n / 1e6).toFixed(1));

/** Labels in order, moved apart until none overlaps, inside top and bottom. */
function spread(ys: number[], gap: number, top: number, bottom: number): number[] {
  const out = [...ys];
  for (let k = 1; k < out.length; k++) out[k] = Math.max(out[k]!, out[k - 1]! + gap);
  const over = out.length ? out.at(-1)! - bottom : 0;
  if (over > 0) {
    out[out.length - 1] = bottom;
    for (let k = out.length - 2; k >= 0; k--) out[k] = Math.min(out[k]!, out[k + 1]! - gap);
  }
  return out.map((y) => Math.max(top, y));
}

export function MoneyChart({ profit, energyName, loanYears, width, height }: {
  profit: Profit;
  /** What the buses run on, for the label of the energy band. */
  energyName: string;
  /** When the loan ends; null without one. */
  loanYears: number | null;
  width: number;
  height: number;
}) {
  const { sofar, month } = profit;
  const end = sofar.at(-1)!;
  const years = sofar.length - 1;
  const narrow = width < 560;
  const names = narrow ? 134 : 162;
  const [left, right, top, base] = [narrow ? 38 : 44, width - names, 34, height - 34];
  const peak = Math.max(end.total, end.fares, 1) * 1.03;
  const x = (year: number) => left + (year / years) * (right - left);
  const y = (baht: number) => base - (baht / peak) * (base - top);

  let under = sofar.map(() => 0);
  const bands = COST_PARTS.filter((p) => end.spent[p] > 0).map((part) => {
    const from = under;
    under = from.map((v, k) => v + sofar[k]!.spent[part]);
    const d = `M${under.map((v, k) => `${x(k).toFixed(1)} ${y(v).toFixed(1)}`).join("L")}L${from.map((v, k) => `${x(k).toFixed(1)} ${y(v).toFixed(1)}`).reverse().join("L")}Z`;
    return { part, d, mid: (y(from.at(-1)!) + y(under.at(-1)!)) / 2 };
  });
  const fares = sofar.map((s, k) => `${x(k).toFixed(1)} ${y(s.fares).toFixed(1)}`).join("L");
  const labels = [
    ...bands.map((b) => ({ id: b.part as string, y: b.mid, words: b.part === "energy" ? energyName : COST_NAMES[b.part], baht: end.spent[b.part] })),
    { id: "fares", y: y(end.fares), words: "Fares", baht: end.fares },
  ].sort((a, b) => a.y - b.y);
  const at = spread(labels.map((l) => l.y), narrow ? 19 : 21, top + 4, base - 2);
  const step = [5, 10, 20, 25, 50, 100, 200, 250, 500, 1000].find((s) => (peak / 1e6) / s <= 4.5) ?? 2000;
  const ticks = Array.from({ length: Math.floor(peak / 1e6 / step) }, (_, k) => (k + 1) * step);
  const cross = month === null ? null : { x: x(month / 12), y: y(interpolate(sofar.map((s) => s.fares), month / 12)) };
  // What is left for the owner, once the fares are ahead of everything spent.
  const ahead = cross ? sofar.filter((s) => s.year > month! / 12) : [];
  const gain = cross && `M${cross.x} ${cross.y}L${ahead.map((s) => `${x(s.year)} ${y(s.fares)}`).join("L")}L${ahead.map((s) => `${x(s.year)} ${y(s.total)}`).reverse().join("L")}Z`;
  const flip = cross && cross.x > left + (right - left) * 0.5;
  const summary = month === null
    ? `In ${years} years the fares bring ฿${million(end.fares)} million and the buses cost ฿${million(end.total)} million, so they never turn a profit.`
    : `The fares have paid for everything in month ${month}. After ${years} years they have brought ฿${million(end.fares)} million against ฿${million(end.total)} million of costs.`;
  return (
    <svg className="sd os-money" width={width} height={height} role="img" aria-label={`Fares against costs, added up year by year, by estimate. ${summary}`}>
      <text className="os-axis" x={left} y={16}>{narrow ? "Million baht, added up by year" : "Million baht, added up"}</text>
      {bands.map((b) => <path key={b.part} d={b.d} fill={COST_INK[b.part]} className="os-band-of" />)}
      {ticks.map((t) => (
        <g key={t}>
          <path className="os-gridline" d={`M${left} ${y(t * 1e6)}H${right}`} />
          <text className="os-axis" x={left - 7} y={y(t * 1e6) + 5} textAnchor="end">{t}</text>
        </g>
      ))}
      {Array.from({ length: years }, (_, k) => k + 1).map((k) => (
        <text key={k} className="os-axis" x={x(k)} y={base + 21} textAnchor="middle">{k === 1 && !narrow ? "Year 1" : years > 12 && k % 2 ? "" : k}</text>
      ))}
      {gain && <path className="os-gained" d={gain} />}
      <path className="os-fareline is-casing" d={`M${fares}`} />
      <path className="os-fareline" d={`M${fares}`} />
      {loanYears !== null && loanYears < years && (
        <g><path className="os-loanend" d={`M${x(loanYears)} ${base}v-14`} /><text className="os-axis os-loanname" x={x(loanYears) - 7} y={base - 5} textAnchor="end">loan ends</text></g>
      )}
      {cross && (
        <g>
          <path className="os-cross" d={`M${cross.x} ${top - 6}V${base}`} />
          <circle className="os-crossdot" cx={cross.x} cy={cross.y} r="7" />
          <text className="os-markname" x={cross.x + (flip ? -10 : 10)} y={top + 6} textAnchor={flip ? "end" : "start"}>Profit from month {month}</text>
        </g>
      )}
      {labels.map((l, k) => (
        <g key={l.id} className={l.id === "fares" ? "is-fares" : undefined}>
          <path className="os-leader" d={`M${right + 2} ${l.y}L${right + 12} ${at[k]}`} />
          <text className="os-partname" x={right + 17} y={at[k]! + 5}>{l.words} <tspan className="os-partbaht">{million(l.baht)}</tspan></text>
        </g>
      ))}
    </svg>
  );
}

function interpolate(values: number[], at: number): number {
  const k = Math.min(values.length - 2, Math.floor(at));
  return values[k]! + (values[k + 1]! - values[k]!) * (at - k);
}
