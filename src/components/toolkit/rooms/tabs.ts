/** The tabs of the site, and which one an address belongs to. */
export const TABS = [
  { id: "overview", label: "Ticket", short: "Ticket" },
  { id: "phuket", label: "Phuket", short: "Phuket" },
  { id: "evidence", label: "Evidence", short: "Evidence" },
  { id: "build", label: "Build and finance", short: "Build" },
  { id: "fieldnotes", label: "Field notes", short: "Notes" },
  { id: "paper", label: "Paper", short: "Paper" },
] as const;
export type TabId = (typeof TABS)[number]["id"];
type Room = Exclude<TabId, "overview" | "paper">;

/** The sheets of each room, in the order they lie. */
export const SHEETS: Record<Room, string[]> = {
  phuket: ["fares", "bus-systems", "permission", "airport", "rain", "roads", "island-history"],
  evidence: ["vegas-demand", "monorail", "comparative", "transfer", "work-trips"],
  build: ["finance", "feasibility", "method", "pain-map", "riders", "actions", "abcdef", "what-if", "alternatives", "legal", "steps"],
  fieldnotes: ["history", "people", "toolkit-document", "lessons", "glossary", "references"],
};
/** Names that earlier versions of the site gave to a section. People have linked to them. */
const RENAMED: Record<string, string> = {
  "system-map": "bus-systems", brief: "finance", deal: "feasibility", "try-system": "feasibility", proof: "method", programme: "history", "field-notes": "history",
};

const bare = (hash: string) => hash.replace(/^#/, "");
/** The sheet an address points at, or null when it names a whole tab or nothing here. */
export function sheetOf(hash: string): string | null {
  const id = RENAMED[bare(hash)] ?? bare(hash);
  return Object.values(SHEETS).some((s) => s.includes(id)) ? id : null;
}
export function tabOf(hash: string): TabId {
  const own = TABS.find((t) => t.id === bare(hash));
  if (own) return own.id;
  const sheet = sheetOf(hash);
  return (Object.keys(SHEETS) as Room[]).find((t) => sheet !== null && SHEETS[t].includes(sheet)) ?? "overview";
}
