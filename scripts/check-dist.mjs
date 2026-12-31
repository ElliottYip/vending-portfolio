#!/usr/bin/env node
// Fails the build when anything from an unpublished project reaches dist/.
//
//   node scripts/check-dist.mjs               check ./dist (runs after `vite build`)
//   node scripts/check-dist.mjs <directory>   check another directory
//   node scripts/check-dist.mjs --self-test   prove the check catches leaks
//
// A project is published unless content/projects.json marks it "draft": true.
// For every draft this looks, in every file of the build, for:
//   - its title, slug, question, description and each sentence of it, its
//     links and any label text, as plain text, HTML-escaped, JSON-escaped and
//     with \uXXXX or numeric HTML escapes for characters outside ASCII;
//   - all of that whatever the capitals. A name of several words is looked
//     for in any case. A name that is one ordinary word (a title like "Loaf",
//     a category like "Operations") is looked for as written and in capitals,
//     so that the same word in a sentence elsewhere does not fail the build;
//   - its category, unless a published project or the site's own text uses the
//     same words (reported as a note, not a failure);
//   - its print (the two PNGs, the flat WebP and the SVG they are made from) and can pictures,
//     by file name and by content, so a renamed or inlined copy is caught too.
// A published project marked `comingSoon` is only announced: its can, code,
// name and category are in the build and nothing else of it. For such a project
// this looks for its question, description, problem line and ingredients (if
// content/projects.json still has them), for a link to a page of its own and for a
// flat picture of its print, and expects its card to open nothing.
// It checks that the licences of the code and fonts of others that ship are in
// THIRD-PARTY-NOTICES.txt.
// It also checks that every published project is there under the shelf code
// scripts/lib/codes.mjs gives it, with the print that was made for that code,
// so an empty, misplaced or half-renumbered build does not pass.
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { assignCodes, countWord } from './lib/codes.mjs';
import { loadContent } from './lib/content.mjs';
import { nameOfFont, namesIn, noticesText } from './lib/notices.mjs';
import { outOfDate, readRecord } from './lib/printed.mjs';

const NOTICES = 'THIRD-PARTY-NOTICES.txt';

/** The folder that holds content/. `loadRules` may be given another, for the tests. */
let root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const content = (...p) => path.join(root, 'content', ...p);

const escHtml = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const escJson = (s) => JSON.stringify(s).slice(1, -1);
/** As a bundler may write it: every character outside ASCII as \uXXXX. */
const escUnicode = (s) => escJson(s).replace(/[^\x00-\x7f]/g, (c) => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'));
/** As HTML may carry it: numeric character references, decimal or hexadecimal. */
const escNumeric = (s, hex) => escHtml(s).replace(/[^\x00-\x7f]/g, (c) => (hex ? `&#x${c.codePointAt(0).toString(16)};` : `&#${c.codePointAt(0)};`));
const escRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** Every way one piece of text may be written in a built file. */
const spellings = (s) => [...new Set([s, escHtml(s), escJson(s), escUnicode(s), escNumeric(s, false), escNumeric(s, true)])];
const sha = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
const isWord = (c) => c !== undefined && /[A-Za-z0-9]/.test(c);

function walk(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const full = path.join(dir, e.name);
    return e.isDirectory() ? walk(full) : [full];
  });
}

/** Every string value in a JSON tree. */
function strings(node, out = []) {
  if (typeof node === 'string') out.push(node);
  else if (node && typeof node === 'object') for (const v of Object.values(node)) strings(v, out);
  return out;
}

/** True where `needle` stands in `hay` as whole words. */
function hasWords(hay, needle) {
  for (let i = hay.indexOf(needle); i !== -1; i = hay.indexOf(needle, i + 1)) {
    if (!isWord(hay[i - 1]) && !isWord(hay[i + needle.length])) return true;
  }
  return false;
}

