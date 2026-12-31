// One real build of the sample site, changed the ways its owners change it: what the build
// shows, and what the check on dist/ (scripts/check-dist.mjs) makes of it.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { drawAll } from '../scripts/make-cans.mjs';
import { edit, quiet, repo } from './helpers.mjs';

/** A copy of this repository's own files inside it, so the copy finds node_modules. */
function copyRepo() {
  fs.mkdirSync(path.join(repo, 'test', '.tmp'), { recursive: true });
  const root = fs.mkdtempSync(path.join(repo, 'test', '.tmp', 'site-'));
  for (const name of ['index.html', 'vite.config.ts', 'tsconfig.json', 'package.json', 'config', 'src', 'public', 'content', 'scripts', 'fonts']) fs.cpSync(path.join(repo, name), path.join(root, name), { recursive: true });
  return root;
}
const run = (root, ...args) => spawnSync(process.execPath, args, { cwd: root, encoding: 'utf8' });

test('a real build', async (t) => {
  const root = copyRepo();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const cans = (name) => path.join(root, 'content', 'cans', name);

  // The owner's name, and nothing else of content/site.json.
  edit(root, 'site.json', (s) => (s.name = 'Lina Chen'));
  // Two drafts made by copying a published project: one with only its slug changed, and one
  // renamed whose slug is also the key of a group the site shows.
  let group;
  edit(root, 'projects.json', (p) => {
    const from = p.find((x) => !x.comingSoon && x.group && x.slug !== 'night-bus');
    group = from.group;
    p.push({ ...structuredClone(from), slug: 'later', draft: true });
    p.push({ ...structuredClone(from), slug: group, title: 'Future Widget', draft: true });
  });
  // A published can goes back to being only announced. Its pictures for the collection turn
  // to the back panel; here they are still lying about after the run, as if it could not
  // take them away or someone put them back.
  const old = ['night-bus.webp', 'night-bus.turn.webp'].map((name) => [name, fs.readFileSync(cans(name))]);
  edit(root, 'projects.json', (p) => (p.find((x) => x.slug === 'night-bus').comingSoon = true));
  await drawAll({ root, log: quiet });
  assert.ok(!fs.existsSync(cans('night-bus.turn.webp')));
  for (const [name, data] of old) fs.writeFileSync(cans(name), data);

  const built = run(root, path.join(repo, 'node_modules', 'vite', 'bin', 'vite.js'), 'build', '--logLevel', 'warn');
  assert.equal(built.status, 0, built.stdout + built.stderr);
  const html = fs.readFileSync(path.join(root, 'dist', 'index.html'), 'utf8');

  await t.test('the new name is on the neon sign too', () => {
    assert.match(html, /Lina Chen\. Portfolio/);
    assert.doesNotMatch(html, /Your Name\. Portfolio/);
    assert.match(html, /<title>Lina Chen — portfolio<\/title>/);
  });

  await t.test('pictures of a print the can no longer has are not shipped', () => {
    assert.ok(!fs.existsSync(path.join(root, 'dist', 'cans', 'night-bus.turn.webp')));
    assert.ok(!fs.existsSync(path.join(root, 'dist', 'cans', 'night-bus.webp')));
    assert.doesNotMatch(html, /cans\/night-bus\./);
    assert.match(html, /id="can-night-bus"[^>]*>\s*<div class="card-figure">\s*<img src="labels\/night-bus\.thumb\.png/);
    // The others keep theirs.
    assert.match(html, /cans\/[a-z0-9-]+\.turn\.webp/);
  });

  await t.test('drafts that share a picture or a word with what is published do not fail the check', () => {
    const checked = run(root, path.join('scripts', 'check-dist.mjs'));
    assert.equal(checked.status, 0, checked.stdout + checked.stderr);
    assert.match(checked.stdout, /later: content\/labels\/later\.[a-z.]+ is the same picture as a published project's/);
    assert.match(checked.stdout, new RegExp(`${group}: its slug is also a word of the published site`));
    assert.match(checked.stdout, /nothing from the 2 unpublished ones/);
  });

  await t.test('the licences of what is not ours ship with the site', () => {
    const file = path.join(root, 'dist', 'THIRD-PARTY-NOTICES.txt');
    const notices = fs.readFileSync(file, 'utf8');
    assert.match(notices, /Copyright © 2010-\d{4} three\.js authors/);
    assert.match(notices, /Permission is hereby granted, free of charge/);
    assert.match(notices, /meshoptimizer/);
    // Every font file in the build, and no licence of a font that is only ever drawn as outlines.
    const fonts = fs.readdirSync(path.join(root, 'dist', 'assets')).filter((f) => f.endsWith('.woff2'));
    assert.ok(fonts.length >= 2, fonts.join(' '));
    for (const family of new Set(fonts.map((f) => f.split('-')[0]))) {
      const licence = fs.readFileSync(path.join(repo, 'fonts', 'licenses', `${family}-OFL.txt`), 'utf8').replace(/\r\n?/g, '\n').trim();
      assert.ok(notices.includes(licence), `the licence of ${family} is not in the notices`);
    }
    assert.match(notices, /The Inter Project Authors/);
    assert.match(notices, /The Archivo Project Authors/);
    assert.doesNotMatch(notices, /Pacifico/);
    // The check on dist/ insists on it.
    fs.rmSync(file);
    const without = run(root, path.join('scripts', 'check-dist.mjs'));
    assert.equal(without.status, 1);
    assert.match(without.stderr, /THIRD-PARTY-NOTICES\.txt is missing/);
    fs.writeFileSync(file, notices.replace('The Inter Project Authors', 'Somebody'));
    assert.match(run(root, path.join('scripts', 'check-dist.mjs')).stderr, /the licence of the font assets\/inter-[^ ]+ .* is not in it/);
    fs.writeFileSync(file, notices);
  });

  await t.test('and what is theirs alone is still found', () => {
    const page = path.join(root, 'dist', 'index.html');
    for (const leak of [`<a href="#/project/${group}">x</a>`, `<li id="can-${group}">`, '<script>const p={slug:"later"}</script>', '<h4>Future Widget</h4>']) {
      fs.writeFileSync(page, html + leak);
      const checked = run(root, path.join('scripts', 'check-dist.mjs'));
      assert.equal(checked.status, 1, `not found: ${leak}\n${checked.stdout}`);
    }
    fs.writeFileSync(page, html);
  });
});
