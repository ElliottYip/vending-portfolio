#!/usr/bin/env node
// Prints the cans and the machine's own lettering from content/.
//
//   npm run cans                  write the files
//   npm run cans -- --check       write nothing; fail if a file is out of date
//   npm run cans -- --eject <slug>   also save that can's artwork as
//                                 content/wraps/<slug>.svg, to edit by hand
//   npm run cans -- --no-pictures    leave the collection's can pictures alone
//
// A can is printed all over, like a drinks can: the artwork is one picture of
// the whole way round, from the neck to where the bottom turns in.
//
// Where a can's artwork comes from:
//   content/wraps/<slug>.svg   if that file exists, it is the artwork, as it is.
//                              2262 x 1370, one unit a tenth of a millimetre on
//                              the can. The front is centred on x = 565.5 and
//                              the back on x = 1696.5; the two ends meet at the
//                              can's side. Nothing drawn leaves the metal bare.
//                              All lettering must be outlines. See docs/CANS.md.
//   otherwise                  it is drawn from the project's "can" entry in
//                              content/projects.json (scripts/lib/can-art.mjs).
//
// Run it after changing anything in content/: a name, a colour, a layout, the
// order of the projects, the name on the machine. The build stops and says so
// when it has not been run.
//
// What it writes:
// - content/labels/<slug>.png        the print, all the way round, bare metal
//                                    left clear: what the can in the hand wears
// - content/labels/<slug>.thumb.png  a small copy for the cans on the shelf
// - content/labels/<slug>.flat.webp  the middle of the print laid flat, as it
//                                    is once pulled off the can, on silver:
//                                    the picture at the top of a project's page
// - content/labels/codes.json        the code and the text each can was made
//                                    with, where the QR code is on the flat
//                                    picture, and the print's main colour
// - public/models/machine.glb        its `Marquee` (the lit sign), `Serial`
//                                    (the plate) and key lettering pictures
// - content/cans/<slug>.webp, .turn.webp   the can pictures of the collection,
//                                    by scripts/prerender-cans.mjs, when a
//                                    Chromium-based browser is on this computer
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { drawWrap } from './lib/can-art.mjs';
import { assignCodes, machineMark, printed } from './lib/codes.mjs';
import { artOf, designOf, loadContent } from './lib/content.mjs';
import { fixedPictures, marqueeSvg, plateSvg, plateWorks } from './lib/machine-art.mjs';
import { glbBytes, readGlb, readImage, replaceImage } from './lib/pack-glb.mjs';
import { canIsCurrent, digest, filesOf, pictureIsCurrent, readRecord } from './lib/printed.mjs';
import { readArt } from './lib/svg.mjs';
import { BAND, FLAT, PRINT, SILVER_INK, THUMB, WRAP } from './lib/wrap.mjs';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');

const render = (svg) => sharp(Buffer.from(svg)).removeAlpha().png({ compressionLevel: 9 }).toBuffer();

const toLinear = (v) => +(v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4).toFixed(4);

