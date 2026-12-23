import { useLayoutEffect, useRef, useState } from "react";
import { MARK_STOPS, type Line, type Row } from "./fleetRows";
import { column, LABEL_H, lanes } from "./stripLayout";

type Dir = "to" | "from";
const heading = (line: Line, dir: Dir) => (dir === "to" ? line.to : line.from).replace(/^Airport$/, "the airport");

/** What the row is doing, for a label or a screen reader. */
export function doing(r: Row): string {
  if (r.state !== "driving") return "standing";
  return r.line && !r.line.loop && r.dir && r.dir !== "lap" ? `to ${heading(r.line, r.dir)}` : "moving";
}

/** The arrow a bus off the strip gets: the way its line runs on this strip, or none if it gives no direction. */
export const arrowOf = (r: Row, upright: boolean) =>
  r.dir === null ? "none" : r.dir === "from" ? (upright ? "up" : "left") : upright && r.dir === "to" ? "down" : "right";

export function BusButton({ row, arrow, selected, onSelect, word, className = "", style }: {
  row: Row; arrow: "left" | "right" | "up" | "down" | "none"; selected: boolean; onSelect: (plate: string) => void; word?: string; className?: string; style?: React.CSSProperties;
}) {
  return (
    <button type="button" className={`bz-bus ${className}`} style={style} data-plate={row.bus.plate} aria-pressed={selected} onClick={() => onSelect(row.bus.plate)}
      aria-label={`Bus ${row.bus.plate}, ${doing(row)}${row.near ? `, near ${row.near}` : ""}`}>
      <span className={`bus-mark is-${row.state === "driving" ? `moving is-${arrow}` : "standing"}`}><i /></span>
      <strong>{row.bus.plate}</strong>
      {word && <span>{word}</span>}
    </button>
  );
}

/**
 * One line as a strip, every bus at its true distance along the road. Wide, the
 * strip lies down: buses going back to the first stop above it, buses going to
 * the last stop below it. On a phone it stands up, with one label per row.
 */
export function LineStrip({ line, rows, upright, selected, onSelect }: { line: Line; rows: Row[]; upright: boolean; selected: string | null; onSelect: (plate: string) => void }) {
  const el = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const ro = new ResizeObserver(([e]) => setWidth(e!.contentRect.width));
    ro.observe(el.current!);
    return () => ro.disconnect();
  }, []);
  const share = (r: Row) => r.alongM! / line.lengthM;
  const stops = MARK_STOPS[line.routeId]!.map(([name, label]) => ({ label, at: line.stops.find((s) => s.name === name)!.alongM / line.lengthM }));

  if (upright) {
    const height = Math.max(rows.length * LABEL_H, stops.length * 72);
    return (
      <div ref={el} className="bz-strip is-upright" style={{ height }}>
        <i className="bz-strip__rail" />
        {stops.map((s) => <span key={s.label} className="bz-stop" style={{ top: `${s.at * 100}%` }}><i />{s.label}</span>)}
        <svg aria-hidden="true" width="40" height={height}>
          {column(rows, share, height).map((p) => <line key={p.item.bus.plate} x1="0" y1={p.at} x2="40" y2={p.y} />)}
        </svg>
        {column(rows, share, height).map((p) => (
          <BusButton key={p.item.bus.plate} row={p.item} arrow={p.item.dir === "from" ? "up" : "down"} word={doing(p.item)}
            className="fc-line__bus" selected={selected === p.item.bus.plate} onSelect={onSelect} style={{ top: p.y }} />
        ))}
      </div>
    );
  }

  const above = lanes(rows.filter((r) => r.dir === "from"), share, width);
  const below = lanes(rows.filter((r) => r.dir === "to"), share, width);
  const deep = (side: typeof above) => Math.max(1, ...side.map((p) => p.lane + 1)) * LABEL_H;
  const draw = (side: typeof above, dir: Dir) => side.map((p) => (
    <BusButton key={p.item.bus.plate} row={p.item} arrow={dir === "to" ? "right" : "left"} className={`fc-line__bus${p.flip ? " is-flipped" : ""}`}
      selected={selected === p.item.bus.plate} onSelect={onSelect}
      style={{ left: p.left, [dir === "to" ? "top" : "bottom"]: `calc(100% + ${p.lane * LABEL_H + 8}px)` }} />
  ));
  return (
    <div className="bz-strip">
      <p>Above the line: going to {heading(line, "from")}. Below: going to {heading(line, "to")}.</p>
      <div className="bz-strip__track" ref={el} style={{ marginTop: deep(above) + 12, marginBottom: deep(below) + 32 }}>
        {stops.map((s) => <span key={s.label} className={`bz-stop ${s.at < 0.02 ? "is-first" : s.at > 0.98 ? "is-last" : ""}`} style={{ left: `${s.at * 100}%`, height: deep(below) + 20 }}><i />{s.label}</span>)}
        {/* One keyed list, so a bus that turns round keeps the reader's focus. */}
        {width > 0 && [...draw(above, "from"), ...draw(below, "to")]}
      </div>
    </div>
  );
}
