/**
 * The frame of the drawn pages: the sea, the name, the places of its system and a slot
 * for the page's own controls. The page inside is told how much room it has.
 * It is drawn at up to 1600 design pixels and scaled from there, so a wall
 * screen sees the same page, larger.
 */
import { useEffect, useRef, useState, type ReactNode } from "react";
import { appPath } from "../../lib/paths";
import { isSim, MainNav, systemHome, systemName, type Place } from "./MainNav";
import "@fontsource/kanit/latin-400.css";
import "@fontsource/kanit/latin-500.css";
import "@fontsource/kanit/latin-600.css";
import "@fontsource/kanit/thai-400.css";
import "@fontsource/kanit/thai-600.css";
import "./sea.css";

export type Room = { w: number; h: number; tall: boolean };

export function SeaFrame({ place, title, controls, picks, className, children }: {
  place: Place;
  /** The page's name, for a reader who hears the page. */
  title: string;
  controls?: ReactNode;
  /** What the reader may pick on this page. A row of its own, so the menus keep their place. */
  picks?: ReactNode;
  className?: string;
  children: (room: Room) => ReactNode;
}) {
  const el = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState(() => ({ w: window.innerWidth, h: window.innerHeight }));
  useEffect(() => {
    if (!el.current) return;
    const read = () => el.current && setBox({ w: el.current.clientWidth, h: el.current.clientHeight });
    read();
    const ro = new ResizeObserver(read);
    ro.observe(el.current);
    return () => ro.disconnect();
  }, []);
  const zoom = Math.min(3, Math.max(1, box.w / 1600));
  const room: Room = { w: Math.floor(box.w / zoom), h: Math.floor(box.h / zoom), tall: box.w / zoom < 900 };
  return (
    <div className={`sea ${isSim(place) ? "is-sim" : ""} ${room.tall ? "is-tall" : "is-wide"} ${className ?? ""}`} ref={el}>
      <div className="sea__zoom" style={{ zoom }}>
        <header className="sea__mast">
          <a className="sea__brand" href={systemHome(place)}>{systemName(place)}</a>
          <MainNav current={place} />
          {controls && <div className="sea__controls">{controls}</div>}
        </header>
        {picks && <div className="sea__picks">{picks}</div>}
        <main>
          <h1 className="sea__sr">{title}</h1>
          {children(room)}
        </main>
      </div>
    </div>
  );
}

/** The pages of Research. */
const TRIPS = [["findings", "Findings", "/research"], ["day", "One day", "/research/day"], ["weeks", "Four weeks", "/study"], ["road", "Road", "/study/road"], ["walk", "Walk", "/study/walk"]] as const;
export const TripsNav = ({ current }: { current: (typeof TRIPS)[number][0] }) => (
  <nav className="sea__seg" aria-label="Pages of Research">
    {TRIPS.map(([id, label, href]) => <a key={id} href={appPath(href)} aria-current={id === current ? "page" : undefined}>{label}</a>)}
  </nav>
);
