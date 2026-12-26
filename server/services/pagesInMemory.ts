import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import type { RequestHandler } from "express";

/**
 * The Studio's files live on a slow drive that other work can keep busy for
 * minutes, and a page then took more than 30 seconds to open. The built pages
 * are about 33 MB, so they are read once and answered from memory. A file not
 * read yet goes on to the next handler, which reads the drive.
 */
export function pagesInMemory(dir: string): { handler: RequestHandler; ready: Promise<number> } {
  const files = new Map<string, Buffer>();
  const load = async () => {
    const entries = await readdir(dir, { recursive: true, withFileTypes: true });
    for (const entry of entries) {
      if (!entry.isFile() || entry.name.startsWith(".")) continue;
      const file = path.join(entry.parentPath, entry.name);
      files.set(`/${path.relative(dir, file).split(path.sep).join("/")}`, await readFile(file));
    }
    return files.size;
  };
  const handler: RequestHandler = (request, response, next) => {
    // A request for part of a file is left to express.static, which knows how.
    if ((request.method !== "GET" && request.method !== "HEAD") || request.headers.range) return next();
    let name = request.path;
    try { name = decodeURIComponent(name); } catch { return next(); }
    // An address without a file ending is a page of the app.
    if (!name.startsWith("/api/") && !path.extname(name)) name = "/index.html";
    const body = files.get(name);
    if (!body) return next();
    response.set("cache-control", "public, max-age=0").type(path.extname(name)).send(body);
  };
  return { handler, ready: load().catch(() => files.size) };
}
