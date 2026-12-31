// Draws a can's artwork from a few lines of content/projects.json:
//
//   "can": { "layout": "badge", "colors": ["#f3ead7", "#1f5b3f"], "font": "script" }
//
// The result is one SVG of the whole way round the can (see scripts/lib/wrap.mjs
// for its measures): the front in the middle of the left half, and on the back
// the "ingredients" panel with the QR code. All lettering is turned into
// outlines here, from the fonts in fonts/, so the picture looks the same on
// every computer and needs no font installed.
//
// To add a layout, write a function like the ones below and add it to LAYOUTS.
// A layout gets the tools in `kit` and returns SVG for the whole wrap; the
// back panel is laid over it afterwards.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import opentype from 'opentype.js';
import qrcode from 'qrcode-generator';
import { BAND, SILVER_INK, WRAP } from './wrap.mjs';

/** Raised whenever a layout draws differently, so every can is printed again. */
export const ART_VERSION = 2;

const fontDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'fonts');

/** The lettering a can may use, by the name content/projects.json gives it. All open fonts: see fonts/README.md. */
export const FONTS = {
  poster: { file: 'Anton.ttf', caps: true },
  tall: { file: 'BebasNeue.ttf', caps: true },
  sans: { file: 'Inter-800.ttf' },
  wide: { file: 'Archivo-ExpandedBlackItalic.ttf' },
  serif: { file: 'Fraunces-BlackItalic.ttf' },
  display: { file: 'DMSerifDisplay.ttf' },
  script: { file: 'Pacifico.ttf' },
  slab: { file: 'AlfaSlabOne.ttf' },
  round: { file: 'Fredoka-Bold.ttf' },
  hand: { file: 'Caveat-Bold.ttf' },
  mono: { file: 'SpaceMono-Bold.ttf' },
  // Not for can fronts: the machine's sign and the neon tubes.
  sign: { file: 'Archivo-ExpandedBlackItalic.ttf' },
};
/** The small print: the back panel and the machine's plate. */
const TEXT = { regular: 'Inter-400.ttf', medium: 'Inter-500.ttf', bold: 'Inter-700.ttf' };

const loaded = new Map();
export function font(file) {
  if (!loaded.has(file)) {
    const data = fs.readFileSync(path.join(fontDir, file));
    loaded.set(file, opentype.parse(data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength)));
  }
  return loaded.get(file);
}
const fontOf = (key) => font(FONTS[key]?.file ?? TEXT[key] ?? key);

/** The characters of `text` that the lettering `key` has no shape for. */
export function canSet(key, text) {
  const f = key === 'sans' ? font(TEXT.regular) : fontOf(key);
  return [...new Set([...String(text)].filter((c) => !/\s/.test(c) && f.charToGlyphIndex(c) === 0))];
}

// ---- colour ----