export function loadRules(from = root) {
  root = from;
  // Every entry is known by its slug here: that is what never changes.
  const loaded = loadContent(root);
  const behind = outOfDate(root, loaded);
  const registry = assignCodes(loaded.registry).map((p) => ({ ...p, id: p.slug }));
  const copy = loaded.copy;
  const { projects: text, ...site } = copy;
  const published = registry.filter((p) => p.visibility === 'public');
  const withheld = registry.filter((p) => p.visibility !== 'public');

  // Text a correct build legitimately contains. Group names count only when a
  // published project is in the group: the build drops the others.
  const groups = Object.entries(site.collection?.groups ?? {});
  const siteText = { ...site, collection: { ...site.collection, groups: groups.filter(([key]) => published.some((p) => p.group === key)).map(([, g]) => g) } };
  // Of a project that is only announced, the name and the category and no more.
  const shown = (p) => (p.comingSoon ? [text[p.id].title, text[p.id].category] : strings(text[p.id]));
  // A published project's links are in the build too (not those of one that is only announced).
  const allowed = [...strings(siteText), ...published.flatMap((p) => [p.slug, ...shown(p), ...(p.comingSoon ? [] : [p.link, p.site].filter(Boolean))])];
  const allowedLower = allowed.map((a) => a.toLowerCase());
  /** Bare words a correct build has: the above, and the keys of the groups it shows. */
  const shared = new Set([...allowedLower, ...groups.map(([key]) => key).filter((key) => published.some((p) => p.group === key))]);
  const soon = published.filter((p) => p.comingSoon);
  // The names of groups that hold only unpublished projects must not appear.
  const emptyGroups = groups.filter(([key]) => !published.some((p) => p.group === key)).map(([key, g]) => ({ key, label: g.label }));

  const rules = [];
  const notes = [];
  // `fold` rules ignore capitals. One ordinary word is not folded (see the top
  // of this file); it is looked for as written and in capitals.
  const add = (project, kind, value, { words = false } = {}) => {
    if (!value) return;
    // The same words in something that is published are in the build by right: a draft
    // made by copying a published project shares its question until it is rewritten.
    // A sentence anywhere in it; a short value (a name, a word) only as the whole of one.
    const lower = value.toLowerCase();
    if (lower.length >= 16 ? allowedLower.some((a) => a.includes(lower)) : allowedLower.includes(lower)) {
      notes.push(`${project.id}: its ${kind} is also in published text, so it is not searched for`);
      return;
    }
    const fold = /\s/.test(value) || !words;
    const forms = fold ? [value.toLowerCase()] : [...new Set([value, value.toUpperCase()])];
    for (const form of forms) for (const variant of spellings(form)) rules.push({ id: project.id, kind, value: fold ? variant.toLowerCase() : variant, words, fold });
  };
  const inPublished = (value) => allowed.some((a) => (/\s/.test(value) ? hasWords(a.toLowerCase(), value.toLowerCase()) : hasWords(a, value) || hasWords(a, value.toUpperCase())));
  for (const p of withheld) {
    const t = text[p.id];
    if (!t) continue;
    if (inPublished(t.title)) notes.push(`${p.id}: title "${t.title}" is also in published text, so it is not searched for`);
    else add(p, 'title', t.title, { words: true });
    add(p, 'question', t.question);
    add(p, 'description', t.description);
    if (t.problem) {
      add(p, 'problem', t.problem);
      for (const sentence of t.problem.split(/(?<=[.!?])\s+/)) if (sentence.length >= 24) add(p, 'problem sentence', sentence);
    }
    for (const sentence of t.description.split(/(?<=[.!?])\s+/)) if (sentence.length >= 24) add(p, 'sentence', sentence);
    // A slug that is also the key of a group the build shows, or other published text, is in
    // the build by right as a bare word (data-group="apps"); it is looked for only where it can
    // mean this project: a card's id, a page's address, a value under a key called slug.
    const bare = !shared.has(p.slug);
    if (!bare) notes.push(`${p.id}: its slug is also a word of the published site, so it is searched for only in ids, addresses and "slug" fields`);
    // The slug appears in ids and links; alone it can be an ordinary word.
    // Whole: the draft "bus" is not in "project/bus-stop".
    for (const form of [`can-${p.slug}`, `project/${p.slug}`]) rules.push({ id: p.id, kind: 'slug', pattern: new RegExp(`${escRegex(form)}(?![a-z0-9-])`, 'i'), value: form });
    // As a value under a key called slug, however the key and the quotes are written.
    rules.push({ id: p.id, kind: 'slug', pattern: new RegExp(`["']?slug["']?\\s*[:=]\\s*["'\`]${escRegex(p.slug)}["'\`]`, 'i'), value: `slug: "${p.slug}"` });
    if (!bare) {
      // Nothing more.
    } else if (p.slug.includes('-')) rules.push({ id: p.id, kind: 'slug', pattern: new RegExp(`(?<![a-z0-9-])${escRegex(p.slug)}(?![a-z0-9-])`, 'i'), value: p.slug });
    // A slug of one word can be an ordinary word, so only where it stands as a whole quoted string.
    else for (const q of ['"', "'", '`']) rules.push({ id: p.id, kind: 'slug', value: `${q}${p.slug}${q}`, words: false, fold: false });
    if (p.link) add(p, 'link', p.link);
    if (p.site) add(p, 'site', p.site);
    // The label's ingredients, should an unpublished project ever be given some.
    for (const fact of strings(t.facts ?? {})) if (fact.length >= 12) add(p, 'label text', fact);
    if (inPublished(t.category)) notes.push(`${p.id}: category "${t.category}" is also in published text, so it is not searched for`);
    else add(p, 'category', t.category, { words: true });
  }

  // What an announced project would say once it is open. None of it may be in the build yet.
  for (const p of soon) {
    const t = text[p.id];
    const held = { id: `${p.id} (coming soon)` };
    add(held, 'question', t.question);
    add(held, 'description', t.description);
    add(held, 'problem', t.problem);
    for (const [kind, whole] of [['sentence', t.description], ['problem sentence', t.problem]]) {
      for (const sentence of (whole ?? '').split(/(?<=[.!?])\s+/)) if (sentence.length >= 24) add(held, kind, sentence);
    }
    for (const fact of strings(t.facts ?? {})) if (fact.length >= 12) add(held, 'label text', fact);
    rules.push({ id: held.id, kind: 'page address', pattern: new RegExp(`project/${escRegex(p.slug)}(?![a-z0-9-])`, 'i'), value: `project/${p.slug}` });
    if (p.link) add(held, 'link', p.link);
    if (p.site) add(held, 'site', p.site);
  }

  for (const g of emptyGroups) add({ id: `group ${g.key}` }, 'group name', g.label, { words: true });

  // Pictures: label artwork and can renders of withheld projects.
  const pictures = [];
  // A picture that is, to the byte, one a published project ships is in the build by right
  // (a draft just copied from that project): its bytes are not searched for, only its name.
  const publicFiles = published.flatMap((p) => [...[`${p.slug}.png`, `${p.slug}.thumb.png`, ...(p.comingSoon ? [] : [`${p.slug}.flat.webp`])].map((name) => content('labels', name)), content('cans', `${p.slug}.webp`), content('cans', `${p.slug}.turn.webp`)]);
  const publicHashes = new Set(publicFiles.filter((file) => fs.existsSync(file)).map((file) => sha(fs.readFileSync(file))));
  for (const p of withheld) {
    for (const [dir, names] of [
      ['labels', [`${p.slug}.png`, `${p.slug}.thumb.png`, `${p.slug}.flat.webp`]],
      ['wraps', [`${p.slug}.svg`]],
      ['cans', [`${p.slug}.webp`, `${p.slug}.turn.webp`]],
    ]) {
      for (const name of names) {
        const file = content(dir, name);
        if (!fs.existsSync(file)) continue;
        const data = fs.readFileSync(file);
        if (publicHashes.has(sha(data))) {
          notes.push(`${p.id}: content/${dir}/${name} is the same picture as a published project's, so only its name is searched for`);
          pictures.push({ id: p.id, rel: `${dir}/${name}`, hash: null, inline: [] });
          continue;
        }
        // Two stretches of the file as base64, for a copy inlined as a data URL:
        // the start, and one from the middle, where no two pictures are alike.
        // Both begin on a multiple of three bytes, so the base64 lines up.
        const mid = Math.floor(data.length / 6) * 3;
        const inline = [data.subarray(0, 96), data.subarray(mid, mid + 96)].map((b) => b.toString('base64'));
        pictures.push({ id: p.id, rel: `${dir}/${name}`, hash: sha(data), inline });
      }
    }
  }
  // An announced project's artwork still has its back panel in it, so the file itself must not ship.
  for (const p of soon) {
    const file = content('wraps', `${p.slug}.svg`);
    if (!fs.existsSync(file)) continue;
    const data = fs.readFileSync(file);
    const mid = Math.floor(data.length / 6) * 3;
    pictures.push({ id: `${p.id} (coming soon)`, rel: `wraps/${p.slug}.svg`, hash: sha(data), inline: [data.subarray(0, 96), data.subarray(mid, mid + 96)].map((b) => b.toString('base64')) });
  }
  return { published, withheld, soon, text, rules, pictures, notes: [...new Set(notes)], emptyGroups, behind };
}

