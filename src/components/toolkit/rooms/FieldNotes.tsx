/** Field notes: how the work happened, who did it, the document it produced and every source. */
import { useState } from "react";
import { BUS, Choose, Sheet } from "../ticket/parts";
import { ENDNOTES, PEOPLE_BY_TEAM, REFERENCES, STATIONS, type Photo, type RefKind } from "./fieldnotes.data";

const base = import.meta.env.BASE_URL;
const CODE = "https://github.com/Nonarkara/phuket-smart-bus";

const Photos = ({ photos }: { photos: Photo[] }) => (
  <div className="tkt-photos">{photos.map((p) => <figure key={p.src}><img src={p.src} alt={p.alt} loading="lazy" /><figcaption>{p.caption}</figcaption></figure>)}</div>
);

function Log() {
  const [before, after] = [STATIONS.slice(0, -1), STATIONS.slice(-1)];
  const entry = (s: (typeof STATIONS)[number]) => (
    <li key={s.id}>
      <p className="tkt-log__when"><b>{s.date}</b>{s.place}</p>
      <div>
        <h2>{s.title}</h2>
        <p>{s.summary}</p>
        {s.photos && <Photos photos={s.photos} />}
        {(s.detail || s.quotes) && <details><summary>Read the full record</summary>
          {s.detail && <p>{s.detail}</p>}
          {s.quotes?.map((q) => <blockquote key={q.text}><p>“{q.text}”</p><cite>{q.who}</cite></blockquote>)}
        </details>}
      </div>
    </li>
  );
  return (
    <Sheet first id="history" title="Five workshops in five cities led to this bus ticket." from={[
      ["US-ASEAN Smart Cities Partnership", "https://www.usascp.org/programs/transportationprogram/", "The programme’s own record"],
      ["METRANS", "https://www.metrans.org/upp", "Four city toolkits, published in 2026"],
    ]} stub={<><h3>The four pairs of cities</h3><ul className="tkt-pairs"><li>Phuket ↔ Las Vegas</li><li>Jakarta ↔ Los Angeles</li><li>Johor Bahru ↔ Portland</li><li>Phnom Penh ↔ Boston</li></ul></>}>
      <ol className="tkt-log">
        {before.map(entry)}
        <li className="is-ton" id="ton">
          <p className="tkt-log__when"><b>2025</b>In memory</p>
          <div>
            <h2>For Ton Jaitong</h2>
            <p>This system, and the toolkit it grew from, is dedicated to our friend and colleague <strong>Ton Jaitong</strong>, Team Leader at depa’s Southern Office, who died suddenly in 2025.</p>
            <p>Ton was at the table in Jakarta in December 2022 and helped quietly in the background ever since. In remote communities he worked with farmers on smart farming: practical work, done close to the people it was meant to serve.</p>
            <p>That is the standard this project holds itself to. Technology must leave someone more capable than before.</p>
            <Photos photos={[{ src: `${base}toolkit/history/jakarta-ton-2022-detail.jpg`, alt: "Ton Jaitong, centre, at the Jakarta workshop in December 2022", caption: "Ton Jaitong, centre. Jakarta, December 2022" }]} />
          </div>
        </li>
        {after.map(entry)}
        <li>
          <p className="tkt-log__when"><b>2026</b>Phuket</p>
          <div>
            <h2>The toolkit is published, and the buses go on a screen</h2>
            <p>The research became a working system. It follows the real buses all day and keeps a record of every trip they are seen to make.</p>
            <p><a href={BUS}>Open the live system</a></p>
          </div>
        </li>
      </ol>
    </Sheet>
  );
}

const People = () => (
  <Sheet id="people" title={`${PEOPLE_BY_TEAM.reduce((n, t) => n + t.people.length, 0)} people, in nine teams.`} from={[["Programme letters and invitations", null, "Names as they were written there. Tell us if yours is wrong or missing."]]}
    stub={<><h3>In Phuket, the work also rests on</h3><p>Phuket City Development, the Department of Land Transport, Phuket Mahanakorn, the Provincial Administration Organization, the Federation of Thai Industries, the Patong Hotel Association and the Thai Hotels Association.</p></>}>
    <div className="tkt-people">
      {PEOPLE_BY_TEAM.map((t) => (
        <div key={t.team}><h3>{t.team}</h3>
          <ul>{t.people.map((p) => <li key={p.name}>{p.name}{(p.org || p.note) && <span>{[p.org, p.note].filter(Boolean).join(", ")}</span>}</li>)}</ul>
          {t.caveat && <p className="tkt-key">{t.caveat}</p>}
        </div>
      ))}
    </div>
  </Sheet>
);

