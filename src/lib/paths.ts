/**
 * Base-aware client paths.
 *
 * Vite serves this project at `/` locally and `/phuket-smart-bus/` on
 * GitHub Pages. Keeping that difference here prevents navigation links and
 * route checks from silently leaving the deployed app.
 */
const viteBase = import.meta.env.BASE_URL || "/";
const basePath = viteBase === "/" ? "" : viteBase.replace(/\/$/, "");

export function appPath(path = "/"): string {
  const normalized = path.startsWith("/") ? path : `/${path}`;
  if (normalized === "/") return `${basePath}/` || "/";
  return `${basePath}${normalized}`;
}

/** The research site answers on its short name and on its first one. */
export const isToolkitHost = (host: string) => host === "usdot.nonarkara.org" || host === "depa-usdot.nonarkara.org";

/** Hosts whose "/" is the research site: its two names, its preview, and the same on the Studio. */
export const isToolkitFrontDoor = (host: string) => isToolkitHost(host)
  || host === "depa-usdot-nonarkara-org.phuket-smart-bus.pages.dev" || /^(depa-)?usdot\.localhost$/.test(host);

/** The public research gate runs on the bus hostname. */
export function researchPath(path: string): string {
  if (typeof window !== "undefined" && isToolkitHost(window.location.hostname)) {
    return `https://bus.nonarkara.org${path}`;
  }
  return appPath(path);
}

export function routePath(pathname: string): string {
  if (!basePath) return pathname;
  if (pathname === basePath) return "/";
  if (pathname.startsWith(`${basePath}/`)) return pathname.slice(basePath.length);
  return pathname;
}

/** Pages retired 2026-12-24 and where their readers go now. Null = not retired. */
export function retiredTarget(pathname: string, search: string): string | null {
  const path = routePath(pathname);
  if (/^\/(capacity|plan)(\/|$)/.test(path)) return appPath("/opsim");
  const params = new URLSearchParams(search);
  // The research panel in the old frame, with an unlabelled simulated day beside it. Retired 2026-12-27.
  if (/^\/v2\/?$/.test(path) && params.get("view") === "toolkit") return appPath("/toolkit");
  // Until 2026-12-29 one recorded day was /research itself. The findings are there now.
  if (path === "/research" && (params.has("date") || params.has("line"))) return `${appPath("/research/day")}${search}`;
  // Until 2026-12-26 the replay was a mode of /ops. It is a page of the simulator now.
  const insights = path === "/v2" && params.get("view") === "insights";
  if (insights || /^\/ops(\/|$)/.test(path)) {
    if (params.has("demo")) return `${appPath("/opsim/replay")}?demo=${encodeURIComponent(params.get("demo")!)}`;
    if (params.get("source") === "sim") return appPath("/opsim/replay");
    if (insights) return appPath("/ops");
  }
  return null;
}
