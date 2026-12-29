/**
 * Bakes the Old Town context layer (building footprints, named streets, water)
 * into src/data/oldtown/footprints.json. Run by hand when the map needs a
 * refresh; visitors' browsers never call Overpass.
 *
 *   npx tsx scripts/build-oldtown-footprints.ts                 # fetch from Overpass
 *   npx tsx scripts/build-oldtown-footprints.ts saved.json      # process a saved response
 */
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { buildOldTownLayer, overpassQuery } from "../src/engine/oldTownFootprints";

const out = join(dirname(fileURLToPath(import.meta.url)), "..", "src", "data", "oldtown", "footprints.json");
const ENDPOINTS = ["https://overpass-api.de/api/interpreter", "https://overpass.kumi.systems/api/interpreter"];

async function fetchOverpass(): Promise<{ elements?: never[] }> {
  let last = "";
  for (const url of ENDPOINTS) {
    try {
    const res = await fetch(url, {
      signal: AbortSignal.timeout(90_000),
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded", "user-agent": "phuket-smart-bus-footprint-bake/1.0" },
      body: new URLSearchParams({ data: overpassQuery() }),
    });
    if (res.ok) return (await res.json()) as { elements?: never[] };
    last = `${url} -> ${res.status}`;
    } catch (e) { last = `${url} -> ${String(e)}`; }
  }
  throw new Error(`Overpass failed: ${last}`);
}

const arg = process.argv[2];
const json = arg ? JSON.parse(readFileSync(arg, "utf8")) : await fetchOverpass();
const layer = buildOldTownLayer(json, new Date().toISOString());
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, JSON.stringify(layer));
const kb = (JSON.stringify(layer).length / 1024).toFixed(1);
console.log(`${layer.buildings.length} buildings, ${layer.streets.length} streets, ${layer.water.length} water -> ${kb} kB`);
