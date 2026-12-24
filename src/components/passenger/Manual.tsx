/**
 * The instruction sheet: how to get from the plane to the hotel, drawn the way
 * a furniture leaflet explains a shelf. Black line on white, one large number
 * for each step, a few words. The drawings are this project's own.
 */
import "@fontsource/noto-sans/latin-400.css";
import "@fontsource/noto-sans/latin-700.css";
import "@fontsource/noto-sans/latin-800.css";
import "@fontsource/noto-sans-thai/thai-400.css";
import "@fontsource/noto-sans-thai/thai-700.css";
import "@fontsource/noto-sans-thai/thai-800.css";
import type { ReactNode } from "react";
import type { MANUAL_TEXT } from "./arriveText";

const g = (x: number, y: number, children: ReactNode, scale = 1) => <g transform={`translate(${x} ${y})${scale === 1 ? "" : ` scale(${scale})`}`}>{children}</g>;

/** The traveller: a cap, a backpack, and no face to have an opinion. Feet at 0,0; 100 tall. */
function Traveller({ arm = "down", walk = false, back = false, pack = true }: { pack?: boolean; arm?: "down" | "phone" | "give" | "up"; walk?: boolean; back?: boolean }) {
  return (
    <g transform={back ? "scale(-1 1)" : undefined}>
      {pack && <path className="fill" d="M-13-68Q-27-68-27-54V-40Q-27-34-21-34H-12Z" />}
      <path className="fill" d={walk ? "M-11-36L-22-3H-11L0-26L10-3H21L11-36Z" : "M-11-36L-10-3H-2L0-28L2-3H10L11-36Z"} />
      <path d={walk ? "M-22-3H-8M10-3H25" : "M-10-3H1M2-3H15"} />
      <path className="fill" d="M-12-34V-60Q-12-72 0-72Q12-72 12-60V-34Z" />
      <circle className="fill" cx="1" cy="-85" r="12" />
      <path className="fill" d="M-11-87Q-11-100 1-100Q12-100 13-88H24" />
      {arm === "down" && <path d="M2-62Q6-50 3-38" />}
      {arm === "phone" && <><path d="M1-61L10-48L23-59" /><path className="fill" d="M20-74L30-71L26-55L16-58Z" /></>}
      {arm === "give" && <path d="M1-60L14-52L32-60" />}
      {arm === "up" && <path d="M1-61L16-66L24-84" />}
    </g>
  );
}
const Suitcase = () => <><path className="fill" d="M0-34H24V-3H0Z" /><path d="M7-34V-48H17V-34M8-28V-9M16-28V-9" /><circle className="ink" cx="4" cy="-1" r="2.5" /><circle className="ink" cx="20" cy="-1" r="2.5" /></>;

/** Seen from the kerb, nose to the right. Wheels on 0; 150 long. */
const Bus = ({ door = false }: { door?: boolean }) => (
  <>
    <path className="fill" d="M0-10V-60Q0-68 8-68H136Q144-68 146-60L151-34V-10Z" />
    <path d="M8-58H104V-34H8ZM40-58V-34M72-58V-34M130-58H140L145-34H130ZM0-24H104M130-24H151" />
    <path className={door ? "ink" : "fill"} d="M108-60H126V-10H108Z" />
    {!door && <path d="M117-60V-10" />}
    <circle className="fill" cx="30" cy="-10" r="10" /><circle className="fill" cx="92" cy="-10" r="10" />
    <circle className="ink" cx="30" cy="-10" r="3" /><circle className="ink" cx="92" cy="-10" r="3" />
  </>
);
const BusSign = () => <><path d="M0 0V-62" /><path className="ink" d="M-15-94H15V-62H-15Z" /><path className="paper" d="M-9-87H9V-72H-9ZM-6-68A2 2 0 1 0-5.9-68M6-68A2 2 0 1 0 6.1-68" /></>;
const Ground = ({ to = 260 }: { to?: number }) => <path d={`M0 158H${to}`} />;
const Arrow = ({ d, head }: { d: string; head: string }) => <><path className="thick" d={d} /><path className="ink" d={head} /></>;
/** A phone held upright, 72 by 132. */
const Phone = ({ children }: { children?: ReactNode }) => <><rect className="fill" width="72" height="132" rx="10" /><path d="M29 7H43" />{children}</>;
const Baht = ({ x, y, text }: { x: number; y: number; text: string }) => <text x={x} y={y} className="figure">{text}</text>;

