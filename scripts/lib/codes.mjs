// Shelf codes, worked out from the list of published projects.
//
// One rule, used by the site (config/content-plugin.ts), by the label and
// plate generator (scripts/make-labels.mjs) and by scripts/check-dist.mjs:
//
// - Published projects keep the order of content/projects.json and are shared
//   between the four shelves as evenly as they go, fuller shelves first.
//   Thirteen stand 4, 3, 3, 3. The code is the shelf letter and the place on
//   it, so the codes run A1–A4, B1–B3, C1–C3, D1–D3 with no gaps.
// - Projects that are not published come after all of them. They take the
//   places left free on each shelf (five to a shelf), top shelf first, so a
//   development preview shows every can and no code is used twice. A
//   production build never contains them.
//
// The address of a project is its slug, which does not change when the codes do.
//
// A published project marked `comingSoon` keeps its place and its code: the can
// stands on the shelf and counts as one of the works, but it cannot be taken.

import crypto from 'node:crypto';

export const SHELVES = 'ABCD';
export const PER_SHELF = 5;

const isPublic = (p) => p.visibility === 'public';

/** How many of `count` cans stand on each shelf. */
export function shelfCounts(count) {
  const rows = Math.min(SHELVES.length, count);
  const out = [];
  let placed = 0;
  for (let r = 0; r < rows; r++) {
    const k = Math.ceil((count - placed) / (rows - r));
    out.push(k);
    placed += k;
  }
  return out;
}

/**
 * The registry in display order, each entry with its code.
 * `series` counts from 1 in that order. `total` is what the label prints after
 * the code: the number of published projects, or of all projects on the label
 * of one that is not published.
 */
export function assignCodes(registry) {
  const published = registry.filter(isPublic);
  const withheld = registry.filter((p) => !isPublic(p));
  const capacity = SHELVES.length * PER_SHELF;
  if (registry.length > capacity) throw new Error(`The machine holds ${capacity} cans; content/projects.json lists ${registry.length}.`);
  if (published.length > SHELVES.length * (PER_SHELF - 1)) throw new Error(`The machine shows ${SHELVES.length * (PER_SHELF - 1)} cans; content/projects.json has ${published.length} that are not drafts.`);
  const counts = shelfCounts(published.length);
  while (counts.length < SHELVES.length) counts.push(0);

  const out = [];
  let n = 0;
  counts.forEach((k, r) => {
    for (let i = 0; i < k; i++) out.push({ ...published[n++], code: `${SHELVES[r]}${i + 1}` });
  });
  const free = counts.flatMap((k, r) => Array.from({ length: PER_SHELF - k }, (_, i) => `${SHELVES[r]}${k + i + 1}`));
  withheld.forEach((p, i) => out.push({ ...p, code: free[i] }));
  return out.map((p, i) => ({ ...p, series: i + 1, total: isPublic(p) ? published.length : registry.length }));
}

const ONES = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];

/** A count below a hundred in words, lower case: 13 is "thirteen". */
export function countWord(n) {
  if (!Number.isInteger(n) || n < 0 || n > 99) throw new Error(`No word for ${n}`);
  if (n < 20) return ONES[n];
  return TENS[Math.floor(n / 10)] + (n % 10 ? `-${ONES[n % 10]}` : '');
}

/**
 * A short fingerprint of everything a can's print is made from: its code, the
 * project's name, category, question and ingredients, the label's own strings
 * and `design` (how the can is drawn: its "can" entry, or its own artwork
 * file). `npm run cans` records it; the build compares, so a can printed
 * before any of that last changed is not shipped.
 *
 * A can that is only announced (`comingSoon` in content/projects.json) prints
 * its front and nothing on its back: no question, no ingredients, no QR code.
 */
export function printed(code, copy, strings, soon = false, design = '') {
  if (soon) return crypto.createHash('sha256').update(JSON.stringify([code, copy.title, copy.category, 'coming soon', design])).digest('hex').slice(0, 16);
  const all = [code, copy.title, copy.category, copy.question, copy.facts ?? null, strings.goesIn, strings.comesOut, strings.madeWith, strings.status, strings.qr.url, strings.qr.caption, design];
  return crypto.createHash('sha256').update(JSON.stringify(all)).digest('hex').slice(0, 16);
}

/** The same for the machine's own lettering: the sign, and the plate with its count of works. */
export function machineMark(site, count) {
  return crypto.createHash('sha256').update(JSON.stringify([site.marquee, site.plate, count, 'machine-art-2'])).digest('hex').slice(0, 16);
}