/** The three pictures of one print, and what the page needs to know about it. */
async function draw(svg) {
  const source = Buffer.from(svg);
  // Made smaller, the picture's outermost columns come out part clear: the
  // resize takes what lies beyond the edge for nothing. The artwork goes all
  // the way round the can and its two ends meet there, so that showed as a
  // thin pale line down the can. Each end column is given its neighbour's.
  // The artwork is always drawn at its own size first and only then made smaller. Some of it has
  // outlines of a fixed width whatever the scale (a hairline of bare metal round a name), and
  // asked for a small picture in one go sharp draws the artwork straight at that size: those
  // outlines came out up to five times too wide.
  const whole = new Map();
  const raster = async (width, height, from = source) => {
    if (!whole.has(from)) whole.set(from, await sharp(from, { density: 72 }).png().toBuffer());
    const { data, info } = await sharp(whole.get(from)).resize(width, height, { fit: 'fill' }).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    for (let y = 0; y < height; y++) {
      const row = y * width * 4;
      data.copyWithin(row, row + 4, row + 8);
      data.copyWithin(row + (width - 1) * 4, row + (width - 2) * 4, row + (width - 1) * 4);
    }
    return { data, info };
  };
  // The main colour: the mean of what is printed. Clear pixels are given it too,
  // under their clearness, so the edge of the print does not darken when the
  // picture is drawn small.
  const small = (await raster(THUMB.width, THUMB.height)).data;
  let sum = [0, 0, 0], weight = 0;
  for (let i = 0; i < small.length; i += 4) { const a = small[i + 3] / 255; weight += a; for (let k = 0; k < 3; k++) sum[k] += small[i + k] * a; }
  const mean = sum.map((v) => Math.round(v / Math.max(weight, 1)));
  const bled = async (width, height) => {
    const { data, info } = await raster(width, height);
    for (let i = 0; i < data.length; i += 4) {
      const a = data[i + 3] / 255;
      for (let k = 0; k < 3; k++) data[i + k] = Math.round(data[i + k] * a + mean[k] * (1 - a));
    }
    return sharp(data, { raw: info }).png({ compressionLevel: 9 }).toBuffer();
  };
  // The ground: the colour the print has along the two lines it tears on, where the wall meets
  // the shoulder and the foot. It is what the can is under the part that comes off, so that torn
  // open it is one can from top to bottom. A can printed all over in silver ink is that same silver
  // ink under its print, like its own shoulder. None where the artwork leaves the line clear: that
  // can is bare metal under its print.
  const full = await raster(PRINT.width, PRINT.height);
  const seen = new Map();
  for (const line of [BAND.top, BAND.bottom]) {
    const at = Math.round((line / WRAP.height) * PRINT.height);
    for (const y of [at - 1, at, at + 1]) {
      for (let x = 0; x < PRINT.width; x++) {
        const i = (y * PRINT.width + x) * 4;
        const key = full.data[i + 3] < 128 ? 'none' : `${full.data[i]},${full.data[i + 1]},${full.data[i + 2]}`;
        seen.set(key, (seen.get(key) ?? 0) + 1);
      }
    }
  }
  const [most] = [...seen].sort((a, b) => b[1] - a[1])[0];
  const ground = most === 'none' ? null : most.split(',').map(Number).map(toLinear);
  const print = await bled(PRINT.width, PRINT.height);
  const thumb = await bled(THUMB.width, THUMB.height);
  const scale = FLAT.width / WRAP.width;
  const tall = Math.round(WRAP.height * scale);
  const silver = Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${FLAT.width}" height="${tall}"><linearGradient id="s">${FLAT.silver.map(([at, colour]) => `<stop offset="${at}" stop-color="${colour}"/>`).join('')}</linearGradient><rect width="100%" height="100%" fill="url(#s)"/></svg>`,
  );
  // In two steps: sharp cuts before it lays one picture on another, whatever order they are asked for in.
  // Laid flat, a print with silver ink in it is shown on the same bright
  // silver as the others: the ink's own flat grey is left out of this one picture.
  const bare = Buffer.from(svg.replace(new RegExp(`<(rect|path)[^>]*fill="${SILVER_INK}"[^>]*/>`, 'g'), ''));
  const drawn = await raster(FLAT.width, tall, bare);
  const laid = await sharp(silver).composite([{ input: await sharp(drawn.data, { raw: drawn.info }).png().toBuffer() }]).removeAlpha().png().toBuffer();
  const flat = await sharp(laid)
    .extract({ left: 0, top: Math.round(BAND.top * scale), width: FLAT.width, height: FLAT.height })
    // WebP, all but lossless: no pixel is more than 2 in 255 from what was drawn, at half the
    // size of the PNG. This one is only ever shown as a picture on the page; the two the
    // machine prints from stay PNG, exact.
    .webp({ nearLossless: true, quality: 60, effort: 3 })
    .toBuffer();
  return { print, thumb, flat, paper: mean.map(toLinear), ground };
}

/** Line ends as on Linux, so the same artwork has the same fingerprint wherever it was checked out. */
const unix = (text) => text.replace(/\r\n?/g, '\n');

