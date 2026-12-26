/**
 * The three airport buses, from the side, with somebody small at the window.
 * Paint: the Smart Bus is the page's yellow, 8411 is orange and 8580 blue and
 * white, as their operators and the news describe them.
 */
import type { BusTrip } from "./trip";

export type BusKind = BusTrip["kind"];

/** Nose to the right, wheels standing on 0, 150 long and 70 high. The lamp is its eye. */
export function BusToy({ kind, asleep = false }: { kind: BusKind; asleep?: boolean }) {
  return (
    <g className={`by is-${kind}${asleep ? " is-asleep" : ""}`}>
      <g className="by-body">
        <path className="by-paint" d="M0-9V-60Q0-69 9-69H132Q142-69 144-60L150-32V-9Z" />
        {kind === "inland" && <path className="by-stripe" d="M1.5-30H149V-10.5H1.5Z" />}
        <path className="by-glass" d="M8-59H104V-34H8ZM127-59H138L143-34H127Z" />
        <g className="by-child">
          <path className="by-shirt" d="M43-34V-38Q43-43 49-43T55-38V-34Z" />
          <circle className="by-skin" cx="49" cy="-47.5" r="5.2" />
          <path className="by-cap" d="M43.4-48.5Q44-54.5 49-54.5T54.8-49H59.5V-47.2H43.4Z" />
          <path className="by-arm" d="M55-39L61-47" />
        </g>
        <path className="by-line" d="M32-59V-34M56-59V-34M80-59V-34M0-24H108M124-24H149" />
        <path className="by-door" d="M108-61H123V-9H108ZM115.5-61V-9" />
        <circle className="by-eye" cx="142" cy="-20" r="5.5" />
        {asleep ? <path className="by-lid" d="M136.5-20Q142-14.5 147.5-20" /> : <circle className="by-pupil" cx="143.5" cy="-20" r="2.4" />}
      </g>
      {[28, 92].map((x) => (
        <g key={x} transform={`translate(${x} -10)`}><g className="by-wheel"><circle className="by-tyre" r="10" /><path className="by-hub" d="M-5 0H5M0-5V5" /></g></g>
      ))}
    </g>
  );
}

/** A child in a hurry and the grown-up it pulls along. Feet on 0, about 40 high, walking right. */
export const Family = () => (
  <g className="by-family">
    <path className="fam-big" d="M-26 0L-20-14L-14 0M-25-13V-27Q-25-31-20-31T-15-27V-13Z" />
    <circle className="by-skin" cx="-20" cy="-36" r="4.6" />
    <path className="by-arm" d="M-16-27L-4-15" />
    <path className="fam-small" d="M-4 0L2-8L9-1M-3-7V-15Q-3-18 1-18T5-15V-7Z" />
    <circle className="by-skin" cx="2" cy="-22" r="4" />
    <path className="by-cap" d="M-2.5-22.5Q-2-27 2-27T6.5-23H10V-21.5H-2.5Z" />
    <path className="by-arm" d="M4-14L13-20" />
    <path className="fam-bag" d="M-38-15H-30V-1H-38ZM-34-15V-22L-27-22" />
  </g>
);

type Ctx = typeof AudioContext;
let audio: AudioContext | null = null;
/** Two notes of a small bus horn. Only ever after a tap: a page never makes a sound by itself. */
export function honk() {
  const Audio = window.AudioContext ?? (window as unknown as { webkitAudioContext?: Ctx }).webkitAudioContext;
  if (!Audio) return;
  try {
    audio ??= new Audio();
    void audio.resume();
    const from = audio.currentTime + 0.02;
    for (const [start, length] of [[0, 0.12], [0.18, 0.3]] as const) for (const hertz of [392, 494]) {
      const note = audio.createOscillator(), loud = audio.createGain();
      note.type = "triangle";
      note.frequency.value = hertz;
      loud.gain.setValueAtTime(0, from + start);
      loud.gain.linearRampToValueAtTime(0.16, from + start + 0.015);
      loud.gain.setValueAtTime(0.16, from + start + length - 0.04);
      loud.gain.linearRampToValueAtTime(0, from + start + length);
      note.connect(loud).connect(audio.destination);
      note.start(from + start);
      note.stop(from + start + length);
    }
  } catch { /* a phone that will not play it still shows the bus hop */ }
}

/** Somebody who asked their phone for less motion. */
export const calm = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;

/** Makes a bus hop. Restarts when it is tapped again before it has landed. */
export function hop(el: Element | null | undefined) {
  if (!el || calm()) return;
  el.classList.remove("is-hop");
  void (el as HTMLElement).getBoundingClientRect();
  el.classList.add("is-hop");
}
