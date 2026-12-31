// Reads the two files a site is made of and says, in plain words, what is
// wrong with them.
//
//   content/site.json       who you are: the name on the machine and on the
//                           neon sign, the page's title, About, Contact, the
//                           link behind the QR code, the aisles of the collection
//   content/projects.json   the cans: one entry per project, with its text and
//                           how its can is printed
//
// Everything that reads content goes through `loadContent`: the site
// (config/content-plugin.ts), the can printer (scripts/make-cans.mjs) and
// the check of a finished build (scripts/check-dist.mjs). The words of the
// interface itself (buttons, hints, screen reader text) are in src/strings.json.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ART_VERSION, FONTS, LAYOUTS, MOTIFS, PATTERNS, SCENES, canSet, parseColour } from './can-art.mjs';

/** How many projects the machine shows, and how many more a development preview can hold as drafts. */
export const MOST = 16;
export const MOST_WITH_DRAFTS = 20;

const here = path.dirname(fileURLToPath(import.meta.url));
/** What the neon sign can say: the characters scripts/make-outlines.mjs made tubes for. */
const NEON = new Set(JSON.parse(fs.readFileSync(path.join(here, '..', '..', 'src', 'neon', 'assets', 'chars.json'), 'utf8')));
/**
 * How much room a line of the neon sign takes, in letters of average width: the widths of its
 * tubes as src/three/sign.ts sets them (the same spacing after a letter and between words).
 */
const TUBES = JSON.parse(fs.readFileSync(path.join(here, '..', '..', 'src', 'neon', 'assets', 'outlines.json'), 'utf8'));
const NEON_TRACKING = 0.035;
const NEON_WORD_GAP = 0.34;
const NEON_LETTER = (() => {
  const capitals = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'].map((c) => TUBES.glyphs[c].a / TUBES.unitsPerEm);
  return capitals.reduce((sum, a) => sum + a, 0) / capitals.length + NEON_TRACKING;
})();
const neonLetters = (line) => [...line.trim().toUpperCase()].reduce((sum, c) => sum + (c === ' ' ? NEON_WORD_GAP : (TUBES.glyphs[c]?.a ?? TUBES.unitsPerEm) / TUBES.unitsPerEm + NEON_TRACKING), 0) / NEON_LETTER;
/**
 * The room each of the two lines has, in such letters. The sign is made smaller until it fits
 * beside the machine, most of all on a phone. With a first line longer than this its letters are
 * smaller there than those of the sample's second line, the smallest that still reads; the
 * second line is set at half the size, and a longer one runs together.
 */
const NEON_ROOM = [18, 20];
/** Something shorter to put on the sign: the first word of a name, and the initial of the next if there is room. */
const shortName = (name) => {
  const [first, second] = name.trim().split(/\s+/);
  const more = second ? `${first} ${second[0]}.` : first;
  return neonLetters(more) <= NEON_ROOM[0] ? more : neonLetters(first) <= NEON_ROOM[0] ? first : 'A short name';
};

const NEONS = ['cyan', 'blue', 'red', 'amber'];
const isText = (v) => typeof v === 'string' && v.trim().length > 0;
const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
/** A full web address, http or https, with a host. */
const isLink = (v) => {
  if (typeof v !== 'string') return false;
  try {
    const url = new URL(v);
    return ['http:', 'https:'].includes(url.protocol) && url.host.length > 0;
  } catch {
    return false;
  }
};
/** What a contact line may open: a web address, or mail or a phone number with something after the colon. */
const isContact = (v) => isLink(v) || (typeof v === 'string' && /^(mailto|tel):\S+$/.test(v.trim()));
/** An address as browsers and QR readers take it: letters outside ASCII written as %XX and xn--. One that is plain already is left exactly as written. */
const ascii = (url) => (/^[\x21-\x7e]+$/.test(url) ? url : new URL(url).href);
const quoted = (list) => list.map((c) => `"${c}"`).join(', ');
/** Names Windows keeps for itself: a file called con.svg cannot be made there. */
const RESERVED = /^(con|prn|aux|nul|com[0-9]|lpt[0-9])$/;

