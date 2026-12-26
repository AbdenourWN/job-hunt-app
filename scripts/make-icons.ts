/**
 * Draws the logo, a briefcase as a constellation, and makes every icon file from it. Run it after changing the drawing:
 *
 *   npx tsx scripts/make-icons.ts
 *
 * There are three drawings, because thin lines and small stars disappear in a browser tab: the smaller the icon, the
 * fewer and thicker its parts. It draws them in a hidden browser, one already on this computer.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { chromium } from "playwright-core";
import { findBrowsers } from "@/apply/browsers";

const root = path.resolve(import.meta.dirname, "..");
type Dot = [x: number, y: number, r: number];

const dots = (all: Dot[], look: string) => `<g ${look}>${all.map(([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${r}"/>`).join("")}</g>`;
/** The bright star: four points, its sides curved in by `waist` (0 is a cross, 0.5 a diamond). */
function star(x: number, y: number, r: number, waist: number) {
  const w = r * waist;
  return `<path d="M${x} ${y - r}Q${x + w} ${y - w} ${x + r} ${y} ${x + w} ${y + w} ${x} ${y + r} ${x - w} ${y + w} ${x - r} ${y} ${x - w} ${y - w} ${x} ${y - r}Z" fill="#fde047"/>`;
}
function tile(sky: [string, string, string], edge: number, inside: string) {
  const stops = sky.map((c, i) => `<stop offset="${[0, 0.6, 1][i]}" stop-color="${c}"/>`).join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><defs><linearGradient id="sky" x1="0" y1="0" x2="1" y2="1">${stops}</linearGradient></defs><rect width="512" height="512" rx="116" fill="url(#sky)"/><rect x="${edge / 2}" y="${edge / 2}" width="${512 - edge}" height="${512 - edge}" rx="${116 - edge / 2}" fill="none" stroke="#fff" stroke-opacity=".18" stroke-width="${edge}"/>${inside}</svg>\n`;
}
const lines = (d: string, color: string, width: number) => `<path d="${d}" fill="none" stroke="${color}" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round"/>`;

const OUTLINE = "M100 206 188 200 200 118 316 112 326 196 412 206 400 388 112 396ZM188 200 326 196";
const large = tile(["#0b1033", "#2e1f7a", "#6d28d9"], 6, [
  dots([[70, 110, 7], [438, 74, 8], [256, 50, 5], [462, 250, 6], [48, 300, 6], [300, 462, 6]], 'fill="#fff" fill-opacity=".5"'),
  lines(OUTLINE, "#a5b4fc", 18),
  dots([[100, 206, 25], [188, 200, 18], [200, 118, 21], [326, 196, 18], [412, 206, 23], [400, 388, 21], [112, 396, 25]], 'fill="#fff"'),
  star(316, 112, 66, 0.14),
].join(""));
const medium = tile(["#171c5c", "#4326a8", "#7c3aed"], 14, [
  lines("M94 206 188 202 198 112H318L328 200 418 206 406 398 106 404ZM188 202 328 200", "#c3ccff", 28),
  dots([[94, 206, 34], [198, 112, 30], [418, 206, 32], [406, 398, 30], [106, 404, 34]], 'fill="#fff"'),
  star(322, 112, 98, 0.2),
].join(""));
// On a grid of 16: every edge falls on a whole pixel at that size.
const small = tile(["#232a80", "#4c2bbd", "#7c3aed"], 24, [
  `<path d="M96 192H416V416H96Z" fill="none" stroke="#fff" stroke-width="64" stroke-linejoin="round"/>`,
  lines("M176 176V112H288", "#fff", 48),
  star(336, 112, 116, 0.3),
].join(""));
const drawingFor = (size: number) => (size < 24 ? small : size < 64 ? medium : large);

/** The Windows installer's two pictures: a tall one beside its first and last page, a strip across the top of the others. */
const briefcase = (move: string) => `<g transform="${move}">${lines(OUTLINE, "#a5b4fc", 13)}${dots([[100, 206, 20], [188, 200, 14], [200, 118, 17], [326, 196, 14], [412, 206, 18], [400, 388, 17], [112, 396, 20]], 'fill="#fff"')}${star(316, 112, 72, 0.14)}</g>`;
/** Small stars, the same ones every time, away from the words and the logo. */
function sky(w: number, h: number, count: number, free: (x: number, y: number) => boolean) {
  let seed = 41;
  const next = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  let drawn = "";
  for (let n = 0; n < count; ) {
    const [x, y, r, light] = [next() * w, next() * h, 0.4 + next() * 0.8, 0.25 + next() * 0.55];
    if (!free(x, y)) continue;
    drawn += `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${r.toFixed(2)}" fill="#fff" opacity="${light.toFixed(2)}"/>`;
    n++;
  }
  return drawn;
}
const night = (id: string, to: string) => `<linearGradient id="${id}" ${to}><stop offset="0" stop-color="#0b1033"/><stop offset=".57" stop-color="#2e1f7a"/><stop offset="1" stop-color="#6d28d9"/></linearGradient>`;
const picture = (w: number, h: number, wide: number, inside: string) => `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${wide} ${(h * wide) / w}">${inside}</svg>`;
function side(w: number, h: number) {
  const tall = (h * 164) / w;
  const top = tall / 2 - 82; // of the logo and the words together
  const word = (y: number, size: number, color: string, weight: number, text: string) => `<text x="82" y="${top + y}" text-anchor="middle" fill="${color}" font-family="Segoe UI" font-size="${size}" font-weight="${weight}">${text}</text>`;
  return picture(w, h, 164, [
    `<defs>${night("n", 'x1="0" y1="0" x2=".55" y2="1"')}<radialGradient id="g"><stop offset="0" stop-color="#22d3ee" stop-opacity=".5"/><stop offset="1" stop-color="#22d3ee" stop-opacity="0"/></radialGradient></defs>`,
    `<rect width="164" height="${tall}" fill="url(#n)"/><ellipse cx="150" cy="${tall + 4}" rx="120" ry="90" fill="url(#g)"/>`,
    sky(164, tall, 46, (x, y) => x < 20 || x > 144 || y < top || y > top + 172),
    briefcase(`translate(16 ${top}) scale(.258)`),
    word(142, 21, "#fff", 600, "Job Hunt") + word(160, 9.5, "#c7d2fe", 400, "Find it. Tailor it. Track it."),
  ].join(""));
}
function strip(w: number, h: number) {
  const wide = (58 * w) / h; // as wide as the window: its words are the installer's own, over the left of it
  return picture(w, h, wide, [
    `<defs>${night("n", 'x1="0" y1="0" x2="1" y2="0"')}</defs><rect width="${wide}" height="58" fill="url(#n)"/>`,
    sky(wide, 55, 24, (x) => x > wide * 0.74 && x < wide - 66),
    briefcase(`translate(${wide - 60} 3) scale(.1)`),
    `<rect y="56" width="${wide}" height="2" fill="#22d3ee" opacity=".75"/>`,
  ].join(""));
}
/** Their sizes at each of Windows' screen scales, in dots per inch: a window grows with its font, not evenly. */
const SCALES: Record<number, [across: number, down: number]> = { 96: [7, 15], 120: [8, 20], 144: [10, 25], 168: [12, 30], 192: [13, 32] };

/** One picture inside an .ico file. Windows' older parts want plain pixels, bottom row first, except at 256. */
function plainPixels(size: number, rgba: Buffer) {
  const header = Buffer.alloc(40);
  header.writeUInt32LE(40, 0);
  header.writeInt32LE(size, 4);
  header.writeInt32LE(size * 2, 8); // the picture and its mask
  header.writeUInt16LE(1, 12);
  header.writeUInt16LE(32, 14);
  const pixels = Buffer.alloc(size * size * 4);
  const maskRow = Math.ceil(size / 32) * 4;
  const mask = Buffer.alloc(maskRow * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const from = (y * size + x) * 4;
      const row = size - 1 - y;
      const to = (row * size + x) * 4;
      pixels.set([rgba[from + 2], rgba[from + 1], rgba[from], rgba[from + 3]], to);
      if (rgba[from + 3] === 0) mask[row * maskRow + (x >> 3)] |= 0x80 >> (x & 7);
    }
  }
  return Buffer.concat([header, pixels, mask]);
}
function ico(pictures: { size: number; data: Buffer }[]) {
  const head = Buffer.alloc(6 + 16 * pictures.length);
  head.writeUInt16LE(1, 2);
  head.writeUInt16LE(pictures.length, 4);
  let at = head.length;
  pictures.forEach(({ size, data }, i) => {
    const entry = 6 + 16 * i;
    head.writeUInt8(size % 256, entry);
    head.writeUInt8(size % 256, entry + 1);
    head.writeUInt16LE(1, entry + 4);
    head.writeUInt16LE(32, entry + 6);
    head.writeUInt32LE(data.length, entry + 8);
    head.writeUInt32LE(at, entry + 12);
    at += data.length;
  });
  return Buffer.concat([head, ...pictures.map((p) => p.data)]);
}

