// What the content checker accepts and how it says no.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { loadContent } from '../scripts/lib/content.mjs';
import { makeSite, remove, repo, write } from './helpers.mjs';

/** The problems loadContent lists, or [] if it passes. Anything but a ContentError is a failure of the checker itself. */
function problems(root) {
  try {
    loadContent(root);
    return [];
  } catch (error) {
    assert.equal(error.name, 'ContentError', `expected a plain list of problems, got ${error.stack}`);
    return error.problems;
  }
}

/** Passes if one problem matches. */
function says(root, pattern) {
  const found = problems(root);
  assert.ok(found.some((p) => pattern.test(p)), `no problem matches ${pattern}:\n${found.join('\n') || '(it passed)'}`);
}

test('the made-up site passes', (t) => {
  const root = makeSite();
  t.after(() => remove(root));
  assert.deepEqual(problems(root), []);
});

test('wrong types are told in words, with the field, never as a crash', async (t) => {
  const site = (change) => makeSite((s) => change(s));
  const project = (change) => makeSite((_s, p) => change(p[0], p));
  const cases = [
    ['facts.comesOut is a number', project((p) => (p.facts.comesOut = 42)), /"night-bus": "facts\.comesOut" must be a list/],
    ['facts is a list', project((p) => (p.facts = ['x'])), /"night-bus": "facts" must be an object/],
    ['facts.goesIn is a number', project((p) => (p.facts.goesIn = 7)), /"facts\.goesIn" must be text/],
    ['a link is a list', project((p) => (p.link = ['https://example.com'])), /"night-bus": "link" must be a full web address/],
    ['a site address without a host', project((p) => (p.site = 'https:')), /"site" must be a full web address/],
    ['group is an inherited name', project((p) => (p.group = 'constructor')), /"group" is "constructor"/],
    ['layout is an inherited name', project((p) => (p.can.layout = 'constructor')), /"can\.layout" is "constructor"/],
    ['layout is a number', project((p) => (p.can.layout = 3)), /"can\.layout" is 3/],
    ['font is an inherited name', project((p) => (p.can.font = 'toString')), /"can\.font" is "toString"/],
    ['can.panel is text', project((p) => (p.can.panel = '#ffffff')), /"can\.panel" must be one or two colours/],
    ['can.colors holds a number', project((p) => (p.can.colors = [1, 2])), /"can\.colors" has 1/],
    ['can is a list', project((p) => (p.can = [])), /"can" must be an object/],
    ['an entry is null', project((_p, all) => (all[1] = null)), /entry 2 must be an object/],
    ['title is a number', project((p) => (p.title = 5)), /"night-bus" needs a "title"/],
    ['comingSoon in quotes', project((p) => (p.comingSoon = 'true')), /"comingSoon" must be true or false/],
    ['an announced project with a question that is not text', project((_p, all) => (all[2].question = 9)), /"quiet-hours": "question" must be text/],
    ['a slug Windows keeps', project((p) => (p.slug = 'con')), /Windows keeps that name/],
    ['a slug too long for a file name', project((p) => (p.slug = 'a'.repeat(60))), /too long for a file name/],
    ['contact href with nothing after https:', site((s) => (s.contact[0].href = 'https:')), /"contact" entry 1 \("Email"\) needs an "href"/],
    ['contact entry is text', site((s) => (s.contact[0] = 'me')), /"contact" entry 1 must be an object/],
    ['contact is not a list', site((s) => (s.contact = {})), /"contact" must list at least one way/],
    ['about is text', site((s) => (s.about = 'hello')), /"about" must be a list of paragraphs/],
    ['qr.url is a list', site((s) => (s.qr.url = ['https://example.com'])), /"qr\.url" must be a full web address/],
    ['qr.caption is a number', site((s) => (s.qr.caption = 3)), /"qr\.caption" must be text/],
    ['qr.name is a number', site((s) => (s.qr.name = 3)), /"qr\.name" must be text/],
    ['qr is text', site((s) => (s.qr = 'https://example.com')), /"qr" must be an object/],
    ['lang is not a language code', site((s) => (s.lang = 'english!')), /"lang" must be a language code/],
    ['groups is a list', site((s) => (s.groups = [])), /"groups" must be an object/],
    ['a group is null', site((s) => (s.groups.apps = null)), /"groups\.apps" needs a "label"/],
    ['marquee is text', site((s) => (s.marquee = 'x')), /"marquee" must be an object/],
    ['neon is text', site((s) => (s.neon = 'Hello')), /"neon" must be two lines/],
    ['neon has a character there is no tube for', site((s) => (s.neon = ['Me @ Home', 'Portfolio'])), /"neon" line 1 .* has "@"/],
    ['neon has a letter the font has but the sign does not', site((s) => (s.neon = ['Portfolio', 'Ðon'])), /"neon" line 2 .* has "Ð"/],
    ['neon has a line break', site((s) => (s.neon = ['One\nTwo', 'Three'])), /"neon" line 1 has a line break/],
  ];
  for (const [name, root, pattern] of cases) {
    await t.test(name, () => says(root, pattern));
    remove(root);
  }
});

