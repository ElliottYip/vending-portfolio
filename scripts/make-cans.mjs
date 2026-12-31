#!/usr/bin/env node
// Prints the cans and the machine's own lettering from content/.
//
//   npm run cans                  write the files
//   npm run cans -- --check       write nothing; fail if a file is out of date
//   npm run cans -- --eject <slug>   also save that can's artwork as
//                                 content/wraps/<slug>.svg, to edit by hand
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
// - public/models/machine.glb        its `Marquee` (the lit sign) and `Serial`
//                                    (the plate) pictures
// - content/cans/<slug>.webp, .turn.webp   the can pictures of the collection,
//                                    by scripts/prerender-cans.mjs, when a
//                                    Chromium-based browser is on this computer
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { drawWrap } from './lib/can-art.mjs';
import { assignCodes, countWord, machineMark, printed } from './lib/codes.mjs';
import { designOf, loadContent } from './lib/content.mjs';
import { fixedPictures, marqueeSvg, plateSvg } from './lib/machine-art.mjs';
import { readGlb, readImage, replaceImage, writeGlb } from './lib/pack-glb.mjs';
import { BAND, FLAT, PRINT, SILVER_INK, THUMB, WRAP } from './lib/wrap.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const at = (...p) => path.join(root, ...p);
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');

const render = (svg) => sharp(Buffer.from(svg)).removeAlpha().png({ compressionLevel: 9 }).toBuffer();

const toLinear = (v) => +(v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4).toFixed(4);

/** Where the QR code's white tile is in the artwork, in its own units. */
function findQr(svg, slug) {
  const group = svg.match(/<g id="ingredients" transform="translate\(([\d.]+) ([\d.]+)\)"[^>]*>/);
  const tile = group && svg.slice(group.index).match(/<rect x="(-?[\d.]+)" y="(-?[\d.]+)" width="([\d.]+)" height="([\d.]+)" fill="#fff"\/>/);
  if (!group || !tile) throw new Error(`content/wraps/${slug}.svg: the "ingredients" group or its QR tile was not found`);
  const [gx, gy] = [Number(group[1]), Number(group[2])];
  const [x, y, width, height] = tile.slice(1).map(Number);
  if (gy + y < BAND.top || gy + y + height > BAND.bottom) throw new Error(`content/wraps/${slug}.svg: the QR code is not on the part of the print that comes off`);
  return { x: gx + x, y: gy + y, width, height };
}

/** The artwork without its back panel, for a can that is only announced. */
function withoutBack(svg, slug) {
  const from = svg.indexOf('<g id="ingredients"');
  if (from < 0) return svg;
  const to = svg.indexOf('</g>', from);
  if (to < 0 || svg.slice(from + 2, to).includes('<g')) throw new Error(`content/wraps/${slug}.svg: the "ingredients" group is not a plain group that can be left out`);
  return svg.slice(0, from) + svg.slice(to + 4);
}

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

