/** Works a Windows installer the way a person does, on a desktop no screen shows (drive.ps1): for test-pages.mjs. */
import { spawn } from "node:child_process";
import path from "node:path";
import readline from "node:readline";

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function hiddenDesktop() {
  const ps = spawn("powershell.exe", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", path.join(import.meta.dirname, "drive.ps1")], { stdio: ["pipe", "pipe", "inherit"], windowsHide: true });
  const lines = readline.createInterface({ input: ps.stdout })[Symbol.asyncIterator]();
  const next = async () => {
    const { value, done } = await lines.next();
    if (done) throw new Error("the hidden desktop closed");
    return JSON.parse(value);
  };
  await next();
  const ask = async (command) => {
    ps.stdin.write(`${JSON.stringify(command).replace(/[^\x20-\x7e]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`)}\n`);
    const { said, why } = await next();
    if (why) throw new Error(`${command.do}: ${why}`);
    return said;
  };

  /** Without the mark for the letter that Alt presses. */
  const plain = (t) => t.replace(/&(?!&)/g, "");
  const windows = () => ask({ do: "windows" });
  /** Everything visible in the newest window: its title and its parts. */
  async function look() {
    const [top] = await windows();
    if (!top) return null;
    const parts = (await ask({ do: "inside", hwnd: top.hwnd })).filter((p) => p.visible);
    return { ...top, title: top.text, parts, says: parts.map((p) => plain(p.text)).filter(Boolean).join("\n") };
  }
  async function until(ok, what, ms = 60_000) {
    for (const end = Date.now() + ms; Date.now() < end; await sleep(200)) {
      const seen = await look().catch(() => null);
      const got = await ok(seen);
      if (got) return seen ?? true;
    }
    const seen = await look().catch(() => null);
    throw new Error(`waited for ${what}, but there is ${seen ? `"${seen.title}": ${seen.says}` : "no window"}`);
  }
  const part = (seen, name) => seen.parts.find((p) => (p.cls === "Button" || p.cls === "Edit") && (typeof name === "number" ? p.id === name : plain(p.text) === name));
  return {
    start: (exe, args = "") => ask({ do: "start", line: `"${exe}" ${args}`.trim() }),
    ended: () => ask({ do: "ended" }),
    look,
    until,
    /** Waits until the window says this. */
    page: (text, ms) => until((s) => s?.says.includes(text), `"${text}"`, ms),
    async click(name) {
      const seen = await until((s) => s && part(s, name)?.enabled, `the button ${name}`);
      await ask({ do: "click", hwnd: part(seen, name).hwnd });
      await sleep(250);
    },
    button: async (name) => part(await look(), name),
    async type(text) {
      const seen = await look();
      await ask({ do: "type", hwnd: seen.parts.find((p) => p.cls === "Edit").hwnd, text });
      await sleep(250);
    },
    gone: (ms) => until((s) => s === null, "the window to close", ms),
    async shot(file) {
      const top = await look();
      await sleep(150);
      return ask({ do: "shot", hwnd: top.hwnd, file });
    },
    async stop() {
      ps.stdin.end();
      await new Promise((r) => ps.once("exit", r));
    },
  };
}
