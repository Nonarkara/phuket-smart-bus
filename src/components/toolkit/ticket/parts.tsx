/** What the ticket and the research sheets behind it are made of. */
import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";

export const BUS = "https://bus.nonarkara.org/";
export const baht = (n: number) => `${n < 0 ? "−" : ""}฿${Math.abs(Math.round(n)).toLocaleString("en")}`;

export function useWidth<T extends HTMLElement>(): [RefObject<T | null>, number] {
  const el = useRef<T>(null);
  const [w, setW] = useState(0);
  useEffect(() => {
    if (!el.current) return;
    const read = () => el.current && setW(el.current.clientWidth);
    read();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(read);
    ro.observe(el.current);
    return () => ro.disconnect();
  }, []);
  return [el, w];
}

export function Stub({ title, children, to, link }: { title: string; children: ReactNode; to?: string; link?: string }) {
  return (
    <aside className="tkt-stub" aria-label={`${title}: stub`}>
      {children}
      {to && <a className="tkt-link" href={to}>{link}</a>}
    </aside>
  );
}

/** Where a sheet's figures come from: what is linked, and what it said. */
export type Source = [what: string, href: string | null, said?: string];

export function From({ sources }: { sources: Source[] }) {
  return (
    <>
      <h3>Where this comes from</h3>
      <ul className="tkt-from">
        {sources.map(([what, href, said]) => (
          <li key={what}>{href ? <a href={href}>{what}</a> : <b>{what}</b>}{said && <span>{said}</span>}</li>
        ))}
      </ul>
    </>
  );
}

/** One sheet of a room: a sentence that says what it found, the drawing that shows it, and the stub with its sources. */
export function Sheet({ id, title, first = false, lead, children, stub, from }: { id: string; title: string; first?: boolean; lead?: ReactNode; children?: ReactNode; stub?: ReactNode; from?: Source[] }) {
  const H = first ? "h1" : "h2";
  return (
    <section className="tkt-copy tkt-sheet" id={id} aria-labelledby={`${id}-title`}>
      <div className="tkt-main">
        <H id={`${id}-title`} className="tkt-says" aria-live={first ? "polite" : undefined}>{title}</H>
        {lead && <p className="tkt-lead">{lead}</p>}
        {children}
      </div>
      <Stub title={title}>{stub}{from && <From sources={from} />}</Stub>
    </section>
  );
}

/** A row of buttons, one of them pressed. */
export function Choose<T extends string | number>({ legend, options, value, set }: { legend: string; options: readonly (readonly [T, string])[]; value: T; set: (v: T) => void }) {
  return (
    <fieldset className="tkt-pick">
      <legend>{legend}</legend>
      <div>{options.map(([v, label]) => <button key={v} type="button" aria-pressed={v === value} onClick={() => set(v)}>{label}</button>)}</div>
    </fieldset>
  );
}

/** The tabs above every page. */
const TABS_PX = 54;

/** Drawn at up to 1600 px and enlarged beyond, so a wall shows the same page larger. `room` is what the first screen leaves for the island. */
export function usePage() {
  const read = () => {
    const zoom = Math.max(1, window.innerWidth / 1600);
    const tall = window.innerHeight / zoom;
    return { zoom, room: tall - 582 - TABS_PX, first: Math.min(tall - 4 * 46 - TABS_PX, 900) };
  };
  const [page, setPage] = useState(read);
  useEffect(() => {
    const on = () => setPage(read());
    window.addEventListener("resize", on);
    return () => window.removeEventListener("resize", on);
  }, []);
  return page;
}
