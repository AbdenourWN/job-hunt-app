import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  // Some tests drive a real browser or build a PDF: a busy or small computer needs more than the usual 5 seconds and 1 second.
  test: { globalSetup: "./scripts/test-temp.ts", environment: "node", testTimeout: 30_000, hookTimeout: 60_000, expect: { poll: { timeout: 10_000 } } },
});