class ContentError extends Error {
  constructor(problems) {
    super(`The content has ${problems.length === 1 ? 'a problem' : `${problems.length} problems`}:\n\n${problems.map((p) => `  • ${p}`).join('\n')}\n\nFix ${problems.length === 1 ? 'it' : 'them'} in content/site.json or content/projects.json. Every field is described in docs/CONTENT.md.`);
    this.name = 'ContentError';
    this.problems = problems;
  }
}

function readJson(file, rel, problems) {
  if (!fs.existsSync(file)) {
    problems.push(`${rel} is missing.`);
    return undefined;
  }
  const text = fs.readFileSync(file, 'utf8');
  try {
    return JSON.parse(text);
  } catch (error) {
    // Where it went wrong, as a line and a column: that is what an editor shows.
    const at = /position (\d+)/.exec(String(error.message));
    let where = '';
    if (at) {
      const before = text.slice(0, Number(at[1]));
      where = ` (line ${before.split('\n').length}, column ${before.length - before.lastIndexOf('\n')})`;
    }
    problems.push(`${rel} is not valid JSON${where}: ${String(error.message).replace(/ in JSON at position \d+.*/, '')}. Look for a missing comma or quote just before that place.`);
    return undefined;
  }
}

/** The initials of a name, for the machine's plate: "Your Name" is "YN". */
const initials = (name) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => w[0])
    .join('')
    .slice(0, 3)
    .toUpperCase();

/** The artwork files in content/wraps, by the names they really have on the disk. */
function wraps(root) {
  const dir = path.join(root, 'content', 'wraps');
  return fs.existsSync(dir) ? fs.readdirSync(dir).filter((name) => /\.svg$/i.test(name)) : [];
}

/**
 * The hand-drawn artwork of a can, if it has one: the path of content/wraps/<slug>.svg.
 * By the directory's own listing, so "Night-Bus.svg" is not taken for "night-bus.svg"
 * on a disk that does not tell capitals apart, when a Linux server would not.
 */
export function artOf(root, slug) {
  return wraps(root).includes(`${slug}.svg`) ? path.join(root, 'content', 'wraps', `${slug}.svg`) : null;
}

/**
 * Both files, checked. Returns
 *   site       content/site.json with every default filled in
 *   registry   one entry per project: slug, group, visibility, links and its `can`
 *   copy       every string the pages show, in the shape src/ reads it
 * Throws one error that lists everything that needs fixing.
 */
