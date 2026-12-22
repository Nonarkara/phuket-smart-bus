/**
 * The base map: street by default, satellite on request.
 *
 * A street map is cleaner for most of the day; satellite is for the moments a
 * road, a pier or a car park has to be seen as it is. So the street map is the
 * default and the choice is the reader's, remembered on their own device only
 * (localStorage; nothing is sent anywhere).
 *
 * One module for every map on the site, because three of them are raw Leaflet
 * and one is react-leaflet, and four separate toggles would drift:
 * `attachBasemap(map)` adds the tile layer and the control to any Leaflet map.
 *
 * Satellite is Esri World Imagery. Its host is in the site's img-src policy and
 * the privacy notice names it. Imagery has no labels, so the app's own
 * overlays (stops, landmarks, routes) carry the names. If the provider ever
 * needs a key or changes its terms, change SATELLITE here and nowhere else.
 */
import L from "leaflet";

export type BasemapId = "street" | "satellite";

export const STREET = {
  url: "https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png",
  attribution: "© OpenStreetMap contributors",
  maxZoom: 19,
} as const;

export const SATELLITE = {
  url: "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
  attribution: "Tiles © Esri — Source: Esri, Maxar, Earthstar Geographics and the GIS User Community",
  maxZoom: 19,
} as const;

const KEY = "pksb:basemap";

export function readBasemap(): BasemapId {
  try {
    return localStorage.getItem(KEY) === "satellite" ? "satellite" : "street";
  } catch {
    return "street"; // storage blocked: the default, not an error
  }
}

function remember(id: BasemapId) {
  try {
    localStorage.setItem(KEY, id);
  } catch {
    /* the choice just lasts until the page closes */
  }
}

export type BasemapOptions = {
  /** Class put on the STREET tiles only (the ops wall tones them for a dark room). Satellite is never filtered. */
  streetClassName?: string;
  position?: L.ControlPosition;
  /** Put the choice in this element as a Street / Satellite pair, beside the
   *  map's other controls, instead of a Leaflet corner button. */
  host?: HTMLElement;
  /** The pair's words, when the page is not in English. */
  labels?: Record<BasemapId, string>;
};

/**
 * Add the base map and its toggle to a Leaflet map. Returns a cleanup that
 * removes both. The toggle is a real button: it names the map it would switch
 * TO, and `aria-pressed` says whether satellite is showing.
 */
export function attachBasemap(map: L.Map, options: BasemapOptions = {}): () => void {
  let current: BasemapId = readBasemap();
  let layer: L.TileLayer | null = null;
  let button: HTMLButtonElement | null = null;
  let pair: { id: BasemapId; el: HTMLButtonElement }[] = [];

  const draw = () => {
    layer?.remove();
    const spec = current === "satellite" ? SATELLITE : STREET;
    layer = L.tileLayer(spec.url, {
      attribution: spec.attribution,
      maxZoom: spec.maxZoom,
      className: current === "street" ? options.streetClassName : undefined,
    }).addTo(map);
    layer.bringToBack();
    for (const { id, el } of pair) el.setAttribute("aria-pressed", String(id === current));
    if (button) {
      button.textContent = current === "satellite" ? "Street map" : "Satellite";
      button.setAttribute("aria-pressed", String(current === "satellite"));
      button.setAttribute("aria-label", current === "satellite" ? "Switch to the street map" : "Switch to satellite imagery");
    }
  };

  if (options.host) {
    pair = (["street", "satellite"] as const).map((id) => {
      const el = L.DomUtil.create("button", "", options.host) as HTMLButtonElement;
      el.type = "button";
      el.textContent = options.labels?.[id] ?? (id === "street" ? "Street" : "Satellite");
      el.addEventListener("click", () => {
        if (current === id) return;
        current = id;
        remember(current);
        draw();
      });
      return { id, el };
    });
    draw();
    return () => {
      pair.forEach(({ el }) => el.remove());
      layer?.remove();
      layer = null;
    };
  }

  const Control = L.Control.extend({
    onAdd() {
      const box = L.DomUtil.create("div", "leaflet-bar pksb-basemap");
      button = L.DomUtil.create("button", "pksb-basemap__button", box) as HTMLButtonElement;
      button.type = "button";
      L.DomEvent.disableClickPropagation(box);
      L.DomEvent.on(button, "click", () => {
        current = current === "satellite" ? "street" : "satellite";
        remember(current);
        draw();
      });
      draw();
      return box;
    },
  });
  const control = new Control({ position: options.position ?? "bottomright" });
  control.addTo(map);
  if (!layer) draw();

  return () => {
    control.remove();
    layer?.remove();
    layer = null;
  };
}
