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
// (config/content-plugin.ts), the can printer (scripts/make-labels.mjs) and
// the check of a finished build (scripts/check-dist.mjs). The words of the
// interface itself (buttons, hints, screen reader text) are in src/strings.json.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { ART_VERSION, FONTS, LAYOUTS, MOTIFS, PATTERNS, SCENES, canSet, parseColour } from './can-art.mjs';

/** How many projects the machine shows, and how many more a development preview can hold as drafts. */
export const MOST = 16;
export const MOST_WITH_DRAFTS = 20;

const NEONS = ['cyan', 'blue', 'red', 'amber'];
const isText = (v) => typeof v === 'string' && v.trim().length > 0;
const isLink = (v) => {
  try {
    return ['http:', 'https:'].includes(new URL(v).protocol);
  } catch {
    return false;
  }
};

class ContentError extends Error {
  constructor(problems) {
    super(`The content has ${problems.length === 1 ? 'a problem' : `${problems.length} problems`}:\n\n${problems.map((p) => `  • ${p}`).join('\n')}\n\nFix ${problems.length === 1 ? 'it' : 'them'} in content/site.json or content/projects.json. Every field is described in docs/CONTENT.md.`);
    this.name = 'ContentError';
    this.problems = problems;
  }
}

function readJson(file, problems) {
  const rel = path.relative(process.cwd(), file) || file;
  if (!fs.existsSync(file)) {
    problems.push(`${rel} is missing.`);
    return null;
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
    return null;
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

/**
 * Both files, checked. Returns
 *   site       content/site.json with every default filled in
 *   registry   one entry per project: slug, group, visibility, links and its `can`
 *   copy       every string the pages show, in the shape src/ reads it
 * Throws one error that lists everything that needs fixing.
 */
export function loadContent(root) {
  const problems = [];
  const site = readJson(path.join(root, 'content', 'site.json'), problems);
  const list = readJson(path.join(root, 'content', 'projects.json'), problems);
  const ui = JSON.parse(fs.readFileSync(path.join(root, 'src', 'strings.json'), 'utf8'));
  if (!site || !list) throw new ContentError(problems);

  const S = 'content/site.json';
  const P = 'content/projects.json';
  const need = (ok, message) => {
    if (!ok) problems.push(message);
    return ok;
  };

  // ---- the site ----
  if (!need(site && typeof site === 'object' && !Array.isArray(site), `${S} must be one object: { "name": … }.`)) throw new ContentError(problems);
  need(isText(site.name), `${S}: "name" is missing. It is the name on the machine's sign, for example "name": "Your Name".`);
  const name = isText(site.name) ? site.name.trim() : 'Your Name';
  const neon = site.neon ?? [name, 'Portfolio'];
  if (need(Array.isArray(neon) && neon.length === 2 && neon.every(isText), `${S}: "neon" must be two lines of text, for example "neon": ["Your Name", "Portfolio"].`)) {
    neon.forEach((line, i) => {
      const missing = canSet('sign', line.toUpperCase());
      need(!missing.length, `${S}: "neon" line ${i + 1} ("${line}") has ${missing.map((c) => `"${c}"`).join(', ')}, which the neon lettering cannot bend. It has capital letters A to Z (accents included), digits and . , ' & ! ? - + / :`);
    });
  }
  const marquee = { name: site.marquee?.name ?? name, link: site.marquee?.link ?? 'About me' };
  for (const [key, value] of Object.entries(marquee)) {
    if (!need(isText(value), `${S}: "marquee.${key}" must be text.`)) continue;
    const missing = canSet('sign', value);
    need(!missing.length, `${S}: the machine's sign cannot print ${missing.map((c) => `"${c}"`).join(', ')} in "${value}". Its lettering covers Latin letters, digits and common punctuation. Set "marquee": { "name": "…" } to a spelling it can print.`);
  }
  need(String(marquee.name).length <= 22, `${S}: "${marquee.name}" is too long for the machine's sign (22 characters at most). Set a shorter "marquee": { "name": "…" }; the full name can stay in "name".`);
  const plate = site.plate ?? {};
  const plateLines = {
    title: plate.title ?? `${name.toUpperCase()}    /    MODEL 01`,
    works: plate.works ?? '{COUNT}  WORKS    •    COLLECTION  01',
    spec: plate.spec ?? `${initials(name)} — 01     /     6500 K     /     4 × 4`,
  };
  for (const [key, value] of Object.entries(plateLines)) {
    if (!need(isText(value), `${S}: "plate.${key}" must be text.`)) continue;
    const missing = canSet('sans', value.replace('{COUNT}', ''));
    need(!missing.length, `${S}: "plate.${key}" has ${missing.map((c) => `"${c}"`).join(', ')}, which the plate's lettering cannot print.`);
  }
  need(isText(site.tagline ?? ''), `${S}: "tagline" is missing: one line under the name, for example "Things I made, kept cold."`);
  need(site.title === undefined || isText(site.title), `${S}: "title" must be text: the browser tab's title.`);
  need(site.description === undefined || isText(site.description), `${S}: "description" must be text: what search results show. "{Count}" in it becomes the number of projects.`);
  const about = site.about ?? [];
  need(Array.isArray(about) && about.length > 0 && about.every(isText), `${S}: "about" must be a list of paragraphs, for example "about": ["I make …"].`);
  const contact = site.contact ?? [];
  if (need(Array.isArray(contact) && contact.length > 0, `${S}: "contact" must list at least one way to reach you: { "label": "Email", "value": "you@example.com", "href": "mailto:you@example.com" }.`)) {
    contact.forEach((c, i) => {
      need(c && isText(c.label) && isText(c.value), `${S}: contact ${i + 1} needs a "label" and a "value".`);
      need(c && isText(c.href) && /^(https?:|mailto:|tel:)/.test(c.href), `${S}: contact ${i + 1}${c?.label ? ` ("${c.label}")` : ''} needs an "href" that starts with https://, mailto: or tel:.`);
    });
  }
  const qr = site.qr ?? {};
  need(isLink(qr.url), `${S}: "qr.url" must be a full web address (https://…). Every can's QR code leads there.`);
  const qrHost = isLink(qr.url) ? new URL(qr.url).host + new URL(qr.url).pathname.replace(/\/$/, '') : '';
  const qrCaption = qr.caption ?? qrHost;
  need(String(qr.url ?? '').length <= 120, `${S}: "qr.url" is too long to print as a QR code this small (120 characters at most).`);
  const groups = site.groups ?? {};
  need(groups && typeof groups === 'object' && !Array.isArray(groups), `${S}: "groups" must be an object: { "apps": { "label": "Apps", "neon": "blue" } }.`);
  for (const [key, g] of Object.entries(groups)) {
    need(/^[a-z0-9-]+$/.test(key), `${S}: group "${key}" must be lower-case letters, digits and hyphens.`);
    need(g && isText(g.label), `${S}: group "${key}" needs a "label".`);
    need(g && NEONS.includes(g.neon ?? 'cyan'), `${S}: group "${key}" has "neon": "${g?.neon}". Choose one of: ${NEONS.join(', ')}.`);
  }

  // ---- the projects ----
  if (!need(Array.isArray(list), `${P} must be a list: [ { "slug": … }, … ].`)) throw new ContentError(problems);
  const shown = list.filter((p) => p && !p.draft);
  need(shown.length >= 1, `${P}: there is no project to show. Add at least one (one that is not "draft": true).`);
  need(shown.length <= MOST, `${P}: the machine holds ${MOST} cans and there are ${shown.length} projects. Take ${shown.length - MOST} out, or mark ${shown.length - MOST === 1 ? 'it' : 'them'} "draft": true.`);
  need(list.length <= MOST_WITH_DRAFTS, `${P}: ${list.length} entries, drafts included. ${MOST_WITH_DRAFTS} is the most the preview can hold.`);
  const seen = new Set();
  list.forEach((p, i) => {
    const who = p && isText(p.slug) ? `"${p.slug}"` : `entry ${i + 1}`;
    if (!need(p && typeof p === 'object' && !Array.isArray(p), `${P}: entry ${i + 1} must be an object.`)) return;
    if (need(isText(p.slug) && /^[a-z0-9]+(-[a-z0-9]+)*$/.test(p.slug), `${P}: entry ${i + 1}${isText(p.title) ? ` ("${p.title}")` : ''} needs a "slug" of lower-case letters, digits and hyphens, for example "night-bus". It is the project's address and file name.`)) {
      need(!seen.has(p.slug), `${P}: the slug "${p.slug}" is used twice. Each project needs its own.`);
      seen.add(p.slug);
    }
    need(isText(p.title), `${P}: ${who} needs a "title".`);
    need(isText(p.category), `${P}: ${who} needs a "category": two or three words under the name, like "Transit app".`);
    if (!p.comingSoon) {
      need(isText(p.question), `${P}: ${who} needs a "question": the line on the back of its can. (Or mark it "comingSoon": true to show the can only.)`);
      need(isText(p.description), `${P}: ${who} needs a "description": the paragraph on its page.`);
      need(isText(p.problem), `${P}: ${who} needs a "problem": a sentence or two on the card that shows when the label is peeled.`);
    }
    const f = p.facts ?? {};
    need(f && typeof f === 'object' && !Array.isArray(f), `${P}: ${who}: "facts" must be an object with "goesIn", "comesOut", "madeWith" and "status".`);
    for (const key of ['goesIn', 'madeWith', 'status']) need(f[key] === undefined || isText(f[key]), `${P}: ${who}: "facts.${key}" must be text.`);
    need(f.comesOut === undefined || (Array.isArray(f.comesOut) && f.comesOut.every(isText) && f.comesOut.length <= 4), `${P}: ${who}: "facts.comesOut" must be a list of up to four short lines.`);
    for (const key of ['link', 'site']) need(p[key] === undefined || isLink(p[key]), `${P}: ${who}: "${key}" must be a full web address (https://…).`);
    need(p.group === undefined || p.group in groups, `${P}: ${who} is in group "${p.group}", which content/site.json does not have. Its groups are: ${Object.keys(groups).join(', ') || '(none)'}.`);
    for (const key of ['comingSoon', 'draft', 'showStatus']) need(p[key] === undefined || typeof p[key] === 'boolean', `${P}: ${who}: "${key}" must be true or false, without quotes.`);

    // The can.
    const can = p.can ?? {};
    if (!need(can && typeof can === 'object' && !Array.isArray(can), `${P}: ${who}: "can" must be an object: { "layout": "bigtype", "colors": ["#101820", "#f2aa4c"] }.`)) return;
    need(can.layout === undefined || can.layout in LAYOUTS, `${P}: ${who}: "can.layout" is "${can.layout}". Choose one of: ${Object.keys(LAYOUTS).join(', ')}.`);
    need(can.font === undefined || can.font in FONTS, `${P}: ${who}: "can.font" is "${can.font}". Choose one of: ${Object.keys(FONTS).filter((k) => k !== 'sign').join(', ')}.`);
    need(can.motif === undefined || can.motif in MOTIFS, `${P}: ${who}: "can.motif" is "${can.motif}". Choose one of: ${Object.keys(MOTIFS).join(', ')}.`);
    need(can.scene === undefined || SCENES.includes(can.scene), `${P}: ${who}: "can.scene" is "${can.scene}". Choose one of: ${SCENES.join(', ')}.`);
    need(can.pattern === undefined || PATTERNS.includes(can.pattern), `${P}: ${who}: "can.pattern" is "${can.pattern}". Choose one of: ${PATTERNS.join(', ')}.`);
    if (need(can.colors === undefined || (Array.isArray(can.colors) && can.colors.length >= 2 && can.colors.length <= 4), `${P}: ${who}: "can.colors" must be two to four colours, the can's ground first: ["#101820", "#f2aa4c"].`)) {
      (can.colors ?? []).forEach((c, n) => {
        const ok = parseColour(c, n === 0) !== undefined;
        need(ok, `${P}: ${who}: "can.colors" has "${c}". Write a colour as "#rrggbb"${n === 0 ? ', or "metal" for bare aluminium' : ''}, or "silver" for silver ink.`);
      });
    }
    if (isText(p.title)) {
      const font = FONTS[can.font] ? can.font : (LAYOUTS[can.layout]?.font ?? 'poster');
      const missing = [...new Set([...canSet(font, p.title), ...canSet(font, p.title.toUpperCase())])];
      need(!missing.length, `${P}: ${who}: the can's "${font}" lettering has no ${missing.map((c) => `"${c}"`).join(', ')} (in "${p.title}"). Try "can": { "font": "sans" }, or draw the can yourself as content/wraps/${p.slug}.svg.`);
    }
    for (const [what, value] of [['title', p.title], ['category', p.category], ['question', p.question], ['facts', [f.goesIn, ...(f.comesOut ?? []), f.madeWith, f.status].filter(isText).join(' ')]]) {
      if (!isText(value)) continue;
      const missing = canSet('sans', value);
      need(!missing.length, `${P}: ${who}: the can's small print has no ${missing.map((c) => `"${c}"`).join(', ')} (in its ${what}). The can prints Latin, Greek and Cyrillic letters; other scripts need a can drawn by hand, content/wraps/${p.slug}.svg.`);
    }
  });
  if (problems.length) throw new ContentError(problems);

  const full = {
    ...site,
    name,
    neon,
    marquee,
    plate: plateLines,
    qr: { url: qr.url, caption: qrCaption, name: qr.name ?? `${name} at ${qrCaption}. Opens in a new tab.` },
  };
  const registry = list.map((p) => ({
    slug: p.slug,
    group: p.group,
    visibility: p.draft ? 'pending' : 'public',
    ...(p.comingSoon ? { comingSoon: true } : {}),
    ...(p.link ? { link: p.link } : {}),
    ...(p.site ? { site: p.site } : {}),
    ...(p.showStatus ? { showStatus: true } : {}),
    can: p.can ?? {},
  }));
  const copy = {
    ...ui,
    lang: site.lang ?? 'en',
    site: {
      name,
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
  const file = path.join(root, 'content', 'wraps', `${entry.slug}.svg`);
  if (fs.existsSync(file)) return `own:${crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex').slice(0, 16)}`;
  return `drawn:${ART_VERSION}:${JSON.stringify(entry.can ?? {})}`;
}
