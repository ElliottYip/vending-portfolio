// Is what `npm run cans` printed still what content/ asks for?
//
// content/labels/codes.json is the printer's record: for every can the shelf
// code and a fingerprint of everything it was printed from, and a short digest
// of each file it wrote. The site is built only when the record, the content
// and the files all agree, so a can printed before the text changed, a file
// left half written, or one swapped by hand is never shipped.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { assignCodes, machineMark, printed } from './codes.mjs';
import { designOf, loadContent } from './content.mjs';

/** The files of one can's print, by the ending of their names. */
export const filesOf = (soon) => ['png', 'thumb.png', ...(soon ? [] : ['flat.webp'])];

export const digest = (data) => crypto.createHash('sha256').update(data).digest('hex').slice(0, 16);

const seen = new Map();
/** The digest of a file, or null if it is not there. Read again only when the file has changed. */
export function digestOf(file) {
  let stat;
  try {
    stat = fs.statSync(file);
  } catch {
    return null;
  }
  const stamp = `${stat.size}:${stat.mtimeMs}`;
  const known = seen.get(file);
  if (known?.stamp === stamp) return known.value;
  const value = digest(fs.readFileSync(file));
  seen.set(file, { stamp, value });
  return value;
}

/** The printer's record, or an empty one if it is missing or cannot be read (everything is then printed again). */
export function readRecord(root) {
  try {
    const record = JSON.parse(fs.readFileSync(path.join(root, 'content', 'labels', 'codes.json'), 'utf8'));
    return record && typeof record === 'object' && !Array.isArray(record) ? record : {};
  } catch {
    return {};
  }
}

/** True if this can's record and its files are what `mark` asks for. */
export function canIsCurrent(root, slug, kept, code, mark, soon) {
  if (!kept || kept.code !== code || kept.printed !== mark || !kept.files) return false;
  return filesOf(soon).every((name) => kept.files[name] && digestOf(path.join(root, 'content', 'labels', `${slug}.${name}`)) === kept.files[name]);
}

/**
 * True if the can's pictures for the collection (content/cans) were drawn from the print it
 * has now. The record names the print they show; pictures left from another print, by a run
 * that was cut short or a file put back by hand, are not shown and are drawn again.
 */
export const pictureIsCurrent = (entry) => !!entry?.pictured && entry.pictured === entry.files?.png;

/**
 * Draws one can's pictures for the collection and keeps them, if they still show the can's print.
 *
 * Drawing takes a while, and the print may be replaced meanwhile (content/ saved again while
 * `npm run dev` is on). So the print's digest is taken before `render` is called and compared
 * with the record once it has answered: pictures of a print the can no longer has are thrown
 * away, and the can is left without, to be drawn again. Those that are kept are written beside
 * their place and moved in, and the record then names the print they show.
 *
 *   render   () => Promise<{ still: Buffer, turn?: Buffer }>
 * Returns true if the pictures were kept.
 */
export async function drawPicture(root, slug, render) {
  const print = path.join(root, 'content', 'labels', `${slug}.png`);
  const from = digestOf(print);
  const made = await render();
  const file = path.join(root, 'content', 'labels', 'codes.json');
  const record = readRecord(root);
  const entry = record.labels?.[slug];
  if (!from || !entry || entry.files?.png !== from || digestOf(print) !== from) return false;
  const put = (to, data) => {
    fs.writeFileSync(`${to}.writing`, data);
    fs.renameSync(`${to}.writing`, to);
  };
  fs.mkdirSync(path.join(root, 'content', 'cans'), { recursive: true });
  put(path.join(root, 'content', 'cans', `${slug}.webp`), made.still);
  if (made.turn) put(path.join(root, 'content', 'cans', `${slug}.turn.webp`), made.turn);
  entry.pictured = from;
  put(file, JSON.stringify(record, null, 2) + '\n');
  return true;
}

/**
 * What is out of date, in words, for the content already loaded (`loaded` is
 * what `loadContent(root)` gave). An empty list: build away.
 */
export function outOfDate(root, loaded = loadContent(root)) {
  const { site, registry, copy } = loaded;
  const record = readRecord(root);
  const coded = assignCodes(registry);
  const stale = [];
  for (const p of coded) {
    const mark = printed(p.code, copy.projects[p.slug], copy.label, !!p.comingSoon, designOf(root, p));
    if (!canIsCurrent(root, p.slug, record.labels?.[p.slug], p.code, mark, !!p.comingSoon)) stale.push(`the can of "${p.slug}"`);
  }
  const count = coded.filter((p) => p.visibility === 'public').length;
  if (record.machine !== machineMark(site, count)) stale.push("the machine's sign and plate");
  return stale;
}
