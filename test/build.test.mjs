// One real build of a made-up site, changed the ways owners change theirs: what the build
// shows, and what the check on dist/ (scripts/check-dist.mjs) makes of it.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { test } from 'node:test';
import { namesIn, noticesText } from '../scripts/lib/notices.mjs';
import { drawAll } from '../scripts/make-cans.mjs';
import { edit, makeRepo, picture, quiet, repo } from './helpers.mjs';

const run = (root, ...args) => spawnSync(process.execPath, args, { cwd: root, encoding: 'utf8' });
const NOTICES = 'THIRD-PARTY-NOTICES.txt';
/** Vite's command, wherever node_modules is (beside this folder, or above a copy of it). */
const vite = path.join(path.dirname(createRequire(import.meta.url).resolve('vite/package.json')), 'bin', 'vite.js');

test('a real build', async (t) => {
  const root = makeRepo((site, projects) => {
    site.name = 'Lina Chen';
    site.groups.tools = { label: 'Developer tools', neon: 'cyan' };
    // A group nobody is in yet, called by a word the licences of others use.
    site.groups.software = { label: 'Software' };
    projects[1].group = 'tools';
  });
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const cans = (name) => path.join(root, 'content', 'cans', name);
  await drawAll({ root, log: quiet });
  for (const slug of ['night-bus', 'ghost-pepper', 'quiet-hours']) assert.equal(await picture(root, slug), true);

  edit(root, 'projects.json', (p) => {
    const from = p.find((x) => x.slug === 'ghost-pepper');
    // Two drafts made by copying a published project: one with only its slug changed, and one
    // renamed whose slug is also the key of a group the site shows.
    p.push({ ...structuredClone(from), slug: 'later', draft: true });
    p.push({ ...structuredClone(from), slug: 'tools', title: 'Future Widget', draft: true });
    // And a draft whose name is a word of every licence.
    p.push({ slug: 'rights', title: 'Copyright', category: 'Paperwork helper', question: 'Whose is this, and may I use it?', problem: 'Nobody reads the small print until it is too late to matter.', description: 'A draft that keeps track of what you may do with the things you did not make.', draft: true, can: {} });
    // A published can goes back to being only announced. Its pictures for the collection turn
    // to the back panel; below they are still lying about after the run, as if it could not
    // take them away or someone put them back.
    p.find((x) => x.slug === 'night-bus').comingSoon = true;
  });
  const old = ['night-bus.webp', 'night-bus.turn.webp'].map((name) => [name, fs.readFileSync(cans(name))]);
  await drawAll({ root, log: quiet });
  assert.ok(!fs.existsSync(cans('night-bus.turn.webp')));
  for (const [name, data] of old) fs.writeFileSync(cans(name), data);

  const built = run(root, vite, 'build', '--logLevel', 'warn');
  assert.equal(built.status, 0, built.stdout + built.stderr);
  const html = fs.readFileSync(path.join(root, 'dist', 'index.html'), 'utf8');
  const check = () => run(root, path.join('scripts', 'check-dist.mjs'));

  await t.test('the new name is on the neon sign too', () => {
    assert.match(html, /Lina Chen\. Portfolio/);
    assert.doesNotMatch(html, /Test Person/);
    assert.match(html, /<title>Lina Chen — portfolio<\/title>/);
  });

  await t.test('pictures of a print the can no longer has are not shipped', () => {
    assert.ok(!fs.existsSync(path.join(root, 'dist', 'cans', 'night-bus.turn.webp')));
    assert.ok(!fs.existsSync(path.join(root, 'dist', 'cans', 'night-bus.webp')));
    assert.doesNotMatch(html, /cans\/night-bus\./);
    assert.match(html, /id="can-night-bus"[^>]*>\s*<div class="card-figure">\s*<img src="labels\/night-bus\.thumb\.png/);
    // The others keep theirs.
    assert.match(html, /cans\/ghost-pepper\.turn\.webp/);
    assert.ok(fs.existsSync(path.join(root, 'dist', 'cans', 'ghost-pepper.turn.webp')));
  });

  await t.test('drafts and groups that share a picture or a word with what ships do not fail the check', () => {
    const checked = check();
    assert.equal(checked.status, 0, checked.stdout + checked.stderr);
    assert.match(checked.stdout, /later: content\/labels\/later\.[a-z.]+ is the same picture as a published project's/);
    assert.match(checked.stdout, /tools: its slug is also a word of the published site/);
    assert.match(checked.stdout, /nothing from the 3 unpublished ones/);
  });

  await t.test('the licences of what is not ours ship with the site, whole and unchanged', () => {
    const file = path.join(root, 'dist', NOTICES);
    const notices = fs.readFileSync(file, 'utf8');
    assert.match(notices, /Copyright © 2010-\d{4} three\.js authors/);
    assert.match(notices, /Permission is hereby granted, free of charge/);
    // Every font file in the build, and no licence of a font that is only ever drawn as outlines.
    const fonts = fs.readdirSync(path.join(root, 'dist', 'assets')).filter((f) => f.endsWith('.woff2'));
    assert.ok(fonts.length >= 2, fonts.join(' '));
    assert.deepEqual(namesIn(notices), ['archivo (font)', 'inter (font)', 'meshoptimizer (decoder, shipped with three.js)', 'three']);
    for (const family of new Set(fonts.map((f) => f.split('-')[0]))) {
      const licence = fs.readFileSync(path.join(repo, 'fonts', 'licenses', `${family}-OFL.txt`), 'utf8').replace(/\r\n?/g, '\n').trim();
      assert.ok(notices.includes(licence), `the licence of ${family} is not in the notices`);
    }
    assert.doesNotMatch(notices, /Pacifico/);
    // The build and the check write it with the same function.
    assert.equal(notices, noticesText(root, namesIn(notices)));
    // Missing, changed, added to, or short of something that ships: each is refused.
    const refused = (text, pattern) => {
      if (text === null) fs.rmSync(file);
      else fs.writeFileSync(file, text);
      const checked = check();
      assert.equal(checked.status, 1, checked.stdout);
      assert.match(checked.stderr, pattern);
    };
    refused(null, /THIRD-PARTY-NOTICES\.txt is missing/);
    refused(notices.replace('The Inter Project Authors', 'Somebody'), /not the file the build writes/);
    refused(`${notices}\nA draft that keeps track of what you may do with the things you did not make.\n`, /not the file the build writes/);
    refused(noticesText(root, namesIn(notices).filter((name) => name !== 'three')), /the licence of three is not in it/);
    refused(noticesText(root, namesIn(notices).filter((name) => name !== 'inter (font)')), /the licence of inter \(font\) is not in it/);
    fs.writeFileSync(file, notices);
    assert.equal(check().status, 0);
  });

  await t.test('and what is theirs alone is still found', () => {
    const page = path.join(root, 'dist', 'index.html');
    for (const leak of ['<a href="#/project/tools">x</a>', '<li id="can-tools">', '<script>const p={slug:"later"}</script>', '<h4>Future Widget</h4>', '<h4>Copyright</h4>', '<h3 class="aisle-name">Software</h3>', '<p>Whose is this, and may I use it?</p>']) {
      fs.writeFileSync(page, html + leak);
      const checked = check();
      assert.equal(checked.status, 1, `not found: ${leak}\n${checked.stdout}`);
    }
    fs.writeFileSync(page, html);
  });
});
