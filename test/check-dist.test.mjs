// The search for drafts in a finished build: what is shared with published projects is not a leak.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { findText, loadRules } from '../scripts/check-dist.mjs';
import { makeSite, remove } from './helpers.mjs';

/** A page as the build writes it: every published project with its text and links; an announced one with its name only. */
const page = (projects) =>
  Buffer.from(
    projects
      .map((p) => (p.comingSoon ? `<li id="can-${p.slug}"><h4>${p.title}</h4></li>` : `<li id="can-${p.slug}"><a href="#/project/${p.slug}">${p.title}</a><p>${p.question}</p><p>${p.description}</p><a href="${p.link ?? ''}">source</a></li>`))
      .join('\n'),
  );

test('a draft copied from a published project does not fail the build for what the two share', (t) => {
  let published;
  const root = makeSite((_s, p) => {
    published = structuredClone(p);
    p.push({ ...structuredClone(p[1]), slug: 'ghost-pepper-two', title: 'Ghost Pepper Two', draft: true });
  });
  t.after(() => remove(root));
  const rules = loadRules(root);
  assert.deepEqual(findText(page(published), rules.rules), []);
  assert.ok(rules.notes.some((note) => /question is also in published text/.test(note)), rules.notes.join('\n'));
  // What is the draft's own is still found.
  assert.equal(findText(Buffer.from('<h4>Ghost Pepper Two</h4>'), rules.rules).length, 1);
  assert.equal(findText(Buffer.from('<a href="#/project/ghost-pepper-two">x</a>'), rules.rules).length > 0, true);
});

test('the draft "bus" is not found in the address of the published "bus-stop"', (t) => {
  let published;
  const root = makeSite((_s, p) => {
    p[0].slug = 'bus-stop';
    published = structuredClone(p);
    p.push({ slug: 'bus', title: 'Omnibus Planner', category: 'Secret thing', question: 'What is not public yet?', problem: 'Nobody may know about this one before it is ready.', description: 'A draft that must stay out of the build until it is done.', draft: true, can: {} });
  });
  t.after(() => remove(root));
  const { rules } = loadRules(root);
  assert.deepEqual(findText(page(published), rules), []);
  for (const leak of ['<a href="#/project/bus">x</a>', '<li id="can-bus">', 'const p={slug:"bus"}', '<h4>Omnibus Planner</h4>', '<p>What is not public yet?</p>']) {
    assert.ok(findText(Buffer.from(leak), rules).length > 0, `not found: ${leak}`);
  }
});
