// The can printer, on a small made-up site: what it writes, what it refuses, what it leaves alone.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { outOfDate, pictureIsCurrent } from '../scripts/lib/printed.mjs';
import { readArt } from '../scripts/lib/svg.mjs';
import { drawAll } from '../scripts/make-cans.mjs';
import { edit, makeSite, picture, quiet, read, remove, snapshot } from './helpers.mjs';

const print = (root, options = {}) => drawAll({ root, log: quiet, ...options });
const art = (root, slug) => path.join(root, 'content', 'wraps', `${slug}.svg`);
const label = (root, name) => fs.readFileSync(path.join(root, 'content', 'labels', name));

test('printing twice changes nothing the second time', async (t) => {
  const root = makeSite();
  t.after(() => remove(root));
  const first = await print(root);
  assert.ok(first.stale.length > 0);
  assert.deepEqual(outOfDate(root), []);
  const before = snapshot(root);
  const second = await print(root);
  assert.deepEqual(second.stale, []);
  assert.deepEqual(snapshot(root), before);
  assert.deepEqual((await print(root, { check: true })).stale, []);
});

test('a can saved with --eject builds straight away, and a second run changes nothing', async (t) => {
  const root = makeSite();
  t.after(() => remove(root));
  await print(root);
  const drawn = label(root, 'night-bus.png');
  await print(root, { eject: ['night-bus'] });
  assert.ok(fs.existsSync(art(root, 'night-bus')));
  // What the build asks before it starts.
  assert.deepEqual(outOfDate(root), []);
  assert.deepEqual((await print(root, { check: true })).stale, []);
  // The saved artwork is the drawn can: the same picture, to the byte.
  assert.ok(label(root, 'night-bus.png').equals(drawn));
  const before = snapshot(root);
  assert.deepEqual((await print(root)).stale, []);
  assert.deepEqual(snapshot(root), before);
  await assert.rejects(print(root, { eject: ['night-bus'] }), /already there/);
  await assert.rejects(print(root, { eject: ['ghost-pepper'], check: true }), /one or the other/);
  assert.ok(!fs.existsSync(art(root, 'ghost-pepper')));
  await assert.rejects(print(root, { eject: ['nobody'] }), /no project with that slug/);
});

