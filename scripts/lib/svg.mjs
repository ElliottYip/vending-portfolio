// Reads a can's artwork (an SVG file) by its tags, not by how a particular
// program happens to write them: attributes in any order, either kind of
// quote, any spacing. Just enough for what the printer needs to know:
//   - is everything in the file itself (no text, no pictures, no links out)?
//   - where is the back panel (the group with id="ingredients"), and the tile
//     of its QR code (the rectangle with id="qr-tile")?
// It is not a full XML parser, and does not need to be: what it cannot make
// sense of it refuses, with a message, rather than guessing.
import { BAND, WRAP } from './wrap.mjs';

/** Every tag of the file, in order: { name, attrs, start, end, kind: 'open' | 'close' | 'empty' }. */
export function tags(svg) {
  const out = [];
  // Comments, CDATA, processing instructions and the doctype are stepped over.
  const skip = /<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<\?[\s\S]*?\?>|<![^>]*>/y;
  const tag = /<(\/?)([A-Za-z_][\w:.-]*)((?:\s+[^\s=>/]+(?:\s*=\s*(?:"[^"]*"|'[^']*'))?)*)\s*(\/?)>/y;
  const attr = /([^\s=>/]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'))?/g;
  let i = svg.indexOf('<');
  while (i >= 0 && i < svg.length) {
    skip.lastIndex = i;
    const skipped = skip.exec(svg);
    if (skipped) {
      i = svg.indexOf('<', skip.lastIndex);
      continue;
    }
    tag.lastIndex = i;
    const m = tag.exec(svg);
    if (!m) throw new Error(`there is a tag it cannot read, near "${svg.slice(i, i + 40).replace(/\s+/g, ' ')}"`);
    const attrs = {};
    for (const a of m[3].matchAll(attr)) attrs[a[1]] = (a[2] ?? a[3] ?? '').replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
    out.push({ name: m[2], attrs, start: i, end: tag.lastIndex, kind: m[1] ? 'close' : m[4] ? 'empty' : 'open' });
    i = svg.indexOf('<', tag.lastIndex);
  }
  return out;
}

/** The numbers of a `translate(...)`, or null for any other transform. No transform at all is [0, 0]. */
function translation(value) {
  if (value === undefined || value.trim() === '') return [0, 0];
  const number = '[-+]?(?:\\d+\\.?\\d*|\\.\\d+)(?:e[-+]?\\d+)?';
  const m = new RegExp(`^\\s*translate\\(\\s*(${number})(?:(?:\\s*,\\s*|\\s+)(${number}))?\\s*\\)\\s*$`, 'i').exec(value);
  if (!m) return null;
  const move = [Number(m[1]), Number(m[2] ?? 0)];
  return move.every(Number.isFinite) ? move : null;
}

const isWhite = (fill) => /^(#fff|#ffffff|white)$/i.test((fill ?? '').trim());

/**
 * What the printer needs to know about one artwork file. Throws an Error whose
 * message says what to change; `where` is the file's name for that message.
 *
 *   back   null, or { start, end } of the whole back panel in the text, and
 *          `qrFor`: the address its QR code was made for, if the file says
 *   tile   null, or the QR code's tile in the artwork's own units
 */
export function readArt(svg, where) {
  const fail = (message) => {
    throw new Error(`${where}: ${message} See docs/CANS.md.`);
  };
  let all;
  try {
    all = tags(svg);
  } catch (error) {
    fail(`${error.message}.`);
  }
  const root = all[0];
  if (!root || root.name !== 'svg' || root.kind !== 'open') fail('it does not start with an <svg> tag.');
  const box = (root.attrs.viewBox ?? '').trim().split(/[\s,]+/).map(Number);
  if (box.length !== 4 || box[0] !== 0 || box[1] !== 0 || box[2] !== WRAP.width || box[3] !== WRAP.height) fail(`it must have viewBox="0 0 ${WRAP.width} ${WRAP.height}".`);

  // Everything in the file itself, and all lettering as outlines.
  for (const t of all) {
    if (t.kind === 'close') continue;
    const name = t.name.toLowerCase().replace(/^svg:/, '');
    if (['text', 'tspan', 'textpath'].includes(name)) fail('it has <text>. Turn lettering into outlines ("Convert to outlines" or "Object to path" in your drawing program): text is drawn with whatever font the computer has.');
    if (['image', 'foreignobject', 'script', 'iframe'].includes(name)) fail(`it has <${t.name}>. Keep the artwork to shapes drawn in the file: no embedded pictures, no scripts.`);
    for (const [key, value] of Object.entries(t.attrs)) {
      if (/^(xlink:)?href$/i.test(key) && !value.trim().startsWith('#')) fail(`<${t.name}> links to "${value.slice(0, 40)}". Everything must be inside the file.`);
      for (const ref of value.matchAll(/url\(\s*(['"]?)([^)'"]*)\1\s*\)/g)) if (!ref[2].trim().startsWith('#')) fail(`<${t.name}> uses url(${ref[2].slice(0, 40)}). Everything must be inside the file.`);
    }
  }
  if (/@import/i.test(svg)) fail('its style uses @import. Everything must be inside the file.');
  // A style sheet may point outside the file too.
  for (const ref of svg.matchAll(/url\(\s*(['"]?)([^)'"]*)\1\s*\)/g)) if (!ref[2].trim().startsWith('#')) fail(`it uses url(${ref[2].slice(0, 40)}). Everything must be inside the file.`);

  // The back panel: one group with id="ingredients", or none.
  const named = all.filter((t) => t.kind !== 'close' && t.attrs.id === 'ingredients');
  if (named.length === 0) return { back: null, tile: null };
  if (named.length > 1) fail(`${named.length} things have id="ingredients". The printer cannot tell which is the back panel; keep one.`);
  const group = named[0];
  if (group.name !== 'g' || group.kind !== 'open') fail('id="ingredients" must be on a group (<g>) that holds the whole back panel.');
  const from = all.indexOf(group);
  let depth = 0;
  let to = -1;
  for (let k = from; k < all.length; k++) {
    if (all[k].kind === 'open') depth++;
    else if (all[k].kind === 'close') depth--;
    if (depth === 0) {
      to = k;
      break;
    }
  }
  if (to < 0 || all[to].name !== 'g') fail('the group with id="ingredients" is not closed properly.');
  // Standing on its own under <svg>: inside something turned or scaled, its place could not be worked out.
  let outer = 0;
  for (let k = 1; k < from; k++) outer += all[k].kind === 'open' ? 1 : all[k].kind === 'close' ? -1 : 0;
  if (outer !== 0) fail('the group with id="ingredients" must stand directly under <svg>, not inside another group.');
  const move = translation(group.attrs.transform);
  if (!move) fail(`the group with id="ingredients" has transform="${group.attrs.transform}". Only translate(x y) is understood there.`);
  const back = { start: group.start, end: all[to].end, qrFor: group.attrs['data-qr'] ?? null };

  // The QR code's tile. The printer marks the one it draws with id="qr-tile" and goes by that.
  // In a file from before the mark, the tile is the panel's one white square; with none or
  // several of those (a white panel, a white box of the author's) it asks for the mark.
  const inside = all.slice(from + 1, to);
  const open = [];
  const marked = [];
  const squares = [];
  for (const t of inside) {
    if (t.kind === 'close') {
      open.pop();
      continue;
    }
    const moved = !!t.attrs.transform || open.some((o) => o.attrs.transform);
    if (t.attrs.id === 'qr-tile') marked.push({ t, moved });
    else if (t.name === 'rect' && isWhite(t.attrs.fill) && Number(t.attrs.width) > 0 && Number(t.attrs.width) === Number(t.attrs.height)) squares.push({ t, moved });
    if (t.kind === 'open') open.push(t);
  }
  const mark = 'Give the tile of the QR code id="qr-tile": <rect id="qr-tile" … fill="#fff"/>.';
  if (marked.length > 1) fail(`${marked.length} things have id="qr-tile". Keep it on the QR code's tile only.`);
  if (marked.length && marked[0].t.name !== 'rect') fail('id="qr-tile" must be on the <rect> behind the QR code.');
  if (!marked.length && squares.length > 1) fail(`the "ingredients" group has ${squares.length} white squares, and the printer cannot tell which is behind the QR code. ${mark}`);
  const found = marked[0] ?? squares[0];
  if (!found) fail(`the "ingredients" group has no tile for the QR code (a white square, <rect id="qr-tile" … fill="#fff"/>). Put it back, or take the id off the group if this can has no QR code.`);
  if (found.moved) fail('the tile of the QR code is turned or moved by a transform. Keep it a plain <rect> in the "ingredients" group.');
  const [x, y, width, height] = ['x', 'y', 'width', 'height'].map((k) => Number(found.t.attrs[k] ?? (k === 'x' || k === 'y' ? 0 : NaN)));
  if (![x, y, width, height].every(Number.isFinite) || width <= 0 || height <= 0) fail('the tile of the QR code needs plain numbers for x, y, width and height.');
  const tile = { x: move[0] + x, y: move[1] + y, width, height };
  if (tile.x < 0 || tile.x + tile.width > WRAP.width) fail('the QR code is partly off the artwork, left or right.');
  if (tile.y < BAND.top || tile.y + tile.height > BAND.bottom) fail(`the QR code is not on the part of the print that comes off (between y = ${BAND.top} and y = ${BAND.bottom}).`);
  return { back, tile };
}
