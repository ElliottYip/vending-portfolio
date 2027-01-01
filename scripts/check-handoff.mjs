// Two places where one movement hands over to the next: is there a stop, or a jump, between them?
//   npm run check:handoff -- [base]
// `base` is where the built site is served (default http://127.0.0.1:4173, what `npm run preview` gives).
//
// 1. The label and its back. The label unrolls, then its back comes across with the question. The
//    second begins over the end of the first: the paper is on its way while the label is still
//    coming to rest, and it sets off at speed, not from a standstill. Let go short of half way,
//    the label still rolls back and no paper comes.
// 2. Arriving at the machine on a narrow window. The list under the machine comes in over a moment
//    and the line of words above it goes out over a moment; neither jumps. The list can be reached
//    from the first instant all the same. Put at the machine in one go (a change of mode), it is a cut.
//
// One line per thing looked at; exits 1 if any went wrong. Needs Chrome on this machine.
import { launch, sleep } from './lib/cdp.mjs';
const [base = 'http://127.0.0.1:4173'] = process.argv.slice(2);
const UNWRAP = 4;
let bad = 0;
const say = (ok, name, note = '') => { if (!ok) bad++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${note ? ': ' + note : ''}`); return ok; };

/** Looks on every one of the page's frames, for `ms`: where the label is, and how much of the paper shows. */
const watchPaper = (ms) => `(() => { const rows = (window.__seen = []); const t0 = performance.now(); const f = () => { const t = performance.now() - t0; const card = document.getElementById('problem'); const a = card.getAnimations().find((x) => x.effect.getKeyframes().some((k) => 'clipPath' in k)); let share = card.hidden ? 0 : 1, at = -1, lasts = 0; if (a) { at = a.currentTime ?? 0; lasts = a.effect.getComputedTiming().duration; const m = /inset\\(0px 0px 0px ([\\d.]+)(px|%)/.exec(getComputedStyle(card).clipPath); if (m) share = 1 - (m[2] === '%' ? +m[1] / 100 : +m[1] / card.offsetWidth); } rows.push({ t, label: __scene.hand.can ? __scene.hand.can.time : -1, shown: !card.hidden, share, at, lasts }); if (t < ${ms}) requestAnimationFrame(f); else rows.done = true; }; requestAnimationFrame(f); return true; })()`;
/** The same for the arrival: the list under the machine and the words above it. */
const watchArrival = (ms) => `(() => { const rows = (window.__seen = []); const t0 = performance.now(); const f = () => { const t = performance.now() - t0; const c = getComputedStyle(document.querySelector('.console')); rows.push({ t, there: document.documentElement.classList.contains('at-machine'), visible: c.visibility === 'visible' && c.display !== 'none', list: +c.opacity, words: +getComputedStyle(document.getElementById('hud-tagline')).opacity }); if (t < ${ms}) requestAnimationFrame(f); else rows.done = true; }; requestAnimationFrame(f); return true; })()`;

async function open({ W, H, touch }) {
  const page = await launch({ width: W, height: H, port: 9400 + Math.floor(Math.random() * 400) });
  await page.viewport(W, H, { dpr: 1, mobile: touch });
  page.until = async (js, ms = 60000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await page.eval(js)) return true; await sleep(50); } return false; };
  page.frames = (n) => page.eval(`new Promise((r) => { let k = ${n}; const f = () => (--k > 0 ? requestAnimationFrame(f) : r(true)); requestAnimationFrame(f); })`);
  page.seen = async () => { await page.until('window.__seen.done === true', 10000); return page.eval('window.__seen'); };
  await page.goto(`${base}/?probe#/`, 1500);
  if (!(await page.until(`document.documentElement.classList.contains('mode-vending') && !!(window.__scene && window.__scene.machine)`))) throw new Error('the machine did not come');
  return page;
}

async function paper({ name, W, H, touch }) {
  const page = await open({ W, H, touch });
  await page.eval('window.scrollTo(0, document.documentElement.scrollHeight)');
  await page.until(`document.documentElement.classList.contains('at-machine')`, 15000);
  const inHand = `document.documentElement.classList.contains('inspecting') && !document.documentElement.classList.contains('taking') && !document.getElementById('pull').hidden && __scene.hand.can.time < 0.004`;
  const take = async () => {
    await page.eval(`(document.querySelectorAll('.order-option:not(.is-soon)')[2].click(), 0)`);
    if (!(await page.until(inHand))) throw new Error('the can did not come to the hand');
    await page.frames(4);
  };
  const back = async () => { await page.key('Escape'); await page.until(`!document.getElementById('detail').open && !__scene.hand.group.visible`); await sleep(300); };
  const press = (x, y) => (touch ? page.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] }) : page.mouse('mousePressed', x, y));
  const move = (x, y) => (touch ? page.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y }] }) : page.mouse('mouseMoved', x, y, { button: 'left', buttons: 1 }));
  const release = (x, y) => (touch ? page.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }) : page.mouse('mouseReleased', x, y));
  /** Drags from the middle of the can until the label is `share` of the way out, and lets go. */
  const pull = async (share) => {
    const c = await page.eval('__scene.hand.canRect()');
    const x = c.left + c.width / 2, y = c.top + c.height / 2;
    if (!touch) await page.mouse('mouseMoved', x, y);
    await press(x, y);
    let d = 0;
    for (; d < W * 2; d += 6) { await move(x + d, y); if ((await page.eval('__scene.hand.progress')) >= share) break; }
    await page.frames(3);
    await page.eval(watchPaper(1600));
    await release(x + d, y);
  };
  /** What the frames say of a label that went on to open. */
  const judge = (rows, how, flat = false) => {
    const first = rows.find((r) => r.shown);
    if (!say(!!first, `${name}: ${how}: the paper comes`)) return;
    // Drawn flat by the hand there is nothing left of the label's way to start over: the paper comes as the hand lets go.
    if (flat) say(first.t < 120, `${name}: ${how}: the paper starts as the hand lets go`, `${first.t.toFixed(0)} ms after`);
    else say(first.label < UNWRAP - 0.05, `${name}: ${how}: the paper starts while the label is still moving`, `the label had ${(((UNWRAP - first.label) / UNWRAP) * 100).toFixed(1)}% to go`);
    // From a standstill it would have covered far less of the way than of the time, early on.
    const early = rows.filter((r) => r.at > 30 && r.at < 200);
    const slow = early.filter((r) => r.share < r.at / r.lasts);
    say(early.length > 0 && slow.length === 0, `${name}: ${how}: the paper sets off at speed`, early.length ? `at ${early[0].at.toFixed(0)} ms of ${early[0].lasts} it is ${(early[0].share * 100).toFixed(0)}% across` : 'it was never seen on its way');
    const lasts = Math.max(...rows.map((r) => r.lasts));
    say(lasts > 0 && lasts <= 460, `${name}: ${how}: the paper takes no longer than it did`, `${lasts} ms`);
    const end = rows.at(-1);
    say(end.label === UNWRAP && end.shown && end.share > 0.999, `${name}: ${how}: both come to rest, the label flat and the paper across`, `label ${end.label.toFixed(3)} of ${UNWRAP}`);
  };

  await take();
  await page.eval(watchPaper(2600));
  await page.key('Enter');
  judge(await page.seen(), 'unrolled by the button');

  await back();
  await take();
  await pull(1);
  judge(await page.seen(), 'drawn all the way and let go', true);

  await back();
  await take();
  await pull(0.62);
  judge(await page.seen(), 'let go past half way');

  await back();
  await take();
  await pull(0.3);
  {
    const rows = await page.seen();
    const end = rows.at(-1);
    say(!rows.some((r) => r.shown) && end.label < 0.004, `${name}: let go short of half way: the label rolls back and no paper comes`, `label ${end.label.toFixed(3)}`);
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
  await sleep(300);
  await page.eval(watchArrival(700));
  await page.eval(`window.scrollTo(0, ${most})`);
  {
    const rows = await page.seen();
    const before = rows.filter((r) => !r.there).at(-1) ?? { words: 1 };
    const after = rows.filter((r) => r.there);
    if (say(after.length > 0, `${name}: the machine is reached`)) {
      const t0 = after[0].t;
      say(after.every((r) => r.visible), `${name}: the list can be reached from the first instant`);
      const onWay = after.filter((r) => r.list > 0.02 && r.list < 0.98);
      say(after[0].list < 0.5 && onWay.length > 0 && after.at(-1).list === 1, `${name}: the list comes in over a moment`, onWay.length ? `${(onWay.at(-1).t - t0).toFixed(0)} ms` : `it is at ${after[0].list.toFixed(2)} on the first frame`);
      const going = after.filter((r) => r.words > 0.02 && r.words < before.words - 0.02);
      say(after[0].words > before.words * 0.5 && going.length > 0 && after.at(-1).words === 0, `${name}: the words go out over a moment`, going.length ? `${(going.at(-1).t - t0).toFixed(0)} ms` : `they are at ${after[0].words.toFixed(2)} on the first frame, from ${before.words.toFixed(2)}`);
      const late = after.filter((r) => r.t - t0 > 320);
      say(late.length > 0 && late.every((r) => r.list === 1 && r.words === 0), `${name}: both are done inside a third of a second`);
    }
  }
  // A change of mode puts the page at the machine in one go: nothing fades.
  await sleep(400);
  await page.eval(`(document.querySelector('.modes a[data-mode="collection"]').click(), 0)`);
  await sleep(500);
  await page.eval(watchArrival(600));
  await page.eval(`(document.querySelector('.modes a[data-mode="vending"]').click(), 0)`);
  {
    const rows = (await page.seen()).filter((r) => r.there);
    say(rows.length > 0 && rows.every((r) => r.visible && r.list === 1), `${name}: back from the collection the list is there at once`);
  }
  const errors = page.logs.filter((l) => /error|exception/i.test(l));
  say(errors.length === 0, `${name}: nothing in the console`, errors.slice(0, 3).join(' | '));
  await page.close().catch(() => {});
}

const kill = setTimeout(() => { console.log('FAIL the check did not finish in 10 minutes'); process.exit(1); }, 10 * 60000);
await paper({ name: 'mouse', W: 1440, H: 900, touch: false });
await paper({ name: 'touch', W: 390, H: 844, touch: true });
await arrival({ name: 'phone', W: 390, H: 844 });
clearTimeout(kill);
console.log(bad ? `${bad} went wrong.` : 'Each movement hands over to the next.');
process.exit(bad ? 1 : 0);
