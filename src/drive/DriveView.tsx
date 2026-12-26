/**
 * The driver's-seat view as one element: it fetches the island, draws the
 * trip, and says so when it cannot. The page round it owns every control.
 */
import { useEffect, useRef, useState } from "react";
import { createDrive, type Drive, type Moment } from "./drive";
import { loadWorld, type World } from "./world";

export type Sight = { world: World; drive: Drive };

const WORLD = `${import.meta.env.BASE_URL}data/drive.bin`;
let island: Promise<World> | null = null;
/** Fetched once. A failed read is forgotten, so "Try again" asks again. */
const theIsland = () => (island ??= loadWorld(WORLD).catch((e) => { island = null; throw e; }));

export function DriveView({ start, onReady, onMoment }: { start: number; onReady: (s: Sight) => void; onMoment: (m: Moment) => void }) {
  const host = useRef<HTMLDivElement>(null);
  const told = useRef({ onReady, onMoment });
  told.current = { onReady, onMoment };
  const [state, setState] = useState<"loading" | "ready" | "offline" | "no3d">("loading");
  const [go, setGo] = useState(0);
  useEffect(() => {
    let drive: Drive | null = null, gone = false;
    setState("loading");
    theIsland().then((world) => {
      if (gone || !host.current) return;
      try {
        drive = createDrive(host.current, world, { moment: (m) => told.current.onMoment(m), lost: () => setState("no3d") });
      } catch {
        setState("no3d"); // no WebGL here
        return;
      }
      drive.goTo(start);
      setState("ready");
      told.current.onReady({ world, drive });
    }, () => !gone && setState("offline"));
    return () => { gone = true; drive?.dispose(); };
  }, [go, start]);
  return (
    <>
      <div className="dv-host" ref={host} role="img" aria-label="Simulated view from the driver's seat of a bus on the road from Phuket Airport to Rawai Beach" />
      {state !== "ready" && (
        <div className="dv-state" role="status">
          {state === "loading" && <p>Drawing the island…</p>}
          {state === "offline" && <p>The island did not load. Check the connection.</p>}
          {state === "no3d" && <p>This browser could not draw the 3D view. The rest of the page still works.</p>}
          {state !== "loading" && <button type="button" onClick={() => setGo((n) => n + 1)}>Try again</button>}
        </div>
      )}
    </>
  );
}