test('a can that is only announced is printed without its back panel, however the file is written', async (t) => {
  const root = makeSite();
  t.after(() => remove(root));
  await print(root, { eject: ['night-bus'] });
  const whole = label(root, 'night-bus.png');
  const saved = fs.readFileSync(art(root, 'night-bus'), 'utf8');
  // The same can, announced, drawn by the printer itself: what every variant below must come out as.
  fs.rmSync(art(root, 'night-bus'));
  edit(root, 'projects.json', (p) => (p[0].comingSoon = true));
  await print(root);
  const front = label(root, 'night-bus.png');
  assert.ok(!front.equals(whole), 'the announced can must not be the whole print');
  assert.ok(!fs.existsSync(path.join(root, 'content', 'labels', 'night-bus.flat.webp')), 'no flat print of an announced can');
  assert.equal(read(root, 'labels/codes.json').labels['night-bus'].qr, null);

  const open = saved.match(/<g id="ingredients"[^>]*>/)[0];
  const attrs = { qr: open.match(/data-qr="[^"]*"/)[0], move: open.match(/transform="[^"]*"/)[0] };
  const close = saved.lastIndexOf('</g>');
  const variants = {
    'two spaces before id': saved.replace('<g id="ingredients"', '<g  id="ingredients"'),
    'attributes in another order': saved.replace(open, `<g ${attrs.move} ${attrs.qr} id="ingredients">`),
    'single quotes and line breaks': saved.replace(open, `<g\n   id='ingredients'\n   ${attrs.move.replace(/"/g, "'")}\n>`),
    'a comma in translate': saved.replace(open, open.replace(/translate\(([\d.]+) ([\d.]+)\)/, 'translate($1, $2)')),
    'groups inside the panel': saved.replace(open, `${open}<g><g>`).replace(/<\/g>(?![\s\S]*<\/g>)/, '</g></g></g>'),
    'a comment before it': saved.replace(open, `<!-- <g id="ingredients"> was here -->${open}`),
  };
  assert.ok(close > 0);
  fs.mkdirSync(path.dirname(art(root, 'night-bus')), { recursive: true });
  for (const [name, svg] of Object.entries(variants)) {
    await t.test(name, async () => {
      assert.notEqual(svg, saved, 'the variant must differ from the saved file');
      fs.writeFileSync(art(root, 'night-bus'), svg);
      await print(root);
      assert.ok(label(root, 'night-bus.png').equals(front), 'the back panel is still in the print');
      assert.ok(!fs.existsSync(path.join(root, 'content', 'labels', 'night-bus.flat.webp')));
      assert.equal(read(root, 'labels/codes.json').labels['night-bus'].qr, null);
      assert.deepEqual(outOfDate(root), []);
    });
  }

  const refused = {
    'two groups with the id': [saved.replace('</svg>', '<g id="ingredients"></g></svg>'), /2 things have id="ingredients"/],
    'the id on something that is not a group': [saved.replace(open, '<g>').replace('</svg>', '<rect id="ingredients" width="1" height="1"/></svg>'), /must be on a group/],
    'the group inside another group': [saved.replace(open, `<g transform="scale(1)">${open}`).replace(/<\/g>(?![\s\S]*<\/g>)/, '</g></g>'), /directly under <svg>/],
    'no group to leave out, and nobody has said the artwork is all public': [saved.replace(open, '<g>'), /"frontOnly": true/],
    'a tag that cannot be read': [saved.replace(open, '<g id="ingredients" transform=translate(1 1)>'), /cannot read/],
  };
  for (const [name, [svg, pattern]] of Object.entries(refused)) {
    await t.test(`refused: ${name}`, async () => {
      fs.writeFileSync(art(root, 'night-bus'), svg);
      const before = snapshot(root);
      await assert.rejects(print(root), pattern);
      assert.deepEqual(snapshot(root), before, 'a refused run must write nothing');
    });
  }

  await t.test('hand-drawn, no back panel, and said to be front only: printed as it is', async () => {
    fs.writeFileSync(art(root, 'night-bus'), saved.slice(0, saved.indexOf(open)) + '</svg>');
    edit(root, 'projects.json', (p) => (p[0].can.frontOnly = true));
    await print(root);
    assert.ok(label(root, 'night-bus.png').equals(front));
  });
});

