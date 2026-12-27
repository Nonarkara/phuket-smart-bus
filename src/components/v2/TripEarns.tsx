/**
 * What a trip earns (/roi): one bus from above, each seat coloured by what its
 * fare pays for. All of it is an estimate, and the page says so.
 */
import { useState } from "react";
import { appPath } from "../../lib/paths";
import { ASSUMED, DIESEL, LINE_BUSES, newBus, SEATS, TRIP_KM, tripCost, TRIPS_PER_BUS, TRIPS_PER_DAY, type SeatUse, type TripCost, ROUND_TRIP_BAHT } from "../../engine/tripCost";
import { ROADS, Terrain } from "../passenger/IslandMap";
import { matrixOf, toKm, toPage, type View } from "../passenger/view";
import { AIRPORT_LINE } from "../../engine/dayLines";
import { LAND, SOUTH_KM } from "./NowDrawing";
import { SeaFrame, type Room } from "./SeaFrame";
import "./tripEarns.css";

const baht = (n: number) => `฿${Math.round(n).toLocaleString("en-US")}`;
const price = (n: number) => `฿${n.toFixed(2)}`;
const PLACES: [name: string, lat: number, lng: number][] = [["Airport", 8.1085, 98.307], ["Patong", 7.896, 98.297], ["Rawai", 7.772, 98.322]];

/** The bus from above: rows of two and two, one seat beside the driver's end. */
function Seats({ trip, w, h, tall }: { trip: TripCost; w: number; h: number; tall: boolean }) {
  // Laid out nose to the right, then stood on end for a narrow page.
  const [long, across] = tall ? [h, w] : [w, h];
  const nose = long * 0.045;
  const pad = across * 0.1;
  const aisle = across * 0.11;
  const seatW = (across - pad * 2 - aisle - 16) / 4;
  const first = long * 0.045;
  const step = (long * 0.9 - first) / 7;
  const seatL = step * 0.68;
  const at = (i: number) => {
    const row = i % 4;
    return { a: first + Math.floor(i / 4) * step, b: pad + row * (seatW + 8) - (row > 1 ? 8 : 0) + (row > 1 ? aisle : 0) };
  };
  const r = Math.min(60, across * 0.18);
  const body = tall
    ? `M1.5 ${h - 1.5}V${r}Q1.5 1.5 ${r} 1.5H${w - r}Q${w - 1.5} 1.5 ${w - 1.5} ${r}V${h - 1.5}Z`
    : `M1.5 1.5H${w - r}Q${w - 1.5} 1.5 ${w - 1.5} ${r}V${h - r}Q${w - 1.5} ${h - 1.5} ${w - r} ${h - 1.5}H1.5Z`;
  const count = (use: SeatUse) => trip.seats.filter((s) => s === use).length;
  const label = `A bus of ${SEATS} seats seen from above. ${trip.costs.map((c) => `${c.label}: ${count(c.id)}`).join(", ")}, left over: ${count("left")}, needed but empty: ${count("unpaid")}, empty: ${count("empty")}.`;
  return (
    <svg className="te-bus" width={w} height={h} role="img" aria-label={label}>
      <path d={body} className="te-body" />
      <path d={tall ? `M${pad} ${nose + 10}H${w - pad}` : `M${w - nose - 10} ${pad}V${h - pad}`} className="te-screen" />
      {trip.seats.map((use, i) => {
        const { a, b } = at(i);
        return tall
          ? <rect key={i} className={`te-seat is-${use}`} x={b} y={h - a - seatL} width={seatW} height={seatL} />
          : <rect key={i} className={`te-seat is-${use}`} x={a} y={b} width={seatL} height={seatW} />;
      })}
    </svg>
  );
}

function Key({ trip }: { trip: TripCost }) {
  const seats = (n: number) => `${n} seat${n === 1 ? "" : "s"}`;
  const count = (use: SeatUse) => trip.seats.filter((s) => s === use).length;
  const rows: [SeatUse, string, string][] = trip.costs.map((c) => [c.id, c.label, `${baht(c.baht)}, ${seats(c.seats)}`]);
  if (count("left")) rows.push(["left", "Left over", `${baht(trip.left)}, ${seats(count("left"))}`]);
  if (count("unpaid")) rows.push(["unpaid", "Needed, empty", seats(count("unpaid"))]);
  if (count("empty")) rows.push(["empty", "Empty", seats(count("empty"))]);
  return (
    <ul className="te-key">
      {rows.map(([use, name, what]) => (
        <li key={use}>
          <svg width="22" height="16" aria-hidden="true"><rect className={`te-seat is-${use}`} x="1" y="1" width="20" height="14" /></svg>
          <span><b>{name}</b><span className="is-quiet">{what}</span></span>
        </li>
      ))}
    </ul>
  );
}