async function main() {
  const [browser] = findBrowsers();
  if (!browser) throw new Error("This needs a Chromium browser on this computer, such as Chrome or Brave.");
  const hidden = await chromium.launch({ executablePath: browser.exe, headless: true });
  try {
    const page = await hidden.newPage();
    const render = async (drawing: string, w: number, h: number) => {
      const made = await page.evaluate(async ([svg, w, h]) => {
        const picture = new Image(w, h);
        picture.src = `data:image/svg+xml,${encodeURIComponent(svg)}`;
        await picture.decode();
        const canvas = Object.assign(document.createElement("canvas"), { width: w, height: h });
        const pen = canvas.getContext("2d")!;
        pen.drawImage(picture, 0, 0, w, h);
        return { png: canvas.toDataURL("image/png").split(",")[1], rgba: Array.from(pen.getImageData(0, 0, w, h).data) };
      }, [drawing, w, h] as const);
      return { png: Buffer.from(made.png, "base64"), rgba: Buffer.from(made.rgba) };
    };
    const draw = (size: number) => render(drawingFor(size), size, size);
    const icoOf = async (sizes: number[]) => {
      const pictures = [];
      for (const size of sizes) {
        const { png, rgba } = await draw(size);
        pictures.push({ size, data: size === 256 ? png : plainPixels(size, rgba) });
      }
      return ico(pictures);
    };
    const save = (file: string, data: string | Buffer) => {
      mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
      writeFileSync(path.join(root, file), data);
      console.log(`${file}, ${Math.ceil(Buffer.byteLength(data) / 1024)} KB`);
    };
    // The app itself: the logo on its pages, the browser tab and the pop-ups.
    save("public/logo.svg", large);
    save("public/logo-small.svg", medium);
    save("public/icon.png", (await draw(256)).png);
    save("src/app/favicon.ico", await icoOf([16, 32, 48]));
    // The desktop program: Windows takes one file with every size, Linux one picture per size.
    save("desktop/icon/icon.ico", await icoOf([16, 20, 24, 32, 40, 48, 64, 128, 256]));
    for (const size of [16, 24, 32, 48, 64, 128, 256, 512]) save(`desktop/icon/linux/${size}x${size}.png`, (await draw(size)).png);
    // The installer's pictures. 109 by 193 and 332 by 35 are its own units: a quarter of a letter across, an eighth down.
    for (const [dpi, [across, down]] of Object.entries(SCALES)) {
      const [w, h] = [Math.ceil((109 * across) / 4), Math.ceil((193 * down) / 8)];
      save(`desktop/icon/setup/side-${dpi}.png`, (await render(side(w, h), w, h)).png);
      const [wide, high] = [Math.ceil((332 * across) / 4), Math.ceil((35 * down) / 8)];
      save(`desktop/icon/setup/top-${dpi}.png`, (await render(strip(wide, high), wide, high)).png);
    }
  } finally {
    await hidden.close();
  }
}
void main();
