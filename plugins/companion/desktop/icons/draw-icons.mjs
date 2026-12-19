// Draws the shell's icons as PNG files beside this script: the window and dock icon, the tray icon for Windows and
// Linux, and the black template image the Mac menu bar tints itself. Run it with plain Node to make them again:
//   node plugins/companion/desktop/icons/draw-icons.mjs
import { writeFileSync } from "node:fs";
import { deflateSync, crc32 } from "node:zlib";

const FOLDER = new URL("./", import.meta.url);
const ACCENT = [0x39, 0x37, 0x96];
const WHITE = [0xff, 0xff, 0xff];
const BLACK = [0, 0, 0];
const SAMPLES = 4;

const distance = (x, y) => Math.hypot(x - 0.5, y - 0.5);

function insideRoundedSquare(x, y, margin, radius) {
  const dx = Math.max(Math.abs(x - 0.5) - (0.5 - margin - radius), 0);
  const dy = Math.max(Math.abs(y - 0.5) - (0.5 - margin - radius), 0);
  return Math.hypot(dx, dy) <= radius;
}

const insideMark = (x, y, ring, width, dot) => Math.abs(distance(x, y) - ring) <= width / 2 || distance(x, y) <= dot;

// A ring with a dot inside, white on a rounded square of the page's accent colour.
const colouredIcon = (x, y) => {
  if (!insideRoundedSquare(x, y, 0.04, 0.22)) return undefined;
  return insideMark(x, y, 0.25, 0.13, 0.09) ? WHITE : ACCENT;
};

// The same ring and dot alone, black, as a template image wants.
const templateIcon = (x, y) => (insideMark(x, y, 0.34, 0.16, 0.13) ? BLACK : undefined);

function pixel(shape, size, column, row) {
  const sum = [0, 0, 0, 0];
  for (let index = 0; index < SAMPLES * SAMPLES; index += 1) {
    const x = (column + ((index % SAMPLES) + 0.5) / SAMPLES) / size;
    const y = (row + (Math.floor(index / SAMPLES) + 0.5) / SAMPLES) / size;
    const colour = shape(x, y);
    if (colour === undefined) continue;
    colour.forEach((value, channel) => (sum[channel] += value));
    sum[3] += 255;
  }
  const covered = sum[3] / 255;
  return covered === 0 ? [0, 0, 0, 0] : [...sum.slice(0, 3).map((value) => Math.round(value / covered)), Math.round(sum[3] / (SAMPLES * SAMPLES))];
}

function chunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const typed = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const check = Buffer.alloc(4);
  check.writeUInt32BE(crc32(typed));
  return Buffer.concat([length, typed, check]);
}

function png(shape, size) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header.set([8, 6, 0, 0, 0], 8);
  const rows = [];
  for (let row = 0; row < size; row += 1) {
    rows.push(Buffer.from([0, ...Array.from({ length: size }, (_, column) => pixel(shape, size, column, row)).flat()]));
  }
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  return Buffer.concat([signature, chunk("IHDR", header), chunk("IDAT", deflateSync(Buffer.concat(rows))), chunk("IEND", Buffer.alloc(0))]);
}

const ICONS = [
  ["icon.png", colouredIcon, 256],
  ["tray.png", colouredIcon, 16],
  ["tray@2x.png", colouredIcon, 32],
  ["trayTemplate.png", templateIcon, 16],
  ["trayTemplate@2x.png", templateIcon, 32],
];

for (const [name, shape, size] of ICONS) writeFileSync(new URL(name, FOLDER), png(shape, size));
