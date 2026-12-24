/** Evidence: what Las Vegas and four other places say about a visitors' bus, and what they cannot say about Phuket. */
import { useState } from "react";
import { Choose, Sheet, type Source } from "../ticket/parts";

const photo = (name: string) => `${import.meta.env.BASE_URL}toolkit/vegas/${name}`;
const NEVADA: Source = ["The Nevada Independent, July 2019", "https://thenevadaindependent.com/article/as-passenger-counts-dwindle-on-strip-buses-the-rtc-eyes-innovation-while-closely-monitoring-financials", "Profit, seats filled, trips lost and trip purpose, all as the bus agency reported them"];

/* ── Before and after ride-hailing ────────────────────────────────────── */

const WHEN = {
  before: { full: 90, title: "On the Las Vegas Strip, a full bus paid for itself.", note: "Until September 2015 the Strip route made about US$6 million a year. It was one of very few bus routes in the country that made money.", foot: "90 of 100 seats filled" },
  after: { full: 60, title: "Then ride-hailing came, and the same bus needed a subsidy.", note: "Uber and Lyft became legal in September 2015. By 2019 the route had lost 3.3 million trips, and the agency paid towards it for the first time.", foot: "60 of 100 seats filled" },
} as const;

function Strip() {
  const [when, set] = useState<keyof typeof WHEN>("before");
  const now = WHEN[when];
  return (
    <Sheet first id="vegas-demand" title={now.title} from={[NEVADA]}
      stub={<><h3>What Phuket should take from it</h3><p>Grab and Bolt already work here. Phuket starts where Las Vegas ended up, so the bus has to be easy to find and on time from the first day.</p></>}>
      <Choose legend="The Strip bus" value={when} set={set} options={[["before", "Before September 2015"], ["after", "In 2019"]]} />
      <svg className="tkt-deuce" viewBox="0 0 1080 306" role="img" aria-label={`A double-deck bus with ${now.foot}`}>
        <path className="is-body" d="M14 268V46Q14 14 46 14H1010Q1052 14 1058 56L1066 160V268Z" />
        <path className="is-deck" d="M14 132H1062" />
        <circle className="is-wheel" cx="180" cy="272" r="32" /><circle className="is-wheel" cx="850" cy="272" r="32" />
        {Array.from({ length: 100 }, (_, i) => {
          const deck = Math.floor(i / 50);
          const col = Math.floor((i % 50) / 2);
          return <rect key={i} x={48 + col * 38.4} y={(deck ? 34 : 148) + (i % 2) * 42} width="28" height="34" className={i < now.full ? "is-taken" : "is-free"} />;
        })}
      </svg>
      <p className="tkt-lead">{now.note}</p>
      <p className="tkt-key">{now.foot}. The double-deck bus is called the Deuce, and it has run on the Strip day and night since 2005.</p>
    </Sheet>
  );
}

/* ── Monorail and bus ─────────────────────────────────────────────────── */

const Monorail = () => (
  <Sheet id="monorail" title="The monorail cost US$650 million and was sold for US$24 million." from={[
    ["The sale of the monorail", "https://cdcgaming.com/bankruptcy-judge-approves-lvcvas-24-26-million-purchase-of-the-las-vegas-monorail/", "CDC Gaming: US$24.26 million, 2020"],
    ["City of Las Vegas transit plan", "https://files.lasvegasnevada.gov/planning/Transit-Element.pdf", "2020: the cost and both bankruptcies"],
    ["The Deuce", "https://en.wikipedia.org/wiki/The_Deuce_(transit_bus_service)", "Boardings in the year to June 2023"],
  ]} stub={<><h3>Before anyone proposes rails</h3><p>A bus can start on the road that is already there, and stop if nobody rides. A track has to be paid for first.</p></>}>
    <div className="tkt-scale" role="img" aria-label="Two squares to the same scale: 650 million dollars and 24 million dollars">
      <div className="is-cost"><b>US$650m</b><span>to build 3.9 miles of monorail, open since 2004</span></div>
      <div className="is-sold"><i /><p><b>US$24m</b><span>what it sold for in 2020, after two bankruptcies</span></p></div>
    </div>
    <div className="tkt-photos">
      <figure><img src={photo("deuce-strip.jpg")} alt="A double-deck Deuce bus in traffic on the Las Vegas Strip" loading="lazy" /><figcaption>The bus shares the road that was there. It carried 5.75 million riders in the year to June 2023. Photo: Eric Fischer, CC BY 2.0</figcaption></figure>
      <figure><img src={photo("deuce-stop.jpg")} alt="A Deuce bus stop on the Las Vegas Strip" loading="lazy" /><figcaption>A stop a visitor can see from across the road. Photo: Sean MacEntee, CC BY 2.0</figcaption></figure>
    </div>
  </Sheet>
);

/* ── What fares pay for ───────────────────────────────────────────────── */