/** The road the trip drives, yellow as far as the fares pay for it. North is on the left on every screen: it is a strip. */
function Road({ w, h, riders, paidKm }: { w: number; h: number; riders: number; paidKm: number }) {
  const k = Math.min(w / (SOUTH_KM + 3), h / 8.4);
  const view: View = { turned: true, k, ox: (w - SOUTH_KM * k) / 2, oy: h / 2 + 2.9 * k };
  const m = matrixOf(view);
  const { poly, cum } = AIRPORT_LINE;
  const whole = paidKm >= TRIP_KM;
  const metres = Math.min(1, paidKm / TRIP_KM) * cum.at(-1)!;
  const until = whole ? poly.length : cum.findIndex((c) => c > metres);
  const paid = poly.slice(0, until).map((p) => toPage(view, toKm(p[0]!, p[1]!)));
  const end = paid.at(-1);
  const back = Math.min(TRIP_KM, paidKm - TRIP_KM);
  const who = `${riders} ${riders === 1 ? "rider pays" : "riders pay"}`;
  const says = whole ? `${who} for the whole road${back >= 1 ? `, and ${Math.floor(back)} km of the way back` : ""}` : paidKm >= 1 ? `${who} for ${Math.floor(paidKm)} of the ${Math.round(TRIP_KM)} km` : "Nobody pays for the road";
  const lines = w < 700 && whole ? says.split(/(?<=,) /) : [says];
  return (
    <svg className="sd te-road" width={w} height={h} role="img" aria-label={`The airport road on the island. By estimate, ${says}.`}>
      <Terrain matrix={m} land={LAND} />
      <g transform={m}><path d={ROADS.get("rawai-airport")} className="sd-road is-casing" /><path d={ROADS.get("rawai-airport")} className={`sd-road ${whole ? "is-paid" : "is-short"}`} /></g>
      {!whole && paid.length > 1 && <path className="te-paid" d={`M${paid.map((p) => `${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join("L")}`} />}
      {!whole && end && <circle className="te-until" cx={end.x} cy={end.y} r="7" />}
      {lines.map((line, i) => <text key={i} className="sd-place te-says" x={w < 700 ? 20 : 28} y={h - 18 - 22 * (lines.length - 1 - i)}>{line}</text>)}
      {PLACES.map(([name, lat, lng]) => {
        const p = toPage(view, toKm(lat, lng));
        return <g key={name}><circle className="sd-stop" cx={p.x} cy={p.y} r="5" /><text className="sd-place" textAnchor="middle" x={Math.max(38, Math.min(w - 34, p.x))} y={name === "Patong" ? p.y + 28 : p.y - 14}>{name}</text></g>;
      })}
    </svg>
  );
}

function Slider({ label, value, shown, min, max, step, onChange }: { label: string; value: number; shown: string; min: number; max: number; step: number; onChange: (n: number) => void }) {
  return (
    <label className="te-slider">
      <span>{label} <b>{shown}</b></span>
      <input type="range" min={min} max={max} step={step} value={value} aria-valuetext={shown} onChange={(e) => onChange(Number(e.target.value))} />
    </label>
  );
}

function Page({ w, h, tall }: Room) {
  const [riders, setRiders] = useState(18);
  const [diesel, setDiesel] = useState(DIESEL.baht);
  const [fare, setFare] = useState(100);
  const trip = tripCost({ riders, diesel, fare });
  const bus = newBus(trip, fare);
  const paidKm = (riders * fare) / trip.perKm;
  const gutter = tall ? 20 : 28;
  const inner = w - gutter * 2;
  const full = trip.breakEven > SEATS;
  const busH = Math.max(240, Math.min(330, h * 0.36));

  const words = (
    <div className="te-words" aria-live="polite">
      <span className="sea__figure">{trip.breakEven}</span>
      <p><b>riders pay for one trip,</b> airport to Rawai, {Math.round(TRIP_KM)} km at ฿{fare} a seat{full && <span className="is-warn">. The bus has only {SEATS} seats</span>}</p>
      <p>With <b>{riders} {riders === 1 ? "rider" : "riders"}</b> aboard, {trip.left >= 0 ? <><b>{baht(trip.left)}</b> is left over from the trip.</> : <>the trip loses <b className="is-warn">{baht(-trip.left)}</b>.</>}</p>
      <p className="is-quiet">All of this is by estimate. No bus counts its riders yet.</p>
    </div>
  );
  const sliders = (
    <div className="te-sliders">
      <Slider label="Riders aboard" value={riders} shown={String(riders)} min={0} max={SEATS} step={1} onChange={setRiders} />
      <Slider label="Diesel, a litre" value={diesel} shown={price(diesel)} min={25.14} max={55.14} step={0.5} onChange={(n) => setDiesel(Math.round(n * 100) / 100)} />
      <Slider label="Fare" value={fare} shown={`฿${fare}`} min={50} max={200} step={10} onChange={setFare} />
    </div>
  );
  const month = ASSUMED.daysPerMonth * TRIPS_PER_DAY;
  const signed = (n: number) => (n < 0 ? `−${baht(-n)}` : baht(n));

  return (
    <>
      {tall ? (
        <div className="te-top is-tall">
          {words}
          {sliders}
          <div className="te-pair"><Seats trip={trip} w={190} h={420} tall /><Key trip={trip} /></div>
          <Road w={w} h={190} riders={riders} paidKm={paidKm} />
        </div>
      ) : (
        <div className="te-top" style={{ minHeight: h - 58 }}>
          <div className="te-row">{words}<div><Seats trip={trip} w={inner - 330} h={busH} tall={false} /><Key trip={trip} /></div></div>
          {sliders}
          <Road w={w} h={Math.min(460, Math.max(200, h - 58 - busH - 190))} riders={riders} paidKm={paidKm} />
        </div>
      )}
      <div className="sea__body">
        <section>
          <h2>What a kilometre costs</h2>
          <table className="sea__table">
            <thead><tr><th scope="col">Cost</th><th scope="col" className="is-num">A kilometre</th><th scope="col" className="is-num">A trip</th></tr></thead>
            <tbody>
              {trip.costs.map((c) => <tr key={c.id}><th scope="row">{c.label}</th><td className="is-num">{price(c.perKm)}</td><td className="is-num">{baht(c.baht)}</td></tr>)}
              <tr><th scope="row"><b>All of it</b></th><td className="is-num"><b>{price(trip.perKm)}</b></td><td className="is-num"><b>{baht(trip.total)}</b></td></tr>
            </tbody>
          </table>
        </section>
        <section>
          <h2>A month on the airport line</h2>
          <table className="sea__table">
            <thead><tr><th scope="col">{TRIPS_PER_DAY} trips a day, {riders} riders on each</th><th scope="col" className="is-num">A month</th></tr></thead>
            <tbody>
              <tr><th scope="row">Fares</th><td className="is-num">{baht(riders * fare * month)}</td></tr>
              <tr><th scope="row">Costs</th><td className="is-num">{baht(trip.total * month)}</td></tr>
              <tr><th scope="row"><b>{trip.left < 0 ? "Lost" : "Left over"}</b></th><td className="is-num"><b className={trip.left < 0 ? "is-warn" : undefined}>{baht(Math.abs(trip.left * month))}</b></td></tr>
            </tbody>
          </table>
        </section>
        <section>
          <h2>{bus.ridersNeeded > SEATS ? "A new bus cannot pay its own loan at this fare" : `A new bus needs ${bus.ridersNeeded} riders a trip to pay its loan`}</h2>
          <table className="sea__table">
            <thead><tr><th scope="col">One bus, about {TRIPS_PER_BUS.toFixed(1)} trips a day</th><th scope="col" className="is-num">A month</th></tr></thead>
            <tbody>
              <tr><th scope="row">Left over with {riders} riders</th><td className="is-num">{signed(bus.leftPerMonth)}</td></tr>
              <tr><th scope="row">Loan payment</th><td className="is-num">{baht(bus.paymentPerMonth)}</td></tr>
              <tr><th scope="row"><b>{bus.leftPerMonth < bus.paymentPerMonth ? "Short of the loan by" : "Left after the loan"}</b></th><td className="is-num"><b className={bus.leftPerMonth < bus.paymentPerMonth ? "is-warn" : undefined}>{baht(Math.abs(bus.leftPerMonth - bus.paymentPerMonth))}</b></td></tr>
            </tbody>
          </table>
        </section>
        <section className="te-assume">
          <h2>Where the numbers come from</h2>
          <ul>
            <li><b>From a record:</b> {TRIP_KM.toFixed(1)} km is the length of the line’s own road. {TRIPS_PER_DAY} trips a day is the published timetable, driven by the {LINE_BUSES} buses the trackers see on the line on a usual day, 9 November to 23 December 2026.</li>
            <li><b>From the news:</b> diesel at {price(DIESEL.baht)} a litre is the <a href={DIESEL.source}>pump price from {DIESEL.on}</a>, before local tax.</li>
            <li><b>Assumed by this project:</b> {ASSUMED.kmPerLitre} km a litre, ฿{ASSUMED.shiftBaht.toLocaleString("en-US")} for a driver’s {ASSUMED.shiftKm} km, {price(ASSUMED.repairsPerKm)} a km for repairs, {price(ASSUMED.insurancePerKm)} for insurance and the office. A new bus is ฿{(ASSUMED.busBaht / 1e6).toFixed(1)} million over {ASSUMED.loanYears} years at {ASSUMED.loanPct}%. The operator’s own accounts would replace these.</li>
            <li><b>The same cost on Hour by hour:</b> that page adds a bus only when its riders pay for the round trips it drives, {baht(ROUND_TRIP_BAHT)} each at the diesel price above.</li>
          </ul>
        </section>
        <div className="sea__foot"><p>Fares are the only income counted: no advertising, no subsidy.</p><a href={appPath("/opsim")}>Add buses</a></div>
      </div>
    </>
  );
}

export function TripEarns() {
  return (
    <SeaFrame place="money" title="What a trip earns" className="te">
      {(room) => <Page {...room} />}
    </SeaFrame>
  );
}
