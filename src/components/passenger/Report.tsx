/**
 * The eight letters as the eight windows of the bus: a letter in each, and one
 * to three heads for its grade. A tap on a window opens the letter: every way
 * to go beside it, and why. Green is open first, because it is the one a
 * traveller cannot work out alone. The whole table is one line further down.
 */
import { Fragment, useState } from "react";
import type { ArriveText } from "./arriveText";
import { LETTERS, type Grade, type Letter, type Way, type WayId } from "./grades";
import { RIDER_TEXT, waitText, type RiderLang } from "./riderText";
import type { Range } from "./trip";

export type Links = { name: string; url: string }[];
/** 1.6 → "1.6", 12.3 → "12". */
export const kilos = ([a, b]: Range) => { const f = (n: number) => (n < 10 ? n.toFixed(1) : String(Math.round(n))); return f(a) === f(b) ? f(a) : `${f(a)}–${f(b)}`; };

const Heads = ({ n }: { n: Grade }) => <i className="rp-heads" aria-hidden="true">{[1, 2, 3].map((i) => <i key={i} className={i <= n ? "is-in" : undefined} />)}</i>;

/** One balloon is a kilogram of CO₂: at 1.8 kg a cubic metre it is 1 m across. The child beside it is 1.1 m tall. */
const PX = 27;
function Balloons({ kg, isBus }: { kg: Range; isBus: boolean }) {
  const [sure, most] = [Math.max(1, Math.round(kg[0])), Math.max(1, Math.round(kg[1]))];
  const per = 9;
  const rows = Math.ceil(most / per);
  const height = rows * (PX + 2) + 34;
  const hand = height - 21;
  return (
    <svg width={34 + Math.min(per, most) * (PX + 2)} height={height} aria-hidden="true">
      {Array.from({ length: most }, (_, i) => {
        const cx = 34 + (i % per) * (PX + 2) + PX / 2, cy = Math.floor(i / per) * (PX + 2) + PX / 2 + 1;
        return <g key={i} className={`rp-balloon${isBus ? " is-bus" : ""}${i < sure ? "" : " is-maybe"}`}><path d={`M${cx} ${cy + PX / 2}Q${cx - 4} ${height - 14} 22 ${hand}`} /><circle cx={cx} cy={cy} r={PX / 2 - 1.5} /></g>;
      })}
      <g transform={`translate(11 ${height - 1})`} className="rp-child"><circle cx="0" cy="-25" r="4.5" /><path d="M-4 0V-14Q-4-19 0-19T4-14V0ZM3-16L11-20" /></g>
    </svg>
  );
}

export function Report({ t, lang, ways, letter, onLetter, baht, sources, onShare }: {
  t: ArriveText; lang: RiderLang; ways: Way[]; letter: Letter; onLetter: (l: Letter) => void; baht: (r: Range) => string; sources: Links; /** Null when there is no bus to boast about. */ onShare: (() => Promise<void>) | null;
}) {
  const [making, setMaking] = useState(false);
  const mine = ways.find((w) => w.grades)!;
  const isBus = (id: WayId) => id === "smart" || id === "town" || id === "inland";
  const car = ways.find((w) => w.id === "taxi")!;
  const fact = (w: Way) => {
    if (letter === "B") return baht(w.each);
    if (letter === "D" && w.minutes) return `${w.minutes[0] === w.minutes[1] ? "" : "≈ "}${waitText(RIDER_TEXT[lang], Math.round((w.minutes[0] + w.minutes[1]) / 2))}`;
    return letter === "G" && w.kg ? t.kg(kilos(w.kg)) : "";
  };
  const share = async () => { setMaking(true); try { await onShare?.(); } finally { setMaking(false); } };
  return (
    <section className="ar-grades" id="grades">
      <h3>{t.report(t.long[mine.id])}</h3>
      <p className="rp-hint">{t.gradeNote}</p>
      <div className={`rp-bus is-${mine.id}`}>
        <div role="group" aria-label={t.report(t.long[mine.id])}>
          {LETTERS.map((l) => (
            <button key={l} type="button" aria-pressed={l === letter} aria-label={`${l} ${t.letters[l]}, ${t.outOf(mine.grades![l])}`} onClick={() => onLetter(l)}>
              <b lang="en">{l}</b><Heads n={mine.grades![l]} />
            </button>
          ))}
        </div>
        <span aria-hidden="true" /><span aria-hidden="true" />
      </div>
      <div className="rp-letter" aria-live="polite">
        <h4><b lang="en">{letter}</b> {t.letters[letter]}</h4>
        {letter === "G" && mine.kg && (
          <>
            <div className="rp-balloons">
              {[mine, ...(mine === car ? [] : [car])].map((w) => <figure key={w.id}><Balloons kg={w.kg!} isBus={isBus(w.id)} /><figcaption><b>{t.long[w.id]}</b> {t.kg(kilos(w.kg!))}</figcaption></figure>)}
            </div>
            <p>{t.balloon}{isBus(mine.id) && ` ${t.balloonMaybe}`}</p>
            {isBus(mine.id) && <p><b>{mine.grades!.G === 3 ? t.greenWin : t.greenEven}</b></p>}
          </>
        )}
        <ul>{ways.filter((w) => w.grades).map((w) => <li key={w.id} className={`is-${w.id}`}><span>{t.long[w.id]}</span><small>{fact(w)}</small><Heads n={w.grades![letter]} /><b><span className="sr-only">{t.outOf(w.grades![letter])}</span><span aria-hidden="true">{w.grades![letter]}</span></b></li>)}</ul>
        <p>{t.why[letter]}{letter === "G" && <> {sources.map((s, i) => <Fragment key={s.url}>{i > 0 && ", "}<a href={s.url} target="_blank" rel="noreferrer">{s.name}</a></Fragment>)}.</>}</p>
      </div>
      {onShare && <button type="button" className="pa-button rp-share" disabled={making} onClick={() => void share()}>{t.share}</button>}
      <details>
        <summary>{t.gradeTitle}</summary>
        <table style={{ "--ways": ways.length } as React.CSSProperties}>
          <thead><tr><th scope="col"><span className="sr-only">{t.letters.A}</span></th>{ways.map((w) => <th key={w.id} scope="col" className={`is-${w.id}`}>{t.short[w.id]}</th>)}</tr></thead>
          <tbody>{LETTERS.map((l) => <tr key={l}><th scope="row"><b lang="en">{l}</b> <span>{t.letters[l]}</span></th>{ways.map((w) => <td key={w.id} className={`ar-mark is-${w.id}`} data-way={w.id} data-letter={l} data-grade={w.grades?.[l] ?? ""}>{w.grades?.[l] ?? "–"}{w.grades && <i style={{ "--n": w.grades[l] } as React.CSSProperties} />}</td>)}</tr>)}</tbody>
        </table>
        {ways.some((w) => !w.grades) && <p className="ar-fine">{t.notGraded}</p>}
      </details>
    </section>
  );
}
