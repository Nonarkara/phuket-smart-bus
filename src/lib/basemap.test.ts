// @vitest-environment jsdom

import L from "leaflet";
import { afterEach, describe, expect, it } from "vitest";
import { attachBasemap, readBasemap, SATELLITE, STREET } from "./basemap";

function mapOnPage() {
  const el = document.createElement("div");
  document.body.appendChild(el);
  const map = L.map(el, { center: [7.9, 98.3], zoom: 11 });
  return { el, map };
}
const tileUrls = (map: L.Map) => {
  const urls: string[] = [];
  map.eachLayer((l) => { if (l instanceof L.TileLayer) urls.push((l as L.TileLayer & { _url: string })._url); });
  return urls;
};

describe("base map toggle", () => {
  afterEach(() => { localStorage.clear(); document.body.innerHTML = ""; });

  it("opens on the street map, with a button that offers satellite", () => {
    const { el, map } = mapOnPage();
    attachBasemap(map);
    expect(tileUrls(map)).toEqual([STREET.url]);
    const button = el.querySelector<HTMLButtonElement>(".pksb-basemap__button")!;
    expect(button.textContent).toBe("Satellite");
    expect(button.getAttribute("aria-pressed")).toBe("false");
  });

  it("switches to satellite and back, and remembers the choice on this device", () => {
    const { el, map } = mapOnPage();
    attachBasemap(map, { streetClassName: "v2-basemap-tile" });
    const button = el.querySelector<HTMLButtonElement>(".pksb-basemap__button")!;
    button.click();
    expect(tileUrls(map)).toEqual([SATELLITE.url]);
    expect(button.textContent).toBe("Street map");
    expect(button.getAttribute("aria-pressed")).toBe("true");
    expect(localStorage.getItem("pksb:basemap")).toBe("satellite");
    expect(el.querySelector(".leaflet-tile-pane .v2-basemap-tile")).toBeNull(); // satellite is never toned
    expect(readBasemap()).toBe("satellite");
    button.click();
    expect(tileUrls(map)).toEqual([STREET.url]);
    expect(localStorage.getItem("pksb:basemap")).toBe("street");
  });

  it("a second map opens on the remembered choice", () => {
    localStorage.setItem("pksb:basemap", "satellite");
    const { map } = mapOnPage();
    attachBasemap(map);
    expect(tileUrls(map)).toEqual([SATELLITE.url]);
  });

  it("an unknown stored value is the street map, and cleanup removes the layer and the button", () => {
    localStorage.setItem("pksb:basemap", "hybrid");
    expect(readBasemap()).toBe("street");
    const { el, map } = mapOnPage();
    const detach = attachBasemap(map);
    detach();
    expect(tileUrls(map)).toEqual([]);
    expect(el.querySelector(".pksb-basemap")).toBeNull();
  });
});
