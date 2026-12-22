import { appPath } from "../../lib/paths";

export type Place = "now" | "buses" | "trips" | "plan";

const PLACES: { id: Place; label: string; href: string }[] = [
  { id: "now", label: "Now", href: "/ops" },
  { id: "buses", label: "Buses", href: "/fleet" },
  { id: "trips", label: "Trips", href: "/research" },
  { id: "plan", label: "Plan", href: "/capacity" },
];

/** The console's four places. Live or replay is a mode of Now, not a place. */
export function MainNav({ current, className }: { current: Place; className?: string }) {
  return (
    <nav className={`now-nav ${className ?? ""}`} aria-label="Main">
      {PLACES.map(({ id, label, href }) => (
        <a key={id} href={appPath(href)} aria-current={id === current ? "page" : undefined}>{label}</a>
      ))}
    </nav>
  );
}
