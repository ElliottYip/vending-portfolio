/**
 * The lettering of the machine's display: a face drawn for a dot-matrix
 * panel, one lit dot per mark below. Capitals and figures stand seven dots
 * tall and five wide; small letters are five tall and mostly four wide, with
 * two more rows under the line for the tails of g, j, p, q and y. Widths
 * differ, as on a graphic panel, so the longest project name still fits
 * the glass at a size that can be read.
 *
 * Drawn for this site. Each glyph is written top row first, rows divided by
 * `/`; rows are counted from the top of a capital. A glyph that starts lower
 * (the small letters) says so with a leading number.
 */
const SOURCE: Record<string, string> = {
  A: '..#../.#.#./#...#/#...#/#####/#...#/#...#',
  B: '####./#...#/#...#/####./#...#/#...#/####.',
  C: '.###./#...#/#..../#..../#..../#...#/.###.',
  D: '####./#...#/#...#/#...#/#...#/#...#/####.',
  E: '#####/#..../#..../####./#..../#..../#####',
  F: '#####/#..../#..../####./#..../#..../#....',
  G: '.###./#...#/#..../#.###/#...#/#...#/.###.',
  H: '#...#/#...#/#...#/#####/#...#/#...#/#...#',
  I: '###/.#./.#./.#./.#./.#./###',
  J: '..###/...#./...#./...#./...#./#..#./.##..',
  K: '#...#/#..#./#.#../##.../#.#../#..#./#...#',
  L: '#..../#..../#..../#..../#..../#..../#####',
  M: '#...#/##.##/#.#.#/#.#.#/#...#/#...#/#...#',
  N: '#...#/##..#/##..#/#.#.#/#..##/#..##/#...#',
  O: '.###./#...#/#...#/#...#/#...#/#...#/.###.',
  P: '####./#...#/#...#/####./#..../#..../#....',
  Q: '.###./#...#/#...#/#...#/#.#.#/#..#./.##.#',
  R: '####./#...#/#...#/####./#.#../#..#./#...#',
  S: '.###./#...#/#..../.###./....#/#...#/.###.',
  T: '#####/..#../..#../..#../..#../..#../..#..',
  U: '#...#/#...#/#...#/#...#/#...#/#...#/.###.',
  V: '#...#/#...#/#...#/#...#/#...#/.#.#./..#..',
  W: '#...#/#...#/#...#/#.#.#/#.#.#/##.##/#...#',
  X: '#...#/#...#/.#.#./..#../.#.#./#...#/#...#',
  Y: '#...#/#...#/.#.#./..#../..#../..#../..#..',
  Z: '#####/....#/...#./..#../.#.../#..../#####',
  '0': '.###./#...#/#..##/#.#.#/##..#/#...#/.###.',
  '1': '..#../.##../..#../..#../..#../..#../.###.',
  '2': '.###./#...#/....#/...#./..#../.#.../#####',
  '3': '.###./#...#/....#/..##./....#/#...#/.###.',
  '4': '...#./..##./.#.#./#..#./#####/...#./...#.',
  '5': '#####/#..../####./....#/....#/#...#/.###.',
  '6': '..##./.#.../#..../####./#...#/#...#/.###.',
  '7': '#####/....#/...#./..#../.#.../.#.../.#...',
  '8': '.###./#...#/#...#/.###./#...#/#...#/.###.',
  '9': '.###./#...#/#...#/.####/....#/...#./.##..',
  a: '2/.##./...#/.###/#..#/.###',
  b: '#.../#.../###./#..#/#..#/#..#/###.',
  c: '2/.##./#..#/#.../#..#/.##.',
  d: '...#/...#/.###/#..#/#..#/#..#/.###',
  e: '2/.##./#..#/####/#.../.###',
  f: '.##/#../###/#../#../#../#..',
  g: '2/.###/#..#/#..#/#..#/.###/...#/.##.',
  h: '#.../#.../###./#..#/#..#/#..#/#..#',
  i: '#/./#/#/#/#/#',
  j: '.#/../.#/.#/.#/.#/.#/.#/#.',
  k: '#.../#.../#..#/#.#./##../#.#./#..#',
  l: '#/#/#/#/#/#/#',
  m: '2/##.#./#.#.#/#.#.#/#.#.#/#.#.#',
  n: '2/###./#..#/#..#/#..#/#..#',
  o: '2/.##./#..#/#..#/#..#/.##.',
  p: '2/###./#..#/#..#/#..#/###./#.../#...',
  q: '2/.###/#..#/#..#/#..#/.###/...#/...#',
  r: '2/#.##/##../#.../#.../#...',
  s: '2/.###/#.../.##./...#/###.',
  t: '.#./.#./###/.#./.#./.#./..#',
  u: '2/#..#/#..#/#..#/#..#/.###',
  v: '2/#...#/#...#/.#.#./.#.#./..#..',
  w: '2/#...#/#...#/#.#.#/#.#.#/.#.#.',
  x: '2/#..#/#..#/.##./#..#/#..#',
  y: '2/#..#/#..#/#..#/#..#/.###/...#/.##.',
  z: '2/####/...#/.##./#.../####',
  ' ': '.../.../...',
  '.': '6/#',
  ',': '6/.#/#.',
  ':': '2/#/././././#',
  '-': '3/###',
  '+': '2/.#./###/.#.',
  '/': '..#/..#/.#./.#./.#./#../#..',
  "'": '#/#',
  '!': '#/#/#/#/#/./#',
  '?': '.##./#..#/...#/..#./.#../..../.#..',
  '&': '.##../#..#./#.#../.#.../#.#.#/#..#./.##.#',
  '(': '.#/#./#./#./#./#./.#',
  ')': '#./.#/.#/.#/.#/.#/#.',
  '…': '6/#.#.#',
  // Not a letter: an arrow head, for the row being vended.
  '▸': '1/#../##./###/##./#..',
};

