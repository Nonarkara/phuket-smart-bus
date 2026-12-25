/**
 * "Where are you?" The device's own answer first, then the island with the
 * places people ask for, then every stop by line. Pointing at a stop in the
 * lists shows where it is on the drawing.
 */
import { useState } from "react";
import { LINES } from "../v2/fleetRows";
import { nearestStop, type Stop } from "./arrivals";
import { kmText, type Copy } from "./NextBoard";
import { PickIsland, type Pick } from "./PickIsland";
import { placesOn } from "./places";
import type { RiderBoard } from "./riderBoard";
import { placeName } from "./riderText";

const AIRPORT_LINE = LINES.find((l) => l.routeId === "rawai-airport")!;
/** What most riders are looking for, before the signs on seventy kerbs. */
const MAIN = [
  ...placesOn(AIRPORT_LINE).map((place) => ({ line: AIRPORT_LINE, place })),
  ...LINES.filter((l) => l.routeId === "patong-old-bus-station").map((line) => ({ line, place: placesOn(line)[0]! })),
];

type Locating = null | { kind: "finding" } | { kind: "failed" };

export function StopPicker({ board, copy: { t, lang }, onPicked }: { board: RiderBoard; copy: Copy; /** `note` says how far away the stop is when the device found it. */ onPicked: (note: string) => void }) {
  const [locating, setLocating] = useState<Locating>(null);
  const [lit, setLit] = useState<Stop | null>(null);
  const picks: Pick[] = MAIN.map(({ line, place }) => ({ id: `${line.routeId} ${place.index}`, at: line.stops[place.index]!, name: place.name[lang], inland: line !== AIRPORT_LINE }));

  /** Ask the device where it is, on a tap only. The position is used here and never sent anywhere. */
  function locate() {
    if (!navigator.geolocation) { setLocating({ kind: "failed" }); return; }
    setLocating({ kind: "finding" });
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const n = nearestStop(pos.coords.latitude, pos.coords.longitude);
        board.choose({ routeId: n.routeId, index: n.index });
        onPicked(t.nearest(kmText(n.km * 1000)));
      },
      () => setLocating({ kind: "failed" }),
      { enableHighAccuracy: true, timeout: 10_000, maximumAge: 60_000 },
    );
  }

  return (
    <div className="pa-stops">
      <div className="pa-stops__near">
        <button type="button" className="pa-button pa-button--main" onClick={locate}>{t.findNearest}</button>
        <p role="status">{locating ? (locating.kind === "finding" ? t.finding : t.noLocation) : t.stopsPrivate}</p>
      </div>
      <PickIsland line={AIRPORT_LINE} roads={LINES} here={board.stop} lit={lit} picks={picks} picked={`${board.stopRef.routeId} ${board.stopRef.index}`} label={t.mainPlaces}
        onPick={(id) => {
          const { line, place } = MAIN[picks.findIndex((p) => p.id === id)]!;
          board.choose({ routeId: line.routeId, index: place.index });
          onPicked("");
        }} />
      <div className="pa-stops__lines" onPointerLeave={() => setLit(null)}>
      {LINES.map((l) => (
        <section key={l.routeId} className={`is-${l.routeId}`}>
          <h3>{t.lineName(l.routeId)}</h3>
          <ul>
            {l.stops.map((s, index) => (
              <li key={index}>
                <button type="button" aria-current={board.stopRef.routeId === l.routeId && board.stopRef.index === index ? "true" : undefined}
                  onPointerEnter={() => setLit(s)} onFocus={() => setLit(s)}
                  onClick={() => { board.choose({ routeId: l.routeId, index }); onPicked(""); }}>
                  {placeName(s.name, lang, s.nameTh)}
                </button>
              </li>
            ))}
          </ul>
        </section>
      ))}
      </div>
    </div>
  );
}
