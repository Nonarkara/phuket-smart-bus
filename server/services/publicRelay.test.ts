import express from "express";
import request from "supertest";
import { RELAYED_PATHS, relayFromPublicSite } from "./publicRelay.js";

function appWith(fetchImpl: typeof fetch) {
  const app = express();
  app.get(RELAYED_PATHS, relayFromPublicSite(fetchImpl));
  return app;
}

describe("relay from the public site", () => {
  it("asks the public site for the same path and query, and passes the answer on", async () => {
    const asked: string[] = [];
    const app = appWith(async (url) => {
      asked.push(String(url));
      return new Response('{"ok":true}', { status: 200, headers: { "content-type": "application/json", "set-cookie": "a=b" } });
    });
    const response = await request(app).get("/api/collect/week?from=2026-12-20&days=7");

    expect(asked).toEqual(["https://bus.nonarkara.org/api/collect/week?from=2026-12-20&days=7"]);
    expect(response.status).toBe(200);
    expect(response.body).toEqual({ ok: true });
    expect(response.headers["set-cookie"]).toBeUndefined();
  });

  it("keeps the public site's own error status", async () => {
    const app = appWith(async () => new Response("{}", { status: 429, headers: { "retry-after": "60" } }));
    const response = await request(app).get("/api/research/pace");

    expect(response.status).toBe(429);
    expect(response.headers["retry-after"]).toBe("60");
  });

  it("says so when the public site does not answer, and invents no buses", async () => {
    const app = appWith(async () => { throw new Error("offline"); });
    const response = await request(app).get("/api/live-buses");

    expect(response.status).toBe(502);
    expect(response.body).toMatchObject({ status: "upstream_error", vehicles: [] });
  });

  it("does not relay the collector's write path", async () => {
    const app = appWith(async () => new Response("{}"));

    expect((await request(app).get("/api/collect/tick")).status).toBe(404);
    expect((await request(app).post("/api/live-buses")).status).toBe(404);
  });
});