const SCENES: ReactNode[] = [
  // 1. the list, and a finger on it
  <>
    {g(62, 16, <Phone><path d="M10 26H62M10 26V40H62V26M50 31L54 35L58 31" /><path d="M10 54H40M10 68H48M10 96H44M10 110H36" /><path className="ink" d="M6 75H66V89H6Z" /><path className="paper-line" d="M12 82H42" /></Phone>)}
    <path className="fill" d="M148 160L128 122Q124 113 116 104Q111 97 117 94Q122 92 128 98L141 113L139 106Q141 101 147 104L150 109Q152 104 157 106L161 112Q164 108 168 112L180 134L190 160" />
    {g(206, 96, <><path className="fill" d="M-14 0V-28L4-42L22-28V0Z" /><path d="M-2 0V-15H10V0M-20-23L4-42L28-23" /></>)}
    <path d="M182 66Q160 46 142 62" className="dash" />
  </>,
  // 2. two answers: yellow for the bus, dark for the car
  <>
    {g(40, 16, <Phone><path className="bus" d="M1.5 34H70.5V70H1.5Z" />{g(14, 62, <Bus />, 0.29)}<path d="M10 84H62M10 98H48M10 112H40M10 20H40" /><path className="thick" d="M24 84H52M20 98H40M16 112H30" /></Phone>)}
    {g(148, 16, <Phone><path className="ink" d="M1.5 34H70.5V70H1.5Z" /><path className="paper-line" d="M14 60V52L20 51L26 43H44L51 51L58 53V60Z" /><path d="M10 84H62M10 98H48M10 112H40M10 20H40" /><path className="thick" d="M24 84H52M20 98H40M16 112H30" /></Phone>)}
  </>,
  // 3. out of the door, turn left, blue sign
  <>
    <Ground />
    <path className="fill" d="M150 158V34Q200 14 250 26V158" />
    <path d="M150 52H250M176 158V82H226V158M201 82V158" />
    <path className="ink" d="M184 56H218V78H184Z" /><text x="201" y="74" className="digit">3</text>
    {g(124, 158, <Traveller walk back />)}
    {g(141, 158, <Suitcase />, 0.85)}
    <Arrow d="M92 132H62" head="M66 122L48 132L66 142Z" />
    {g(26, 158, <BusSign />)}
  </>,
  // 4. the crew takes cash, a code or a card
  <>
    <Ground />
    {g(8, 158, <Bus door />, 1.12)}
    {g(190, 158, <Traveller arm="give" back />)}
    {g(136, 86, <><path className="fill" d="M-4-8H24V8H-4Z" transform="rotate(-8)" /><circle cx="10" cy="0" r="4" /></>)}
    {g(214, 22, <><path className="fill" d="M0 0H34V22H0Z" /><path className="thick" d="M0 7H34" /></>)}
    {g(170, 16, <><path className="fill" d="M0 0H28V28H0Z" /><path className="ink" d="M4 4H11V11H4ZM17 4H24V11H17ZM4 17H11V24H4ZM17 17H20V20H17ZM21 21H24V24H21Z" /></>)}
    <Baht x={78} y={62} text="฿100" />
  </>,
  // 5. show the name of the stop
  <>
    <Ground />
    {g(62, 158, <Traveller arm="phone" />, 1.12)}
    {g(206, 158, <Traveller back pack={false} />, 1.12)}
    <path className="fill" d="M94 6H176Q182 6 182 12V38Q182 44 176 44H116L98 60V44H94Q88 44 88 38V12Q88 6 94 6Z" />
    {g(108, 39, <BusSign />, 0.29)}
    <path className="thick" d="M124 20H170M124 31H154" />
  </>,
  // 6. from the stop to the door
  <>
    <Ground />
    {g(28, 158, <BusSign />)}
    {g(92, 158, <Traveller walk arm="phone" />)}
    {g(52, 158, <Suitcase />, 0.7)}
    <path className="dots" d="M130 150H176" />
    <path className="fill" d="M184 158V70H250V158" /><path d="M178 70H256M194 82H206V96H194ZM228 82H240V96H228ZM194 106H206V120H194ZM228 106H240V120H228ZM208 158V130H226V158" />
    {g(217, 66, <><path className="fill" d="M-27 0V-20H27V0Z" /><text y="-5" className="sign">HOTEL</text></>)}
  </>,
];

/** Do not do this; do that. */
const Avoid = () => (
  <svg viewBox="0 0 150 120" aria-hidden="true">
    <path d="M0 112H150" />
    <path className="fill" d="M62 100V80L78 77L90 60H124L136 77L148 81V100Z" /><path d="M84 77H132M107 60V77" /><circle className="fill" cx="82" cy="101" r="9" /><circle className="fill" cx="130" cy="101" r="9" />
    {g(32, 112, <Traveller arm="up" />, 0.92)}
    <path className="thick" d="M10 8L140 112M140 8L10 112" />
  </svg>
);
const Instead = () => (
  <svg viewBox="0 0 110 120" aria-hidden="true"><path d="M0 112H110" />{g(44, 112, <Traveller arm="phone" />, 0.92)}{g(78, 112, <Suitcase />, 0.9)}</svg>
);
const NEEDS: { count: string; draw: ReactNode }[] = [
  { count: "1×", draw: <svg viewBox="-4 -4 80 140" aria-hidden="true"><Phone /></svg> },
  { count: "1×", draw: <svg viewBox="-6 -54 36 58" aria-hidden="true"><Suitcase /></svg> },
  { count: "฿100", draw: <svg viewBox="-3 -3 76 42" aria-hidden="true"><path className="fill" d="M0 0H70V36H0Z" /><circle cx="35" cy="18" r="10" /><path d="M7 7V29M63 7V29" /></svg> },
];

export function Manual({ text, step }: { text: (typeof MANUAL_TEXT)["en"]; /** Where the reader is now. */ step: number }) {
  return (
    <article className="mn">
      <header>
        <div className="mn-title"><h2>{text.title}</h2><p>{text.sub}</p></div>
        <div className="mn-need">
          <h3 className="sr-only">{text.need}</h3>
          <ul>{NEEDS.map((n, i) => <li key={i}>{n.draw}<b>{n.count}</b></li>)}</ul>
        </div>
        <div className="mn-pair">
          <figure><Avoid /><figcaption>{text.avoid}</figcaption></figure>
          <figure><Instead /><figcaption>{text.instead}</figcaption></figure>
        </div>
      </header>
      <ol className="mn-steps">
        {text.steps.map((s, i) => (
          <li key={i} aria-current={step === i + 1 ? "step" : undefined}>
            <b className="mn-n" aria-hidden="true">{i + 1}</b>
            <svg viewBox="0 0 260 164" aria-hidden="true">{SCENES[i]}</svg>
            <h3>{s.head}</h3>
            <p>{s.text}</p>
          </li>
        ))}
      </ol>
      <p className="mn-late">{text.late}</p>
    </article>
  );
}
