import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { applyPort, browserStatus } from "./browser";

// A fake debugging port answering as the browser with this address; no browser needed.
const ADDRESS = "/devtools/browser/11111111-2222-3333-4444-555555555555";
let server: Server;
let port = 0;
let profile = "";

beforeAll(async () => {
  server = createServer((_, res) => res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ Browser: "Chrome/157.0.0.0", webSocketDebuggerUrl: `ws://127.0.0.1:${port}${ADDRESS}` })));
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  port = (server.address() as { port: number }).port;
  profile = mkdtempSync(path.join(os.tmpdir(), "job-hunt-test-profile-"));
});

afterAll(() => {
  server.close();
  rmSync(profile, { recursive: true, force: true });
});

const wrote = (text: string) => writeFileSync(path.join(profile, "DevToolsActivePort"), text);

describe("the apply browser's port", () => {
  it("is none before the browser ever wrote one", async () => {
    expect(applyPort(profile)).toBeNull();
    expect(await browserStatus(undefined, profile)).toEqual({ running: false, port: null, version: null });
  });

  it("is the one the browser wrote in its profile, when the browser there is the one that wrote it", async () => {
    wrote(`${port}\n${ADDRESS}`);
    expect(applyPort(profile)).toBe(port);
    expect(await browserStatus(undefined, profile)).toEqual({ running: true, port, version: "Chrome/157.0.0.0" });
  });

  it("isn't another browser that took the port after the browser closed", async () => {
    wrote(`${port}\n/devtools/browser/99999999-0000-0000-0000-000000000000`);
    expect((await browserStatus(undefined, profile)).running).toBe(false);
  });

  it("is closed when nothing answers on the port the browser wrote", async () => {
    const closed = createServer();
    await new Promise<void>((r) => closed.listen(0, "127.0.0.1", r));
    const gone = (closed.address() as { port: number }).port;
    await new Promise((r) => closed.close(r));
    wrote(`${gone}\n${ADDRESS}`);
    expect((await browserStatus(undefined, profile)).running).toBe(false);
  });
});
