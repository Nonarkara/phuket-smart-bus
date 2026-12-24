import { appPath } from "../../lib/paths";

export type PlanPage = "buses" | "money" | "roads";

const PAGES: [PlanPage, string, string][] = [
  ["buses", "Buses to add", "/plan"],
  ["money", "What a trip earns", "/roi"],
  ["roads", "Road safety", "/governor"],
];

/** The three pages of Plan. */
export function PlanNav({ current, className }: { current: PlanPage; className: string }) {
  return (
    <nav className={className} aria-label="Plan">
      {PAGES.map(([id, label, href]) => <a key={id} href={appPath(href)} aria-current={id === current ? "page" : undefined}>{label}</a>)}
    </nav>
  );
}