test('a file that is null, or not the right kind of thing, is a problem and not a pass', (t) => {
  const root = makeSite();
  t.after(() => remove(root));
  write(root, 'null', undefined);
  says(root, /site\.json must be one object/);
  write(root, '{}', 'null');
  says(root, /projects\.json must be a list/);
  write(root, '{ "name": "A", }', '[]');
  says(root, /site\.json is not valid JSON \(line 1, column/);
});

test('a title in Chinese needs a can drawn by hand, and with one it passes', (t) => {
  const root = makeSite((_s, p) => (p[0].title = '夜班车'));
  t.after(() => remove(root));
  says(root, /"night-bus": the can's "round" lettering has no .*content\/wraps\/night-bus\.svg/);
  fs.mkdirSync(path.join(root, 'content', 'wraps'));
  fs.writeFileSync(path.join(root, 'content', 'wraps', 'night-bus.svg'), '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 2262 1370"></svg>');
  assert.deepEqual(problems(root), []);
});

test('a name in Chinese asks once for a Latin spelling, and that is enough', (t) => {
  const root = makeSite((s) => (s.name = '叶林'));
  t.after(() => remove(root));
  const found = problems(root);
  assert.equal(found.length, 2, found.join('\n'));
  assert.match(found[0], /sign cannot print .* in your name.*"marquee": \{ "name": "Ye Lin" \}/);
  const fixed = makeSite((s) => ((s.name = '叶林'), (s.marquee = { name: 'Ye Lin' })));
  t.after(() => remove(fixed));
  const { site, copy } = loadContent(fixed);
  assert.deepEqual(site.neon, ['Ye Lin', 'Portfolio']);
  assert.match(site.plate.title, /^YE LIN/);
  assert.equal(copy.site.title, '叶林 — portfolio');
});

test('artwork whose name differs from the slug only by capitals is refused', (t) => {
  const root = makeSite();
  t.after(() => remove(root));
  fs.mkdirSync(path.join(root, 'content', 'wraps'));
  fs.writeFileSync(path.join(root, 'content', 'wraps', 'Night-Bus.svg'), '<svg/>');
  says(root, /content\/wraps\/Night-Bus\.svg is spelled differently from the slug "night-bus"/);
});

test('an address with letters outside ASCII is stored as browsers send it', (t) => {
  const root = makeSite((s) => (s.qr = { url: 'https://例子.测试/路径', caption: 'my site' }));
  t.after(() => remove(root));
  assert.equal(loadContent(root).site.qr.url, 'https://xn--fsqu00a.xn--0zwm56d/%E8%B7%AF%E5%BE%84');
  // Without a caption the default would be in Chinese, which the small print cannot set: it says so.
  const bare = makeSite((s) => (s.qr = { url: 'https://example.com/中文' }));
  t.after(() => remove(bare));
  says(bare, /line under the QR code .* Set "qr\.caption"/);
  // A plain address is left exactly as written: no slash is added.
  const plain = makeSite();
  t.after(() => remove(plain));
  assert.equal(loadContent(plain).site.qr.url, 'https://example.com');
});

test('the sample site, with only the name changed, says the new name everywhere', (t) => {
  // From the files a new owner starts with, as the README's first step has it.
  const sample = JSON.parse(fs.readFileSync(path.join(repo, 'content', 'site.json'), 'utf8'));
  for (const key of ['neon', 'title', 'description', 'marquee', 'plate']) assert.equal(sample[key], undefined, `content/site.json sets "${key}", which would keep the sample name`);
  const root = makeSite();
  t.after(() => remove(root));
  write(root, { ...sample, name: 'Lina Chen' }, fs.readFileSync(path.join(repo, 'content', 'projects.json'), 'utf8'));
  const { site, copy } = loadContent(root);
  assert.deepEqual(site.neon, ['Lina Chen', 'Portfolio']);
  assert.equal(copy.site.sign, 'Lina Chen. Portfolio');
  assert.equal(site.marquee.name, 'Lina Chen');
  assert.match(site.plate.title, /^LINA CHEN/);
  assert.equal(copy.site.title, 'Lina Chen — portfolio');
  // And the neon can still be set on its own.
  write(root, { ...sample, name: 'Lina Chen', neon: ['Open late', 'Come in'] });
  assert.deepEqual(loadContent(root).site.neon, ['Open late', 'Come in']);
  assert.equal(loadContent(root).site.marquee.name, 'Lina Chen');
});

test('the neon sign has room for so much and no more', (t) => {
  const neon = (lines) => {
    const root = makeSite((s) => (s.neon = lines));
    t.after(() => remove(root));
    return problems(root);
  };
  // What fits: the sample, a long name of narrow and ordinary letters, a second line of a few words.
  assert.deepEqual(neon(['Your Name', 'Portfolio']), []);
  assert.deepEqual(neon(['Zoë Åström-Núñez', 'Things I made']), []);
  assert.deepEqual(neon(['Open late', 'Design & code 2019']), []);
  // What does not: it is measured in the width of the letters, not their number.
  assert.match(neon(['Maximiliana Wolfensberg', 'Portfolio'])[0], /"neon" line 1 \("Maximiliana Wolfensberg"\) is too long for the neon sign: it takes the room of \d+ letters and the line has room for 18 .*Shorten it\./);
  assert.match(neon(['Open late', 'Illustration & design since 2019'])[0], /"neon" line 2 .* has room for 20 /);
  assert.equal(neon(['WWWWWWWWWWWWWWW', 'Portfolio']).length, 1, 'fifteen wide letters are too many');
  assert.deepEqual(neon(['IIIIIIIIIIIIIIIIIIIIII', 'Portfolio']), [], 'twenty-two narrow ones are not');

  // A long name and no "neon": the message says what to write.
  const long = makeSite((s) => ((s.name = 'Maximiliana Alexandrovna Wolfensberg'), (s.marquee = { name: 'Max Wolfensberg' })));
  t.after(() => remove(long));
  assert.deepEqual(problems(long), [], 'the short name for the machine is short enough for the neon too');
  const longer = makeSite((s) => (s.name = 'Maximiliana Wolfensberg'));
  t.after(() => remove(longer));
  const said = problems(longer);
  assert.equal(said.length, 2, said.join('\n'));
  assert.match(said[0], /too long for the machine's sign \(22 characters at most\)/);
  assert.match(said[1], /"neon" line 1 .* is too long .*The neon sign says your name unless you set it\. .*"neon": \["Maximiliana W\.", "Portfolio"\]/);
});

test('another font is suggested for a can only when it would help', (t) => {
  const titled = (title, font) => {
    const root = makeSite((_s, p) => ((p[0].title = title), (p[0].can = { layout: 'bigtype', font })));
    t.after(() => remove(root));
    return problems(root).join('\n');
  };
  // Cyrillic is in the small print's font and not in the slab one: changing the font helps.
  assert.match(titled('Жар', 'slab'), /lettering has no .*Try "can": \{ "font": "sans" \}, or draw the can yourself/);
  // Chinese is in none of them: only drawing the can helps.
  const chinese = titled('夜班车', 'script');
  assert.match(chinese, /lettering has no .*Draw the can yourself as content\/wraps\/night-bus\.svg/);
  assert.doesNotMatch(chinese, /"font": "sans"/);
});