/** What `rules` find in the text of one file. */
export function findText(data, rules) {
  const found = [];
  const body = data.toString('latin1');
  const utf8 = data.toString('utf8');
  const folded = { body: body.toLowerCase(), utf8: utf8.toLowerCase() };
  for (const rule of rules) {
    if (rule.pattern) {
      if (rule.pattern.test(body)) found.push(`${rule.kind} of unpublished ${rule.id}: ${rule.value}`);
      continue;
    }
    const from = rule.fold ? folded : { body, utf8 };
    const hay = /[^\x00-\x7f]/.test(rule.value) ? from.utf8 : from.body;
    const hit = rule.words ? hasWords(hay, rule.value) : hay.includes(rule.value);
    if (hit) found.push(`${rule.kind} of unpublished ${rule.id}: "${rule.value.length > 60 ? rule.value.slice(0, 57) + '...' : rule.value}"`);
  }
  return found;
}

function check(dist, { rules, pictures, published, withheld, text, behind }) {
  const problems = [];
  // The prints in content/ must be the ones the record names, made from the content as it is now.
  if (behind.length) problems.push(`content/ is ahead of what was printed (${behind.join(', ')}). Run: npm run cans`);
  if (!fs.existsSync(path.join(dist, 'index.html'))) return [`${dist} has no index.html. Run the build first.`];
  const files = walk(dist);
  const hashes = new Map(pictures.filter((p) => p.hash).map((p) => [p.hash, p]));
  // The licences of others, if the file is exactly the one the build writes (see below).
  let noticesAreOurs = false;
  try {
    const said = fs.readFileSync(path.join(dist, NOTICES), 'utf8');
    noticesAreOurs = said === noticesText(root, namesIn(said));
  } catch {
    // Missing, or it lists something that has no licence here: reported below.
  }

  for (const file of files) {
    const rel = path.relative(dist, file).split(path.sep).join('/');
    const data = fs.readFileSync(file);

    // Pictures by name and by content.
    for (const p of pictures) if (rel === p.rel || rel.endsWith('/' + p.rel)) problems.push(`${rel}: picture of unpublished ${p.id}`);
    const same = hashes.get(sha(data));
    if (same) problems.push(`${rel}: same bytes as content/${same.rel} (unpublished ${same.id})`);

    // Text, in every file: a model or an image can carry a name too.
    const body = data.toString('latin1');
    if (rel === NOTICES && noticesAreOurs) continue;
    for (const found of findText(data, rules)) problems.push(`${rel}: ${found}`);
    // A picture inlined as a data URL.
    for (const p of pictures) if (p.inline.some((b) => body.includes(b))) problems.push(`${rel}: content/${p.rel} inlined (unpublished ${p.id})`);
  }

  // The published projects must be there, or the check proved nothing.
  const html = fs.readFileSync(path.join(dist, 'index.html'), 'utf8');
  // Under the right code, with the label that was drawn for that code.
  const cards = [...html.matchAll(/<li class="card[^"]*" id="can-([a-z0-9-]+)" data-code="([A-Z]\d+)"/g)].map((m) => ({ slug: m[1], code: m[2] }));
  const drawn = readRecord(root);
  for (const p of published) {
    const card = cards.find((c) => c.slug === p.slug);
    if (!card) problems.push(`index.html: published ${p.slug} has no card`);
    else if (card.code !== p.code) problems.push(`index.html: ${p.slug} is shown as ${card.code}, expected ${p.code}`);
    const d = drawn.labels?.[p.slug];
    const soon = !!p.comingSoon;
    if (soon) {
      // Its card is the can, its code, its name and the word that it is coming: nothing in it opens anything.
      const from = html.indexOf(`id="can-${p.slug}"`);
      const own = from < 0 ? '' : html.slice(from, html.indexOf('</li>', from));
      if (/<a\b|card-question|card-more|card-cta|card-facts/.test(own)) problems.push(`index.html: the card of ${p.slug} (coming soon) has a link, a question or details`);
      if (own && !/card-stage/.test(own)) problems.push(`index.html: the card of ${p.slug} does not say it is coming soon`);
      if (fs.existsSync(path.join(dist, 'labels', `${p.slug}.flat.webp`))) problems.push(`labels/${p.slug}.flat.webp: flat print of ${p.slug}, which is only announced`);
      if (d?.qr) problems.push(`content/labels/codes.json: ${p.slug} is only announced and was drawn with its back panel. Run: npm run cans`);
    } else if (!html.includes(escHtml(text[p.slug].question))) problems.push(`index.html: published ${p.slug} is missing its question`);
    for (const name of [`labels/${p.slug}.png`, `labels/${p.slug}.thumb.png`, ...(soon ? [] : [`labels/${p.slug}.flat.webp`])]) {
      const built = path.join(dist, ...name.split('/'));
      if (!fs.existsSync(built)) problems.push(`${name}: label of published ${p.slug} is missing`);
      else if (!fs.readFileSync(built).equals(fs.readFileSync(content(...name.split('/'))))) problems.push(`${name}: not the label in content/`);
    }
  }
  for (const c of cards) if (withheld.some((p) => p.slug === c.slug)) problems.push(`index.html: card for unpublished ${c.slug}`);
  if (cards.length !== published.length) problems.push(`index.html: ${cards.length} cards, expected ${published.length}`);
  if (new Set(cards.map((c) => c.code)).size !== cards.length) problems.push('index.html: a shelf code is used twice');
  // The plate on the machine states the count too. It is a picture inside the model.
  const model = path.join(dist, 'models', 'machine.glb');
  if (drawn.plate?.count !== published.length) problems.push(`The plate on the machine was not drawn for ${published.length} works. Run: npm run cans`);
  else if (!fs.existsSync(model)) problems.push('models/machine.glb is missing');
  else {
    const glb = fs.readFileSync(model);
    const json = JSON.parse(glb.subarray(20, 20 + glb.readUInt32LE(12)).toString('utf8'));
    const view = json.bufferViews[json.images?.find((i) => i.name === 'Serial')?.bufferView];
    const start = 20 + glb.readUInt32LE(12) + 8 + (view?.byteOffset ?? 0);
    if (!view || sha(glb.subarray(start, start + view.byteLength)) !== drawn.plate.sha256) problems.push(`models/machine.glb: the plate is not the one drawn for ${published.length} works. Run: npm run cans`);
  }
  // What is someone else's ships with its licence. The file must be, to the letter, what
  // scripts/lib/notices.mjs writes for the names it lists, and list every runtime package and
  // every font in the build. (That is why its words were not searched above: a licence says
  // "Copyright" and "Software", and a draft or a group may be called that.)
  if (!fs.existsSync(path.join(dist, NOTICES))) problems.push(`${NOTICES} is missing: the licences of three.js and of the fonts must ship with the site`);
  else if (!noticesAreOurs) problems.push(`${NOTICES}: not the file the build writes. It must hold the licences of what ships, whole and unchanged, and nothing else`);
  else {
    const listed = namesIn(fs.readFileSync(path.join(dist, NOTICES), 'utf8'));
    const needed = [...Object.keys(JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).dependencies ?? {}), ...files.map((f) => nameOfFont(f)).filter(Boolean)];
    for (const name of new Set(needed)) if (!listed.includes(name)) problems.push(`${NOTICES}: the licence of ${name} is not in it`);
  }
  // The count the page states is the number of published projects.
  if (/\{count\}/i.test(html)) problems.push('index.html: the project count was not filled in');
  const stated = html.match(/<meta name="description" content="([^"]*)"/)?.[1] ?? '';
  const wrong = Array.from({ length: 100 }, (_, n) => n).filter((n) => n !== published.length && hasWords(stated.toLowerCase(), `${countWord(n)} projects`));
  if (wrong.length) problems.push(`index.html: the description says "${countWord(wrong[0])} projects", there are ${published.length}`);

  return [...new Set(problems)];
}

