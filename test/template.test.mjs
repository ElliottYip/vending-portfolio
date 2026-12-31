// index.html is filled in one pass: what the content says is never read again as a placeholder.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { esc, fillTemplate, withCount } from '../scripts/lib/template.mjs';

const strings = { site: { name: 'Test Person', title: 'A & B' } };
const page = '<title>%site.title%</title><!--@boot--><main><!--@about--></main><p>%site.name%</p>';
const about = (...paragraphs) => ({ about: () => paragraphs.map((p) => `<p>${esc(p)}</p>`).join('') });

test('an About paragraph is shown exactly as written', () => {
  for (const text of ['It costs $$ and then $& more, or $1.', '100% mine, %site.name% included.', 'Set %foo.bar% in your shell.', 'A <!--@contact--> in the text.']) {
    const html = fillTemplate(page, about(text), strings);
    assert.ok(html.includes(`<main><p>${esc(text)}</p></main>`), `${text}\n${html}`);
  }
});

test('strings are filled in and escaped; a block that belongs to another plugin is left', () => {
  const html = fillTemplate(page, about('Hello.'), strings);
  assert.equal(html, '<title>A &amp; B</title><!--@boot--><main><p>Hello.</p></main><p>Test Person</p>');
});

test('a placeholder in the template itself that names nothing stops the build', () => {
  assert.throws(() => fillTemplate('<p>%site.nothing%</p>', {}, strings), /unknown string %site\.nothing%/);
  assert.throws(() => fillTemplate('<p>%site.constructor%</p>', {}, strings), /unknown string/);
});

test('the count of projects, and one project', () => {
  assert.equal(withCount('{Count} projects, kept cold.', 12), 'Twelve projects, kept cold.');
  assert.equal(withCount('{Count} projects, kept cold.', 1), 'One project, kept cold.');
  assert.equal(withCount('I made {count} projects.', 1), 'I made one project.');
  assert.equal(withCount('I made {count} projects.', 2), 'I made two projects.');
});
