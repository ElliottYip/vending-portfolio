// The QR code is read back: what a phone would get is the address the page links to.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { qrCode } from '../scripts/lib/can-art.mjs';
import { loadContent } from '../scripts/lib/content.mjs';
import { makeSite, remove } from './helpers.mjs';

// A reader for the codes the printer makes: error level M, bytes, versions 1 to 10.
// It reads the grid exactly as printed, so it needs no error correction.
const ALIGN = [[], [], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34], [6, 22, 38], [6, 24, 42], [6, 26, 46], [6, 28, 50]];
/** Data blocks at level M: [how many, data codewords in each], shorter blocks first. */
const BLOCKS = [[], [[1, 16]], [[1, 28]], [[1, 44]], [[2, 32]], [[2, 43]], [[4, 27]], [[4, 31]], [[2, 38], [2, 39]], [[3, 36], [2, 37]], [[4, 43], [1, 44]]];
const MASKS = [
  (r, c) => (r + c) % 2 === 0,
  (r) => r % 2 === 0,
  (_r, c) => c % 3 === 0,
  (r, c) => (r + c) % 3 === 0,
  (r, c) => (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0,
  (r, c) => ((r * c) % 2) + ((r * c) % 3) === 0,
  (r, c) => (((r * c) % 2) + ((r * c) % 3)) % 2 === 0,
  (r, c) => (((r + c) % 2) + ((r * c) % 3)) % 2 === 0,
];

function readQr(code) {
  const n = code.getModuleCount();
  const version = (n - 17) / 4;
  assert.ok(version >= 1 && version <= 10, `version ${version} is outside what this reader knows`);
  const dark = (r, c) => code.isDark(r, c);
  // The format: level and mask, in fifteen modules round the top left corner.
  const at = [[8, 0], [8, 1], [8, 2], [8, 3], [8, 4], [8, 5], [8, 7], [8, 8], [7, 8], [5, 8], [4, 8], [3, 8], [2, 8], [1, 8], [0, 8]];
  const format = at.reduce((bits, [r, c]) => (bits << 1) | (dark(r, c) ? 1 : 0), 0) ^ 0x5412;
  assert.equal(format >> 13, 0, 'error level M');
  const mask = MASKS[(format >> 10) & 7];
  // The modules that are not data.
  const fixed = Array.from({ length: n }, () => new Array(n).fill(false));
  const block = (r0, c0, h, w) => { for (let r = r0; r < r0 + h; r++) for (let c = c0; c < c0 + w; c++) if (r >= 0 && c >= 0 && r < n && c < n) fixed[r][c] = true; };
  block(0, 0, 9, 9); block(0, n - 8, 9, 8); block(n - 8, 0, 8, 9);
  block(6, 0, 1, n); block(0, 6, n, 1);
  for (const r of ALIGN[version]) for (const c of ALIGN[version]) if (!((r < 9 && c < 9) || (r < 9 && c > n - 10) || (r > n - 10 && c < 9))) block(r - 2, c - 2, 5, 5);
  if (version >= 7) { block(0, n - 11, 6, 3); block(n - 11, 0, 3, 6); }
  // The data, two columns at a time from the right, up and then down.
  const bits = [];
  let up = true;
  for (let right = n - 1; right > 0; right -= 2) {
    if (right === 6) right--;
    for (let i = 0; i < n; i++) {
      const r = up ? n - 1 - i : i;
      for (const c of [right, right - 1]) if (!fixed[r][c]) bits.push(dark(r, c) !== mask(r, c) ? 1 : 0);
    }
    up = !up;
  }
  const words = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) words.push(bits.slice(i, i + 8).reduce((v, b) => (v << 1) | b, 0));
  // The blocks are dealt out one codeword at a time; put each block's data back together.
  const sizes = BLOCKS[version].flatMap(([count, size]) => new Array(count).fill(size));
  const data = sizes.map(() => []);
  let k = 0;
  for (let i = 0; i < Math.max(...sizes); i++) for (let b = 0; b < sizes.length; b++) if (i < sizes[b]) data[b].push(words[k++]);
  const stream = data.flat().flatMap((w) => Array.from({ length: 8 }, (_, i) => (w >> (7 - i)) & 1));
  const take = (from, count) => stream.slice(from, from + count).reduce((v, b) => (v << 1) | b, 0);
  assert.equal(take(0, 4), 4, 'stored as bytes');
  const lengthBits = version >= 10 ? 16 : 8;
  const length = take(4, lengthBits);
  return Buffer.from(Array.from({ length }, (_, i) => take(4 + lengthBits + i * 8, 8)));
}

test('the reader reads plain addresses of several lengths', () => {
  for (const url of ['https://a.io', 'https://example.com', 'https://example.com/a/rather/longer/path/to-a-page?with=a&query=string', `https://example.com/${'x'.repeat(100)}`]) {
    assert.equal(readQr(qrCode(url)).toString('latin1'), url);
  }
});

test('an address with letters outside ASCII is printed as the address the page links to', (t) => {
  for (const written of ['https://example.com/中文', 'https://例子.测试/路径?名=值', 'https://münchen.example/straße', 'https://example.com/caf%C3%A9 au lait']) {
    const root = makeSite((s) => (s.qr = { url: written, caption: 'my site' }));
    t.after(() => remove(root));
    const { site, copy } = loadContent(root);
    const stored = readQr(qrCode(site.qr.url));
    // Plain ASCII in the code: no reader has to guess an encoding.
    assert.ok(stored.every((byte) => byte > 0x20 && byte < 0x7f), written);
    assert.equal(stored.toString('latin1'), site.qr.url);
    // The same address as the link on the page, and it is the one that was written.
    assert.equal(copy.label.qr.url, site.qr.url);
    assert.equal(new URL(stored.toString('latin1')).href, new URL(written).href);
  }
});

test('an address that is not ASCII never reaches the QR code as it is', () => {
  assert.throws(() => qrCode('https://example.com/中文'), /plain ASCII/);
});