/** Copies a clean build, plants one leak at a time, and expects each to be caught. */
function selfTest(dist, rulesSet) {
  const clean = check(dist, rulesSet);
  if (clean.length) {
    console.error('Self-test needs a clean build to start from. Problems found:\n  ' + clean.join('\n  '));
    return false;
  }
  const { withheld, text } = rulesSet;
  // The draft whose pieces are planted: one with words of its own, if there is one (a draft
  // copied from a published project shares its text, and that text is in the build by right).
  const searched = (p, kind) => rulesSet.rules.some((rule) => rule.id === p.id && rule.kind === kind);
  const printedDrafts = withheld.filter((p) => fs.existsSync(content('labels', `${p.slug}.png`)));
  // A picture of the draft's own: one that is not, to the byte, a published project's.
  const ownPicture = (p, rel) => rulesSet.pictures.some((x) => x.id === p.id && x.rel === rel && x.hash);
  const victim = printedDrafts.find((p) => searched(p, 'description') && searched(p, 'question') && ownPicture(p, `labels/${p.slug}.png`)) ?? printedDrafts[0];
  if (!victim) {
    console.log('Self-test SKIPPED: it plants pieces of a draft, and content/projects.json has no project marked "draft": true. Add one and run it again.');
    return null;
  }
  let skipped = 0;
  /** A case is planted only when the content has what it needs; otherwise it is counted as skipped. */
  const when = (have, name, plant) => (have ? [[name, plant]] : (skipped++, console.log(`  skipped ${name}`), []));
  const t = text[victim.id];
  const anyJs = (d) => walk(d).find((f) => f.endsWith('.js'));
  const page = (d) => path.join(d, 'index.html');
  // Ways round an exact comparison: other capitals, escapes, a key written differently.
  const several = withheld.map((p) => text[p.id]).find((x) => /\s/.test(x.title));
  const single = withheld.find((p) => !p.slug.includes('-') && rulesSet.rules.some((rule) => rule.id === p.id && rule.value === `"${p.slug}"`));
  const oneWord = withheld.map((p) => text[p.id]).find((x) => !/\s/.test(x.title));
  const accented = withheld.flatMap((p) => [text[p.id].description, text[p.id].problem, text[p.id].question]).find((s) => s && /[^\x00-\x7f]/.test(s));
  const dodges = [];
  if (several) {
    dodges.push(['a title in capitals', (d) => fs.appendFileSync(page(d), `<p>${escHtml(several.title.toUpperCase())}</p>`)]);
    dodges.push(['a title in lower case', (d) => fs.appendFileSync(anyJs(d), `\n/* ${several.title.toLowerCase()} */`)]);
  }
  if (oneWord) dodges.push(['a one-word title in capitals', (d) => fs.appendFileSync(page(d), `<p>${escHtml(oneWord.title.toUpperCase())}</p>`)]);
  if (rulesSet.emptyGroups.length) dodges.push(['the name of an empty group in capitals', (d) => fs.appendFileSync(page(d), `<h3>${escHtml(rulesSet.emptyGroups[0].label.toUpperCase())}</h3>`)]);
  if (accented) {
    dodges.push(['copy with \\u escapes in a script', (d) => fs.appendFileSync(anyJs(d), `\nconst y="${escUnicode(accented)}";`)]);
    dodges.push(['copy with numeric HTML escapes', (d) => fs.appendFileSync(page(d), `<p>${escNumeric(accented, false)}</p>`)]);
  }
  if (single) {
    dodges.push(['a one-word slug under a spaced key', (d) => fs.appendFileSync(anyJs(d), `\nconst z={ slug: "${single.slug}" };`)]);
    dodges.push(['a one-word slug in a list', (d) => fs.appendFileSync(anyJs(d), `\nconst w=['${single.slug}'];`)]);
  }
  const cases = [
    ...when(searched(victim, 'title'), 'title in a script', (d) => fs.appendFileSync(anyJs(d), `\n/* ${t.title} */`)),
    ...when(searched(victim, 'question'), 'question in index.html, HTML-escaped', (d) => fs.appendFileSync(path.join(d, 'index.html'), `<p>${escHtml(t.question)}</p>`)),
    ...when(searched(victim, 'description'), 'description as JSON in a script', (d) => fs.appendFileSync(anyJs(d), `\nconst x=${JSON.stringify({ description: t.description })};`)),
    ...when(searched(victim, 'description'), 'one sentence of the description', (d) => fs.appendFileSync(path.join(d, 'index.html'), `<!-- ${t.description.split(/(?<=[.!?])\s+/)[0]} -->`)),
    ['card id and link', (d) => fs.appendFileSync(path.join(d, 'index.html'), `<a href="#/project/${victim.slug}">x</a>`)],
    ['label artwork under its own name', (d) => (fs.mkdirSync(path.join(d, 'labels'), { recursive: true }), fs.copyFileSync(content('labels', `${victim.slug}.png`), path.join(d, 'labels', `${victim.slug}.png`)))],
    ...when(ownPicture(victim, `labels/${victim.slug}.thumb.png`), 'label artwork renamed', (d) => fs.copyFileSync(content('labels', `${victim.slug}.thumb.png`), path.join(d, 'assets-renamed.png'))),
    ...when(ownPicture(victim, `labels/${victim.slug}.flat.webp`), 'the flat print renamed', (d) => fs.copyFileSync(content('labels', `${victim.slug}.flat.webp`), path.join(d, 'flat-renamed.webp'))),
    ...when(ownPicture(victim, `labels/${victim.slug}.png`), 'label artwork inlined from the middle of the file', (d) => {
      const data = fs.readFileSync(content('labels', `${victim.slug}.png`));
      const mid = Math.floor(data.length / 6) * 3;
      fs.appendFileSync(path.join(d, 'index.html'), `<!-- ${data.subarray(mid - 300, mid + 300).toString('base64')} -->`);
    }),
    ['a published project under another code', (d) => fs.writeFileSync(path.join(d, 'index.html'), fs.readFileSync(path.join(d, 'index.html'), 'utf8').replace(/data-code="A1"/, 'data-code="D5"'))],
    ['the model with another plate', (d) => { const f = path.join(d, 'models', 'machine.glb'); const b = fs.readFileSync(f); const at = b.indexOf(Buffer.from('IDAT'), b.lastIndexOf(Buffer.from([0x89, 0x50, 0x4e, 0x47]))); b[at + 40] ^= 0xff; fs.writeFileSync(f, b); }],
    ...when(rulesSet.published.length >= 2, 'a published label replaced by another', (d) => {
      const [a, b] = rulesSet.published;
      fs.copyFileSync(content('labels', `${b.slug}.png`), path.join(d, 'labels', `${a.slug}.png`));
    }),
    ...when(ownPicture(victim, `labels/${victim.slug}.thumb.png`), 'label artwork inlined as a data URL', (d) => fs.appendFileSync(path.join(d, 'index.html'), `<img src="data:image/png;base64,${fs.readFileSync(content('labels', `${victim.slug}.thumb.png`)).toString('base64')}">`)),
  ];
  if (ownPicture(victim, `cans/${victim.slug}.webp`) && ownPicture(victim, `cans/${victim.slug}.turn.webp`)) {
    cases.push(['can picture renamed', (d) => fs.copyFileSync(content('cans', `${victim.slug}.webp`), path.join(d, 'x.webp'))]);
    cases.push(['turning strip under its own name', (d) => (fs.mkdirSync(path.join(d, 'cans'), { recursive: true }), fs.copyFileSync(content('cans', `${victim.slug}.turn.webp`), path.join(d, 'cans', `${victim.slug}.turn.webp`)))]);
  }
  if (fs.existsSync(content('wraps', `${victim.slug}.svg`))) cases.push(['artwork (SVG) renamed', (d) => fs.copyFileSync(content('wraps', `${victim.slug}.svg`), path.join(d, 'art.svg'))]);
  // A project that is only announced: what it will say, its page and its flat print stay out.
  const held = rulesSet.soon[0];
  if (held) {
    const h = text[held.id];
    const first = rulesSet.published.find((p) => !p.comingSoon);
    if (h.question) cases.push(['the question of an announced project', (d) => fs.appendFileSync(page(d), `<p>${escHtml(h.question)}</p>`)]);
    if (h.description) cases.push(['the description of an announced project, as JSON', (d) => fs.appendFileSync(anyJs(d), `\nconst v=${JSON.stringify({ description: h.description })};`)]);
    if (h.problem) cases.push(['one sentence of an announced project', (d) => fs.appendFileSync(page(d), `<!-- ${h.problem.split(/(?<=[.!?])\s+/)[0]} -->`)]);
    const fact = strings(h.facts ?? {}).find((f) => f.length >= 12);
    if (fact) cases.push(['an ingredient of an announced project', (d) => fs.appendFileSync(page(d), `<dd>${escHtml(fact)}</dd>`)]);
    cases.push(['a link to the page of an announced project', (d) => fs.appendFileSync(page(d), `<a href="#/project/${held.slug}">x</a>`)]);
    cases.push(...when(!!first, 'a flat print of an announced project', (d) => fs.copyFileSync(content('labels', `${first.slug}.flat.webp`), path.join(d, 'labels', `${held.slug}.flat.webp`))));
    cases.push(['a link in the card of an announced project', (d) => fs.writeFileSync(page(d), fs.readFileSync(page(d), 'utf8').replace(new RegExp(`(id="can-${held.slug}"[\\s\\S]*?<h4 class="card-title">)`), '$1<a href="#x">x</a>'))]);
    if (fs.existsSync(content('wraps', `${held.slug}.svg`))) cases.push(['the artwork (SVG) of an announced project', (d) => fs.copyFileSync(content('wraps', `${held.slug}.svg`), path.join(d, 'soon.svg'))]);
  }
  cases.push(['the third-party notices removed', (d) => fs.rmSync(path.join(d, 'THIRD-PARTY-NOTICES.txt'))]);
  cases.push(['a line added to the notices', (d) => fs.appendFileSync(path.join(d, 'THIRD-PARTY-NOTICES.txt'), '\nand one more thing\n')]);
  cases.push(["a font's licence cut out of the notices", (d) => fs.writeFileSync(path.join(d, 'THIRD-PARTY-NOTICES.txt'), fs.readFileSync(path.join(d, 'THIRD-PARTY-NOTICES.txt'), 'utf8').replace(/SIL OPEN FONT LICENSE/g, 'A LICENCE'))]);
  cases.push(...dodges);
  cases.push(['a published project removed', (d) => fs.writeFileSync(path.join(d, 'index.html'), fs.readFileSync(path.join(d, 'index.html'), 'utf8').replace(/<li class="card[^"]*" id="can-/, '<li class="gone" id="x-'))]);

  let ok = true;
  for (const [name, plant] of cases) {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'check-dist-'));
    try {
      fs.cpSync(dist, tmp, { recursive: true });
      plant(tmp);
      const found = check(tmp, rulesSet);
      console.log(`  ${found.length ? 'caught' : 'MISSED'}  ${name}${found.length ? `  (${found.length} finding${found.length > 1 ? 's' : ''})` : ''}`);
      if (!found.length) ok = false;
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  }
  if (skipped) console.log(`  ${skipped} case${skipped === 1 ? '' : 's'} skipped: the content has nothing to plant for ${skipped === 1 ? 'it' : 'them'}.`);
  return ok;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();