const CHAPTERS: [string, string, string][] = [
  ["1", "Introduction", "What the programme is, and what every tourist city wants from its transport"],
  ["3", "Defining the problem", "Why Phuket and Las Vegas are two different problems"],
  ["5", "Finding and asking the right people", "The method: who to invite, how to survey travellers and how to rank ideas"],
  ["12", "What Phuket found", "A map of where riders go, eight kinds of traveller and fifteen things to do"],
  ["18", "Lessons", "What the team would tell the next city"],
];
const Document = () => (
  <Sheet id="toolkit-document" title="The toolkit is 23 pages long and free to read." from={[["METRANS, University of Southern California", "https://www.metrans.org/upp", "Published 2026, with Chulalongkorn University’s Transportation Institute and the US Department of Transportation"]]}
    stub={<><h3>Whose work it is</h3><p>The survey, the kinds of traveller and the fifteen actions belong to the toolkit’s authors and to the people of Phuket who took part. This site turns them into something you can try.</p></>}>
    <div className="tkt-doc">
      <img src={`${base}toolkit/toolkit-cover.jpg`} alt="Cover of the toolkit, Transit Service Planning for Sustainable Tourism Travel: Insights from Phuket and Las Vegas" loading="lazy" />
      <div>
        <p className="tkt-lead"><i>Transit Service Planning for Sustainable Tourism Travel: Insights from Phuket and Las Vegas</i></p>
        <p><a className="tkt-button" href={`${base}toolkit-source.pdf`} download>Download the toolkit</a> <span>PDF, 5.8 MB</span></p>
        <table className="tkt-table"><thead><tr><th scope="col">Page</th><th scope="col">Chapter</th><th scope="col">What is in it</th></tr></thead>
          <tbody>{CHAPTERS.map(([page, name, what]) => <tr key={page}><td>{page}</td><th scope="row">{name}</th><td>{what}</td></tr>)}</tbody></table>
        <blockquote><p>“Institutional collaboration alone is insufficient without adequate data and demand intelligence.”</p><cite>Page 21</cite></blockquote>
        <details><summary>Read its three endnotes</summary><ol className="tkt-notes">{ENDNOTES.map((e) => <li key={e.n}>{e.text}</li>)}</ol></details>
      </div>
    </div>
  </Sheet>
);

const LESSONS: [string, string][] = [
  ["Stay long enough", "People who have met several times can disagree usefully. One workshop only introduces them."],
  ["Name one stubborn problem", "Each pair of cities moved forward once it stopped discussing smart mobility and picked something to fix."],
  ["Mix the room", "The driver, the regulator, the hotel and the university each see a different part of the same trip."],
  ["Do not worship the survey", "A form records an answer. Watching and asking explain it."],
  ["Local knowledge is data", "A best practice from abroad does not know that a bus may not stop at a hotel door here."],
  ["Ask before concluding", "Invite people to shape the question, not to applaud the last slide."],
  ["Use universities as bridges", "They stay when officials change, and they write down why a decision was made."],
  ["Leave something that works", "A report ends. A working model lets the next team test it and prove it wrong."],
];
const Lessons = () => (
  <Sheet id="lessons" title="What we would tell the next city." from={[["The team’s own notes", null, "Written from five workshops, 2022 to 2025"]]}>
    <dl className="tkt-instead">{LESSONS.map(([l, why]) => <div key={l}><dt>{l}</dt><dd>{why}</dd></div>)}</dl>
  </Sheet>
);

const WORDS: [string, string][] = [
  ["Concession", "A licence to run a service for a fixed number of years, often with the duty to build or buy what it needs."],
  ["Coverage", "What a project earns for every baht it repays. At 1.3, it earns ฿130 for each ฿100 owed. Banks write DSCR."],
  ["First and last mile", "The walk or short ride between a stop and a door."],
  ["Green loan", "A loan at a lower rate for something cleaner, such as an electric bus."],
  ["Recorded departure", "A bus that its tracker saw leave the end of the line. A trip nobody recorded may still have run."],
  ["Ride-hailing", "Ordering a car in an app, such as Grab, Bolt or Uber."],
  ["Share who choose the bus", "Of all arriving passengers, those who take the bus. The model guesses about 5 in 100. Planners write capture rate."],
];
const Words = () => (
  <Sheet id="glossary" title="Words this site uses in its own way." from={[["World Bank guide", "https://ppp.worldbank.org/sites/default/files/2024-08/PPP%20Reference%20Guide%20Version%203.pdf", "Concession and coverage"]]}>
    <dl className="tkt-instead">{WORDS.map(([w, m]) => <div key={w}><dt>{w}</dt><dd>{m}</dd></div>)}</dl>
  </Sheet>
);

const KINDS: Record<RefKind, string> = { papers: "Research papers", reports: "Reports and news", data: "Open data", programme: "The programme", money: "Law and money" };
function Sources() {
  const [kind, set] = useState<RefKind | "all">("all");
  const list = REFERENCES.filter((r) => kind === "all" || r.kind === kind);
  return (
    <Sheet id="references" title="Every source, in one list." from={[["Code, data and tests", CODE, "Open to anyone who wants to check"]]}
      stub={<><h3>Cite this site</h3><p>depa, Smart City Thailand Office and US Department of Transportation (2026). How to Build a Public Transit System: The Case of Phuket Smart Bus. https://depa-usdot.nonarkara.org/</p></>}>
      <Choose legend="Show" value={kind} set={set} options={[["all", `All ${REFERENCES.length}`], ...Object.entries(KINDS) as [RefKind, string][]]} />
      <ol className="tkt-refs">{list.map((r) => <li key={r.text}><a href={r.href}>{r.text}</a><span>{r.meta}</span></li>)}</ol>
    </Sheet>
  );
}

export function FieldNotes() {
  return <><Log /><People /><Document /><Lessons /><Words /><Sources /></>;
}