/**
 * Draws every can, the machine's sign and its plate.
 *
 * Nothing is written until everything has been drawn: a mistake in the fifth
 * can leaves the first four as they were (only --eject saves its file before
 * that). Then the pictures that no longer hold are taken away, each file is
 * written beside its place and moved in, and the record (codes.json) goes last,
 * so a run that is cut short is seen as such by the next one and by the build.
 *
 *   root    the folder that holds content/ and public/ (this repository)
 *   check   write nothing; `stale` in the result lists what is out of date
 *   eject   slugs whose drawn artwork is saved as content/wraps/<slug>.svg first
 */
export async function drawAll({ root = repo, check = false, eject = [], log = console.log } = {}) {
  const at = (...p) => path.join(root, ...p);
  if (check && eject.length) throw new Error('--check writes nothing and --eject writes a file: use one or the other.');
  let loaded = loadContent(root);

  // Saving a can's artwork comes first: from here on that file is what the can is made from.
  for (const slug of eject) {
    const p = assignCodes(loaded.registry).find((q) => q.slug === slug);
    if (!p) throw new Error(`--eject ${slug}: content/projects.json has no project with that slug.`);
    const file = at('content', 'wraps', `${slug}.svg`);
    if (artOf(root, slug)) throw new Error(`--eject ${slug}: content/wraps/${slug}.svg is already there. Delete it first if you want the drawn can saved again.`);
    fs.mkdirSync(at('content', 'wraps'), { recursive: true });
    fs.writeFileSync(file, drawWrap({ project: { ...p, ...loaded.copy.projects[slug] }, strings: loaded.copy.label, qr: loaded.site.qr }));
    log(`Saved content/wraps/${slug}.svg. From now on this file is the can's artwork: changes to its text or colours in content/projects.json no longer change the can. Delete the file to go back.`);
  }
  if (eject.length) loaded = loadContent(root);
  const { site, registry, copy } = loaded;
  const coded = assignCodes(registry);
  const published = coded.filter((p) => p.visibility === 'public').length;

  const stale = [];
  /** What will be written and taken away, once everything is drawn. */
  const writes = [];
  const removes = [];
  const put = (file, data) => {
    if (fs.existsSync(file) && fs.readFileSync(file).equals(data)) return false;
    stale.push(path.relative(root, file));
    writes.push([file, data]);
    return true;
  };

  const before = readRecord(root);
  const codes = {};
  for (const p of coded) {
    const text = copy.projects[p.slug];
    const file = artOf(root, p.slug);
    const own = !!file;
    const where = `content/wraps/${p.slug}.svg`;
    const svg = own ? unix(fs.readFileSync(file, 'utf8')) : drawWrap({ project: { ...p, ...text }, strings: copy.label, qr: site.qr });
    const art = readArt(svg, own ? where : `the drawn can of "${p.slug}"`);
    const soon = !!p.comingSoon;
    // A can that is only announced keeps its front and loses what is read off its back
    // (the question, the ingredients, the QR code), and no flat picture of it is made:
    // there is no page for it to head. The artwork file itself is left whole.
    // In a hand-drawn file the printer knows the back panel only by its id. Without one it
    // cannot tell whether anything not yet public is drawn there, so it asks to be told.
    if (soon && own && !art.back && p.can.frontOnly !== true) {
      throw new Error(`${where}: "${p.slug}" is only announced ("comingSoon"), and this file has no group with id="ingredients" for the printer to leave out. It cannot tell whether the artwork shows anything that is not public yet. If everything drawn in it may be shown now, say so in content/projects.json: "can": { "frontOnly": true }. See docs/CANS.md.`);
    }
    // A hand-drawn back panel carries the QR code it was saved with. The page's link follows
    // content/site.json; a code that leads somewhere else is not printed.
    if (!soon && own && art.back?.qrFor && art.back.qrFor !== site.qr.url) {
      throw new Error(`${where}: its QR code was made for ${art.back.qrFor}, and content/site.json now says ${site.qr.url}. Delete the file and run "npm run cans -- --eject ${p.slug}" to draw it again, or replace the code yourself and change data-qr on the "ingredients" group to the new address (take data-qr off to look after it yourself from now on). See docs/CANS.md.`);
    }
    const shown = soon && art.back ? svg.slice(0, art.back.start) + svg.slice(art.back.end) : svg;
    // A hand-drawn can may leave the QR code out; then its page shows none.
    const qr = soon ? null : art.tile;
    const design = designOf(root, p);
    const mark = printed(p.code, text, copy.label, soon, design);
    // Drawn again only when what it is made from has changed: the same text, colours and artwork give the same pictures.
    const kept = before.labels?.[p.slug];
    let entry = kept;
    let changed = false;
    if (!canIsCurrent(root, p.slug, kept, p.code, mark, soon)) {
      const made = await draw(shown);
      const pictures = { png: made.print, 'thumb.png': made.thumb, 'flat.webp': made.flat };
      const files = {};
      for (const name of filesOf(soon)) {
        changed = put(at('content', 'labels', `${p.slug}.${name}`), pictures[name]) || changed;
        files[name] = digest(pictures[name]);
      }
      entry = { paper: made.paper, ground: made.ground, files };
      if (!changed) stale.push(`content/labels/codes.json (${p.slug})`);
    }
    // Its pictures in the collection, if they show another print (this run's change, or one that
    // an earlier run was cut short in the middle of): taken away until they are drawn again.
    const pictured = pictureIsCurrent({ pictured: kept?.pictured, files: entry.files });
    if (!pictured) {
      for (const name of [`${p.slug}.webp`, `${p.slug}.turn.webp`]) {
        if (!fs.existsSync(at('content', 'cans', name))) continue;
        stale.push(`content/cans/${name} (shows another print)`);
        removes.push(at('content', 'cans', name));
      }
    }
    codes[p.slug] = {
      code: p.code,
      printed: mark,
      // On the flat picture, as shares of its width and height.
      qr: qr && { x: qr.x / WRAP.width, y: (qr.y - BAND.top) / (BAND.bottom - BAND.top), width: qr.width / WRAP.width, height: qr.height / (BAND.bottom - BAND.top) },
      // The print's main colour, linear RGB.
      paper: entry.paper,
      // Linear RGB, or null for a can that is bare metal under its print.
      ground: entry.ground,
      art: own ? sha(svg).slice(0, 16) : null,
      // A short digest of each file, so one that was cut short or swapped is printed again.
      files: entry.files,
      // The print its pictures in content/cans were drawn from (scripts/prerender-cans.mjs writes it).
      ...(pictured ? { pictured: kept.pictured } : {}),
    };
    log(`${p.code}  ${p.visibility === 'public' ? '      ' : 'draft '} ${p.slug.padEnd(22)} ${own ? 'content/wraps' : (p.can.layout ?? 'bigtype').padEnd(13)}${soon ? '  coming soon: no back' : ''}${changed ? '  (printed)' : ''}`);
  }

  // The machine's own lettering: the lit sign, the plate, and the words on its keys and shelves.
  const mark = machineMark(site, published);
  const model = at('public', 'models', 'machine.glb');
  let glb = readGlb(model);
  // Kept only if the pictures in the model are still the ones the record names.
  const machineKept = before.machine === mark && before.plate?.sha256 === sha(readImage(glb, 'Serial')) && before.sign?.sha256 === sha(readImage(glb, 'Marquee'));
  if (!machineKept) {
    const pictures = [['Marquee', await render(marqueeSvg(site.marquee))], ['Serial', await render(plateSvg(site.plate, published))]];
    for (const [name, svg] of Object.entries(fixedPictures())) pictures.push([name, await render(svg)]);
    let redrawn = false;
    for (const [name, picture] of pictures) {
      if (readImage(glb, name).equals(picture)) continue;
      stale.push(`public/models/machine.glb (${name === 'Marquee' ? 'sign' : name === 'Serial' ? 'plate' : name})`);
      glb = replaceImage(glb, name, picture);
      redrawn = true;
    }
    if (redrawn) writes.push([model, glbBytes(glb)]);
    else if (before.machine !== mark) stale.push('content/labels/codes.json (machine)');
  }
  const record = { machine: mark, plate: { count: published, sha256: sha(readImage(glb, 'Serial')) }, sign: { sha256: sha(readImage(glb, 'Marquee')) }, labels: codes };

  // Pictures of projects that are no longer in the list.
  const known = new Set(coded.flatMap((p) => filesOf(!!p.comingSoon).map((name) => `${p.slug}.${name}`)).concat('codes.json'));
  for (const [folder, keep] of [['labels', (name) => known.has(name)], ['cans', (name) => coded.some((p) => name === `${p.slug}.webp` || name === `${p.slug}.turn.webp`)]]) {
    if (!fs.existsSync(at('content', folder))) continue;
    for (const name of fs.readdirSync(at('content', folder))) {
      if (name.startsWith('.') || keep(name)) continue;
      stale.push(`content/${folder}/${name} (not in the list)`);
      removes.push(at('content', folder, name));
    }
  }
  // The record goes last.
  put(at('content', 'labels', 'codes.json'), Buffer.from(JSON.stringify(record, null, 2) + '\n'));

  if (!check) {
    fs.mkdirSync(at('content', 'labels'), { recursive: true });
    // Taking away comes first: an old picture of a can must be gone before its print is replaced.
    // One that cannot be taken away stops the run here, with every print still as it was.
    for (const file of removes) fs.rmSync(file, { force: true });
    for (const [file, data] of writes) {
      const beside = `${file}.writing`;
      fs.writeFileSync(beside, data);
      fs.renameSync(beside, file);
    }
  }
  log(`machine: "${site.marquee.name}" on the sign, "${plateWorks(site.plate, published).replace(/\s+/g, ' ')}" on the plate`);
  if (!check) log(stale.length ? `Wrote ${writes.length} file${writes.length === 1 ? '' : 's'}${removes.length ? `, took away ${removes.length}` : ''}.` : 'Nothing to print: everything is up to date.');
  // The cans that have no picture for the collection (yet, or any more): the still or the strip of it turning.
  const gone = new Set(check ? [] : removes);
  const has = (name) => fs.existsSync(at('content', 'cans', name)) && !gone.has(at('content', 'cans', name));
  const unpictured = coded.map((p) => p.slug).filter((slug) => !has(`${slug}.webp`) || !has(`${slug}.turn.webp`));
  return { stale, changed: stale.length > 0, unpictured };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const check = args.includes('--check');
  const eject = args.flatMap((a, i) => (args[i - 1] === '--eject' ? [a] : []));
  const known = new Set(['--check', '--eject', '--no-pictures', ...eject]);
  let result;
  try {
    const odd = args.filter((a) => !known.has(a));
    if (odd.length) throw new Error(`Not understood: ${odd.join(' ')}. Use --check, --eject <slug> or --no-pictures.`);
    if (args.includes('--eject') && !eject.length) throw new Error('--eject needs the slug of a project: npm run cans -- --eject night-bus');
    result = await drawAll({ check, eject });
  } catch (error) {
    // A mistake in the content or the artwork is told in plain words, without a stack trace.
    console.error(`\n${error.name === 'TypeError' || error.name === 'ReferenceError' ? error.stack : error.message}\n`);
    process.exit(1);
  }
  if (check) {
    if (result.stale.length) {
      console.error(`Out of date:\n  ${result.stale.join('\n  ')}\nRun: npm run cans`);
      process.exit(1);
    }
    console.log('Up to date.');
  } else if (!args.includes('--no-pictures') && result.unpictured.length) {
    console.log(`Drawing the collection's picture of ${result.unpictured.length === 1 ? 'one can' : `${result.unpictured.length} cans`}...`);
    const { drawPictures } = await import('./prerender-cans.mjs');
    process.exit(await drawPictures({ only: result.unpictured, missingBrowserIsFine: true }));
  }
}
