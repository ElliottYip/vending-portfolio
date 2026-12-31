// A small made-up site in a temporary folder, for the tests to print and break.
// The tests bring their own content and make their own pictures: nothing here reads content/,
// which is the owner's and may hold one project or sixteen.
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { drawPicture } from '../scripts/lib/printed.mjs';

export const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const SITE = {
  name: 'Test Person',
  tagline: 'Things, kept cold.',
  about: ['A paragraph.'],
  contact: [{ label: 'Email', value: 'hello@example.com', href: 'mailto:hello@example.com' }],
  qr: { url: 'https://example.com' },
  groups: { apps: { label: 'Apps', neon: 'blue' } },
};

const PROJECTS = [
  {
    slug: 'night-bus',
    title: 'Night Bus',
    category: 'Transit app',
    group: 'apps',
    question: 'When is the last bus home, really?',
    problem: 'Timetables stop being true after midnight, and nobody tells you.',
    description: 'Night Bus pretends to be a transit app for people who stay out late.',
    facts: { goesIn: 'Where you are', comesOut: ['The last bus you can catch'], madeWith: 'Swift', status: 'Sample project' },
    site: 'https://example.com/night-bus',
    link: 'https://example.com/night-bus/source',
    can: { layout: 'motif', motif: 'bus', colors: ['#0f1b3d', '#ffd23f', '#f4f1e8'] },
  },
  {
    slug: 'ghost-pepper',
    title: 'Ghost Pepper',
    category: 'Load testing',
    question: 'How much heat can your API take?',
    problem: 'Most services meet their first real crowd in production, which is late.',
    description: 'Ghost Pepper is a load-testing tool that rates your endpoints in Scoville units.',
    link: 'https://example.com/ghost-pepper',
    can: { layout: 'bigtype', colors: ['#141414', '#e8351e', '#ffb000'] },
  },
  { slug: 'quiet-hours', title: 'Quiet Hours', category: 'Focus timer', comingSoon: true, can: { layout: 'split' } },
];

/** Makes the site. `change(site, projects)` may alter both before they are written. */
export function makeSite(change = () => {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'vending-test-'));
  fs.mkdirSync(path.join(root, 'content'), { recursive: true });
  fs.mkdirSync(path.join(root, 'src'), { recursive: true });
  fs.mkdirSync(path.join(root, 'public', 'models'), { recursive: true });
  fs.copyFileSync(path.join(repo, 'src', 'strings.json'), path.join(root, 'src', 'strings.json'));
  fs.copyFileSync(path.join(repo, 'public', 'models', 'machine.glb'), path.join(root, 'public', 'models', 'machine.glb'));
  const site = structuredClone(SITE);
  const projects = structuredClone(PROJECTS);
  change(site, projects);
  write(root, site, projects);
  return root;
}

export function write(root, site, projects) {
  if (site !== undefined) fs.writeFileSync(path.join(root, 'content', 'site.json'), typeof site === 'string' ? site : JSON.stringify(site, null, 2));
  if (projects !== undefined) fs.writeFileSync(path.join(root, 'content', 'projects.json'), typeof projects === 'string' ? projects : JSON.stringify(projects, null, 2));
}

export const read = (root, file) => JSON.parse(fs.readFileSync(path.join(root, 'content', file), 'utf8'));

/** Changes one of the two files in place. */
export function edit(root, file, change) {
  const data = read(root, file);
  change(data);
  fs.writeFileSync(path.join(root, 'content', file), JSON.stringify(data, null, 2));
}

/** Every file the printer writes, with a digest of its bytes. */
export function snapshot(root) {
  const out = {};
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else out[path.relative(root, full).split(path.sep).join('/')] = crypto.createHash('sha256').update(fs.readFileSync(full)).digest('hex');
    }
  };
  for (const dir of ['content/labels', 'content/cans', 'public/models']) if (fs.existsSync(path.join(root, dir))) walk(path.join(root, dir));
  return out;
}

export const remove = (root) => fs.rmSync(root, { recursive: true, force: true });
export const quiet = () => {};

/** Stands in for scripts/prerender-cans.mjs: two made-up pictures of a can, kept as that script keeps them. */
export async function picture(root, slug, words = 'a picture') {
  return drawPicture(root, slug, async () => ({ still: Buffer.from(`${words} of ${slug}`), turn: Buffer.from(`${words} of ${slug}, turning`) }));
}

/**
 * A copy of this repository's code with the made-up site as its content, inside the repository
 * so that it finds node_modules. For the tests that build for real.
 */
export function makeRepo(change = () => {}) {
  fs.mkdirSync(path.join(repo, 'test', '.tmp'), { recursive: true });
  const root = fs.mkdtempSync(path.join(repo, 'test', '.tmp', 'site-'));
  for (const name of ['index.html', 'vite.config.ts', 'tsconfig.json', 'package.json', 'config', 'src', 'public', 'scripts', 'fonts']) fs.cpSync(path.join(repo, name), path.join(root, name), { recursive: true });
  fs.mkdirSync(path.join(root, 'content'));
  const site = structuredClone(SITE);
  const projects = structuredClone(PROJECTS);
  change(site, projects);
  write(root, site, projects);
  return root;
}
