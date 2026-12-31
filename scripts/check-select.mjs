// Drags, quick clicks and presses all over the built site with a real pointer; after each, is anything selected?
//   npm run check:select -- [base] [outDir]
// `base` is where the built site is served (default http://127.0.0.1:4173, what `npm run preview` gives).
// Prints one line per gesture with the number of characters selected and exits 1 if a gesture that
// should select nothing did. The "prose" gestures are the other way round: running text must still
// select. Pictures of what went wrong go to `outDir` (default: a folder in the system's temp directory).
// Needs Chrome on this machine. See src/select.ts for the rule being checked.
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import { launch, sleep } from './lib/cdp.mjs';
const [base = 'http://127.0.0.1:4173', out = fs.mkdtempSync(path.join(os.tmpdir(), 'homepage-select-')), tag = 'select', w = '1440', h = '900', dpr = '1'] = process.argv.slice(2);
fs.mkdirSync(out, { recursive: true });
const W = +w, H = +h;
const page = await launch({ width: W, height: H, port: 9400 + Math.floor(Math.random() * 400) });
await page.viewport(W, H, { dpr: +dpr });
// A call the browser never answers (it does not while it is busy with a drag of its own) is given up on, and said.
{ const raw = page.mouse.bind(page); let told = 0; page.mouse = (...args) => Promise.race([raw(...args), sleep(4000).then(() => { if (!told++) console.log('note: the browser did not answer a mouse event (' + args[0] + ' at ' + Math.round(args[1]) + ',' + Math.round(args[2]) + ')'); })]); }
const until = async (js, ms = 20000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await page.eval(js)) return true; await sleep(150); } return false; };
const sel = () => page.eval(`(() => { const s = getSelection(); return { chars: s.toString().length, collapsed: s.isCollapsed, ranges: s.rangeCount }; })()`);
const clear = () => page.eval(`(getSelection().removeAllRanges(), 0)`);
const drag = async (x0, y0, x1, y1, { steps = 14, clicks = 1, hold = 0 } = {}) => {
  await page.mouse('mouseMoved', x0, y0);
  await page.mouse('mousePressed', x0, y0, { clickCount: clicks });
  if (hold) await sleep(hold);
  for (let i = 1; i <= steps; i++) { await page.mouse('mouseMoved', x0 + ((x1 - x0) * i) / steps, y0 + ((y1 - y0) * i) / steps, { button: 'left', buttons: 1 }); await sleep(25); }
  await sleep(250);
};
const up = (x, y) => page.mouse('mouseReleased', x, y);
const rows = [];
let bad = 0;
const check = async (name, { wantText = false, shot = true } = {}) => {
  const s = await sel();
  if (/^(page|prose: d)/.test(name) && !/about|contact/.test(name)) s.where = await page.eval(`location.hash`);
  const ok = wantText ? s.chars > 0 : s.chars === 0 && s.collapsed;
  if (!ok) bad++;
  rows.push({ name, ...s, ok, wantText });
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}: ${s.chars} characters selected${wantText ? ' (should select)' : ''}`);
  if (shot && (!ok || wantText)) await page.shot(path.join(out, `${tag}-${name.replace(/[^a-z0-9]+/gi, '-')}.png`));
  await clear();
};
const rect = (selr) => page.eval(`(() => { const e = document.querySelector(${JSON.stringify(selr)}); if (!e) return null; const b = e.getBoundingClientRect(); return { x: b.left, y: b.top, w: b.width, h: b.height }; })()`);

const top = () => page.eval(`(document.getElementById('detail').scrollTop = 0, 0)`);
// ---- the machine ----
await page.goto(`${base}/?probe#/`, 1500);
for (let i = 0; i < 150; i++) { if (await page.eval('!!(window.__scene && window.__scene.machine)')) break; await sleep(200); }
await sleep(1200);
await page.eval('window.scrollTo(0, document.documentElement.scrollHeight)');
await sleep(3500);
await drag(120, H * 0.3, W * 0.8, H * 0.8); await up(W * 0.8, H * 0.8); await check('machine: drag across the whole view');
await drag(W * 0.5, H * 0.5, W * 0.5, -40); await up(W * 0.5, -40); await check('machine: drag up and out of the window');
await drag(200, H * 0.6, 200, H * 0.6, { clicks: 2, steps: 1 }); await up(200, H * 0.6); await drag(200, H * 0.6, 200, H * 0.6, { clicks: 3, steps: 1 }); await up(200, H * 0.6); await check('machine: triple click on the words at the left');
{ const b = await rect('.topbar, header'); if (b) { await drag(b.x + 20, b.y + b.h / 2, b.x + b.w - 20, b.y + b.h / 2 + 200); await up(b.x + b.w - 20, b.y + b.h / 2 + 200); await check('machine: drag from the top bar'); } }

