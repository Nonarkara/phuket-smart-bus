/**
 * The ticket preview: choose, name a place or see a test card, get an example
 * ticket. Nothing is sold, booked or sent, and every step says so.
 *
 * Every step is the same ticket: the rider's road on the island, the fare under
 * it, and a stub behind the dotted line that holds what to do.
 */
import { useEffect, useRef, useState } from "react";
import type { Line } from "../v2/fleetRows";
import type { Stop } from "./arrivals";
import { ROADS } from "./IslandMap";
import type { Copy } from "./NextBoard";
import { PickIsland, rideBetween, type Pick } from "./PickIsland";
import { LOOP_NAMES, placesOn } from "./places";
import { placeName } from "./riderText";

export const PASS_FARE_THB = 250;
const TEST_CARD = "4242 4242 4242 4242"; // the public test number, shown and never sent

export type TicketStep = "tickets" | "destination" | "payment" | "ticket";
type Kind = "single" | "pass";

/** A grid that looks like a code and is not one: no scanner reads it. */
function SampleCode({ payload }: { payload: string }) {
  const size = 21;
  let s = Array.from(payload).reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 5381);
  const cells: string[] = [];
  const finder = (x: number, y: number) => [[0, 0], [size - 7, 0], [0, size - 7]].map(([fx, fy]) => [x - fx!, y - fy!]).find(([dx, dy]) => dx! >= 0 && dx! < 7 && dy! >= 0 && dy! < 7);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      s = (s * 1103515245 + 12345) & 0x7fffffff;
      const f = finder(x, y);
      const on = f ? [0, 6].includes(f[0]!) || [0, 6].includes(f[1]!) || (f[0]! >= 2 && f[0]! <= 4 && f[1]! >= 2 && f[1]! <= 4) : (s & 0x8000) !== 0;
      if (on) cells.push(`M${x} ${y}h1v1h-1z`);
    }
  }
  return <svg viewBox="0 0 21 21" className="pa-code" aria-hidden="true"><path d={cells.join("")} fill="currentColor" /></svg>;
}

export function TicketSteps({ step, setStep, copy: { t, lang }, singleFare, line, here }: {
  step: TicketStep;
  setStep: (step: TicketStep) => void;
  copy: Copy;
  singleFare: number;
  /** The rider's line, and the stop they stand at. */
  line: Line;
  here: Stop;
}) {
  const [kind, setKind] = useState<Kind>("single");
  const [destination, setDestination] = useState("");
  const [code, setCode] = useState("");
  const title = useRef<HTMLHeadingElement>(null);
  // Each step replaces the last, so the reader is taken to its heading.
  useEffect(() => { title.current?.focus({ preventScroll: true }); title.current?.closest("dialog")?.scrollTo?.({ top: 0 }); }, [step]);

  const picks: Pick[] = (line.loop ? LOOP_NAMES : placesOn(line))
    .map((p) => ({ id: String(p.index), at: line.stops[p.index]!, name: p.name[lang], left: "left" in p && p.left, fixed: line.stops[p.index] === here }));
  if (!line.loop && !picks.some((p) => p.fixed)) picks.push({ id: "here", at: here, name: placeName(here.name, lang, here.nameTh), fixed: true, spare: true });
  const picked = picks.find((p) => !p.fixed && p.name.toLowerCase() === destination.trim().toLowerCase());
  const pass = step === "payment" || (step === "ticket" && kind === "pass");
  const fare = pass ? PASS_FARE_THB : singleFare;
  // A place we do not know, or a pass, is good for the whole line. A place on the line is good as far as that.
  const ride = !pass && step !== "tickets" && picked ? rideBetween(line, here, picked.at) : ROADS.get(line.routeId);
  const heading = { tickets: [singleFare ? t.ticketsTitle : t.fareLine(0), t.ticketsSub], destination: [t.whereGoing, t.whereSub], payment: [t.payTitle, t.paySub], ticket: [t.sampleTitle, t.sampleSub] }[step];

  function issue(next: Kind) {
    setKind(next);
    setCode(`PKSB-${next === "pass" ? "3D" : "S"}${Date.now().toString(36).toUpperCase().slice(-6)}`);
    setStep("ticket");
  }

  return (
    <section className={`pa-ticket is-${step}`} aria-labelledby="pa-step-title">
      <div className="pa-ticket__words">
        {step !== "tickets" && <button type="button" className="pn-link" onClick={() => setStep("tickets")}>{t.back}</button>}
        <h3 id="pa-step-title" ref={title} tabIndex={-1}>{heading[0]}</h3>
        <p>{heading[1]}</p>
      </div>
      <PickIsland line={line} roads={[line]} ride={ride} here={here} picks={picks} picked={pass || step === "tickets" ? "" : picked?.id ?? ""} label={t.popular} share={step === "tickets" ? 0.6 : 0.52}
        onPick={step === "destination" ? (id) => setDestination(picks.find((p) => p.id === id)!.name) : undefined} />
      {step !== "tickets" && <p className="pa-ticket__fare">
        <strong>฿{fare}</strong>
        <span><b>{pass ? t.pass : t.single}</b> {pass ? t.passText : t.singleText}</span>
      </p>}

      <div className="pa-ticket__stub">
        {step === "tickets" && (
          <ul className="pa-options">
            <li>
              <strong>฿{singleFare}</strong>
              <div><h4>{t.single}</h4><p>{t.singleText}</p></div>
              <button type="button" className="pa-button pa-button--main" onClick={() => setStep("destination")}>{t.trySingle}</button>
            </li>
            <li>
              <strong>฿{PASS_FARE_THB}</strong>
              <div><h4>{t.pass}</h4><p>{t.passText}</p></div>
              <button type="button" className="pa-button" onClick={() => setStep("payment")}>{t.tryPass}</button>
            </li>
          </ul>
        )}

        {step === "destination" && (
          <form onSubmit={(e) => { e.preventDefault(); if (destination.trim()) issue("single"); }}>
            <label className="pa-field">
              <span className="pa-label">{t.destination}</span>
              <input type="text" value={destination} onChange={(e) => setDestination(e.target.value)} placeholder={t.destinationHint} />
            </label>
            <button type="submit" className="pa-button pa-button--main" disabled={!destination.trim()}>{t.previewTicket}, ฿{singleFare}</button>
          </form>
        )}

        {step === "payment" && <>
          <div role="group" aria-label={t.cardGroup}>
            <dl className="pa-facts">
              <div><dt>{t.cardNumber}</dt><dd>{TEST_CARD}</dd></div>
              <div><dt>{t.expiry}</dt><dd>12 / 28</dd></div>
            </dl>
          </div>
          <button type="button" className="pa-button pa-button--main" onClick={() => issue("pass")}>{t.makePass}</button>
          <small>{t.payNote}</small>
        </>}

        {step === "ticket" && <>
          <SampleCode payload={code} />
          <dl className="pa-facts">
            {kind === "single"
              ? <div><dt>{t.dropOff}</dt><dd>{destination}</dd></div>
              : <div><dt>{t.validity}</dt><dd>{t.hours72}</dd></div>}
            <div><dt>{t.code}</dt><dd>{code}</dd></div>
          </dl>
          <p>{t.confirm}</p>
        </>}
      </div>
    </section>
  );
}
