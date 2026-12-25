import { NextRequest } from "next/server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { applyMigrations, openDb, type AppDb } from "@/db/client";
import { isLocalHost } from "@/lib/local-host";
import { proxy } from "./proxy";

const cache = globalThis as { jobHuntDb?: AppDb };
const ask = (path: string, host = "127.0.0.1:3000") => proxy(new NextRequest(`http://127.0.0.1:3000${path}`, { headers: { host } }));

beforeAll(() => {
  cache.jobHuntDb = openDb(":memory:");
  applyMigrations(cache.jobHuntDb);
});
afterAll(() => {
  delete cache.jobHuntDb;
});

describe("the address a request was made to", () => {
  it("is this computer's own, with any port", () => {
    for (const host of ["127.0.0.1", "127.0.0.1:3000", "localhost:3100", "LOCALHOST", "[::1]:3000"]) expect(isLocalHost(host), host).toBe(true);
  });

  it("is refused when it's any other name, or one made to look like it", () => {
    for (const host of [null, "", "evil.example", "evil.example:3000", "localhost.evil.example", "127.0.0.1.evil.example:3000", "evil.example#localhost", "192.168.1.20:3000", "0.0.0.0:3000"]) {
      expect(isLocalHost(host), String(host)).toBe(false);
    }
  });
});

describe("the proxy", () => {
  it("refuses another address on every path, the wizard, the API and images included", () => {
    for (const path of ["/", "/setup", "/api/runs", "/settings", "/logo.png"]) expect(ask(path, "evil.example:3000").status, path).toBe(403);
  });

  it("leads to the wizard until setup is finished, and leaves the wizard and the API open", () => {
    expect(ask("/settings").headers.get("location")).toBe("http://127.0.0.1:3000/setup");
    for (const path of ["/setup", "/api/runs", "/logo.png"]) expect(ask(path).headers.get("location"), path).toBeNull();
  });
});
