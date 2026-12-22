import { useEffect, useState } from "react";
import type { PhuketWeather } from "../../shared/weather";

/**
 * The Phuket weather slice from our own edge relay (/api/weather).
 * One shared poll, ref-counted: it runs only while something is mounted that
 * reads it. A failed read keeps the last good value for 5 minutes, then goes
 * to null — an old reading is never shown as current.
 */
const POLL_MS = 60_000;
const KEEP_MS = 5 * 60_000;

type State = { data: PhuketWeather | null; at: number };
let state: State = { data: null, at: 0 };
let timer: ReturnType<typeof setInterval> | null = null;
let users = 0;
const listeners = new Set<(s: State) => void>();

async function poll() {
  try {
    const res = await fetch("/api/weather");
    if (res.ok) state = { data: (await res.json()) as PhuketWeather, at: Date.now() };
    else if (Date.now() - state.at > KEEP_MS) state = { data: null, at: state.at };
  } catch {
    if (Date.now() - state.at > KEEP_MS) state = { data: null, at: state.at };
  }
  listeners.forEach((l) => l(state));
}

export function usePhuketWeather(): PhuketWeather | null {
  const [s, setS] = useState<State>(state);
  useEffect(() => {
    listeners.add(setS);
    if (users++ === 0) {
      void poll();
      timer = setInterval(() => void poll(), POLL_MS);
    } else setS(state);
    return () => {
      listeners.delete(setS);
      if (--users === 0 && timer) {
        clearInterval(timer);
        timer = null;
      }
    };
  }, []);
  return s.data;
}
