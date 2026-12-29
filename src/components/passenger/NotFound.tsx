/**
 * An address this site does not have. It says so and offers the three real front
 * pages. It never opens a screen of its own accord: until 2026-12-27 every
 * misspelled address opened the old rider shell and its simulated buses.
 */
import { useState } from "react";
import { appPath, isToolkitFrontDoor } from "../../lib/paths";
import { BusToy } from "./Buses";
import { usePageChrome } from "./page";
import { readRiderLang, RIDER_LANGS, saveRiderLang, type RiderLang } from "./riderText";
import "@fontsource/kanit/latin-400.css";
import "@fontsource/kanit/latin-500.css";
import "@fontsource/kanit/latin-600.css";
import "@fontsource/kanit/thai-400.css";
import "@fontsource/kanit/thai-500.css";
import "@fontsource/kanit/thai-600.css";
import "./PassengerApp.css";
import "./Arrive.css";
import "./NotFound.css";

const TEXT: Record<RiderLang, { head: string; why: string; go: string; taxi: string; stop: string; live: string; study: string; language: string }> = {
  en: {
    head: "This page does not exist", why: "The address may be misspelled, or the page may have moved.", go: "Where to go instead",
    taxi: "Bus or taxi from the airport", stop: "The next bus from your stop", live: "Where the buses are now", study: "The research site", language: "Language",
  },
  th: {
    head: "ไม่มีหน้านี้", why: "ที่อยู่เว็บอาจพิมพ์ผิด หรือหน้านี้ย้ายไปแล้ว", go: "ไปที่หน้าอื่น",
    taxi: "รถบัสหรือแท็กซี่จากสนามบิน", stop: "รถคันถัดไปจากป้ายของคุณ", live: "ตอนนี้รถอยู่ที่ไหน", study: "เว็บงานวิจัย", language: "ภาษา",
  },
  zh: {
    head: "没有这个页面", why: "网址可能有误，或页面已移走。", go: "您可以前往",
    taxi: "从机场出发，坐巴士还是打车", stop: "您所在车站的下一班车", live: "巴士现在在哪里", study: "研究网站", language: "语言",
  },
};

export default function NotFound() {
  const [lang, setLang] = useState<RiderLang>(readRiderLang);
  const html = RIDER_LANGS.find((l) => l.id === lang)!.html;
  const t = TEXT[lang];
  const research = isToolkitFrontDoor(window.location.hostname);
  const bus = (path: string) => (research ? `https://bus.nonarkara.org${path}` : appPath(path));
  usePageChrome(`${t.head} · Phuket Smart Bus`, html);

  return (
    <div className="pa-shell nf" lang={html}>
      <header className="pa-top">
        <p className="nf-name">Phuket Smart Bus</p>
        <div role="group" aria-label={t.language}>
          {RIDER_LANGS.map((l) => (
            <button key={l.id} type="button" lang={l.html} aria-pressed={l.id === lang} onClick={() => { setLang(l.id); saveRiderLang(l.id); }}>{l.label}</button>
          ))}
        </div>
      </header>
      <main>
        <svg className="nf-bus" viewBox="-6 -74 330 80" aria-hidden="true">
          <path d="M-6 0.8H324" />
          <BusToy kind="smart" asleep />
        </svg>
        <h1>{t.head}</h1>
        <p>{t.why}</p>
        <nav aria-label={t.go}>
          {research && <a className="pa-link" href={appPath("/")}>{t.study}</a>}
          <a className="pa-link" href={bus("/")}>{t.taxi}</a>
          <a className="pa-link" href={bus("/stops")}>{t.stop}</a>
          <a className="pa-link" href={bus("/ops")}>{t.live}</a>
        </nav>
      </main>
    </div>
  );
}