const PAID: { place: string; pays: number | null; says: string; why: string; source: Source }[] = [
  { place: "Las Vegas Strip, to 2015", pays: 100, says: "All of it, and more", why: "Many visitors on one short road, all day and all night.", source: NEVADA },
  { place: "Las Vegas, other routes", pays: 40, says: "About 40%", why: "Part of a county sales tax pays for the rest.", source: NEVADA },
  { place: "Honolulu", pays: 18.6, says: "18.6%", why: "An island with a beach economy, a wide bus network and a flat fare. The city pays for the rest.", source: ["US transit profile, Honolulu 2024", "https://www.transit.dot.gov/sites/fta.dot.gov/files/transit_agency_profile_doc/2024/90002.1.pdf", "US$45.6 million in fares against US$244.8 million in running costs"] },
  { place: "Singapore", pays: null, says: "Not all", why: "The government puts in more than S$2 billion a year, over S$1 for every journey.", source: ["Singapore Ministry of Transport, October 2025", "https://www.mot.gov.sg/news/details/more-than--2.2-billion-government-support-for-public-transport"] },
  { place: "Cancún", pays: null, says: "Not published", why: "A private coach runs from the airport to the hotel zone for 140 pesos, five times a day in March 2025. It is the closest match to Phuket’s airport line.", source: ["Riviera Maya News, March 2025", "https://riviera-maya-news.com/cancun-international-airport-travelers-have-new-140-peso-transport-option-into-hotel-zone/2025.html"] },
];
const Paid = () => (
  <Sheet id="comparative" title="Fares alone rarely pay for a bus network." from={PAID.slice(1).map((p) => p.source)}
    stub={<><h3>And Phuket?</h3><p>Unknown. No bus counts its riders, so nobody can say what share the fares cover. That is what the pilot is for.</p></>}>
    <ul className="tkt-shares">
      {PAID.map((p) => (
        <li key={p.place}>
          <b>{p.place}</b>
          <span className={`tkt-shares__bar${p.pays === null ? " is-unknown" : ""}`} aria-hidden="true">{p.pays !== null && <i style={{ width: `${p.pays}%` }} />}</span>
          <strong>{p.says}</strong>
          <p>{p.why}</p>
        </li>
      ))}
    </ul>
    <p className="tkt-key">The bar is the share of running costs that fares paid. A dashed bar means that share is not known here.</p>
  </Sheet>
);

/* ── What carries over ────────────────────────────────────────────────── */

const TWO: [string, string, string][] = [
  ["How visitors arrive", "Mostly by air", "Mostly by car, and only a tenth from abroad"],
  ["The first trip", "Straight from the airport to a beach up to 54 km away", "Park at the hotel, then walk or ride along one road"],
  ["The road", "A mountain ridge, with bays strung along the west coast", "Flat and straight, a few miles long"],
  ["Who runs the buses", "Several private companies under national licences", "One public agency for the whole region"],
  ["The hotel door", "A bus may not stop at it", "The stop is on the pavement outside"],
  ["Ride-hailing", "Here before the bus was well known", "Came ten years after the bus"],
];
const Transfer = () => (
  <Sheet id="transfer" title="Las Vegas shows that visitors ride buses. It does not show how many will ride here." from={[
    ["The toolkit document", "#toolkit-document", "Phuket and Las Vegas compared, pages 3 and 4"],
    ["US-ASEAN Smart Cities Partnership", "https://www.usascp.org/programs/transportationprogram/", "Paired the two cities in 2024"],
  ]}>
    <table className="tkt-table">
      <thead><tr><th scope="col"><span className="tkt-sr">Compared</span></th><th scope="col">Phuket</th><th scope="col">Las Vegas</th></tr></thead>
      <tbody>{TWO.map(([what, a, b]) => <tr key={what}><th scope="row">{what}</th><td data-as="Phuket">{a}</td><td data-as="Las Vegas">{b}</td></tr>)}</tbody>
    </table>
  </Sheet>
);

const Work = () => (
  <Sheet id="work-trips" title="Six in ten trips on the Strip bus were for work." from={[NEVADA]}
    stub={<><h3>Ask the same in Phuket</h3><p>The Las Vegas agency learned this by asking riders where they were coming from and going to. Hotel staff in Phuket have never been asked. They travel every day of the year, in both directions.</p></>}>
    <div className="tkt-ten" role="img" aria-label="Ten riders, six of them on the way to or from work">
      {Array.from({ length: 10 }, (_, i) => <svg key={i} viewBox="0 0 60 110" className={i < 6 ? "is-work" : undefined}><circle cx="30" cy="16" r="13" /><path d="M8 108V58q0-22 22-22t22 22v50z" /></svg>)}
    </div>
    <p className="tkt-lead">Cooks, cleaners and dealers filled the seats that visitors left empty. A bus for tourists that ignores hotel staff gives up its steadiest riders.</p>
  </Sheet>
);

export function Evidence() {
  return <><Strip /><Monorail /><Paid /><Transfer /><Work /></>;
}
