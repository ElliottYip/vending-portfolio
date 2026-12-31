// What shuts a can's page, and what must not: drags and clicks with a real pointer on the built site.
//   npm run check:close -- [base] [outDir]
// `base` is where the built site is served (default http://127.0.0.1:4173, what `npm run preview` gives).
// The page of a can in the hand is shut by a click on the empty part beside it: pressed there, not
// moved, let go there. Nothing else a pointer does shuts it: not a second drag straight after the
// label has come off, not a drag begun while the label rolls back (that one takes hold of the label again), not a drag from the can once it
// is torn, not a press in the half second the paper takes to come across the label, not a
// selection of text that ends off the paper. One line per gesture; exits 1 if a page
// shut that should have stayed, or stayed that should have shut. Pictures of what went wrong go to
// `outDir` (default: a folder in the system's temp directory). Needs Chrome on this machine.
// Nothing here waits a fixed time for the page: every step waits for the state it needs.
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import { launch, sleep } from './lib/cdp.mjs';
const [base = 'http://127.0.0.1:4173', out = fs.mkdtempSync(path.join(os.tmpdir(), 'vending-close-'))] = process.argv.slice(2);
fs.mkdirSync(out, { recursive: true });
const SLOW = 120000;
/** How many cans are spent on meeting the half second in which the paper comes across. */
const TRIES = 4;
let bad = 0;
const say = (ok, name, note = '') => { if (!ok) bad++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${note ? ': ' + note : ''}`); return ok; };

async function run({ W, H, dpr, touch }) {
  const tag = touch ? 'touch' : 'mouse';
  const page = await launch({ width: W, height: H, port: 9400 + Math.floor(Math.random() * 400) });
  await page.viewport(W, H, { dpr, mobile: touch });
  const until = async (js, ms = SLOW) => { const t = Date.now(); while (Date.now() - t < ms) { if (await page.eval(js)) return true; await sleep(100); } return false; };
  const open = () => page.eval(`location.hash.startsWith('#/project/') && document.getElementById('detail').open`);
  const shut = () => until(`!location.hash.startsWith('#/project/') && !document.getElementById('detail').open && !__scene.hand.group.visible`);
  const shown = (id) => `!document.getElementById('${id}').hidden`;
  const inHand = `document.documentElement.classList.contains('inspecting') && !document.documentElement.classList.contains('taking') && ${shown('pull')} && __scene.hand.can.time < 0.004`;
  const torn = `${shown('problem')} && getComputedStyle(document.getElementById('problem')).opacity === '1'`;
  const onPage = `${shown('sheet')} && getComputedStyle(document.getElementById('sheet')).opacity === '1'`;
  // The page's own frames, so that "settled" means the picture has stopped, however slow the machine is.
  const frames = (n) => page.eval(`new Promise((r) => { let k = ${n}; const f = () => (--k > 0 ? requestAnimationFrame(f) : r(true)); requestAnimationFrame(f); })`);
  const still = async () => { let last = -1; for (let i = 0; i < 600; i++) { await frames(6); const t = await page.eval('__scene.hand.can ? __scene.hand.can.time : -1'); if (Math.abs(t - last) < 1e-4) return t; last = t; } return last; };
  // An element has stopped moving: a point found beside it stays beside it.
  const rests = async (id) => { let last = ''; for (let i = 0; i < 600; i++) { await frames(4); const r = await page.eval(`(() => { const r = document.getElementById('${id}').getBoundingClientRect(); return [r.left, r.top, r.width, r.height].map((v) => v.toFixed(1)).join(); })()`); if (r === last) return; last = r; } };
  const press = (x, y) => (touch ? page.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] }) : page.mouse('mousePressed', x, y));
  const move = (x, y) => (touch ? page.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y }] }) : page.mouse('mouseMoved', x, y, { button: 'left', buttons: 1 }));
  const release = (x, y) => (touch ? page.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }) : page.mouse('mouseReleased', x, y));
  const drag = async (x0, y0, x1, y1, steps = 16) => { if (!touch) await page.mouse('mouseMoved', x0, y0); await press(x0, y0); for (let i = 1; i <= steps; i++) await move(x0 + ((x1 - x0) * i) / steps, y0 + ((y1 - y0) * i) / steps); };
  const click = async (x, y) => { if (!touch) await page.mouse('mouseMoved', x, y); await press(x, y); await release(x, y); };
  const canRect = () => page.eval('__scene.hand.canRect()');
  // A place on the empty part: nothing there but the dialog itself (or, with the can in the hand, the layer that takes its drags).
  const empty = (allow) => page.eval(`(() => { const ok = (e) => e && (e.id === 'detail' || ${JSON.stringify(allow)}.includes(e.id)); for (const [fx, fy] of [[0.06, 0.9], [0.05, 0.6], [0.94, 0.9], [0.5, 0.96], [0.06, 0.3], [0.2, 0.03]]) { const x = Math.round(innerWidth * fx), y = Math.round(innerHeight * fy); if (ok(document.elementFromPoint(x, y))) return { x, y }; } return null; })()`);
  const take = async () => {
    await page.eval(`(document.querySelectorAll('.order-option:not(.is-soon)')[2].click(), 0)`);
    if (!(await until(inHand))) throw new Error('the can did not come to the hand');
    await frames(4);
  };
  const stays = async (name) => { await still(); await frames(4); const ok = await open(); if (!say(ok, `${tag}: ${name}`, ok ? 'the page stayed' : 'THE PAGE SHUT')) { await page.shot(path.join(out, `${tag}-${name.replace(/[^a-z0-9]+/gi, '-')}.png`)); await shut(); await take(); } return ok; };
  const shuts = async (name) => { const ok = await until(`!location.hash.startsWith('#/project/')`, 15000); say(ok, `${tag}: ${name}`, ok ? 'the page shut' : 'THE PAGE STAYED'); if (!ok) { await page.shot(path.join(out, `${tag}-${name.replace(/[^a-z0-9]+/gi, '-')}.png`)); await page.key('Escape'); } await shut(); };
  // Torn, and the paper all the way across: until it is, a click beside it is not taken (it is at the label, see src/detail.ts).
  const toTorn = async () => { if (!(await page.eval(torn))) { if (await page.eval(shown('pull'))) { await still(); await page.key('Enter'); } await until(torn); } await rests('problem'); await until(`!document.getElementById('problem').getAnimations().some((a) => a.playState === 'running')`); };

  await page.goto(`${base}/?probe#/`, 1500);
  if (!(await until('!!(window.__scene && window.__scene.machine)'))) throw new Error('the machine did not load');
  await page.eval('window.scrollTo(0, document.documentElement.scrollHeight)');
  await until(`document.documentElement.classList.contains('at-machine') && Math.abs(__scene.approach - __scene.approachTarget) < 0.0005`);
  await frames(6);

  // 1. In the hand, a click beside the can puts it away.
  await take();
  { const p = await empty(['pull']); await click(p.x, p.y); await shuts('in the hand, a click beside the can'); }

  if (!touch) {
    // 2. Dragged all the way, let go, and dragged again at once.
    await take();
    { const c = await canRect(); const x = c.left + c.width / 2, y = c.top + c.height / 2, far = Math.min(W - 8, x + c.width * 3.6);
      await drag(x, y, far, y, 24); await release(far, y);
      await drag(x, y, far, y - 40, 10); await release(far, y - 40);
      await stays('dragged off, then dragged again at once'); }
    // 3. A plain click beside the can while the label is still rolling by itself: not a request to leave.
    await page.key('Escape'); await shut(); await take();
    { const c = await canRect(); const x = c.left + c.width / 2, y = c.top + c.height / 2, far = Math.min(W - 8, x + c.width * 2.6);
      await drag(x, y, far, y, 14); await release(far, y);
      const p = await empty(['pull']); await click(p.x, p.y);
      await stays('a click beside the can while the label rolls off'); }
    // 4. Dragged a little, let go (it rolls back), and dragged again while it does.
    await page.key('Escape'); await shut(); await take();
    { const c = await canRect(); const x = c.left + c.width / 2, y = c.top + c.height / 2;
      const some = async () => { for (let k = 0.5; k < 3; k += 0.15) { await move(x + c.width * k, y); if ((await page.eval('__scene.hand.progress')) > 0.25) return x + c.width * k; } return x + c.width * 3; };
      await page.mouse('mouseMoved', x, y); await press(x, y); const at = await some(); await release(at, y);
      await drag(x, y, Math.min(W - 8, x + c.width * 3), y - 30, 10); await release(Math.min(W - 8, x + c.width * 3), y - 30);
      await stays('dragged part of the way, let go, dragged again while it rolls back');
      // The second drag had the label: it went on from where it was, and came off.
      const off = await until(torn, 20000);
      say(off, `${tag}: caught on its way back, the label follows the hand again`, off ? 'the label came off' : 'THE LABEL DID NOT MOVE');
      const p = await empty(['pull']); await drag(p.x, p.y, p.x + 90, p.y - 30, 6); await release(p.x + 90, p.y - 30);
      await stays('a drag across the empty part'); }
    // 5. Torn open: a drag from the can to the right, and one from the card out over its edge.
    await toTorn();
    { const c = await canRect(); const x = c.left + c.width * 0.3, y = c.top + c.height * 0.5;
      const on = await page.eval(`document.elementFromPoint(${x}, ${y})?.id`);
      const p = await empty([]);
      await drag(x, y, p.x, p.y, 14); await release(p.x, p.y);
      await stays(`torn open, a drag from the can (${on}) to the empty part`);
      await toTorn();
      const b = await page.eval(`(() => { const r = document.getElementById('problem').getBoundingClientRect(); return { x: r.left + r.width * 0.5, y: r.top + r.height * 0.3 }; })()`);
      await drag(b.x, b.y, p.x, p.y, 14); await release(p.x, p.y);
      await stays('torn open, a drag from the card to the empty part');
      await toTorn();
      await drag(p.x, p.y, b.x, b.y, 14); await release(b.x, b.y);
      await stays('torn open, a drag from the empty part on to the card'); }
    // 5b. The half second in which the paper comes across the label. Where it has not reached yet
    // a press goes through to the dialog; none of these is a request to leave. The waits are real
    // time on purpose: they are the moments a hand that has just let go comes back at.
    const again = async () => { await page.key('Escape'); await shut(); await take(); const c = await canRect(); return { c, x: c.left + c.width / 2, y: c.top + c.height / 2, far: Math.min(W - 8, c.left + c.width * 4.1) }; };
    for (const ms of [40, 120, 250, 400]) {
      const { x, y, far } = await again();
      await drag(x, y, far, y, 24); await release(far, y);
      await sleep(ms);
      await drag(x, y, x + 60, y, 6); await release(x + 60, y);
      await stays(`dragged off, dragged again ${ms} ms after letting go`);
    }
    { const { x, y, far } = await again();
      await drag(x, y, far, y, 24); await release(far, y);
      await sleep(150); await click(x, y);
      await stays('dragged off, the can clicked 150 ms after letting go'); }
    { const { x, y } = await again();
      await click(x, y); await sleep(1500); await click(x, y);
      await stays('the can clicked to unroll it, and clicked again 1.5 s later'); }
    // The same without a clock: the very frames in which the paper is coming across.
    const coming = `!document.getElementById('problem').hidden && document.getElementById('problem').getAnimations().some((a) => a.playState === 'running')`;
    // The paper takes under half a second, and a busy machine can step right over it. A click
    // that came too late has tested nothing: it is tried again with a new can, and a moment
    // that is never met is a failure, not a pass.
    const soon = async (js, ms) => { const t = Date.now(); while (Date.now() - t < ms) { if (await page.eval(js)) return true; await sleep(15); } return false; };
    for (const where of ['the can', 'the card']) {
      const name = `${where} clicked while the paper is coming across`;
      let met = false;
      for (let attempt = 1; attempt <= TRIES && !met; attempt++) {
        const { x, y, c } = await again();
        await click(x, y);
        const seen = await soon(coming, 60000);
        const at = where === 'the can' ? { x, y } : { x: c.left + c.width * 1.6, y };
        await click(at.x, at.y);
        // Still coming across once the click is done: the click fell inside the moment.
        met = seen && (await page.eval(coming));
        if (met) await stays(name);
      }
      if (!met) say(false, `${tag}: ${name}`, `THE MOMENT WAS NOT MET in ${TRIES} tries: nothing was tested`);
    }
  }
  // 6. Torn open, a click on the empty part puts it away.
  if (!(await open())) await take();
  await toTorn();
  { const p = await empty([]); await click(p.x, p.y); await shuts('torn open, a click on the empty part'); }

  // 7. The page: text selected with a drag that ends off the paper; then a click off the paper.
  await take(); await toTorn(); await page.key('Enter');
  if (!(await until(onPage))) throw new Error('the page did not open');
  await rests('sheet');
  if (!touch) {
    const d = await page.eval(`(() => { const r = document.getElementById('sheet-description').getBoundingClientRect(); return { x: r.left + 12, y: r.top + 14 }; })()`);
    const p = await empty([]);
    await drag(d.x, d.y, p.x, p.y, 16); await release(p.x, p.y);
    const chars = await page.eval('getSelection().toString().length');
    await frames(6);
    const ok = await open();
    say(ok && chars > 0, `${tag}: page, text selected by a drag that ends off the paper`, `${ok ? 'the page stayed' : 'THE PAGE SHUT'}, ${chars} characters selected`);
    if (!ok) { await shut(); await take(); await toTorn(); await page.key('Enter'); await until(onPage); await rests('sheet'); }
  }
  { const p = await empty([]); await click(p.x, p.y); await shuts('page, a click off the paper'); }
  const errors = page.logs.filter((l) => /error|exception/i.test(l));
  say(errors.length === 0, `${tag}: nothing in the console`, errors.slice(0, 3).join(' | '));
  await page.close().catch(() => {});
}

const kill = setTimeout(() => { console.log('FAIL the check did not finish in 25 minutes'); process.exit(1); }, 25 * 60000);
await run({ W: 1440, H: 900, dpr: 1, touch: false });
await run({ W: 390, H: 844, dpr: 2, touch: true });
clearTimeout(kill);
console.log(bad ? `${bad} gesture(s) went wrong. Pictures in ${out}` : 'Every gesture did what it should.');
process.exit(bad ? 1 : 0);
