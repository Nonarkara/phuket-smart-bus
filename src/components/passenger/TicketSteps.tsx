/**
 * The ticket preview: choose, name a place or see a test card, get an example
 * ticket. Nothing is sold, booked or sent, and every step says so.
 */
import { useEffect, useRef, useState } from "react";
import type { Copy } from "./BoardingPass";

export const PASS_FARE_THB = 250;
const QUICK_DESTINATIONS = ["Patong Beach", "Old Town", "Karon", "Kata", "Kamala", "Surin", "Rawai"];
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

export function TicketSteps({ step, setStep, copy: { t }, singleFare, onHome }: {
  step: TicketStep;
  setStep: (step: TicketStep) => void;
  copy: Copy;
  singleFare: number;
  onHome: () => void;
}) {
  const [kind, setKind] = useState<Kind>("single");
  const [destination, setDestination] = useState("");
  const [code, setCode] = useState("");
  const title = useRef<HTMLHeadingElement>(null);
  // Each step replaces the last, so the reader is taken to its heading.
  useEffect(() => { title.current?.focus({ preventScroll: true }); window.scrollTo?.({ top: 0 }); }, [step]);

  function issue(next: Kind) {
    setKind(next);
    setCode(`PKSB-${next === "pass" ? "3D" : "S"}${Date.now().toString(36).toUpperCase().slice(-6)}`);
    setStep("ticket");
  }

  return (
    <section className="pa-pass pa-steps" aria-labelledby="pa-step-title">
      <button type="button" className="pa-button pa-steps__back" onClick={onHome}>{t.back}</button>

      {step === "tickets" && <>
        <h2 id="pa-step-title" ref={title} tabIndex={-1}>{t.ticketsTitle}</h2>
        <p>{t.ticketsSub}</p>
        <ul className="pa-options">
          <li>
            <div><h3>{t.single}</h3><p>{t.singleText}</p></div>
            <strong>฿{singleFare}</strong>
            <button type="button" className="pa-button pa-button--main" onClick={() => setStep("destination")}>{t.trySingle}</button>
          </li>
          <li>
            <div><h3>{t.pass}</h3><p>{t.passText}</p></div>
            <strong>฿{PASS_FARE_THB}</strong>
            <button type="button" className="pa-button" onClick={() => setStep("payment")}>{t.tryPass}</button>
          </li>
        </ul>
      </>}

      {step === "destination" && (
        <form onSubmit={(e) => { e.preventDefault(); if (destination.trim()) issue("single"); }}>
          <h2 id="pa-step-title" ref={title} tabIndex={-1}>{t.whereGoing}</h2>
          <p>{t.whereSub}</p>
          <label className="pa-field">
            <span className="pa-label">{t.destination}</span>
            <input type="text" value={destination} onChange={(e) => setDestination(e.target.value)} placeholder={t.destinationHint} />
          </label>
          <fieldset className="pa-places">
            <legend className="pa-label">{t.popular}</legend>
            {QUICK_DESTINATIONS.map((d) => (
              <button key={d} type="button" className="pa-button" aria-pressed={destination === d} onClick={() => setDestination(d)}>{d}</button>
            ))}
          </fieldset>
          <button type="submit" className="pa-button pa-button--main" disabled={!destination.trim()}>{t.previewTicket}, ฿{singleFare}</button>
        </form>
      )}

      {step === "payment" && <>
        <h2 id="pa-step-title" ref={title} tabIndex={-1}>{t.payTitle}, ฿{PASS_FARE_THB}</h2>
        <p>{t.paySub}</p>
        <div role="group" aria-label={t.cardGroup}>
          <dl className="pa-pass__facts">
            <div><dt>{t.cardNumber}</dt><dd>{TEST_CARD}</dd></div>
            <div><dt>{t.expiry}</dt><dd>12 / 28</dd></div>
          </dl>
        </div>
        <button type="button" className="pa-button pa-button--main" onClick={() => issue("pass")}>{t.makePass}</button>
        <small>{t.payNote}</small>
      </>}

      {step === "ticket" && <>
        <h2 id="pa-step-title" ref={title} tabIndex={-1}>{t.sampleTitle}</h2>
        <p>{t.sampleSub}</p>
        <div className="pa-sample">
          <SampleCode payload={code} />
          <dl className="pa-pass__facts">
            <div><dt>{kind === "pass" ? t.pass : t.single}</dt><dd>฿{kind === "pass" ? PASS_FARE_THB : singleFare}</dd></div>
            <div><dt>{t.code}</dt><dd>{code}</dd></div>
            {kind === "single"
              ? <div><dt>{t.dropOff}</dt><dd>{destination}</dd></div>
              : <div><dt>{t.validity}</dt><dd>{t.hours72}</dd></div>}
          </dl>
        </div>
        <p>{t.confirm}</p>
      </>}
    </section>
  );
}