// ---- a can in the hand, its print dragged off without letting go, on to the card ----
await page.eval(`(document.querySelectorAll('.order-option')[3].click(), 0)`);
await until(`location.hash.startsWith('#/project/') && !!__scene.hand.group.visible && !!__scene.hand.can`);
await sleep(5200);
const can = await page.eval('__scene.hand.canRect()');
const cx = can.left + can.width / 2, cy = can.top + can.height / 2;
await drag(cx, cy, Math.min(W - 10, cx + can.width * 3.6), cy - 60, { steps: 30 });
await check('in hand: dragging the print off, still held');
await page.mouse('mouseMoved', W - 6, 4, { button: 'left', buttons: 1 }); await sleep(200);
await up(W - 6, 4); await sleep(2500);
await check('in hand: let go at the corner of the window');
await until(`!document.getElementById('problem').hidden`, 8000) || (await page.key('Enter'), await until(`!document.getElementById('problem').hidden`, 12000));
await sleep(1500);
{ const b = await rect('#problem');
  await drag(b.x + b.w * 0.5, b.y + b.h * 0.45, b.x - 200, b.y - 150); await check('card: drag from its text, still held'); await up(b.x - 200, b.y - 150); await sleep(800);
  if (await page.eval(`document.getElementById('problem').hidden`)) { await page.key('Enter'); await until(`!document.getElementById('problem').hidden`, 12000); await sleep(1500); }
  await drag(b.x - 60, b.y + b.h + 60, b.x + b.w, b.y - 60); await up(b.x + b.w, b.y - 60); await sleep(800); await check('card: drag from beside it across it'); }
if (await page.eval(`document.getElementById('problem').hidden`)) { await page.key('Enter'); await until(`!document.getElementById('problem').hidden`, 12000); await sleep(1500); }
await page.key('Enter');
await until(`!document.getElementById('sheet').hidden && getComputedStyle(document.getElementById('sheet')).opacity === '1'`, 15000);
await sleep(2500);

// ---- the project page ----
// Some of these gestures close the page (a press on the dark beside the paper does). Each starts from the page open at its top.
const ensurePage = async () => {
  if (await page.eval(`!document.getElementById('sheet').hidden && location.hash.startsWith('#/project/')`)) return top();
  await until(`location.hash === '#/' || location.hash === ''`, 8000); await until(`!__scene.hand.group.visible`, 12000); await sleep(1500);
  await page.eval(`(document.querySelectorAll('.order-option')[3].click(), 0)`);
  await until(`location.hash.startsWith('#/project/') && !!__scene.hand.group.visible && !!__scene.hand.can`); await sleep(5200);
  await page.key('Enter'); await until(`!document.getElementById('problem').hidden`, 12000); await sleep(1500);
  await page.key('Enter'); await until(`!document.getElementById('sheet').hidden && getComputedStyle(document.getElementById('sheet')).opacity === '1'`, 15000); await sleep(2500);
  console.log('  (page opened again)');
};
await ensurePage();
const sheet = await rect('#sheet');
const label = await rect('#sheet-label');
const descr = await rect('#sheet-description');
// From the blank paper at the right of the text, up and out past the top.
await ensurePage();
await drag(sheet.x + sheet.w - 30, descr.y + descr.h / 2, sheet.x + 60, -60, { steps: 24 }); await sleep(600);
await check('page: drag from blank paper up past the top, still held'); await up(sheet.x + 60, -60); await top();
await ensurePage();
await drag(sheet.x + sheet.w - 30, descr.y + descr.h / 2, sheet.x + 60, -60, { steps: 24 }); await up(sheet.x + 60, -60); await sleep(300);
await check('page: drag from blank paper up past the top'); await top();
await ensurePage();
await drag(label.x + label.w * 0.3, label.y + label.h * 0.5, sheet.x + sheet.w - 80, H - 30, { steps: 20 }); await up(sheet.x + sheet.w - 80, H - 30);
await check('page: drag from the label picture down the page'); await top();
await ensurePage();
await drag(Math.max(8, sheet.x - 120), H * 0.5, sheet.x + sheet.w + 60, H * 0.2, { steps: 20 }); await up(sheet.x + sheet.w + 60, H * 0.2);
await check('page: drag from the dark beside the paper across it'); await top();
await ensurePage();
await drag(sheet.x + 18, descr.y + 10, sheet.x + 18, descr.y + 10, { clicks: 2, steps: 1 }); await up(sheet.x + 18, descr.y + 10);
await ensurePage();
await drag(sheet.x + 18, descr.y + 10, sheet.x + 18, descr.y + 10, { clicks: 3, steps: 1 }); await up(sheet.x + 18, descr.y + 10);
await check('page: triple click in the margin of the paper'); await top();
await ensurePage();
for (let i = 0; i < 6; i++) { await page.mouse('mousePressed', label.x + 60, label.y + 60, { clickCount: (i % 3) + 1 }); await page.mouse('mouseReleased', label.x + 60, label.y + 60); await sleep(40); }
await ensurePage();
await drag(label.x + 60, label.y + 60, label.x + 400, H - 40); await up(label.x + 400, H - 40);
await check('page: quick clicks on the label, then a drag'); await top();
await ensurePage();
{ const k = await rect('.sheet-kicker'); await drag(k.x + 4, k.y + k.h / 2, k.x + 300, k.y + 400); await up(k.x + 300, k.y + 400); await check('page: drag from the code and category line'); await top(); }
await ensurePage();
{ const n = await rect('.sheet-nav'); if (n) { await page.eval(`(document.querySelector('.sheet-nav').scrollIntoView({ block: 'center' }), 0)`); await sleep(300); const m = await rect('.sheet-nav'); await drag(m.x + m.w / 2, m.y + m.h / 2, m.x + 40, 80); await up(m.x + 40, 80); await check('page: drag from between the previous and next buttons'); await top(); } }
// Prose still selects: a drag along the description, and a double click on a word of it.
await ensurePage();
await page.eval(`(document.getElementById('sheet-description').scrollIntoView({ block: 'center' }), 0)`); await sleep(400);
{ const d = await rect('#sheet-description'); await drag(d.x + 6, d.y + 12, d.x + Math.min(d.w - 10, 380), d.y + 12, { steps: 10 }); await up(d.x + Math.min(d.w - 10, 380), d.y + 12); await check('prose: drag along the description', { wantText: true });
await ensurePage();
  await ensurePage(); await page.eval(`(document.getElementById('sheet-description').scrollIntoView({ block: 'center' }), 0)`); await sleep(400);
  await drag(d.x + 40, d.y + 12, d.x + 40, d.y + 12, { clicks: 2, steps: 1 }); await up(d.x + 40, d.y + 12); await check('prose: double click a word of the description', { wantText: true }); }
