#!/usr/bin/env node
// Reads the outlines of the neon lettering (fonts/Archivo-ExpandedBlackItalic.ttf)
// and writes them as plain numbers to src/neon/assets/outlines.json, which the
// 3D sign beside the machine bends its tubes along (src/three/sign.ts).
//
//   npm run outlines
//
// Only needed again if you swap the font file or want more characters. To use
// another font, change FONT (any .ttf or .otf you may redistribute) and run
// this; then point the @font-face in src/neon/tube-text.css at a web copy of
// the same font, so the Collection heading matches.
import { writeFileSync } from 'node:fs';
import { font } from './lib/can-art.mjs';

const FONT = 'Archivo-ExpandedBlackItalic.ttf';
const OUT = new URL('../src/neon/assets/outlines.json', import.meta.url);
/** What the sign can say. Text is set in capitals. Written to chars.json too: the one list the page (src/neon/tube-text.ts) and the content check (scripts/lib/content.mjs) both read. */
const CHARS = " ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789?!&.,'-+/:ÀÁÂÃÄÅÆÇÈÉÊËÌÍÎÏÑÒÓÔÕÖØÙÚÛÜÝ";

const face = font(FONT);
const round = (v) => Math.round(v);
const glyphs = {};
for (const char of CHARS) {
  const glyph = face.charToGlyph(char);
  if (char !== ' ' && glyph.index === 0) throw new Error(`${FONT} has no "${char}"`);
  // Each contour is a flat list of x, y, on-curve (1) or control point (0), y upward, in font units.
  const contours = [];
  let contour = null;
  for (const c of glyph.getPath(0, 0, face.unitsPerEm).commands) {
    if (c.type === 'M') contours.push((contour = [round(c.x), round(-c.y), 1]));
    else if (c.type === 'L') contour.push(round(c.x), round(-c.y), 1);
    else if (c.type === 'Q') contour.push(round(c.x1), round(-c.y1), 0, round(c.x), round(-c.y), 1);
    else if (c.type === 'C') {
      // A cubic curve as two quadratic ones, which is all the sign reads.
      const last = contour.slice(-3);
      const [x0, y0] = last;
      const mid = { x: (x0 + 3 * c.x1 + 3 * c.x2 + c.x) / 8, y: (y0 - 3 * c.y1 - 3 * c.y2 - c.y) / 8 };
      contour.push(round((x0 + 3 * c.x1) / 4), round((y0 - 3 * c.y1) / 4), 0, round(mid.x), round(mid.y), 1, round((3 * c.x2 + c.x) / 4), round((-3 * c.y2 - c.y) / 4), 0, round(c.x), round(-c.y), 1);
    } else if (c.type === 'Z' && contour) {
      // Closed: a last point that repeats the first is dropped.
      if (contour.length > 3 && contour[contour.length - 3] === contour[0] && contour[contour.length - 2] === contour[1]) contour.length -= 3;
    }
  }
  glyphs[char] = { a: round(glyph.advanceWidth), c: contours.filter((c) => c.length >= 9) };
}
const tops = [...'EHIT'].flatMap((char) => glyphs[char].c.flat().filter((_, i) => i % 3 === 1));
const out = { font: face.names.fullName.en, unitsPerEm: face.unitsPerEm, capHeight: Math.max(...tops), glyphs };
writeFileSync(OUT, JSON.stringify(out) + '\n');
writeFileSync(new URL('../src/neon/assets/chars.json', import.meta.url), JSON.stringify([...CHARS]) + '\n');
const points = Object.values(glyphs).reduce((sum, glyph) => sum + glyph.c.reduce((count, c) => count + c.length / 3, 0), 0);
console.log(`outlines.json: ${Object.keys(glyphs).length} glyphs of ${out.font}, ${points} points, ${out.unitsPerEm} units per em, caps ${out.capHeight}`);
