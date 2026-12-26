import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import express from "express";
import request from "supertest";
import { expect, it } from "vitest";
import { pagesInMemory } from "./pagesInMemory.js";

it("answers the pages from memory after the drive is gone, and leaves the rest alone", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "pages-"));
  await mkdir(path.join(dir, "assets"));
  await writeFile(path.join(dir, "index.html"), "<p>front</p>");
  await writeFile(path.join(dir, "assets/a.js"), "let a");
  const { handler, ready } = pagesInMemory(dir);
  expect(await ready).toBe(2);
  await rm(dir, { recursive: true });
  const app = express().use(handler).use((_request, response) => { response.status(418).end(); });

  expect((await request(app).get("/")).text).toBe("<p>front</p>");
  expect((await request(app).get("/ops")).text).toBe("<p>front</p>");
  const script = await request(app).get("/assets/a.js");
  expect(script.headers["content-type"]).toContain("javascript");
  expect((await request(app).get("/assets/missing.js")).status).toBe(418);
  expect((await request(app).get("/api/live-buses")).status).toBe(418);
  expect((await request(app).get("/%2e%2e/secret.txt")).status).toBe(418);
});