export function loadContent(root) {
  const problems = [];
  const S = 'content/site.json';
  const P = 'content/projects.json';
  const site = readJson(path.join(root, 'content', 'site.json'), S, problems);
  const list = readJson(path.join(root, 'content', 'projects.json'), P, problems);
  const ui = JSON.parse(fs.readFileSync(path.join(root, 'src', 'strings.json'), 'utf8'));
  const need = (ok, message) => {
    if (!ok) problems.push(message);
    return !!ok;
  };
  /** Optional text: absent, or a string with something in it. */
  const optional = (v) => v === undefined || isText(v);
  if (site !== undefined) need(isObject(site), `${S} must be one object: { "name": … }.`);
  if (list !== undefined) need(Array.isArray(list), `${P} must be a list: [ { "slug": … }, … ].`);
  if (!isObject(site) || !Array.isArray(list)) throw new ContentError(problems);

  // ---- the site ----
  need(isText(site.name), `${S}: "name" is missing. It is your name, for example "name": "Your Name".`);
  const name = isText(site.name) ? site.name.trim() : 'Your Name';
  need(site.lang === undefined || (typeof site.lang === 'string' && /^[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8})*$/.test(site.lang)), `${S}: "lang" must be a language code such as "en", "fr" or "zh-CN".`);

  // The lettering on the machine is Latin. A name in another script gives a Latin spelling
  // once, as "marquee.name", and the sign, the neon and the plate all use it.
  const given = site.marquee;
  need(given === undefined || isObject(given), `${S}: "marquee" must be an object: { "name": "…" }.`);
  const marqueeIn = isObject(given) ? given : {};
  const marquee = { name: marqueeIn.name ?? name, link: marqueeIn.link ?? 'About me' };
  const latinHint = `The lettering on the machine is Latin. Give a Latin spelling once, "marquee": { "name": "Ye Lin" }, and the sign, the neon and the plate use it; "name" itself can stay as it is for the page.`;
  let latin = name;
  for (const [key, value] of Object.entries(marquee)) {
    if (!need(isText(value), `${S}: "marquee.${key}" must be text.`)) continue;
    const missing = canSet('sign', value);
    if (need(!missing.length, key === 'name' && marqueeIn.name === undefined ? `${S}: the machine's sign cannot print ${quoted(missing)} in your name, "${value}". ${latinHint}` : `${S}: the machine's sign cannot print ${quoted(missing)} in "marquee.${key}" ("${value}"). Its lettering covers Latin letters, digits and common punctuation.`) && key === 'name') latin = value.trim();
  }
  need(String(marquee.name).length <= 22, `${S}: "${marquee.name}" is too long for the machine's sign (22 characters at most). Set a shorter "marquee": { "name": "…" }; the full name can stay in "name".`);

  const neon = site.neon ?? [latin, 'Portfolio'];
  if (need(Array.isArray(neon) && neon.length === 2 && neon.every(isText), `${S}: "neon" must be two lines of text, for example "neon": ["Your Name", "Portfolio"].`)) {
    neon.forEach((line, i) => {
      if (!need(!/[\r\n]/.test(line), `${S}: "neon" line ${i + 1} has a line break in it. The sign has two lines: give each as its own text.`)) return;
      const missing = [...new Set([...line.toUpperCase()].filter((c) => !NEON.has(c)))];
      if (!need(!missing.length, `${S}: "neon" line ${i + 1} ("${line}") has ${quoted(missing)}, which the neon lettering cannot bend. It has capital letters A to Z (most accents included), digits and . , ' & ! ? - + / :${site.neon === undefined ? ` ${latinHint}` : ''}`)) return;
      // The sign is made as small as it must be to stand beside the machine, on a phone too.
      // Past this the first line is smaller there than the second line normally is, and the second cannot be read.
      const room = NEON_ROOM[i];
      const takes = neonLetters(line);
      need(takes <= room, `${S}: "neon" line ${i + 1} ("${line}") is too long for the neon sign: it takes the room of ${Math.ceil(takes)} letters and the line has room for ${room} (wide letters such as M and W take more than one, I and spaces less).${site.neon === undefined ? ` The neon sign says your name unless you set it. Give it something shorter, for example "neon": ["${shortName(latin)}", "Portfolio"]; the full name can stay in "name".` : ' Shorten it.'}`);
    });
  }
  const plateIn = site.plate;
  need(plateIn === undefined || isObject(plateIn), `${S}: "plate" must be an object: { "title": "…", "works": "…", "spec": "…" }.`);
  const plate = isObject(plateIn) ? plateIn : {};
  const plateLines = {
    title: plate.title ?? `${latin.toUpperCase()}    /    MODEL 01`,
    works: plate.works ?? '{COUNT}  WORKS    •    COLLECTION  01',
    spec: plate.spec ?? `${initials(latin)} — 01     /     6500 K     /     4 × 4`,
  };
  for (const [key, value] of Object.entries(plateLines)) {
    if (!need(isText(value), `${S}: "plate.${key}" must be text.`)) continue;
    const missing = canSet('sans', value.replace('{COUNT}', ''));
    // With the name's own letters missing, the sign has said so already.
    if (plate[key] !== undefined || latin !== name || !canSet('sign', name).length) need(!missing.length, `${S}: "plate.${key}" has ${quoted(missing)}, which the plate's lettering cannot print.`);
  }
  need(isText(site.tagline), `${S}: "tagline" is missing: one line beside the machine, for example "Things I made, kept cold."`);
  need(optional(site.title), `${S}: "title" must be text: the browser tab's title.`);
  need(optional(site.description), `${S}: "description" must be text: what search results show. "{Count}" in it becomes the number of projects.`);
  const about = site.about;
  need(Array.isArray(about) && about.length > 0 && about.every(isText), `${S}: "about" must be a list of paragraphs, for example "about": ["I make …"].`);
  const contact = site.contact;
  if (need(Array.isArray(contact) && contact.length > 0, `${S}: "contact" must list at least one way to reach you: [{ "label": "Email", "value": "you@example.com", "href": "mailto:you@example.com" }].`)) {
    contact.forEach((c, i) => {
      if (!need(isObject(c), `${S}: "contact" entry ${i + 1} must be an object with "label", "value" and "href".`)) return;
      need(isText(c.label) && isText(c.value), `${S}: "contact" entry ${i + 1} needs a "label" and a "value", both text.`);
      need(isContact(c.href), `${S}: "contact" entry ${i + 1}${isText(c.label) ? ` ("${c.label}")` : ''} needs an "href": a full web address (https://…), mailto: and an address, or tel: and a number.`);
    });
  }
  const qrIn = site.qr;
  need(qrIn === undefined || isObject(qrIn), `${S}: "qr" must be an object: { "url": "https://…" }.`);
  const qr = isObject(qrIn) ? qrIn : {};
  let qrUrl = 'https://example.com';
  let qrCaption = 'example.com';
  if (need(isLink(qr.url), `${S}: "qr.url" must be a full web address (https://…). Every can's QR code leads there.`)) {
    qrUrl = ascii(qr.url.trim());
    need(qrUrl.length <= 120, `${S}: "qr.url" is too long to print as a QR code this small: ${qrUrl.length} characters as a QR code stores it (${qrUrl.length > qr.url.length ? 'letters outside ASCII take several each; ' : ''}120 at most).`);
    const parsed = new URL(qrUrl);
    // What is printed under the code when no caption is given: the host and the path, as people write them.
    let plain = parsed.host + parsed.pathname.replace(/\/$/, '');
    try {
      plain = decodeURI(plain);
    } catch {
      // Left as it is.
    }
    need(optional(qr.caption), `${S}: "qr.caption" must be text: the small line under the QR code.`);
    qrCaption = isText(qr.caption) ? qr.caption.trim() : plain;
    const missing = canSet('sans', qrCaption);
    need(!missing.length, `${S}: the line under the QR code ("${qrCaption}") has ${quoted(missing)}, which the can's small print cannot print. Set "qr.caption" to something in Latin letters.`);
  }
  need(optional(qr.name), `${S}: "qr.name" must be text: what a screen reader says for the QR code.`);
  const groupsIn = site.groups;
  need(groupsIn === undefined || isObject(groupsIn), `${S}: "groups" must be an object: { "apps": { "label": "Apps", "neon": "blue" } }.`);
  const groups = isObject(groupsIn) ? groupsIn : {};
  for (const [key, g] of Object.entries(groups)) {
    need(/^[a-z0-9-]+$/.test(key), `${S}: group "${key}" must be lower-case letters, digits and hyphens.`);
    if (!need(isObject(g) && isText(g.label), `${S}: "groups.${key}" needs a "label", for example { "label": "Apps", "neon": "blue" }.`)) continue;
    need(g.neon === undefined || NEONS.includes(g.neon), `${S}: "groups.${key}.neon" is ${JSON.stringify(g.neon)}. Choose one of: ${NEONS.join(', ')}.`);
  }

  // ---- the projects ----
  const entries = list.filter(isObject);
  const shown = entries.filter((p) => p.draft !== true);
  need(shown.length >= 1, `${P}: there is no project to show. Add at least one (one that is not "draft": true).`);
  need(shown.length <= MOST, `${P}: the machine holds ${MOST} cans and there are ${shown.length} projects. Take ${shown.length - MOST} out, or mark ${shown.length - MOST === 1 ? 'it' : 'them'} "draft": true.`);
  need(list.length <= MOST_WITH_DRAFTS, `${P}: ${list.length} entries, drafts included. ${MOST_WITH_DRAFTS} is the most the preview can hold.`);
  const drawnByHand = wraps(root);
  const seen = new Set();
  list.forEach((p, i) => {
    if (!need(isObject(p), `${P}: entry ${i + 1} must be an object: { "slug": "…", "title": "…" }.`)) return;
    const okSlug = need(typeof p.slug === 'string' && /^[a-z0-9]+(-[a-z0-9]+)*$/.test(p.slug), `${P}: entry ${i + 1}${isText(p.title) ? ` ("${p.title}")` : ''} needs a "slug" of lower-case letters, digits and hyphens, for example "night-bus". It is the project's address and file name.`);
    const who = okSlug ? `"${p.slug}"` : `entry ${i + 1}`;
    if (okSlug) {
      need(p.slug.length <= 48, `${P}: the slug "${p.slug}" is too long for a file name everywhere (48 characters at most).`);
      need(!RESERVED.test(p.slug), `${P}: "${p.slug}" cannot be a slug: Windows keeps that name for itself and no file can be called ${p.slug}.png there. Try "${p.slug}-app".`);
      need(!seen.has(p.slug), `${P}: the slug "${p.slug}" is used twice. Each project needs its own.`);
      seen.add(p.slug);
      // content/wraps/Night-Bus.svg would be this can's artwork on a Mac and nobody's on Linux.
      const near = drawnByHand.find((file) => file !== `${p.slug}.svg` && file.toLowerCase() === `${p.slug}.svg`);
      need(!near, `content/wraps/${near} is spelled differently from the slug "${p.slug}". Rename it to ${p.slug}.svg, all lower case: some computers tell capitals apart and some do not.`);
    }
    const soon = p.comingSoon === true;
    const own = okSlug && drawnByHand.includes(`${p.slug}.svg`);
    for (const key of ['comingSoon', 'draft', 'showStatus']) need(p[key] === undefined || typeof p[key] === 'boolean', `${P}: ${who}: "${key}" must be true or false, without quotes.`);
    need(isText(p.title), `${P}: ${who} needs a "title".`);
    need(isText(p.category), `${P}: ${who} needs a "category": two or three words under the name, like "Transit app".`);
    if (soon) {
      for (const key of ['question', 'description', 'problem']) need(optional(p[key]), `${P}: ${who}: "${key}" must be text (it may be left out while the project is "comingSoon").`);
    } else {
      need(isText(p.question), `${P}: ${who} needs a "question": the line on the back of its can. (Or mark it "comingSoon": true to show the can only.)`);
      need(isText(p.description), `${P}: ${who} needs a "description": the paragraph on its page.`);
      need(isText(p.problem), `${P}: ${who} needs a "problem": a sentence or two on the card that shows when the label is peeled.`);
    }
    const factsOk = need(p.facts === undefined || isObject(p.facts), `${P}: ${who}: "facts" must be an object with "goesIn", "comesOut", "madeWith" and "status".`);
    const f = factsOk && p.facts ? p.facts : {};
    for (const key of ['goesIn', 'madeWith', 'status']) need(optional(f[key]), `${P}: ${who}: "facts.${key}" must be text.`);
    const comesOutOk = need(f.comesOut === undefined || (Array.isArray(f.comesOut) && f.comesOut.every(isText) && f.comesOut.length <= 4), `${P}: ${who}: "facts.comesOut" must be a list of up to four short lines, for example ["A map", "A route"].`);
    for (const key of ['link', 'site']) need(p[key] === undefined || isLink(p[key]), `${P}: ${who}: "${key}" must be a full web address (https://…), in quotes.`);
    need(p.group === undefined || (typeof p.group === 'string' && Object.hasOwn(groups, p.group)), `${P}: ${who}: "group" is ${JSON.stringify(p.group)}, which content/site.json does not have. Its groups are: ${Object.keys(groups).join(', ') || '(none)'}.`);

    // The can.
    if (!need(p.can === undefined || isObject(p.can), `${P}: ${who}: "can" must be an object: { "layout": "bigtype", "colors": ["#101820", "#f2aa4c"] }.`)) return;
    const can = p.can ?? {};
    const one = (value, choices) => value === undefined || (typeof value === 'string' && choices.includes(value));
    const fonts = Object.keys(FONTS).filter((k) => k !== 'sign');
    const layoutOk = need(one(can.layout, Object.keys(LAYOUTS)), `${P}: ${who}: "can.layout" is ${JSON.stringify(can.layout)}. Choose one of: ${Object.keys(LAYOUTS).join(', ')}.`);
    const fontOk = need(one(can.font, fonts), `${P}: ${who}: "can.font" is ${JSON.stringify(can.font)}. Choose one of: ${fonts.join(', ')}.`);
    need(one(can.motif, Object.keys(MOTIFS)), `${P}: ${who}: "can.motif" is ${JSON.stringify(can.motif)}. Choose one of: ${Object.keys(MOTIFS).join(', ')}.`);
    need(one(can.scene, SCENES), `${P}: ${who}: "can.scene" is ${JSON.stringify(can.scene)}. Choose one of: ${SCENES.join(', ')}.`);
    need(one(can.pattern, PATTERNS), `${P}: ${who}: "can.pattern" is ${JSON.stringify(can.pattern)}. Choose one of: ${PATTERNS.join(', ')}.`);
    need(can.seed === undefined || typeof can.seed === 'number' || typeof can.seed === 'string', `${P}: ${who}: "can.seed" must be a number: change it to shuffle a pattern.`);
    need(can.frontOnly === undefined || typeof can.frontOnly === 'boolean', `${P}: ${who}: "can.frontOnly" must be true or false, without quotes.`);
    if (need(can.colors === undefined || (Array.isArray(can.colors) && can.colors.length >= 2 && can.colors.length <= 4), `${P}: ${who}: "can.colors" must be two to four colours, the can's ground first: ["#101820", "#f2aa4c"].`)) {
      (can.colors ?? []).forEach((c, n) => {
        need(typeof c === 'string' && parseColour(c, n === 0) !== undefined, `${P}: ${who}: "can.colors" has ${JSON.stringify(c)}. Write a colour as "#rrggbb"${n === 0 ? ', or "metal" for bare aluminium' : ''}, or "silver" for silver ink.`);
      });
    }
    if (need(can.panel === undefined || (Array.isArray(can.panel) && can.panel.length >= 1 && can.panel.length <= 2), `${P}: ${who}: "can.panel" must be one or two colours for the back panel, paper first: ["#fbf5e6", "#1a1a1a"].`)) {
      (can.panel ?? []).forEach((c) => need(typeof c === 'string' && parseColour(c) !== undefined && parseColour(c) !== 'none', `${P}: ${who}: "can.panel" has ${JSON.stringify(c)}. Write a colour as "#rrggbb".`));
    }
    // A can drawn by hand is printed from its own file: what the printer's fonts can spell does not come into it.
    if (own) return;
    if (isText(p.title) && layoutOk && fontOk) {
      const font = can.font ?? LAYOUTS[can.layout ?? 'bigtype'].font;
      const missing = [...new Set([...canSet(font, p.title), ...canSet(font, p.title.toUpperCase())])];
      need(!missing.length, `${P}: ${who}: the can's "${font}" lettering has no ${quoted(missing)} (in "${p.title}"). ${font !== 'sans' && !canSet('sans', p.title).length && !canSet('sans', p.title.toUpperCase()).length ? 'Try "can": { "font": "sans" }, or draw' : 'Draw'} the can yourself as content/wraps/${okSlug ? p.slug : '<slug>'}.svg (docs/CANS.md).`);
    }
    const small = [['title', p.title], ['category', p.category], ...(soon ? [] : [['question', p.question], ['facts', [f.goesIn, ...(comesOutOk && f.comesOut ? f.comesOut : []), f.madeWith, f.status].filter(isText).join(' ')]])];
    for (const [what, value] of small) {
      if (!isText(value)) continue;
      const missing = canSet('sans', value);
      need(!missing.length, `${P}: ${who}: the can's small print has no ${quoted(missing)} (in its ${what}). The printer has Latin, Greek and Cyrillic letters; for other scripts draw the can yourself as content/wraps/${okSlug ? p.slug : '<slug>'}.svg (docs/CANS.md).`);
    }
  });
  if (problems.length) throw new ContentError(problems);

  const full = {
    ...site,
    name,
    neon,
    marquee,
    plate: plateLines,
    qr: { url: qrUrl, caption: qrCaption, name: qr.name ?? `${name} at ${qrCaption}. Opens in a new tab.` },
  };
  const registry = list.map((p) => ({
    slug: p.slug,
    group: p.group,
    visibility: p.draft ? 'pending' : 'public',
    ...(p.comingSoon ? { comingSoon: true } : {}),
    ...(p.link ? { link: ascii(p.link.trim()) } : {}),
    ...(p.site ? { site: ascii(p.site.trim()) } : {}),
    ...(p.showStatus ? { showStatus: true } : {}),
    can: p.can ?? {},
  }));
  const copy = {
    ...ui,
    site: {
      name,
      lang: site.lang ?? 'en',
      // The two lines of the neon sign beside the walk.
      neon,
      /** The same two lines as one sentence, for a screen reader. */
      sign: neon.join('. '),
      tagline: site.tagline,
      title: site.title ?? `${name} — portfolio`,
      description: site.description ?? `${name}'s portfolio. {Count} projects, kept in a vending machine.`,
    },
    collection: { ...ui.collection, groups: Object.fromEntries(Object.entries(groups).map(([k, g]) => [k, { label: g.label, neon: g.neon ?? 'cyan' }])) },
    label: { ...ui.label, qr: full.qr },
    about: { ...ui.about, body: about },
    contact: { ...ui.contact, items: contact },
    projects: Object.fromEntries(
      list.map((p) => [
        p.slug,
        { title: p.title, category: p.category, question: p.question ?? '', description: p.description ?? '', problem: p.problem ?? '', ...(p.facts ? { facts: p.facts } : {}) },
      ]),
    ),
  };
  return { site: full, registry, copy };
}

/**
 * What a can's artwork is made from, as a short text: its own file in
 * content/wraps if there is one, or else its "can" entry and the version of
 * the drawing code. Part of the fingerprint `npm run cans` records for each can.
 */
export function designOf(root, entry) {
  const file = artOf(root, entry.slug);
  // Line ends as on Linux, so a Windows checkout gives the same fingerprint.
  // An announced can printed whole on its owner's word ("frontOnly") was printed on that word: taking it back is a change.
  if (file) return `own:${crypto.createHash('sha256').update(fs.readFileSync(file, 'utf8').replace(/\r\n?/g, '\n')).digest('hex').slice(0, 16)}${entry.comingSoon && entry.can?.frontOnly === true ? ':front-only' : ''}`;
  return `drawn:${ART_VERSION}:${JSON.stringify(entry.can ?? {})}`;
}