/**
 * The same face a step taller, for a shelf code on its own line: eleven dots
 * tall and seven wide, drawn at that height. Its strokes are one dot, as
 * everywhere on the panel; a panel does not have thick dots and thin ones.
 * Only what a code is made of: the shelf letters and the figures.
 */
const TALL_SOURCE: Record<string, string> = {
  A: '...#.../..#.#../..#.#../.#...#./.#...#./#.....#/#######/#.....#/#.....#/#.....#/#.....#',
  B: '#####../#....#./#.....#/#.....#/#....#./#####../#....#./#.....#/#.....#/#....#./#####..',
  C: '..####./.#....#/#....../#....../#....../#....../#....../#....../#....../.#....#/..####.',
  D: '#####../#....#./#.....#/#.....#/#.....#/#.....#/#.....#/#.....#/#.....#/#....#./#####..',
  E: '#######/#....../#....../#....../#....../#####../#....../#....../#....../#....../#######',
  F: '#######/#....../#....../#....../#....../#####../#....../#....../#....../#....../#......',
  '0': '..###../.#...#./#.....#/#....##/#...#.#/#..#..#/#.#...#/##....#/#.....#/.#...#./..###..',
  '1': '...#.../..##.../.#.#.../...#.../...#.../...#.../...#.../...#.../...#.../...#.../.#####.',
  '2': '.#####./#.....#/......#/......#/.....#./....#../...#.../..#..../.#...../#....../#######',
  '3': '.#####./#.....#/......#/......#/.....#./..###../.....#./......#/......#/#.....#/.#####.',
  '4': '.....#./....##./...#.#./..#..#./.#...#./#....#./#######/.....#./.....#./.....#./.....#.',
  '5': '#######/#....../#....../#....../######./......#/......#/......#/......#/#.....#/.#####.',
  '6': '..####./.#...../#....../#....../######./#.....#/#.....#/#.....#/#.....#/#.....#/.#####.',
  '7': '#######/......#/.....#./.....#./....#../....#../...#.../...#.../..#..../..#..../..#....',
  '8': '.#####./#.....#/#.....#/#.....#/#.....#/.#####./#.....#/#.....#/#.....#/#.....#/.#####.',
  '9': '.#####./#.....#/#.....#/#.....#/#.....#/.######/......#/......#/......#/.....#./.####..',
};
export const TALL_CAP = 11;

/** Height of a capital, and how far a tail goes under the line, in dots. */
export const CAP = 7;
export const TAIL = 2;

interface Glyph {
  width: number;
  /** The lit dots: across, then down from the top of a capital. */
  dots: [number, number][];
}

function read(source: Record<string, string>) {
  const face = new Map<string, Glyph>();
  for (const [char, drawing] of Object.entries(source)) {
    const rows = drawing.split('/');
    const from = /^\d+$/.test(rows[0]) ? Number(rows.shift()) : 0;
    const dots: [number, number][] = [];
    rows.forEach((row, y) => [...row].forEach((mark, x) => mark === '#' && dots.push([x, from + y])));
    face.set(char, { width: Math.max(...rows.map((r) => r.length)), dots });
  }
  return face;
}
const GLYPHS = read(SOURCE);
const TALL = read(TALL_SOURCE);
/** A character the face has no drawing for: an open box, so the gap shows. */
const MISSING: Glyph = {
  width: 4,
  dots: [0, 1, 2, 3].flatMap((x) => [[x, 1], [x, 6]] as [number, number][]).concat([2, 3, 4, 5].flatMap((y) => [[0, y], [3, y]] as [number, number][])),
};

const glyph = (char: string) => GLYPHS.get(char) ?? MISSING;

/** Width of a line in dots: `gap` dark columns between letters, `scale` dots to each of the face's. */
export function measure(text: string, gap = 1, scale = 1) {
  let width = 0;
  for (const char of text) width += glyph(char).width * scale + gap;
  return Math.max(0, width - gap);
}

/**
 * Calls `light` for every dot of `text` that is lit, with its left edge at
 * `x` and the top of its capitals at `y`. At `scale` 2 or more each dot of the
 * face is a block of that many dots a side, as a panel sets large figures.
 * Returns the width set.
 */
export function set(text: string, x: number, y: number, light: (x: number, y: number) => void, gap = 1, scale = 1) {
  let at = x;
  for (const char of text) {
    const g = glyph(char);
    for (const [dx, dy] of g.dots) {
      for (let sy = 0; sy < scale; sy++) for (let sx = 0; sx < scale; sx++) light(at + dx * scale + sx, y + dy * scale + sy);
    }
    at += g.width * scale + gap;
  }
  return Math.max(0, at - gap - x);
}

/** The longest start of `text` that fits `width` dots, ending in an ellipsis where it was cut. */
export function fit(text: string, width: number, gap = 1, scale = 1) {
  if (measure(text, gap, scale) <= width) return text;
  let out = text;
  while (out.length > 1 && measure(`${out}…`, gap, scale) > width) out = out.slice(0, -1).trimEnd();
  return `${out}…`;
}

/** Whether every character of `text` has a drawing in the taller face. */
export const hasTall = (text: string) => [...text].every((char) => TALL.has(char));

/** As `set`, in the taller face, with the top of the figures at `y`. Only for text `hasTall` accepts. */
export function setTall(text: string, x: number, y: number, light: (x: number, y: number) => void, gap = 2) {
  let at = x;
  for (const char of text) {
    const g = TALL.get(char);
    if (!g) continue;
    for (const [dx, dy] of g.dots) light(at + dx, y + dy);
    at += g.width + gap;
  }
  return Math.max(0, at - gap - x);
}