/** Draws every can, the machine's sign and its plate. With `check`, writes nothing and reports what is out of date. */
export async function drawAll({ check = false, eject = [], log = console.log } = {}) {
  const { site, registry, copy } = loadContent(root);
  const coded = assignCodes(registry);
  const published = coded.filter((p) => p.visibility === 'public').length;
  const stale = [];
  const put = (file, data) => {
    const same = fs.existsSync(file) && fs.readFileSync(file).equals(data);
    if (same) return false;
    stale.push(path.relative(root, file));
    if (!check) fs.writeFileSync(file, data);
    return true;
  };
  for (const slug of eject) if (!coded.some((p) => p.slug === slug)) throw new Error(`--eject ${slug}: content/projects.json has no project with that slug.`);

  fs.mkdirSync(at('content', 'labels'), { recursive: true });
  const before = fs.existsSync(at('content', 'labels', 'codes.json')) ? JSON.parse(fs.readFileSync(at('content', 'labels', 'codes.json'), 'utf8')) : {};
  const codes = {};
  for (const p of coded) {
    const text = copy.projects[p.slug];
    const file = at('content', 'wraps', `${p.slug}.svg`);
    let own = fs.existsSync(file);
    const design = designOf(root, p);
    const mark = printed(p.code, text, copy.label, !!p.comingSoon, design);
    const drawnFrom = () => drawWrap({ project: { ...p, ...text }, strings: copy.label, qr: site.qr });
    if (!own && eject.includes(p.slug)) {
      fs.mkdirSync(at('content', 'wraps'), { recursive: true });
      fs.writeFileSync(file, drawnFrom());
      console.log(`Saved content/wraps/${p.slug}.svg. From now on this file is the can's artwork; delete it to go back to "can" in content/projects.json.`);
      own = true;
    }
    const svg = own ? fs.readFileSync(file, 'utf8') : drawnFrom();
    const where = `content/wraps/${p.slug}.svg`;
    const size = svg.match(/<svg[^>]*viewBox="0 0 (\d+) (\d+)"/);
    if (!size || Number(size[1]) !== WRAP.width || Number(size[2]) !== WRAP.height) throw new Error(`${where} must have viewBox="0 0 ${WRAP.width} ${WRAP.height}". See docs/CANS.md.`);
    if (own && /<text\b|<image\b|<use\b[^>]*href="(?!#)|@import|url\((?!#)/.test(svg)) throw new Error(`${where}: turn lettering into outlines ("Convert to outlines" or "Object to path" in your drawing program) and keep everything inside the file: no <text>, no <image>, no links to other files. See docs/CANS.md.`);
    // A can that is only announced keeps its front and loses what is read off its back
    // (the question, the ingredients, the QR code), and no flat picture of it is made:
    // there is no page for it to head. The artwork file itself is left whole.
    const soon = !!p.comingSoon;
    // A hand-drawn can may leave the QR code out; then its page shows none.
    const qr = !soon && (!own || svg.includes('id="ingredients"')) ? findQr(svg, p.slug) : null;
    // Drawn again only when what it is made from has changed: the same text, colours and artwork give the same pictures.
    const files = [['png', 'print'], ['thumb.png', 'thumb'], ...(soon ? [] : [['flat.webp', 'flat']])];
    const kept = before.labels?.[p.slug];
    const upToDate = kept && kept.printed === mark && files.every(([name]) => fs.existsSync(at('content', 'labels', `${p.slug}.${name}`)));
    let changed = false;
    let entry = kept;
    if (!upToDate) {
      const made = await draw(soon ? withoutBack(svg, p.slug) : svg);
      for (const [name, key] of files) changed = put(at('content', 'labels', `${p.slug}.${name}`), made[key]) || changed;
      entry = { paper: made.paper, ground: made.ground };
      if (!changed) stale.push(`content/labels/codes.json (${p.slug})`);
      // Its picture in the collection shows the old print: taken away until it is drawn again.
      for (const name of [`${p.slug}.webp`, `${p.slug}.turn.webp`]) {
        const picture = at('content', 'cans', name);
        if (changed && !check && fs.existsSync(picture)) fs.rmSync(picture);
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
    };
    log(`${p.code}  ${p.visibility === 'public' ? '      ' : 'draft '} ${p.slug.padEnd(22)} ${own ? 'content/wraps' : (p.can.layout ?? 'bigtype').padEnd(13)}${soon ? '  coming soon: no back' : ''}${changed ? '  (printed)' : ''}`);
  }

  // The machine's own lettering: the lit sign and the plate.
  const marquee = await render(marqueeSvg(site.marquee));
  const plate = await render(plateSvg(site.plate, published));
  const mark = machineMark(site, published);
  const machineKept = before.machine === mark;
  const model = at('public', 'models', 'machine.glb');
  let glb = readGlb(model);
  let wrote = false;
  const fixed = machineKept ? [] : await Promise.all(Object.entries(fixedPictures()).map(async ([name, svg]) => [name, await render(svg)]));
  for (const [name, picture] of [['Marquee', marquee], ['Serial', plate], ...fixed]) {
    // Compared by what they were drawn from, not byte for byte: two computers may round a pixel differently.
    if (machineKept) continue;
    if (readImage(glb, name).equals(picture)) continue;
    stale.push(`public/models/machine.glb (${name === 'Marquee' ? 'sign' : name === 'Serial' ? 'plate' : name})`);
    if (!check) {
      glb = replaceImage(glb, name, picture);
      wrote = true;
    }
  }
  if (wrote) writeGlb(model, glb.json, glb.bin);
  const inModel = readGlb(model);
  const record = { machine: mark, plate: { count: published, sha256: sha(readImage(inModel, 'Serial')) }, sign: { sha256: sha(readImage(inModel, 'Marquee')) }, labels: codes };
  if (check && !machineKept) stale.push('content/labels/codes.json (machine)');
  if (!check || machineKept) put(at('content', 'labels', 'codes.json'), Buffer.from(JSON.stringify(record, null, 2) + '\n'));

  // Pictures of projects that are no longer in the list.
  const known = new Set(coded.flatMap((p) => [`${p.slug}.png`, `${p.slug}.thumb.png`, ...(p.comingSoon ? [] : [`${p.slug}.flat.webp`])]).concat('codes.json'));
  for (const name of fs.readdirSync(at('content', 'labels'))) {
    if (known.has(name) || name.startsWith('.')) continue;
    stale.push(`content/labels/${name} (not in the list)`);
    if (!check) fs.rmSync(at('content', 'labels', name));
  }
  const pictures = at('content', 'cans');
  if (fs.existsSync(pictures)) {
    for (const name of fs.readdirSync(pictures)) {
      if (name.startsWith('.') || coded.some((p) => name === `${p.slug}.webp` || name === `${p.slug}.turn.webp`)) continue;
      stale.push(`content/cans/${name} (not in the list)`);
      if (!check) fs.rmSync(path.join(pictures, name));
    }
  }
  log(`machine: "${site.marquee.name}" on the sign, ${countWord(published).toUpperCase()} WORKS on the plate`);

  if (check && stale.length) {
    console.error(`Out of date:\n  ${stale.join('\n  ')}\nRun: npm run cans`);
    process.exit(1);
  }
  log(check ? 'Up to date.' : stale.length ? `Wrote ${stale.length} file${stale.length > 1 ? 's' : ''}.` : 'Nothing to print: everything is up to date.');
  // The cans that have no picture for the collection (yet, or any more).
  const unpictured = coded.map((p) => p.slug).filter((slug) => !fs.existsSync(at('content', 'cans', `${slug}.webp`)));
  return { changed: stale.length > 0, unpictured };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const check = args.includes('--check');
  const eject = args.flatMap((a, i) => (args[i - 1] === '--eject' ? [a] : []));
  let result;
  try {
    result = await drawAll({ check, eject });
  } catch (error) {
    // A mistake in the content is told in plain words, without a stack trace.
    console.error(`\n${error.name === 'ContentError' ? error.message : error.stack}\n`);
    process.exit(1);
  }
  if (!check && !args.includes('--no-pictures') && result.unpictured.length) {
    console.log(`Drawing the collection's picture of ${result.unpictured.length === 1 ? 'one can' : `${result.unpictured.length} cans`}...`);
    const { drawPictures } = await import('./prerender-cans.mjs');
    process.exit(await drawPictures({ only: result.unpictured, missingBrowserIsFine: true }));
  }
}