await page.key('Escape'); await sleep(1500);
if (!(await until(`location.hash === '#/' || location.hash === ''`, 6000))) { await page.key('Escape'); await until(`location.hash === '#/' || location.hash === ''`, 8000); }
await sleep(2500);

// ---- Collection, About, Contact ----
await page.goto(`${base}/?probe#/collection`, 4000);
await page.eval('window.scrollTo(0, 0)'); await sleep(600);
await drag(60, 200, W - 80, H - 60, { steps: 20 }); await up(W - 80, H - 60); await check('collection: drag from the blank left across the cans');
{ const c = await rect('.card img'); await drag(c.x + c.w / 2, c.y + c.h / 2, c.x + c.w * 3, c.y + c.h + 200, { steps: 16 }); await check('collection: drag from a can picture, still held'); await up(c.x + c.w * 3, c.y + c.h + 200); await sleep(1200); }
if (!/collection/.test(await page.eval('location.hash'))) { await page.goto(`${base}/?probe#/collection`, 4000); }
{ const c = await rect('.collection h2, #collection-h'); if (c) { await drag(c.x + 20, c.y + c.h / 2, c.x + 600, c.y + 500); await up(c.x + 600, c.y + 500); await check('collection: drag from the sign'); } }
for (const id of ['about', 'contact']) {
  await page.eval(`(document.getElementById('${id}').scrollIntoView({ block: 'center', behavior: 'instant' }), 0)`); await sleep(1500);
  const b = await rect('#' + id);
  await drag(Math.max(10, b.x - 100), Math.max(80, b.y - 60), Math.min(W - 20, b.x + b.w), Math.min(H - 20, b.y + b.h + 60), { steps: 16 }); await up(Math.min(W - 20, b.x + b.w), Math.min(H - 20, b.y + b.h + 60));
  await check(`${id}: drag from the blank beside it across it`);
  const p = await page.eval(`(() => { const e = [...document.querySelectorAll('#${id} p, #${id} a, #${id} li')].find((x) => x.textContent.trim().length > 8 && x.getBoundingClientRect().width > 60 && !x.closest('.sr-only')); if (!e) return null; const g = document.createRange(); g.selectNodeContents(e); const b = g.getClientRects()[0]; return b ? { x: b.left, y: b.top, w: b.width, h: b.height } : null; })()`);
  if (p) { await drag(p.x + 3, p.y + p.h / 2, p.x + Math.min(p.w - 3, 260), p.y + p.h / 2, { steps: 8 }); await up(p.x + Math.min(p.w - 3, 260), p.y + p.h / 2); await check(`prose: drag along the text of ${id}`, { wantText: true }); }
}
// Nothing may be dragged out as a picture, and a long press must not offer to save one.
const pics = await page.eval(`[...document.querySelectorAll('img, canvas')].filter((e) => { const cs = getComputedStyle(e); return !(e.draggable === false || cs.webkitUserDrag === 'none') || cs.webkitTouchCallout && cs.webkitTouchCallout !== 'none'; }).map((e) => e.id || e.className || e.tagName).slice(0, 8)`);
console.log(pics.length ? `FAIL pictures that can be dragged out: ${pics.join(', ')}` : 'ok   no picture can be dragged out');
if (pics.length) bad++;
const errors = page.logs.filter((l) => /error|exception/i.test(l));
console.log('console errors:', JSON.stringify(errors));
fs.writeFileSync(path.join(out, `${tag}.json`), JSON.stringify({ rows, pics, errors }, null, 1));
await page.close().catch(() => {});
process.exit(bad ? 1 : 0);
