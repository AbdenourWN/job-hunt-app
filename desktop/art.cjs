/* eslint-disable @typescript-eslint/no-require-imports -- electron-builder loads this file this way */
/** Turns the installer's pictures (icon/setup, made by scripts/make-icons.ts) into BMP files, the only kind it can show. */
const fs = require("node:fs");
const path = require("node:path");
const zlib = require("node:zlib");

/** A PNG with 8 bits a colour, as a browser writes it: its size and its red, green, blue, alpha bytes. */
function readPng(file) {
  const data = fs.readFileSync(file);
  const packed = [];
  let [w, h] = [0, 0];
  for (let at = 8; at < data.length; ) {
    const size = data.readUInt32BE(at);
    const name = data.toString("latin1", at + 4, at + 8);
    const body = data.subarray(at + 8, at + 8 + size);
    if (name === "IHDR") {
      [w, h] = [body.readUInt32BE(0), body.readUInt32BE(4)];
      if (body[8] !== 8 || body[9] !== 6 || body[12] !== 0) throw new Error(`${file} isn't the usual kind of PNG`);
    } else if (name === "IDAT") packed.push(body);
    at += size + 12;
  }
  const raw = zlib.inflateSync(Buffer.concat(packed));
  const row = w * 4;
  const out = Buffer.alloc(row * h);
  for (let y = 0; y < h; y++) {
    const how = raw[y * (row + 1)];
    for (let x = 0; x < row; x++) {
      const left = x >= 4 ? out[y * row + x - 4] : 0;
      const up = y ? out[(y - 1) * row + x] : 0;
      const corner = x >= 4 && y ? out[(y - 1) * row + x - 4] : 0;
      const guess = left + up - corner;
      const [a, b, c] = [Math.abs(guess - left), Math.abs(guess - up), Math.abs(guess - corner)];
      const add = [0, left, up, (left + up) >> 1, a <= b && a <= c ? left : b <= c ? up : corner][how];
      out[y * row + x] = raw[y * (row + 1) + 1 + x] + add;
    }
  }
  return { w, h, rgba: out };
}

function bmpOf({ w, h, rgba }) {
  const row = Math.ceil((w * 3) / 4) * 4;
  const out = Buffer.alloc(54 + row * h);
  out.write("BM");
  out.writeUInt32LE(out.length, 2);
  out.writeUInt32LE(54, 10);
  out.writeUInt32LE(40, 14);
  out.writeInt32LE(w, 18);
  out.writeInt32LE(h, 22);
  out.writeUInt16LE(1, 26);
  out.writeUInt16LE(24, 28);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) for (let c = 0; c < 3; c++) out[54 + (h - 1 - y) * row + x * 3 + c] = rgba[(y * w + x) * 4 + 2 - c];
  return out;
}

exports.makeArt = () => {
  const from = path.join(__dirname, "icon", "setup");
  const to = path.join(__dirname, "out", "art");
  fs.mkdirSync(to, { recursive: true });
  for (const f of fs.readdirSync(from)) fs.writeFileSync(path.join(to, f.replace(/png$/, "bmp")), bmpOf(readPng(path.join(from, f))));
};