test('hand-drawn artwork: what is refused', async (t) => {
  const root = makeSite();
  t.after(() => remove(root));
  await print(root, { eject: ['night-bus'] });
  const saved = fs.readFileSync(art(root, 'night-bus'), 'utf8');
  const cases = {
    'text left as text': [saved.replace('</svg>', '<text x="1" y="1">Hi</text></svg>'), /Turn lettering into outlines/],
    'an embedded picture': [saved.replace('</svg>', '<image href="data:image/png;base64,AAAA"/></svg>'), /no embedded pictures/],
    'a link to another file, single quotes': [saved.replace('</svg>', "<use href='other.svg#a'/></svg>"), /Everything must be inside the file/],
    'a fill from another file': [saved.replace('</svg>', '<rect width="1" height="1" fill="url(http://example.com/a.svg#g)"/></svg>'), /Everything must be inside the file/],
    'another size': [saved.replace('viewBox="0 0 2262 1370"', 'viewBox="0 0 1000 1000"'), /must have viewBox="0 0 2262 1370"/],
    'the QR tile moved off the label': [saved.replace(/(<g id="ingredients"[^>]*transform=")translate\(([\d.]+) [\d.]+\)/, '$1translate($2 1200)'), /not on the part of the print that comes off/],
    'the QR tile off the side': [saved.replace(/(<g id="ingredients"[^>]*transform=")translate\([\d.]+ ([\d.]+)\)/, '$1translate(2200 $2)'), /partly off the artwork/],
    'a number in translate that is not one': [saved.replace(/(<g id="ingredients"[^>]*transform=")translate\(([\d.]+) /, '$1translate(1.2.3 '), /Only translate\(x y\) is understood/],
    'the panel turned': [saved.replace(/(<g id="ingredients"[^>]*transform=")translate\([^)]*\)/, '$1rotate(3)'), /Only translate\(x y\) is understood/],
    'the QR tile gone': [saved.replace(/<rect [^>]*fill="#fff"\/>/, ''), /no tile for the QR code/],
  };
  for (const [name, [svg, pattern]] of Object.entries(cases)) {
    await t.test(name, async () => {
      assert.notEqual(svg, saved);
      fs.writeFileSync(art(root, 'night-bus'), svg);
      await assert.rejects(print(root), pattern);
    });
  }
  await t.test('a fill from inside the file, with quotes, is fine', async () => {
    fs.writeFileSync(art(root, 'night-bus'), saved.replace('</svg>', `<defs><linearGradient id="g"><stop offset="0" stop-color="#000"/></linearGradient></defs><rect width="1" height="1" fill="url('#g')"/></svg>`));
    await print(root);
  });
  await t.test('Windows line ends give the same fingerprint', async () => {
    fs.writeFileSync(art(root, 'night-bus'), saved);
    await print(root);
    assert.deepEqual(outOfDate(root), []);
    assert.ok(saved.includes('\n') && !saved.includes('\r'));
    fs.writeFileSync(art(root, 'night-bus'), saved.replace(/\n/g, '\r\n'));
    assert.deepEqual(outOfDate(root), []);
    assert.deepEqual((await print(root)).stale, []);
  });
});

test('a hand-drawn back panel is not printed with a QR code for another address', async (t) => {
  const root = makeSite();
  t.after(() => remove(root));
  await print(root, { eject: ['night-bus'] });
  edit(root, 'site.json', (s) => (s.qr.url = 'https://example.org/elsewhere'));
  await assert.rejects(print(root), /night-bus\.svg: its QR code was made for https:\/\/example\.com, and content\/site\.json now says https:\/\/example\.org\/elsewhere/);
  // Taking charge of it: without data-qr the file is the author's to keep.
  fs.writeFileSync(art(root, 'night-bus'), fs.readFileSync(art(root, 'night-bus'), 'utf8').replace(/ data-qr="[^"]*"/, ''));
  await print(root);
  assert.deepEqual(outOfDate(root), []);
});

test('a run that fails half way leaves every file as it was', async (t) => {
  const root = makeSite();
  t.after(() => remove(root));
  await print(root, { eject: ['ghost-pepper'] });
  const good = fs.readFileSync(art(root, 'ghost-pepper'), 'utf8');
  const before = snapshot(root);
  // The first can changes; the second cannot be drawn.
  edit(root, 'projects.json', (p) => (p[0].title = 'Night Tram'));
  fs.writeFileSync(art(root, 'ghost-pepper'), good.replace('viewBox="0 0 2262 1370"', 'viewBox="0 0 10 10"'));
  await assert.rejects(print(root), /ghost-pepper\.svg: it must have viewBox/);
  assert.deepEqual(snapshot(root), before, 'nothing may be written by a run that fails');
  assert.ok(outOfDate(root).length > 0);
  // Put back, the old prints are the right ones again and nothing needs printing.
  edit(root, 'projects.json', (p) => (p[0].title = 'Night Bus'));
  fs.writeFileSync(art(root, 'ghost-pepper'), good);
  assert.deepEqual(outOfDate(root), []);
});

test('a file that is not the one the printer wrote is noticed and printed again', async (t) => {
  const root = makeSite();
  t.after(() => remove(root));
  await print(root);
  const before = snapshot(root);
  const file = path.join(root, 'content', 'labels', 'night-bus.png');
  fs.writeFileSync(file, fs.readFileSync(path.join(root, 'content', 'labels', 'ghost-pepper.png')));
  assert.deepEqual(outOfDate(root), ['the can of "night-bus"']);
  await print(root);
  assert.deepEqual(snapshot(root), before);
  // A record that cannot be read means everything is printed again, not a crash.
  fs.writeFileSync(path.join(root, 'content', 'labels', 'codes.json'), '{ not json');
  assert.ok(outOfDate(root).length >= 3);
  await print(root);
  assert.deepEqual(snapshot(root), before);
});

test('one project: the plate says ONE WORK', async (t) => {
  const root = makeSite((_s, p) => p.splice(1));
  t.after(() => remove(root));
  const lines = [];
  await drawAll({ root, log: (line) => lines.push(line) });
  assert.match(lines.join('\n'), /"ONE WORK • COLLECTION 01" on the plate/);
});

test('the QR code is found by its mark, not by being the first white thing in the panel', async (t) => {
  // A white back panel: the panel's own ground is a white rectangle too, and comes first.
  const root = makeSite((_s, p) => (p[0].can.panel = ['#ffffff']));
  t.after(() => remove(root));
  await print(root);
  const drawn = read(root, 'labels/codes.json').labels['night-bus'].qr;
  assert.ok(Math.abs(drawn.width * 2262 - 300) < 1, `the tile is the 30 mm square, not the panel: ${JSON.stringify(drawn)}`);
  await print(root, { eject: ['night-bus'] });
  assert.deepEqual(read(root, 'labels/codes.json').labels['night-bus'].qr, drawn);
  const saved = fs.readFileSync(art(root, 'night-bus'), 'utf8');
  assert.match(saved, /<rect id="qr-tile"/);
  const tile = readArt(saved, 'x').tile;

  // A file from before the mark: the one white square is the tile, the white panel is not.
  const old = saved.replace(' id="qr-tile"', '');
  assert.notEqual(old, saved);
  assert.deepEqual(readArt(old, 'x').tile, tile);
  // Two white squares and no mark: it asks, and does not pick one.
  const two = old.replace(/(<g id="ingredients"[^>]*>)/, '$1<rect x="10" y="10" width="50" height="50" fill="white"/>');
  assert.throws(() => readArt(two, 'x'), /2 white squares.*id="qr-tile"/);
  // With the mark, other white squares do not matter, and the tile need not be white.
  assert.deepEqual(readArt(saved.replace(/(<g id="ingredients"[^>]*>)/, '$1<rect x="10" y="10" width="50" height="50" fill="white"/>'), 'x').tile, tile);
  assert.deepEqual(readArt(saved.replace(/(<rect id="qr-tile"[^>]*)fill="#fff"/, '$1fill="#fffbe6"'), 'x').tile, tile);
  // The tile taken out of a white panel is noticed: the panel is not taken for it.
  assert.throws(() => readArt(saved.replace(/<rect id="qr-tile"[^>]*\/>/, ''), 'x'), /no tile for the QR code/);
  assert.throws(() => readArt(saved.replace('<rect id="qr-tile"', '<rect id="qr-tile"/><rect id="qr-tile"'), 'x'), /2 things have id="qr-tile"/);
  assert.throws(() => readArt(saved.replace('<rect id="qr-tile"', '<path id="qr-tile"'), 'x'), /must be on the <rect>/);
});

const pictures = (root, slug) => [`${slug}.webp`, `${slug}.turn.webp`].filter((name) => fs.existsSync(path.join(root, 'content', 'cans', name)));

test("a can's old pictures never outlive its print, wherever a run is cut short", async (t) => {
  const root = makeSite();
  t.after(() => remove(root));
  await print(root);
  assert.equal(await picture(root, 'night-bus'), true);
  assert.ok(pictureIsCurrent(read(root, 'labels/codes.json').labels['night-bus']));
  const settled = await print(root);
  assert.deepEqual(settled.stale, []);
  assert.ok(!settled.unpictured.includes('night-bus'));
  const before = snapshot(root);
  // The can becomes one that is only announced: its pictures, which turn to the back panel, must go.
  edit(root, 'projects.json', (p) => (p[0].comingSoon = true));

  await t.test('a picture that cannot be taken away stops the run before any print is replaced', async () => {
    const real = fs.rmSync;
    fs.rmSync = () => {
      throw new Error('EPERM: the file is in use');
    };
    try {
      await assert.rejects(print(root), /EPERM/);
    } finally {
      fs.rmSync = real;
    }
    assert.deepEqual(snapshot(root), before, 'nothing may have changed');
    assert.ok(outOfDate(root).length > 0, 'and the build is refused');
  });

  await t.test('cut short after the prints and before the record: the next run finishes it', async () => {
    const real = fs.renameSync;
    fs.renameSync = (from, to) => {
      if (to.endsWith('codes.json')) throw new Error('cut short');
      real(from, to);
    };
    try {
      await assert.rejects(print(root), /cut short/);
    } finally {
      fs.renameSync = real;
    }
    assert.deepEqual(pictures(root, 'night-bus'), [], 'the old pictures went first');
    assert.ok(outOfDate(root).length > 0, 'the build is refused until the run is finished');
    // Worse: the old pictures come back (the first run could not remove them, or git put them back).
    // The record still names the old print as the one they were drawn from.
    for (const name of ['night-bus.webp', 'night-bus.turn.webp']) fs.writeFileSync(path.join(root, 'content', 'cans', name), 'an old picture');
    const again = await print(root);
    assert.ok(again.unpictured.includes('night-bus'));
    assert.deepEqual(pictures(root, 'night-bus'), []);
    assert.deepEqual(outOfDate(root), []);
    assert.equal(read(root, 'labels/codes.json').labels['night-bus'].pictured, undefined);
  });

  await t.test('old pictures put back by hand are not shown, and the check says so', async () => {
    for (const name of ['night-bus.webp', 'night-bus.turn.webp']) fs.writeFileSync(path.join(root, 'content', 'cans', name), 'an old picture');
    assert.ok(!pictureIsCurrent(read(root, 'labels/codes.json').labels['night-bus']));
    const { stale } = await print(root, { check: true });
    assert.deepEqual(stale, ['content/cans/night-bus.webp (shows another print)', 'content/cans/night-bus.turn.webp (shows another print)']);
    await print(root);
    assert.deepEqual(pictures(root, 'night-bus'), []);
  });
});

test('taking "frontOnly" back is seen by the build, not only by the printer', async (t) => {
  const root = makeSite();
  t.after(() => remove(root));
  await print(root, { eject: ['night-bus'] });
  const saved = fs.readFileSync(art(root, 'night-bus'), 'utf8');
  fs.writeFileSync(art(root, 'night-bus'), saved.slice(0, saved.indexOf('<g id="ingredients"')) + '</svg>');
  edit(root, 'projects.json', (p) => ((p[0].comingSoon = true), (p[0].can.frontOnly = true)));
  await print(root);
  assert.deepEqual(outOfDate(root), []);
  edit(root, 'projects.json', (p) => delete p[0].can.frontOnly);
  assert.deepEqual(outOfDate(root), ['the can of "night-bus"']);
  await assert.rejects(print(root), /"frontOnly": true/);
});

test('pictures that come back after their print was replaced are thrown away', async (t) => {
  const root = makeSite();
  t.after(() => remove(root));
  await print(root);
  assert.equal(await picture(root, 'night-bus', 'the first picture'), true);
  const first = fs.readFileSync(path.join(root, 'content', 'cans', 'night-bus.turn.webp'), 'utf8');

  // The browser is asked for the can's pictures. While it draws, content/ is saved again:
  // the can is now only announced, and printed so. Then the browser answers, with the back panel.
  const { drawPicture } = await import('../scripts/lib/printed.mjs');
  const kept = await drawPicture(root, 'night-bus', async () => {
    edit(root, 'projects.json', (p) => (p[0].comingSoon = true));
    await print(root);
    return { still: Buffer.from('late, with the back panel'), turn: Buffer.from('late, turning to the back panel') };
  });
  assert.equal(kept, false);
  assert.deepEqual(pictures(root, 'night-bus'), [], 'neither the old pictures nor the late ones are there');
  assert.equal(read(root, 'labels/codes.json').labels['night-bus'].pictured, undefined);
  assert.deepEqual(outOfDate(root), []);
  assert.ok((await print(root)).unpictured.includes('night-bus'), 'and the can is drawn again next time');
  assert.deepEqual(fs.readdirSync(path.join(root, 'content', 'cans')).filter((f) => f.endsWith('.writing')), []);

  // Drawn from the print it has now, they are kept; an untouched can keeps its own all along.
  assert.equal(await picture(root, 'night-bus', 'the second picture'), true);
  assert.ok(pictureIsCurrent(read(root, 'labels/codes.json').labels['night-bus']));
  assert.notEqual(fs.readFileSync(path.join(root, 'content', 'cans', 'night-bus.turn.webp'), 'utf8'), first);
  // A can that is not in the record, or has no print, has nothing to be a picture of.
  assert.equal(await picture(root, 'nobody'), false);
  assert.ok(!fs.existsSync(path.join(root, 'content', 'cans', 'nobody.webp')));
});
