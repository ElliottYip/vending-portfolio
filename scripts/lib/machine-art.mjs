// The two pictures on the machine that say whose it is: the lit sign across
// its top and the small plate on its front. Both are drawn from
// content/site.json by `npm run cans` and stored in public/models/machine.glb
// (its `Marquee` and `Serial` images). Lettering is outlines of the fonts in
// fonts/, so the result is the same on every computer.
import { FONTS, font, lettering } from './can-art.mjs';
import { countWord } from './codes.mjs';

FONTS.marquee = { file: 'Archivo-CondensedBlackItalic.ttf' };

/** The sign's picture, pixels. One pixel is the same size on the machine as in the model it was made for. */
export const SIGN = { width: 1852, height: 320 };
const NAVY = '#071b42';
/** The star with its three lines, the machine's own mark. */
const STAR = 'M0 71H99L138 64 152 16 153 63 204 74 151 82 132 138 135 83 97 78H0ZM11 52H110L105 58H6ZM-4 93H92L86 99H-9Z';
/**
 * Where the name may stand: from after the star to before the link. The link's
 * end of the sign is what a visitor presses to open About (ABOUT in src/three/machine.ts),
 * so the name must not reach into it.
 */
const NAME = { from: 398, to: 1300 };
const LINK = { from: 1372, to: 1790 };

export function marqueeSvg({ name, link }) {
  // As tall as the sign allows, and smaller only if the name is long.
  const cap = lettering.capOf('marquee');
  const size = lettering.fit('marquee', name, NAME.to - NAME.from, 178 / cap);
  const made = lettering.outline('marquee', name, size);
  const baseline = 160 + (size * cap) / 2;
  // A short name is centred in its space rather than left against the star.
  const x = NAME.from + Math.max(0, (NAME.to - NAME.from - made.width) / 2) * 0.5;
  const words = link.toUpperCase();
  const arrow = 96;
  const linkSize = lettering.fit('marquee', words, LINK.to - LINK.from - arrow - 26, 64, 0.02);
  const linkWide = lettering.widthOf('marquee', words, linkSize, 0.02);
  const linkX = LINK.to - arrow - 26 - linkWide;
  const linkBase = 160 + (linkSize * cap) / 2;
  const ax = LINK.to - arrow;
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${SIGN.width}" height="${SIGN.height}" viewBox="0 0 ${SIGN.width} ${SIGN.height}">` +
    '<defs><radialGradient id="ice" r="69%"><stop offset="0%" stop-color="#fcfeff"/><stop offset="64%" stop-color="#e1f7ff"/><stop offset="90%" stop-color="#b3dbee"/><stop offset="100%" stop-color="#6d98ad"/></radialGradient></defs>' +
    `<rect x="0" y="0" width="${SIGN.width}" height="${SIGN.height}" fill="url(#ice)"/>` +
    `<g transform="translate(80 68.86) skewX(-11) scale(1.283)"><path d="${STAR}" fill="#ff590d"/></g>` +
    `<path transform="translate(${x.toFixed(1)} ${baseline.toFixed(1)})" d="${made.d}" fill="${NAVY}"/>` +
    lettering.text('marquee', words, { x: linkX, y: linkBase, size: linkSize, spacing: 0.02, fill: NAVY, anchor: 'start' }) +
    `<path d="M${ax} 160H${ax + 80}M${ax + 55} 134L${ax + 82} 160 ${ax + 55} 187" fill="none" stroke="${NAVY}" stroke-width="10"/>` +
    '</svg>'
  );
}

/** The plate's middle line as it is printed: the count in words, and ONE WORK for a single project. */
export function plateWorks(lines, count) {
  return lines.works.replace('{COUNT}', countWord(count).toUpperCase()).replace(/^(ONE\s+)WORKS\b/, count === 1 ? '$1WORK' : '$&');
}

/** The plate: three lines beside the star. `{COUNT}` in a line becomes the number of works, in words. */
export function plateSvg(lines, count) {
  const ice = '#e6fbff';
  const word = countWord(count).toUpperCase();
  const row = (x, y, size, weight, spacing, words) => lettering.text(weight, words, { x, y, size: lettering.fit(weight, words, 1266 - x - 36, size, spacing / size), spacing: spacing / size, fill: ice, anchor: 'start' });
  return (
    '<svg xmlns="http://www.w3.org/2000/svg" width="1266" height="312" viewBox="0 0 1266 312">' +
    '<rect x="0" y="0" width="1266" height="312" fill="#101823"/>' +
    `<g transform="translate(33 44) scale(1.15)"><path d="${STAR}" fill="#efe2c5"/></g>` +
    row(323, 93, 57, 'bold', 1, lines.title.replace('{COUNT}', word)) +
    row(326, 180, 37, 'medium', 2, plateWorks(lines, count)) +
    row(326, 247, 33, 'medium', 2, lines.spec.replace('{COUNT}', word)) +
    '</svg>'
  );
}

/**
 * The lettering that never changes: the words over the three keys, the shelf
 * codes, PICK UP on the bay and VEND on the red key. Each is one picture in the
 * model, drawn here so that all the machine's lettering comes from the fonts
 * in fonts/. Sizes and places are the model's: its parts are mapped onto these
 * pictures as they are.
 */
export function fixedPictures() {
  const NAVY = '#071b42';
  const ICE = '#e6fbff';
  /** A word of capitals `cap` pixels high, spaced out to be exactly `wide`, centred on `cx` with its baseline at `y`. */
  const word = (weight, string, cx, y, cap, wide, fill) => {
    const size = cap / lettering.capOf(weight);
    const natural = lettering.widthOf(weight, string, size);
    const spacing = string.length > 1 ? (wide - natural) / (string.length - 1) / size : 0;
    return lettering.text(weight, string, { x: cx, y, size, spacing, fill });
  };
  const sheet = (width, height, fill, body) => `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><rect width="${width}" height="${height}" fill="${fill}"/>${body}</svg>`;
  let codes = '';
  for (let row = 0; row < 4; row++) for (let col = 0; col < 5; col++) codes += lettering.text('bold', `${'ABCD'[row]}${col + 1}`, { x: col * 256 + 128, y: row * 128 + 97, size: 68 / lettering.capOf('bold'), fill: ICE });
  return {
    Controls: sheet(1536, 112, '#899499', word('bold', 'PREV', 163.5, 80, 38, 151, NAVY) + word('bold', 'NEXT', 496, 80, 38, 150, NAVY) + word('bold', 'DISPENSE', 1274.5, 80, 38, 291, NAVY)),
    Index: sheet(1280, 512, '#091920', codes),
    Pickup: sheet(1024, 160, '#111822', word('medium', 'PICK UP', 513, 113, 60, 482, ICE)),
    Vend: sheet(512, 160, '#ff5809', word('bold', 'VEND', 253, 118, 76, 302, NAVY)),
  };
}

/** Makes sure every font the machine's pictures need can be read. */
export const fontsReady = () => ['Archivo-CondensedBlackItalic.ttf', 'Archivo-ExpandedBlackItalic.ttf', 'Inter-500.ttf', 'Inter-700.ttf'].forEach(font);
