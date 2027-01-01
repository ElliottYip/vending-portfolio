// Two places where one movement hands over to the next: is there a stop, or a jump, between them?
//   npm run check:handoff -- [base] [slowdown]
// `base` is where the built site is served (default http://127.0.0.1:4173, what `npm run preview` gives).
// `slowdown` makes the browser's processor that many times slower (default 1: as it is), to see that
// the check says the same on a slow machine: `npm run check:handoff -- http://127.0.0.1:4173 6`.
//
// 1. The label and its back. The label unrolls, then its back comes across with the question. The
//    second begins over the end of the first: the paper is on its way while the label is still
//    coming to rest, and it sets off at speed, not from a standstill. Let go short of half way,
//    the label still rolls back and no paper comes.
// 2. Arriving at the machine on a narrow window. The list under the machine comes in over a moment
//    and the line of words above it goes out over a moment; neither jumps. The list can be reached
//    from the first instant all the same. Put at the machine in one go (a change of mode), it is a cut.
//
// Each is looked at in two steps, and neither goes by the clock. First, how the second movement
// begins: on the page's own frames, whatever their rate. Then where it all ends: the page is
// watched until it has come to rest, however long a slow machine takes over it, up to a limit
// (PATIENCE); only then is the end judged.
//
// One line per thing looked at; exits 1 if any went wrong. Needs Chrome on this machine.
import { launch, sleep } from './lib/cdp.mjs';
const [base = 'http://127.0.0.1:4173', slowdown = '1'] = process.argv.slice(2);
const UNWRAP = 4;
/** How long a movement may take to come to rest before the check gives up on it, in ms. */
const PATIENCE = 30000;
/** How many frames in a row must show the same thing for it to count as at rest. */
const REST = 8;
let bad = 0;
const say = (ok, name, note = '') => { if (!ok) bad++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${note ? ': ' + note : ''}`); return ok; };

/** How far along a CSS `cubic-bezier(...)` is at the share `k` of its time; null for anything else. */
function eased(easing, k) {
  const m = /^cubic-bezier\(([^)]+)\)$/.exec(easing.trim());
  if (!m) return easing === 'linear' ? k : null;
  const [x1, y1, x2, y2] = m[1].split(',').map(Number);
  const at = (a, b, t) => 3 * a * t * (1 - t) ** 2 + 3 * b * t * t * (1 - t) + t ** 3;
  let lo = 0, hi = 1;
  for (let i = 0; i < 50; i++) { const t = (lo + hi) / 2; if (at(x1, x2, t) < k) lo = t; else hi = t; }
  return at(y1, y2, (lo + hi) / 2);
}

/**
 * Looks on every one of the page's frames: where the label is, and how much of the paper shows. It goes on
 * until what is `wanted` ('open': the label flat and the paper across; 'back': the label rolled up and no
 * paper) has held for REST frames, or PATIENCE is spent (`rows.late`). `let` is true from the frame after
 * the hand lets go.
 */
const watchPaper = (wanted) => `(() => { const rows = (window.__seen = []); const t0 = performance.now(); let let_ = false; let held = 0; addEventListener('pointerup', () => (let_ = true), { capture: true, once: true }); const f = () => { const t = performance.now() - t0; const card = document.getElementById('problem'); const all = card.getAnimations({ subtree: true }); const a = all.find((x) => x.effect.getKeyframes().some((k) => 'clipPath' in k)); let share = card.hidden ? 0 : 1, lasts = 0, easing = ''; if (a) { const c = a.effect.getComputedTiming(); lasts = c.duration; easing = c.easing; const m = /inset\\(0px 0px 0px ([\\d.]+)(px|%)/.exec(getComputedStyle(card).clipPath); if (m) share = 1 - (m[2] === '%' ? +m[1] / 100 : +m[1] / card.offsetWidth); } const label = __scene.hand.can ? __scene.hand.can.time : -1; const busy = all.some((x) => x.playState === 'running'); rows.push({ t, label, shown: !card.hidden, share, lasts, easing, let: let_ }); const there = ${wanted === 'open' ? `label === ${UNWRAP} && !card.hidden && !busy && share > 0.999` : `label === 0 && card.hidden`}; held = there ? held + 1 : 0; if (held >= ${REST}) rows.done = true; else if (t > ${PATIENCE}) rows.done = rows.late = true; else requestAnimationFrame(f); }; requestAnimationFrame(f); return true; })()`;
/**
 * The same for the arrival: the list under the machine and the words above it, and what is moving them.
 * Until the machine is reached and both have been at rest for REST frames, or PATIENCE is spent.
 */
const watchArrival = () => `(() => { const rows = (window.__seen = []); const t0 = performance.now(); let held = 0; const moving = (el) => el.getAnimations().filter((a) => a.playState === 'running' && a.effect.getKeyframes().some((k) => 'opacity' in k)).map((a) => a.effect.getComputedTiming().duration); const f = () => { const t = performance.now() - t0; const box = document.querySelector('.console'); const words = document.getElementById('hud-tagline'); const c = getComputedStyle(box); const row = { t, there: document.documentElement.classList.contains('at-machine'), visible: c.visibility === 'visible' && c.display !== 'none', list: +c.opacity, words: +getComputedStyle(words).opacity, listBy: moving(box), wordsBy: moving(words) }; rows.push(row); held = row.there && !row.listBy.length && !row.wordsBy.length ? held + 1 : 0; if (held >= ${REST}) rows.done = true; else if (t > ${PATIENCE}) rows.done = rows.late = true; else requestAnimationFrame(f); }; requestAnimationFrame(f); return true; })()`;

async function open({ W, H, touch }) {
  const page = await launch({ width: W, height: H });
  await page.viewport(W, H, { dpr: 1, mobile: touch });
  page.until = async (js, ms = 120000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await page.eval(js)) return true; await sleep(50); } return false; };
  page.frames = (n) => page.eval(`new Promise((r) => { let k = ${n}; const f = () => (--k > 0 ? requestAnimationFrame(f) : r(true)); requestAnimationFrame(f); })`);
  /** What the watcher saw, once it has stopped looking; `late` when it gave up before things came to rest. */
  page.seen = async () => { await page.until('window.__seen.done === true', PATIENCE + 15000); const rows = await page.eval('window.__seen'); rows.late = await page.eval('window.__seen.late === true || window.__seen.done !== true'); return rows; };
  await page.goto(`${base}/?probe#/`, 1500);
  if (!(await page.until(`document.documentElement.classList.contains('mode-vending') && !!(window.__scene && window.__scene.machine)`))) throw new Error('the machine did not come');
  if (Number(slowdown) > 1) await page.send('Emulation.setCPUThrottlingRate', { rate: Number(slowdown) });
  return page;
}

async function paper({ name, W, H, touch }) {
  const page = await open({ W, H, touch });
  await page.eval('window.scrollTo(0, document.documentElement.scrollHeight)');
  await page.until(`document.documentElement.classList.contains('at-machine')`);
  const inHand = `document.documentElement.classList.contains('inspecting') && !document.documentElement.classList.contains('taking') && !document.getElementById('pull').hidden && __scene.hand.can.time < 0.004`;
  const take = async () => {
    await page.eval(`(document.querySelectorAll('.order-option:not(.is-soon)')[2].click(), 0)`);
    if (!(await page.until(inHand))) throw new Error('the can did not come to the hand');
    await page.frames(4);
  };
  const back = async () => { await page.key('Escape'); await page.until(`!document.getElementById('detail').open && !__scene.hand.group.visible`); await page.frames(6); };
  const press = (x, y) => (touch ? page.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] }) : page.mouse('mousePressed', x, y));
  const move = (x, y) => (touch ? page.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y }] }) : page.mouse('mouseMoved', x, y, { button: 'left', buttons: 1 }));
  const release = (x, y) => (touch ? page.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }) : page.mouse('mouseReleased', x, y));
  /** Drags from the middle of the can until the label is `share` of the way out, starts looking, and lets go. */
  const pull = async (share, wanted) => {
    const c = await page.eval('__scene.hand.canRect()');
    const x = c.left + c.width / 2, y = c.top + c.height / 2;
    if (!touch) await page.mouse('mouseMoved', x, y);
    await press(x, y);
    let d = 0;
    for (; d < W * 2; d += 6) { await move(x + d, y); if ((await page.eval('__scene.hand.progress')) >= share) break; }
    await page.frames(3);
    await page.eval(watchPaper(wanted));
    await page.frames(2);
    await release(x + d, y);
  };
  /** What the frames say of a label that went on to open. */
  const judge = (rows, how, flat = false) => {
    // Step one: how the paper begins.
    const at = rows.findIndex((r) => r.shown);
    const first = rows[at];
    if (!say(!!first, `${name}: ${how}: the paper comes`, first ? '' : rows.late ? `not in ${PATIENCE / 1000} s` : '')) return;
    if (flat) {
      // Drawn flat by the hand there is nothing left of the label's way to start over: the paper comes as the hand lets go.
      const go = rows.findIndex((r) => r.let);
      say(go >= 0 && at - go <= 3, `${name}: ${how}: the paper starts as the hand lets go`, go >= 0 ? `${at - go} frame(s) after` : 'the hand was not seen to let go');
    } else say(first.label < UNWRAP - 0.05, `${name}: ${how}: the paper starts while the label is still moving`, `the label had ${(((UNWRAP - first.label) / UNWRAP) * 100).toFixed(1)}% to go`);
    // From a standstill it covers far less of the way than of the time, early on. Read off its own
    // curve, so it is the same answer at any frame rate.
    const run = rows.find((r) => r.lasts > 0);
    const early = run ? eased(run.easing, 0.1) : null;
    say(early !== null && early >= 0.1, `${name}: ${how}: the paper sets off at speed`, run ? `a tenth of the way through its time it is ${early === null ? 'moving by ' + run.easing : (early * 100).toFixed(0) + '% across'}` : 'it was never seen on its way');
    say(!!run && run.lasts <= 460, `${name}: ${how}: the paper takes no longer than it did`, run ? `${run.lasts} ms` : '');
    // Step two: where it ends, once it has.
    const end = rows.at(-1);
    say(!rows.late, `${name}: ${how}: both come to rest, the label flat and the paper across`, rows.late ? `not in ${PATIENCE / 1000} s: label ${end.label.toFixed(3)} of ${UNWRAP}, paper ${(end.share * 100).toFixed(0)}% across` : `after ${(end.t / 1000).toFixed(1)} s`);
  };

  await take();
  await page.eval(watchPaper('open'));
  await page.frames(2);
  await page.key('Enter');
  judge(await page.seen(), 'unrolled by the button');

  await back();
  await take();
  await pull(1, 'open');
  judge(await page.seen(), 'drawn all the way and let go', true);

  await back();
  await take();
  await pull(0.62, 'open');
  judge(await page.seen(), 'let go past half way');

  await back();
  await take();
  await pull(0.3, 'back');
  {
    const rows = await page.seen();
    const end = rows.at(-1);
    say(!rows.late && !rows.some((r) => r.shown), `${name}: let go short of half way: the label rolls back and no paper comes`, rows.late ? `not in ${PATIENCE / 1000} s: label ${end.label.toFixed(3)}` : `after ${(end.t / 1000).toFixed(1)} s`);
  }
  const errors = page.logs.filter((l) => /error|exception/i.test(l));
  say(errors.length === 0, `${name}: nothing in the console`, errors.slice(0, 3).join(' | '));
  await page.close().catch(() => {});
}

