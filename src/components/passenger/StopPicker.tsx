/** Every stop, line by line, with the device's own answer first. */
import { useState } from "react";
import { LINES } from "../v2/fleetRows";
import { nearestStop } from "./arrivals";
import { kmText, type Copy } from "./NextBoard";
import { placesOn } from "./places";
import type { RiderBoard } from "./riderBoard";
import { placeName } from "./riderText";

/** What most riders are looking for, before the signs on seventy kerbs. */
const MAIN = [
  ...placesOn({ routeId: "rawai-airport" }).map((place) => ({ routeId: "rawai-airport" as const, place })),
  { routeId: "patong-old-bus-station" as const, place: placesOn({ routeId: "patong-old-bus-station" })[0]! },
];

type Locating = null | { kind: "finding" } | { kind: "failed" };

export function StopPicker({ board, copy: { t, lang }, onPicked }: { board: RiderBoard; copy: Copy; /** `note` says how far away the stop is when the device found it. */ onPicked: (note: string) => void }) {
  const [locating, setLocating] = useState<Locating>(null);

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
      <section>
        <h3>{t.mainPlaces}</h3>
        <ul>
          {MAIN.map(({ routeId, place }) => (
            <li key={`${routeId} ${place.index}`}>
              <button type="button" onClick={() => { board.choose({ routeId, index: place.index }); onPicked(""); }}>{place.name[lang]}</button>
            </li>
          ))}
        </ul>
      </section>
      {LINES.map((l) => (
        <section key={l.routeId}>
          <h3>{t.lineName(l.routeId)}</h3>
          <ul>
            {l.stops.map((s, index) => (
              <li key={index}>
                <button type="button" aria-current={board.stopRef.routeId === l.routeId && board.stopRef.index === index ? "true" : undefined}
                  onClick={() => { board.choose({ routeId: l.routeId, index }); onPicked(""); }}>
                  {placeName(s.name, lang, s.nameTh)}
                </button>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
