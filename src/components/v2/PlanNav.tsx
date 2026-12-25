import { appPath } from "../../lib/paths";

export type PlanPage = "fleet" | "case" | "day" | "money" | "roads";

const PAGES: [PlanPage, string, string][] = [
  ["fleet", "Add buses", "/opsim"],
  ["case", "The case", "/opsim/case"],
  ["day", "Missed riders", "/opsim/day"],
  ["money", "One trip", "/roi"],
  ["roads", "Road safety", "/governor"],
];

/** The pages of Plan. */
export function PlanNav({ current, className }: { current: PlanPage; className: string }) {
  return (
    <nav className={className} aria-label="Plan">
      {PAGES.map(([id, label, href]) => <a key={id} href={appPath(href)} aria-current={id === current ? "page" : undefined}>{label}</a>)}
    </nav>
  );
}