async function arrival({ name, W, H }) {
  const page = await open({ W, H, touch: true });
  if (!(await page.eval(`document.documentElement.classList.contains('stacked')`))) { say(false, `${name}: the list is under the machine`, 'this window is not a narrow one'); return page.close().catch(() => {}); }
  // Up to the last steps of the walk, short of the machine: the words are in view and the list is not.
  const most = await page.eval('document.documentElement.scrollHeight - innerHeight');
  let near = false;
  for (let k = 0.9; k < 1 && !near; k += 0.004) {
    await page.eval(`window.scrollTo(0, ${Math.round(most * k)})`);
    await page.frames(3);
    near = await page.eval(`!document.documentElement.classList.contains('at-machine') && +getComputedStyle(document.documentElement).getPropertyValue('--arrive') > 0.6`);
  }
  if (!say(near, `${name}: a place short of the machine with the words in view`)) return page.close().catch(() => {});
  await page.frames(12);
  await page.eval(watchArrival());
  await page.frames(2);
  await page.eval(`window.scrollTo(0, ${most})`);
  {
    const rows = await page.seen();
    const before = rows.filter((r) => !r.there).at(-1) ?? { words: 1 };
    const after = rows.filter((r) => r.there);
    if (say(after.length > 0, `${name}: the machine is reached`)) {
      // Step one: the frame of the arrival. What is seen is as it was, and something has begun to change it.
      const first = after[0];
      const moment = (by) => by.length > 0 && by.every((ms) => ms >= 150 && ms <= 300);
      say(after.every((r) => r.visible), `${name}: the list can be reached from the first instant`);
      say(first.list < 0.5 && moment(first.listBy), `${name}: the list comes in over a moment`, first.listBy.length ? `${first.listBy.join()} ms, from ${first.list.toFixed(2)}` : `nothing brings it in: it is at ${first.list.toFixed(2)} on the first frame`);
      say(first.words > before.words * 0.5 && moment(first.wordsBy), `${name}: the words go out over a moment`, first.wordsBy.length ? `${first.wordsBy.join()} ms, from ${first.words.toFixed(2)}` : `nothing takes them out: they are at ${first.words.toFixed(2)} on the first frame, from ${before.words.toFixed(2)}`);
      // Step two: at rest.
      const end = rows.at(-1);
      say(!rows.late && end.list === 1 && end.words === 0, `${name}: at rest the list is in full and the words are gone`, rows.late ? `not at rest in ${PATIENCE / 1000} s` : `after ${(end.t / 1000).toFixed(1)} s`);
    }
  }
  // A change of mode puts the page at the machine in one go: nothing fades.
  await page.frames(12);
  await page.eval(`(document.querySelector('.modes a[data-mode="collection"]').click(), 0)`);
  await page.until(`document.documentElement.classList.contains('mode-collection')`);
  await page.frames(12);
  await page.eval(watchArrival());
  await page.frames(2);
  await page.eval(`(document.querySelector('.modes a[data-mode="vending"]').click(), 0)`);
  {
    const rows = await page.seen();
    const after = rows.filter((r) => r.there);
    say(!rows.late && after.length > 0 && after.every((r) => r.visible && r.list === 1 && !r.listBy.length), `${name}: back from the collection the list is there at once`, rows.late ? `not at rest in ${PATIENCE / 1000} s` : '');
  }
  const errors = page.logs.filter((l) => /error|exception/i.test(l));
  say(errors.length === 0, `${name}: nothing in the console`, errors.slice(0, 3).join(' | '));
  await page.close().catch(() => {});
}

const kill = setTimeout(() => { console.log('FAIL the check did not finish in 20 minutes'); process.exit(1); }, 20 * 60000);
await paper({ name: 'mouse', W: 1440, H: 900, touch: false });
await paper({ name: 'touch', W: 390, H: 844, touch: true });
await arrival({ name: 'phone', W: 390, H: 844 });
clearTimeout(kill);
console.log(bad ? `${bad} went wrong.` : 'Each movement hands over to the next.');
process.exit(bad ? 1 : 0);
