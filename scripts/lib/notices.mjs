// The text of dist/THIRD-PARTY-NOTICES.txt: the licence of everything in a
// build that is someone else's. One function writes it for the build
// (config/notices-plugin.ts) and again for the check on the finished build
// (scripts/check-dist.mjs), which expects the file to be exactly this.
import fs from 'node:fs';
import path from 'node:path';

/** Code inside one package that is another's work, with a licence of its own: where that licence lies. */
const INSIDE = [{ match: /[\\/]three[\\/]examples[\\/]jsm[\\/]libs[\\/]meshopt_decoder/, name: 'meshoptimizer (decoder, shipped with three.js)', package: 'meshoptimizer' }];

const RULE = '-'.repeat(72);
const isFont = (file) => /\.(woff2?|ttf|otf)$/i.test(file);

/** The name a bundled module is listed under: its package, or null for the site's own code. */
export function nameOfModule(id) {
  const clean = id.split('?')[0].replace(/^\0/, '');
  const m = /[\\/]node_modules[\\/]((?:@[^\\/]+[\\/])?[^\\/]+)[\\/](?!.*[\\/]node_modules[\\/])/.exec(clean);
  if (!m) return null;
  return INSIDE.find((x) => x.match.test(clean))?.name ?? m[1].replace(/\\/g, '/');
}

/** The name a font file is listed under, by the family its file name starts with; null for any other file. */
export function nameOfFont(file) {
  return isFont(file) ? `${path.basename(file).split(/[-.]/)[0].toLowerCase()} (font)` : null;
}

/** A package's folder: node_modules/<name> in `root` or the nearest folder above it. */
function packageDir(root, name) {
  for (let dir = path.resolve(root); ; dir = path.dirname(dir)) {
    const found = path.join(dir, 'node_modules', ...name.split('/'));
    if (fs.existsSync(found)) return found;
    if (dir === path.dirname(dir)) return null;
  }
}

/** The licence text that goes with one name. Throws an Error that says what is missing. */
function licenceOf(root, name) {
  const read = (file) => fs.readFileSync(file, 'utf8').replace(/\r\n?/g, '\n').trim();
  const font = /^([a-z0-9]+) \(font\)$/.exec(name);
  if (font) {
    const file = path.join(root, 'fonts', 'licenses', `${font[1]}-OFL.txt`);
    if (!fs.existsSync(file)) throw new Error(`A font of the family "${font[1]}" is in the build and fonts/licenses/${font[1]}-OFL.txt is missing. Every font that ships needs its licence text there (see fonts/README.md).`);
    return read(file);
  }
  const dir = packageDir(root, INSIDE.find((x) => x.name === name)?.package ?? name);
  const licence = dir && fs.readdirSync(dir).find((f) => /^licen[cs]e(\.(md|txt))?$/i.test(f));
  if (!licence) throw new Error(`"${name}" is in the build and has no licence file to ship with it${dir ? ` (looked in ${dir})` : ''}. Run npm install; if the package has none, do not bundle it.`);
  return read(path.join(dir, licence));
}

/** The whole file, for these names (as `nameOfModule` and `nameOfFont` give them), in a fixed order. */
export function noticesText(root, names) {
  const sorted = [...new Set(names)].sort();
  return [
    'THIRD-PARTY NOTICES',
    '',
    'This site includes the following work by others, each under its own licence.',
    ...sorted.map((name) => `  - ${name}`),
    '',
    ...sorted.flatMap((name) => [RULE, name, RULE, '', licenceOf(root, name), '']),
  ].join('\n');
}

/** The names a notices file lists at its top. */
export function namesIn(text) {
  const lines = text.split('\n');
  const from = lines.findIndex((line) => line.startsWith('  - '));
  if (from < 0) return [];
  const names = [];
  for (let i = from; i < lines.length && lines[i].startsWith('  - '); i++) names.push(lines[i].slice(4));
  return names;
}
