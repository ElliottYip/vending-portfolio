// Fills index.html: the blocks the site writes (<!--@about-->) and the strings
// (%site.title%). In one pass over the template, so nothing that was put in is
// read again: an About paragraph may say "$$" or "100%" or even "%site.name%"
// and is shown exactly as written.
import { countWord } from './codes.mjs';

export const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/**
 *   blocks    { about: () => html, … }  for <!--@about-->; a block that is not listed is left for another plugin
 *   strings   the tree %a.b.c% is looked up in; the value is escaped
 */
export function fillTemplate(html, blocks, strings) {
  return html.replace(/<!--@(\w+)-->|%(\w+(?:\.\w+)+)%/g, (whole, block, key) => {
    if (block) return Object.hasOwn(blocks, block) ? blocks[block]() : whole;
    const value = key.split('.').reduce((node, k) => (node !== null && typeof node === 'object' && Object.hasOwn(node, k) ? node[k] : undefined), strings);
    if (typeof value !== 'string') throw new Error(`index.html: unknown string %${key}%`);
    return esc(value);
  });
}

/** A sentence with the number of projects in it: "{Count} projects" is "Twelve projects", and "One project" for one. */
export function withCount(text, count) {
  const word = countWord(count);
  const said = text.replace('{Count}', word[0].toUpperCase() + word.slice(1)).replace('{count}', word);
  return count === 1 ? said.replace(/\b(one) projects\b/gi, '$1 project') : said;
}