/** "#rrggbb", "silver" (silver ink) or, for a ground, "metal" (nothing printed). Undefined if it is none of these. */
export function parseColour(value, ground = false) {
  if (typeof value !== 'string') return undefined;
  const v = value.trim().toLowerCase();
  if (v === 'silver') return SILVER_INK;
  if (v === 'metal') return ground ? 'none' : undefined;
  if (/^#[0-9a-f]{6}$/.test(v)) return v === SILVER_INK ? '#9a9da1' : v;
  if (/^#[0-9a-f]{3}$/.test(v)) return '#' + [...v.slice(1)].map((c) => c + c).join('');
  return undefined;
}
const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const hex = (c) => '#' + c.map((v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, '0')).join('');
/** `a` taken `t` of the way to `b`. */
export const mix = (a, b, t) => hex(rgb(a).map((v, i) => v + (rgb(b)[i] - v) * t));
const luminance = (c) => {
  const [r, g, b] = rgb(c).map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a, b) => (Math.max(luminance(a), luminance(b)) + 0.05) / (Math.min(luminance(a), luminance(b)) + 0.05);
/** Bare aluminium, for working out what reads on it. */
const METAL = '#b9bcc0';
const CREAM = '#fbf5e6';
const INK = '#1c1a18';
/** Whichever of `options` reads best on `on`. */
const readable = (on, ...options) => options.filter(Boolean).sort((a, b) => contrast(b, on) - contrast(a, on))[0];

// ---- numbers ----

const n = (v) => String(Math.round(v * 10) / 10);
function seeded(text) {
  let h = 2166136261;
  for (const c of text) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return () => {
    h |= 0;
    h = (h + 0x6d2b79f5) | 0;
    let t = Math.imul(h ^ (h >>> 15), 1 | h);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---- lettering, as outlines ----

/** The outline of one line of text with its left end of the baseline at 0, 0, and how wide it is. `spacing` is extra space after each letter, in em. */
function outline(key, text, size, spacing = 0) {
  const f = fontOf(key);
  const scale = size / f.unitsPerEm;
  const glyphs = f.stringToGlyphs(text);
  let x = 0;
  let d = '';
  glyphs.forEach((glyph, i) => {
    d += glyph.getPath(x, 0, size).toPathData(1);
    x += (glyph.advanceWidth ?? 0) * scale + spacing * size;
    if (i < glyphs.length - 1) x += f.getKerningValue(glyph, glyphs[i + 1]) * scale;
  });
  return { d, width: Math.max(0, x - spacing * size) };
}
const widthOf = (key, text, size, spacing = 0) => outline(key, text, size, spacing).width;
/** Height of a capital letter as a share of the size. */
const capOf = (key) => {
  const f = fontOf(key);
  return (f.tables.os2?.sCapHeight || f.ascender * 0.7) / f.unitsPerEm;
};
/** The largest size, up to `most`, at which `text` is no wider than `width`. */
const fit = (key, text, width, most, spacing = 0) => Math.min(most, (most * width) / Math.max(1, widthOf(key, text, most, spacing)));

/**
 * One line of text as a path. `x` is its middle (or its start or end, by `anchor`), `y` its baseline.
 * `rotate` turns it about that point, degrees clockwise.
 */
function text(key, string, { x, y, size, fill, anchor = 'middle', spacing = 0, rotate = 0, stroke, strokeWidth }) {
  const made = outline(key, string, size, spacing);
  const dx = anchor === 'middle' ? -made.width / 2 : anchor === 'end' ? -made.width : 0;
  const turn = rotate ? ` rotate(${n(rotate)})` : '';
  const edge = stroke ? ` stroke="${stroke}" stroke-width="${n(strokeWidth)}" stroke-linejoin="round" paint-order="stroke"` : '';
  return `<path transform="translate(${n(x)} ${n(y)})${turn} translate(${n(dx)} 0)" d="${made.d}" fill="${fill}"${edge}/>`;
}

/** Text along a circle: over the top of it, or along the bottom (tops toward the middle). */
function arcText(key, string, { cx, cy, r, size, fill, spacing = 0.1, side = 'top' }) {
  const f = fontOf(key);
  const scale = size / f.unitsPerEm;
  const glyphs = f.stringToGlyphs(string);
  const widths = glyphs.map((g) => (g.advanceWidth ?? 0) * scale + spacing * size);
  const total = widths.reduce((a, b) => a + b, 0) - spacing * size;
  let at = -total / 2;
  let out = '';
  glyphs.forEach((glyph, i) => {
    const mid = at + ((glyph.advanceWidth ?? 0) * scale) / 2;
    const phi = mid / r;
    const deg = (phi * 180) / Math.PI;
    const px = cx + r * Math.sin(phi);
    const py = side === 'top' ? cy - r * Math.cos(phi) : cy + r * Math.cos(phi);
    const d = glyph.getPath((-(glyph.advanceWidth ?? 0) * scale) / 2, 0, size).toPathData(1);
    if (d) out += `<path transform="translate(${n(px)} ${n(py)}) rotate(${n(side === 'top' ? deg : -deg)})" d="${d}" fill="${fill}"/>`;
    at += widths[i];
  });
  return out;
}

/** Words shared between at most `most` lines, as evenly as they go. */
function lines(string, most) {
  const words = string.split(/\s+/).filter(Boolean);
  if (words.length <= most) return words;
  const target = string.length / most;
  const out = [];
  let line = '';
  for (const word of words) {
    if (line && out.length < most - 1 && (line + ' ' + word).length > target + 2) {
      out.push(line);
      line = word;
    } else line = line ? `${line} ${word}` : word;
  }
  out.push(line);
  return out;
}

/** Breaks text so no line is wider than `width`. */
function wrap(key, string, size, width) {
  const out = [];
  let line = '';
  for (const word of string.split(/\s+/).filter(Boolean)) {
    const next = line ? `${line} ${word}` : word;
    if (line && widthOf(key, next, size) > width) {
      out.push(line);
      line = word;
    } else line = next;
  }
  if (line) out.push(line);
  return out;
}

/**
 * A block of lines, each as large as fits `width` (so a short word is set larger than a long one),
 * centred on `x`, `y`. Returns the SVG and where the block ends.
 */
function stack(key, rows, { x, y, width, height, most, gap = 0.16, fill, anchor = 'middle', even = false }) {
  const cap = capOf(key);
  let sizes = rows.map((row) => fit(key, row, width, most));
  if (even) sizes = sizes.map(() => Math.min(...sizes));
  const tall = () => sizes.reduce((sum, s, i) => sum + s * cap + (i ? s * gap : 0), 0);
  const over = tall() / height;
  if (over > 1) sizes = sizes.map((s) => s / over);
  let at = y - tall() / 2;
  let out = '';
  rows.forEach((row, i) => {
    if (i) at += sizes[i] * gap;
    at += sizes[i] * cap;
    out += text(key, row, { x, y: at, size: sizes[i], fill, anchor });
  });
  return { svg: out, top: y - tall() / 2, bottom: at, sizes };
}

/** The category, in small spaced capitals. */
const small = (string, o) => text('bold', string.toUpperCase(), { size: 34, spacing: 0.14, ...o, ...(o.width ? { size: fit('bold', string.toUpperCase(), o.width, o.size ?? 34, 0.14) } : {}) });

// ---- shapes ----

const W = WRAP.width;
const H = WRAP.height;
const FX = WRAP.front;
const BX = W - FX;

const rect = (x, y, w, h, fill, rx = 0) => `<rect x="${n(x)}" y="${n(y)}" width="${n(w)}" height="${n(h)}"${rx ? ` rx="${n(rx)}"` : ''} fill="${fill}"/>`;
const circle = (cx, cy, r, fill) => `<circle cx="${n(cx)}" cy="${n(cy)}" r="${n(r)}" fill="${fill}"/>`;
const ring = (cx, cy, r, stroke, width) => `<circle cx="${n(cx)}" cy="${n(cy)}" r="${n(r)}" fill="none" stroke="${stroke}" stroke-width="${n(width)}"/>`;
const poly = (points, fill) => `<path d="M${points.map(([x, y]) => `${n(x)} ${n(y)}`).join('L')}Z" fill="${fill}"/>`;
/** A band all the way round the can. */
const band = (y, h, fill) => rect(0, y, W, h, fill);
const ground = (fill) => (fill === 'none' ? '' : rect(0, 0, W, H, fill));
/** What a colour is seen against when the ground is bare metal. */
const seen = (c) => (c === 'none' ? METAL : c);

/**
 * A line of hills, waves or roofs all the way round the can, filled down to the bottom.
 * `shape(u)` gives the height at `u` (0 to 1 round the can) and must come back to where it started.
 */
function ridge(base, shape, fill, steps = 240) {
  let d = `M0 ${H}`;
  for (let i = 0; i <= steps; i++) d += `L${n((i / steps) * W)} ${n(base - shape(i / steps))}`;
  return `<path d="${d}L${W} ${H}Z" fill="${fill}"/>`;
}

// ---- small pictures ----
// Each is drawn in a square from -50 to 50, in the can's colours: `a` the main one, `b` a second, `g` the ground behind it.

export const MOTIFS = {
  moon: ({ a, b, g }) => circle(0, 0, 36, a) + circle(14, -10, 31, g) + [[-34, -34, 4], [30, 26, 5], [38, -30, 3], [-8, 40, 3]].map(([x, y, r]) => star(x, y, r * 1.8, b)).join(''),
  bus: ({ a, b, g }) =>
    rect(-34, -40, 68, 74, a, 12) +
    rect(-27, -31, 54, 12, g, 3) +
    rect(-27, -14, 54, 26, b, 5) +
    rect(-1.5, -14, 3, 26, a) +
    circle(-22, 23, 5, b) +
    circle(22, 23, 5, b) +
    rect(-12, 19, 24, 7, g, 2) +
    rect(-30, 34, 14, 10, g, 3) +
    rect(16, 34, 14, 10, g, 3) +
    rect(-42, -18, 7, 14, a, 3) +
    rect(35, -18, 7, 14, a, 3),
  pepper: ({ a, b }) =>
    `<path d="M-6 -26C10 -34 30 -22 30 0C30 26 8 44 -26 44C-34 44 -36 38 -28 36C-8 32 -2 18 -6 0C-8 -10 -12 -20 -6 -26Z" fill="${a}"/>` +
    `<path d="M-8 -24C-4 -32 10 -34 18 -28C10 -30 2 -28 -4 -20Z" fill="${b}"/>` +
    `<path d="M4 -30C2 -40 6 -46 14 -48L16 -42C12 -40 10 -36 11 -30Z" fill="${b}"/>` +
    `<path d="M14 -8C18 4 14 20 2 30C16 24 24 10 22 -4Z" fill="${mix(a, '#ffffff', 0.35)}"/>`,
  lighthouse: ({ a, b, g }) =>
    poly([[-16, 40], [-10, -14], [10, -14], [16, 40]], a) +
    poly([[-13.5, 18], [-12.2, 6], [12.2, 6], [13.5, 18]], b) +
    poly([[-11.4, -4], [-10.4, -13], [10.4, -13], [11.4, -4]], b) +
    rect(-13, -18, 26, 5, a) +
    rect(-8, -30, 16, 12, b) +
    poly([[-11, -30], [0, -41], [11, -30]], a) +
    poly([[10, -27], [48, -40], [48, -14]], mix(b, g, 0.45)) +
    poly([[-10, -27], [-48, -40], [-48, -14]], mix(b, g, 0.45)) +
    rect(-4, 28, 8, 12, g, 4) +
    rect(-30, 40, 60, 6, a, 3),
  radio: ({ a, b, g }) =>
    rect(-40, -18, 80, 56, a, 9) +
    circle(-16, 10, 18, g) +
    circle(-16, 10, 11, b) +
    circle(-16, 10, 4, g) +
    rect(10, -8, 22, 10, g, 2) +
    rect(18, -8, 3, 10, b) +
    circle(15, 20, 5, b) +
    circle(29, 20, 5, b) +
    `<path d="M22 -18L40 -46" stroke="${a}" stroke-width="4" stroke-linecap="round" fill="none"/>` +
    circle(40, -46, 4, b),
  cup: ({ a, b }) =>
    `<path d="M-30 -8H22V16C22 32 10 40 -4 40C-18 40 -30 32 -30 16Z" fill="${a}"/>` +
    `<path d="M22 -2H30C40 -2 40 22 30 22H20V14H28C31 14 31 6 28 6H22Z" fill="${a}"/>` +
    rect(-38, 42, 68, 6, b, 3) +
    `<path d="M-16 -18C-22 -26 -10 -30 -16 -40M-2 -18C-8 -26 4 -30 -2 -40M12 -18C6 -26 18 -30 12 -40" stroke="${b}" stroke-width="4.5" stroke-linecap="round" fill="none"/>`,
  umbrella: ({ a, b, g }) =>
    `<path d="M-44 0C-44 -50 44 -50 44 0C36 -9 28 -9 22 0C14 -9 8 -9 0 0C-8 -9 -14 -9 -22 0C-28 -9 -36 -9 -44 0Z" fill="${a}"/>` +
    `<path d="M-22 0C-22 -30 -8 -37 0 -38C8 -37 22 -30 22 0C14 -9 8 -9 0 0C-8 -9 -14 -9 -22 0Z" fill="${mix(a, g, 0.3)}"/>` +
    `<path d="M0 -38V30C0 44 -18 44 -18 30" stroke="${b}" stroke-width="5" stroke-linecap="round" fill="none"/>` +
    rect(-2.5, -46, 5, 9, b, 2),
  ghost: ({ a, b, g }) =>
    `<path d="M-30 44V-8C-30 -52 30 -52 30 -8V44L20 34 10 44 0 34 -10 44 -20 34Z" fill="${a}"/>` + `<ellipse cx="-11" cy="-10" rx="6" ry="8" fill="${g}"/><ellipse cx="11" cy="-10" rx="6" ry="8" fill="${g}"/>` + `<ellipse cx="0" cy="10" rx="5" ry="6.5" fill="${b}"/>`,
  bolt: ({ a, b }) => poly([[8, -46], [-26, 6], [-4, 6], [-12, 46], [26, -10], [4, -10]], a) + poly([[8, -46], [-3, -10], [4, -10], [8, -46]], b),
  leaf: ({ a, b }) =>
    `<path d="M-36 38C-44 -8 -8 -44 40 -40C44 8 8 44 -36 38Z" fill="${a}"/>` + `<path d="M-36 38L28 -28M-12 14V-10M-12 14H12M6 -6V-24M6 -6H26" stroke="${b}" stroke-width="4" stroke-linecap="round" fill="none"/>`,
  wave: ({ a, b }) =>
    `<path d="M-48 18C-30 -40 22 -44 34 -8C38 6 26 18 14 12C4 6 8 -8 18 -6C6 -22 -16 -14 -18 18Z" fill="${a}"/>` + `<path d="M-48 18H48V30C32 22 16 38 0 30C-16 22 -32 38 -48 30Z" fill="${b}"/>` + `<path d="M-48 36C-32 28 -16 44 0 36C16 28 32 44 48 36V46H-48Z" fill="${a}"/>`,
};
function star(x, y, r, fill) {
  const points = [];
  for (let i = 0; i < 8; i++) {
    const radius = i % 2 ? r * 0.38 : r;
    const angle = (i * Math.PI) / 4 - Math.PI / 2;
    points.push([x + radius * Math.cos(angle), y + radius * Math.sin(angle)]);
  }
  return poly(points, fill);
}
/** A small picture, `size` across, centred on x, y. */
const motif = (name, x, y, size, colours) => `<g transform="translate(${n(x)} ${n(y)}) scale(${n(size / 100)})">${MOTIFS[name](colours)}</g>`;

export const SCENES = ['dunes', 'waves', 'peaks', 'skyline'];
export const PATTERNS = ['dots', 'rain', 'checker', 'zigzag', 'confetti', 'grid'];

// ---- the layouts ----
// `k` has: title, category, colours c[0..3] (c[0] the ground, 'none' for bare metal), font, options, random().

export const LAYOUTS = {
  /** The name as large as the can allows, one word to a line. */
  bigtype: {
    font: 'poster',
    colors: ['#141414', '#e8351e', '#ffb000'],
    draw(k) {
      const [g, a] = k.c;
      const b = k.c[2] ?? a;
      const title = FONTS[k.font].caps ? k.title.toUpperCase() : k.title;
      const block = stack(k.font, lines(title, 3), { x: FX, y: 630, width: 660, height: 760, most: 560, gap: 0.2, fill: a });
      return (
        ground(g) +
        band(0, 62, b) +
        band(H - 62, 62, b) +
        band(84, 8, b) +
        band(H - 92, 8, b) +
        block.svg +
        rect(FX - 60, block.bottom + 48, 120, 8, b) +
        small(k.category, { x: FX, y: block.bottom + 118, fill: readable(seen(g), b, a), width: 600 })
      );
    },
  },

  /** The name running up the can, on bare metal unless a ground is given. */
  vertical: {
    font: 'tall',
    colors: ['metal', '#c8201a'],
    draw(k) {
      const [g, a] = k.c;
      const b = k.c[2] ?? a;
      const title = FONTS[k.font].caps ? k.title.toUpperCase() : k.title;
      const rows = lines(title, 2);
      const cap = capOf(k.font);
      const long = 940;
      const size = Math.min(...rows.map((row) => fit(k.font, row, long, 400)), 560 / (rows.length * cap + (rows.length - 1) * 0.14));
      const gap = size * 0.14;
      const across = rows.length * size * cap + (rows.length - 1) * gap;
      // The name, a rule and the category, centred together on the front.
      const left = FX - (across + 46 + 6 + 62) / 2;
      let out = ground(g);
      rows.forEach((row, i) => {
        const base = left + (i + 1) * size * cap + i * gap;
        out += text(k.font, row, { x: base, y: 1155, size, fill: a, anchor: 'start', rotate: -90 });
      });
      const rule = left + across + 46;
      out += rect(rule, 215, 6, 940, b);
      out += text('bold', k.category.toUpperCase(), { x: rule + 62, y: 1155, size: 34, spacing: 0.14, fill: b, anchor: 'start', rotate: -90 });
      out += band(150, 10, a) + band(H - 150, 10, a);
      return out;
    },
  },

  /** A round emblem with the name in it, and bands round the top and bottom of the can. */
  badge: {
    font: 'script',
    colors: ['#f3ead7', '#1f5b3f', '#f3ead7'],
    draw(k) {
      const [g, a] = k.c;
      const on = k.c[2] ?? readable(a, CREAM, INK);
      const cy = 690;
      const rows = lines(k.title, 2);
      const block = stack(k.font, rows, { x: FX, y: cy - 30, width: 520, height: rows.length > 1 ? 330 : 250, most: 240, gap: 0.5, fill: on, even: true });
      return (
        ground(g) +
        band(0, 96, a) +
        band(116, 14, a) +
        band(146, 6, a) +
        band(H - 96, 96, a) +
        band(H - 130, 14, a) +
        band(H - 152, 6, a) +
        circle(FX, cy, 352, a) +
        ring(FX, cy, 380, a, 12) +
        ring(FX, cy, 326, on, 4) +
        block.svg +
        arcText('bold', k.category.toUpperCase(), { cx: FX, cy, r: 268, size: 34, fill: on, spacing: 0.16, side: 'bottom' }) +
        [-1, 0, 1].map((i) => star(FX + i * 58, cy - 236 + Math.abs(i) * 10, i ? 13 : 17, on)).join('')
      );
    },
  },

  /** Stripes all the way round, and a plate on the front with the name. */
  stripes: {
    font: 'slab',
    colors: ['#f4ecd8', '#d5332a', '#1f3f8f'],
    draw(k) {
      const [g, a] = k.c;
      const b = k.c[2] ?? a;
      const paper = k.c[3] ?? (g === 'none' ? CREAM : g);
      const kind = k.options.stripes ?? 'diagonal';
      let out = ground(g);
      if (kind === 'horizontal') {
        // A rhythm of thick and thin, mirrored about the middle.
        const set = [[0, 150, a], [176, 22, b], [214, 10, a], [H - 224, 10, a], [H - 198, 22, b], [H - 150, 150, a]];
        out += set.map(([y, h, fill]) => band(y, h, fill)).join('');
      } else if (kind === 'vertical') {
        const count = 30;
        const step = W / count;
        for (let i = 0; i < count; i++) out += rect(i * step, 0, step / 2, H, i % 2 ? b : a);
      } else {
        const count = 20;
        const step = W / count;
        const lean = H * 0.62;
        for (let i = -Math.ceil(lean / step) - 1; i <= count; i++) {
          const x = i * step;
          out += poly([[x + lean, 0], [x + lean + step / 2, 0], [x + step / 2, H], [x, H]], i % 2 ? b : a);
        }
      }
      const rows = lines(k.title, 2);
      const tall = rows.length > 1 ? 520 : 400;
      const top = 660 - tall / 2;
      const ink = readable(paper, a, b, INK);
      const block = stack(k.font, rows, { x: FX, y: 660 - 26, width: 500, height: tall - 190, most: 170, gap: 0.34, fill: ink });
      return (
        out +
        rect(FX - 322, top, 644, tall, paper, 26) +
        `<rect x="${n(FX - 300)}" y="${n(top + 22)}" width="600" height="${n(tall - 44)}" rx="12" fill="none" stroke="${ink}" stroke-width="6"/>` +
        block.svg +
        small(k.category, { x: FX, y: top + tall - 62, fill: readable(paper, b, a, INK), width: 520, size: 30 })
      );
    },
  },

  /** Squares, circles and quarter circles in a grid, and the name set plainly on a block. */
  shapes: {
    font: 'sans',
    colors: ['#f26a1b', '#16130f', '#f6ecd9'],
    draw(k) {
      const [g, a] = k.c;
      const inks = [a, k.c[2] ?? a, k.c[3] ?? k.c[2] ?? a];
      const cell = W / 12;
      const top = (H - 7 * cell) / 2;
      let out = ground(g);
      for (let row = -1; row < 8; row++) {
        for (let col = 0; col < 12; col++) {
          const x = col * cell;
          const y = top + row * cell;
          const pick = k.random();
          const fill = inks[Math.floor(k.random() * inks.length)];
          const turn = Math.floor(k.random() * 4);
          const corner = [[x, y], [x + cell, y], [x + cell, y + cell], [x, y + cell]];
          const [px, py] = corner[turn];
          const [qx, qy] = corner[(turn + 1) % 4];
          const [rx, ry] = corner[(turn + 3) % 4];
          if (pick < 0.24) out += `<path d="M${n(px)} ${n(py)}L${n(qx)} ${n(qy)}A${n(cell)} ${n(cell)} 0 0 1 ${n(rx)} ${n(ry)}Z" fill="${fill}"/>`;
          else if (pick < 0.4) out += circle(x + cell / 2, y + cell / 2, cell / 2, fill);
          else if (pick < 0.54) out += poly([[px, py], [qx, qy], [rx, ry]], fill);
          else if (pick < 0.64) out += rect(x, y, cell, cell, fill);
          else if (pick < 0.74) out += `<path d="M${n(px)} ${n(py)}A${n(cell / 2)} ${n(cell / 2)} 0 0 1 ${n(qx)} ${n(qy)}Z" fill="${fill}"/>`;
          else if (pick < 0.8) out += circle(x + cell / 2, y + cell / 2, cell / 2, fill) + circle(x + cell / 2, y + cell / 2, cell / 4, seen(g));
        }
      }
      // The block sits on the grid: three cells wide, three tall.
      const left = FX - cell * 1.5;
      const up = top + cell * 2;
      const plate = seen(g);
      const ink = readable(plate, a, inks[1], INK);
      const rows = lines(k.title, 3);
      const block = stack(k.font, rows, { x: left + 44, y: up + cell * 1.5 - 34, width: cell * 3 - 88, height: cell * 3 - 190, most: 150, gap: 0.3, fill: ink, anchor: 'start', even: true });
      return out + rect(left, up, cell * 3, cell * 3, plate) + block.svg + text('bold', k.category.toUpperCase(), { x: left + 46, y: up + cell * 3 - 46, size: fit('bold', k.category.toUpperCase(), cell * 3 - 92, 30, 0.14), spacing: 0.14, fill: ink, anchor: 'start' });
    },
  },

  /** A small landscape that runs all the way round: dunes, waves, peaks or roofs under a sun or a moon. */
  scene: {
    font: 'serif',
    colors: ['#14213d', '#2a9d8f', '#fca311', '#f4ecd8'],
    draw(k) {
      const [g, a] = k.c;
      const sky = seen(g);
      const disc = k.c[2] ?? readable(sky, CREAM, INK);
      const ink = k.c[3] ?? readable(sky, CREAM, INK);
      const kind = k.options.scene ?? 'dunes';
      const dark = luminance(sky) < 0.2;
      let out = ground(g);
      if (dark) for (let i = 0; i < 70; i++) out += circle(k.random() * W, 40 + k.random() * 640, 2 + k.random() * 3.5, mix(sky, ink, 0.55 + k.random() * 0.4));
      out += circle(FX + 200, 250, 96, disc);
      if (dark) out += circle(FX + 240, 220, 86, sky);
      const turn = Math.PI * 2;
      const phase = [k.random() * turn, k.random() * turn, k.random() * turn];
      const layers = [0.6, 0.3, 0].map((t) => mix(a, sky, t));
      if (kind === 'waves') {
        layers.forEach((fill, i) => {
          const count = 10 + i * 3;
          out += ridge(800 + i * 130, (u) => 46 * Math.abs(Math.sin(u * Math.PI * count + phase[i])) ** 0.7 + 30 * Math.sin(u * turn * 2 + phase[i]), fill, 480);
        });
        for (let i = 0; i < 26; i++) out += rect(k.random() * W, 1090 + k.random() * 240, 40 + k.random() * 70, 5, mix(a, ink, 0.5), 2.5);
      } else if (kind === 'peaks') {
        layers.forEach((fill, i) => {
          const count = 7 + i * 2;
          const tall = Array.from({ length: count }, () => 0.45 + k.random() * 0.55);
          out += ridge(
            930 + i * 120,
            (u) => {
              const at = (u * count + phase[i]) % count;
              const which = Math.floor(at);
              const part = at - which;
              const height = tall[which % count];
              return (240 - i * 50) * height * (1 - Math.abs(part - 0.5) * 2) + 20 * Math.sin(u * turn * 3 + phase[i]);
            },
            fill,
            600,
          );
        });
        // Contour lines on the nearest slope.
        for (let i = 0; i < 4; i++) out += `<path d="M0 ${1220 + i * 34}${Array.from({ length: 48 }, (_, s) => `L${n(((s + 1) / 48) * W)} ${n(1220 + i * 34 + 10 * Math.sin(((s + 1) / 48) * turn * 5 + phase[1] + i))}`).join('')}" stroke="${mix(a, ink, 0.35)}" stroke-width="3" fill="none"/>`;
      } else if (kind === 'skyline') {
        layers.forEach((fill, i) => {
          const count = 26 + i * 8;
          const step = W / count;
          for (let b = 0; b < count; b++) {
            // The tallest roof stays under the name.
            const tall = (90 + k.random() * 170) * (1 - i * 0.2);
            const base = 940 + i * 120;
            out += rect(b * step, base - tall, step + 1, H - base + tall, fill);
            if (i < 2) for (let w = 0; w < 4; w++) if (k.random() < 0.5) out += rect(b * step + step * 0.25 + (w % 2) * step * 0.34, base - tall + 26 + Math.floor(w / 2) * 44, step * 0.16, 20, mix(disc, fill, 0.25));
          }
        });
      } else {
        layers.forEach((fill, i) => {
          out += ridge(860 + i * 130, (u) => 90 * Math.sin(u * turn * (2 + i) + phase[i]) + 34 * Math.sin(u * turn * (5 + i * 2) + phase[(i + 1) % 3]), fill);
        });
      }
      const rows = lines(k.title, 2);
      const block = stack(k.font, rows, { x: FX, y: 520, width: 680, height: 400, most: 250, gap: 0.42, fill: ink, even: true });
      return out + block.svg + small(k.category, { x: FX, y: 1186, fill: readable(layers[2], CREAM, INK), width: 600 });
    },
  },

  /** A sunburst in a ring, and the name on a ribbon across it. */
  burst: {
    font: 'script',
    colors: ['#f6a21a', '#fff1c9', '#c9460f', '#fff8e7'],
    draw(k) {
      const [g, a] = k.c;
      const b = k.c[2] ?? readable(seen(g), INK, CREAM);
      const on = k.c[3] ?? readable(b, CREAM, INK);
      const cy = 660;
      const R = 400;
      let rays = '';
      const count = 16;
      for (let i = 0; i < count; i++) {
        const from = ((i * 2) / (count * 2)) * Math.PI * 2;
        const to = ((i * 2 + 1) / (count * 2)) * Math.PI * 2;
        rays += poly([[FX, cy], [FX + R * 1.1 * Math.cos(from), cy + R * 1.1 * Math.sin(from)], [FX + R * 1.1 * Math.cos(to), cy + R * 1.1 * Math.sin(to)]], a);
      }
      const rows = lines(k.title, 1);
      const size = fit(k.font, rows[0], 600, 170);
      const cap = capOf(k.font);
      const tall = Math.max(150, size * cap * 1.9);
      const half = 372;
      const ribbon = poly([[FX - half, cy - tall / 2], [FX + half, cy - tall / 2], [FX + half - 44, cy], [FX + half, cy + tall / 2], [FX - half, cy + tall / 2], [FX - half + 44, cy]], b);
      return (
        ground(g) +
        band(0, 70, b) +
        band(H - 70, 70, b) +
        `<clipPath id="burst"><circle cx="${n(FX)}" cy="${cy}" r="${R}"/></clipPath><g clip-path="url(#burst)">${rays}</g>` +
        ring(FX, cy, R, b, 14) +
        ring(FX, cy, R - 30, b, 4) +
        ribbon +
        text(k.font, rows[0], { x: FX, y: cy + (size * cap) / 2, size, fill: on }) +
        arcText('bold', k.category.toUpperCase(), { cx: FX, cy, r: R - 108, size: 32, fill: b, spacing: 0.16, side: 'bottom' }) +
        [-1, 0, 1].map((i) => star(FX + i * 70, cy - R + 104 + Math.abs(i) * 12, i ? 15 : 20, b)).join('')
      );
    },
  },

  /** A terminal window: monospaced type on a dark can. */
  terminal: {
    font: 'mono',
    colors: ['#0b0f0c', '#39ff88', '#e8ffe9'],
    draw(k) {
      const [g, a] = k.c;
      const bright = k.c[2] ?? a;
      const back = seen(g);
      const dim = mix(back, a, 0.4);
      let out = ground(g);
      const step = W / 48;
      for (let row = 0; row < 30; row++) for (let col = 0; col < 48; col++) out += circle(col * step + step / 2, 22 + row * step, 3, mix(back, a, 0.22));
      const left = FX - 340;
      const top = 230;
      const wide = 680;
      const tall = 910;
      out += rect(left, top, wide, tall, back, 18);
      out += `<rect x="${n(left)}" y="${top}" width="${wide}" height="${tall}" rx="18" fill="none" stroke="${a}" stroke-width="6"/>`;
      out += rect(left, top + 76, wide, 6, a);
      out += [0, 1, 2].map((i) => circle(left + 48 + i * 40, top + 40, 11, i ? dim : a)).join('');
      out += text('mono', `~/${k.slug}`, { x: left + wide - 40, y: top + 52, size: fit('mono', `~/${k.slug}`, 330, 30), fill: dim, anchor: 'end' });
      out += text('mono', '$ open', { x: left + 44, y: top + 160, size: 40, fill: dim, anchor: 'start' });
      const title = k.title.toUpperCase();
      const rows = lines(title, 3);
      const block = stack(k.font, rows, { x: left + 44, y: top + 410, width: wide - 88, height: 360, most: 210, gap: 0.42, fill: bright, anchor: 'start', even: true });
      out += block.svg;
      out += rect(left + 44, block.bottom + 34, 66, 14, a);
      out += text('mono', `// ${k.category.toLowerCase()}`, { x: left + 44, y: top + 690, size: fit('mono', `// ${k.category.toLowerCase()}`, wide - 88, 38), fill: a, anchor: 'start' });
      // A bar code made from the project's name.
      let x = left + 44;
      while (x < left + wide - 50) {
        const w = 4 + Math.floor(k.random() * 4) * 4;
        if (x + w > left + wide - 44) break;
        out += rect(x, top + 750, w, 100, k.random() < 0.72 ? a : back);
        x += w + 4;
      }
      return out;
    },
  },

  /** Two colours meeting on a slant, with the name's first letter very large. */
  split: {
    font: 'display',
    colors: ['#cdbfe8', '#2b2140', '#f4ecd8'],
    draw(k) {
      const [g, a] = k.c;
      const b = k.c[2] ?? readable(a, CREAM, INK);
      const half = W / 2;
      let out = ground(g);
      for (const at of [FX - half, FX, FX + half, FX + W]) out += poly([[at + 300, 0], [at + half / 2 + 300, 0], [at + half / 2 - 300, H], [at - 300, H]], a);
      const letter = [...k.title][0].toUpperCase();
      const size = Math.min(1000, fit(k.font, letter, 520, 1000));
      const cap = capOf(k.font);
      out += text(k.font, letter, { x: FX, y: 600 + (size * cap) / 2, size, fill: b });
      const label = k.title.toUpperCase();
      const wide = Math.min(600, widthOf('bold', label, 44, 0.16) + 110);
      out += rect(FX - wide / 2, 1040, wide, 92, b, 46);
      out += text('bold', label, { x: FX, y: 1101, size: fit('bold', label, wide - 80, 44, 0.16), spacing: 0.16, fill: readable(b, a, INK, CREAM) });
      out += small(k.category, { x: FX, y: 1190, fill: readable(a, b, CREAM), width: 520, size: 28 });
      return out;
    },
  },

  /** A pattern all over, and a round sticker with the name. Add "motif" for a small picture on it. */
  pattern: {
    font: 'round',
    colors: ['#3d5a80', '#98c1d9', '#ffd166', '#f7f3e8'],
    draw(k) {
      const [g, a] = k.c;
      const b = k.c[2] ?? a;
      const paper = k.c[3] ?? CREAM;
      const kind = k.options.pattern ?? 'dots';
      let out = ground(g);
      const cols = 24;
      const step = W / cols;
      const rowsCount = Math.ceil(H / step) + 1;
      if (kind === 'checker') {
        for (let r = 0; r < rowsCount; r++) for (let c = 0; c < cols; c++) if ((r + c) % 2) out += rect(c * step, r * step, step, step, a);
      } else if (kind === 'zigzag') {
        for (let r = -1; r < rowsCount * 2; r++) {
          let d = `M0 ${n(r * step * 0.5)}`;
          for (let c = 0; c < cols * 2; c++) d += `L${n(((c + 1) * step) / 2)} ${n(r * step * 0.5 + (c % 2 ? 0 : step * 0.3))}`;
          out += `<path d="${d}" stroke="${r % 3 === 0 ? b : a}" stroke-width="${n(step * 0.1)}" fill="none" stroke-linejoin="miter"/>`;
        }
      } else if (kind === 'rain') {
        for (let r = -1; r < rowsCount * 1.4; r++) for (let c = 0; c < cols; c++) {
          const x = c * step + (r % 2 ? step / 2 : 0) + step * 0.2;
          const y = r * step * 0.72;
          out += `<path d="M${n(x)} ${n(y)}l${n(-step * 0.16)} ${n(step * 0.44)}" stroke="${(r + c) % 5 === 0 ? b : a}" stroke-width="${n(step * 0.09)}" stroke-linecap="round" fill="none"/>`;
        }
      } else if (kind === 'confetti') {
        for (let i = 0; i < 260; i++) {
          const x = k.random() * W;
          const y = k.random() * H;
          const fill = [a, b, paper][Math.floor(k.random() * 3)];
          const size = 16 + k.random() * 26;
          const pick = k.random();
          const turn = Math.floor(k.random() * 180);
          const shape = pick < 0.34 ? circle(0, 0, size / 2, fill) : pick < 0.67 ? rect(-size / 2, -size / 5, size, size / 2.5, fill, size / 5) : poly([[0, -size / 2], [size / 2, size / 2], [-size / 2, size / 2]], fill);
          // Drawn again one turn on, so what crosses the seam is whole.
          for (const shift of [0, x < 60 ? W : x > W - 60 ? -W : null]) if (shift !== null) out += `<g transform="translate(${n(x + shift)} ${n(y)}) rotate(${turn})">${shape}</g>`;
        }
      } else if (kind === 'grid') {
        for (let c = 0; c < cols; c++) out += rect(c * step - 2, 0, 4, H, a);
        for (let r = 0; r < rowsCount; r++) out += rect(0, r * step - 2, W, 4, a);
        for (let i = 0; i < 40; i++) out += rect(Math.floor(k.random() * cols) * step + 2, Math.floor(k.random() * rowsCount) * step + 2, step - 4, step - 4, k.random() < 0.5 ? a : b);
      } else {
        for (let r = 0; r < rowsCount * 1.2; r++) for (let c = 0; c < cols; c++) out += circle(c * step + (r % 2 ? step / 2 : 0) + step / 4, r * step * 0.86, step * 0.2, (r * 7 + c * 3) % 11 === 0 ? b : a);
      }
      const cy = 680;
      const R = 330;
      const ink = readable(paper, seen(g), INK);
      const picture = k.options.motif;
      const rows = lines(k.title, 2);
      const block = stack(k.font, rows, { x: FX, y: picture ? cy + 96 : cy - 16, width: picture ? 440 : 500, height: picture ? 190 : 300, most: 170, gap: 0.36, fill: ink });
      return (
        out +
        circle(FX, cy, R + 22, seen(g)) +
        circle(FX, cy, R, paper) +
        ring(FX, cy, R - 22, ink, 5) +
        (picture ? motif(picture, FX, cy - 120, 230, { a: ink, b: readable(paper, b, a), g: paper }) : '') +
        block.svg +
        small(k.category, { x: FX, y: block.bottom + 70, fill: readable(paper, b === paper ? ink : b, ink), width: 400, size: 28 })
      );
    },
  },

  /** One picture, large, with the name under it. Choose it with "motif". */
  motif: {
    font: 'round',
    colors: ['#0f1b3d', '#ffd23f', '#f4f1e8'],
    draw(k) {
      const [g, a] = k.c;
      const b = k.c[2] ?? readable(seen(g), CREAM, INK);
      const picture = k.options.motif ?? 'moon';
      let out = ground(g);
      // A few small ones scattered round the back of the can.
      for (let i = 0; i < 9; i++) out += motif(picture, FX + 520 + k.random() * (W - 1040), 120 + k.random() * (H - 240), 70 + k.random() * 50, { a: mix(seen(g), a, 0.3), b: mix(seen(g), b, 0.3), g: seen(g) });
      const rows = lines(k.title, 2);
      const block = stack(k.font, rows, { x: FX, y: 980, width: 600, height: rows.length > 1 ? 250 : 170, most: 190, gap: 0.36, fill: b });
      return (
        out +
        band(0, 54, a) +
        band(H - 54, 54, a) +
        motif(picture, FX, 510, 520, { a, b, g: seen(g) }) +
        block.svg +
        small(k.category, { x: FX, y: Math.min(1218, block.bottom + 74), fill: a, width: 600, size: 30 })
      );
    },
  },
};

// ---- the back of the can ----

/**
 * The QR code for `url`. The address is plain ASCII by the time it gets here
 * (scripts/lib/content.mjs writes any other letters as %XX and xn--), so it is
 * stored byte for byte and every phone reads it the same way.
 */
export function qrCode(url) {
  if (/[^\x21-\x7e]/.test(url)) throw new Error(`The address for the QR code must be plain ASCII by now: ${url}`);
  const code = qrcode(0, 'M');
  code.addData(url, 'Byte');
  code.make();
  return code;
}

/** The QR code for `url` as one path, `size` across, its top left corner at x, y. */
function qrPath(url, x, y, size) {
  const code = qrCode(url);
  const count = code.getModuleCount();
  const cell = size / count;
  let d = '';
  for (let row = 0; row < count; row++) {
    for (let col = 0; col < count; col++) {
      if (!code.isDark(row, col)) continue;
      let run = 1;
      while (col + run < count && code.isDark(row, col + run)) run++;
      d += `M${n(x + col * cell)} ${n(y + row * cell)}h${n(run * cell)}v${n(cell)}h${n(-run * cell)}z`;
      col += run - 1;
    }
  }
  return d;
}

/**
 * The "ingredients": the name, the question, what goes in and comes out, and the QR code.
 * One plain group with id="ingredients", which scripts/make-cans.mjs leaves out for a can that is only announced.
 */
function backPanel({ title, question, facts, strings, qr, paper, ink }) {
  const wide = 720;
  const most = BAND.bottom - BAND.top - 80;
  const pad = 56;
  const inner = wide - pad * 2;
  const rows = [
    [strings.goesIn, facts.goesIn ? [facts.goesIn] : []],
    [strings.comesOut, facts.comesOut ?? []],
    [strings.madeWith, facts.madeWith ? [facts.madeWith] : []],
    [strings.status, facts.status ? [facts.status] : []],
  ].filter(([, values]) => values.length);
  const labelWide = Math.max(...rows.map(([label]) => widthOf('bold', label.toUpperCase(), 25, 0.04)), 0) + 34;

  const lay = (s) => {
    let out = '';
    let y = 0;
    const titleSize = fit('bold', title, inner, 64 * s);
    y += 40 + titleSize * 0.74;
    out += text('bold', title, { x: wide / 2, y, size: titleSize, fill: ink });
    const asked = wrap('regular', question, 35 * s, inner);
    for (const line of asked) {
      y += 46 * s;
      out += text('regular', line, { x: wide / 2, y, size: 35 * s, fill: ink });
    }
    y += 26 * s;
    out += rect(pad, y, inner, 7, ink);
    y += 7;
    for (const [label, values] of rows) {
      const lines_ = values.flatMap((value) => wrap('medium', value, 32 * s, inner - labelWide * s));
      y += 16 * s;
      lines_.forEach((line, i) => {
        y += 40 * s;
        if (i === 0) out += text('bold', label.toUpperCase(), { x: pad, y: y - 1, size: 25 * s, spacing: 0.04, fill: ink, anchor: 'start' });
        out += text('medium', line, { x: pad + labelWide * s, y, size: 32 * s, fill: ink, anchor: 'start' });
      });
      y += 22 * s;
      out += rect(pad, y, inner, 2.5, ink);
    }
    return { out, y };
  };
  // The QR code keeps its size; the text above it is set smaller until everything fits.
  const tile = 300;
  const foot = 28 + 7 + 24 + tile + 62 + 34;
  let s = 1;
  let made = lay(s);
  while (made.y + foot > most && s > 0.6) made = lay((s -= 0.03));
  const tall = Math.min(most, Math.max(made.y + foot, 860));
  const top = (BAND.top + BAND.bottom) / 2 - tall / 2;
  const bar = tall - foot + 28;
  const tileX = (wide - tile) / 2;
  const tileY = bar + 7 + 24;
  const margin = 26;
  return (
    // data-qr: the address the code below was made for. In a file saved with --eject the printer compares it with content/site.json.
    `<g id="ingredients" data-qr="${qr.url.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;')}" transform="translate(${n(BX - wide / 2)} ${n(top)})">` +
    `<rect x="0" y="0" width="${wide}" height="${n(tall)}" rx="24" fill="${paper}"/>` +
    made.out +
    rect(pad, bar, inner, 7, ink) +
    `<rect id="qr-tile" x="${n(tileX)}" y="${n(tileY)}" width="${tile}" height="${tile}" fill="#fff"/>` +
    `<path d="${qrPath(qr.url, tileX + margin, tileY + margin, tile - margin * 2)}" fill="#111111"/>` +
    text('bold', qr.caption, { x: wide / 2, y: tileY + tile + 46, size: fit('bold', qr.caption, inner, 28), fill: ink }) +
    '</g>'
  );
}

/** The palette a can gets when it names none: its layout's own. */
function coloursOf(can, layout) {
  const given = (can.colors ?? layout.colors).map((c, i) => parseColour(c, i === 0));
  return given;
}

/**
 * The whole wrap of one can as SVG.
 *   project  { slug, title, category, question, facts, can }
 *   strings  the row names of the back panel: goesIn, comesOut, madeWith, status
 *   qr       { url, caption }
 */
export function drawWrap({ project, strings, qr }) {
  const can = project.can ?? {};
  const name = can.layout ?? 'bigtype';
  const layout = LAYOUTS[name];
  const c = coloursOf(can, layout);
  const front = layout.draw({
    slug: project.slug,
    title: project.title,
    category: project.category,
    c,
    font: can.font ?? layout.font,
    options: can,
    random: seeded(`${project.slug}:${can.seed ?? 0}`),
  });
  const panel = can.panel?.map((v) => parseColour(v)) ?? [];
  const darkest = c.filter((v) => v !== 'none').sort((a, b) => luminance(a) - luminance(b))[0];
  const ink = panel[1] ?? (darkest && luminance(darkest) < 0.12 && contrast(darkest, CREAM) > 7 ? darkest : INK);
  const back = backPanel({ title: project.title, question: project.question || '', facts: project.facts ?? {}, strings, qr, paper: panel[0] ?? CREAM, ink });
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">${front}${back}</svg>\n`;
}

// ---- the machine's own lettering ----

/** For scripts/lib/machine-art.mjs: a line of text as a path, and its width. */
export const lettering = { text, widthOf, fit, capOf, outline };