function main() {
const args = process.argv.slice(2);
const self = args.includes('--self-test');
const dist = path.resolve(root, args.find((a) => !a.startsWith('--')) ?? 'dist');
const rulesSet = loadRules();

if (self) {
  console.log(`check-dist self-test, planting leaks of ${rulesSet.withheld.length ? 'an unpublished project' : 'nothing'} into copies of ${path.relative(root, dist) || dist}:`);
  const ok = selfTest(dist, rulesSet);
  if (ok !== null) console.log(ok ? 'Self-test passed: every planted leak was caught.' : 'Self-test FAILED.');
  process.exit(ok === false ? 1 : 0);
}

const problems = check(dist, rulesSet);
for (const note of rulesSet.notes) console.log(`note: ${note}`);
if (problems.length) {
  console.error(`check-dist: ${problems.length} problem${problems.length > 1 ? 's' : ''} in ${path.relative(root, dist) || dist}`);
  for (const p of problems) console.error('  ' + p);
  process.exit(1);
}
console.log(
  `check-dist: ${walk(dist).length} files, ${rulesSet.published.length} published projects present, nothing from the ${rulesSet.withheld.length} unpublished ones${rulesSet.soon.length ? `, ${rulesSet.soon.length} only announced` : ''} (${rulesSet.rules.length} text patterns, ${rulesSet.pictures.length} pictures).`,
);
}
