// Going between Vending and Collection: does the About panel show when nobody asked for it?
//   npm run check:modes -- [base] [outDir]
// `base` is where the built site is served (default http://127.0.0.1:4173, what `npm run preview` gives).
// Beside the machine, About and Contact are a panel that is shut until it is opened. In the collection
// they are ordinary sections in full view. A change of mode is a cut: the panel must not be seen on
// the way from one to the other, and on arrival at the machine it must be shut at once, not fading.
// Opened and shut by hand it still fades, and that is checked too. After every step the panel is
// looked at on each of the page's own frames for 0.7 s. One line per step; exits 1 if the panel
// showed when it should not, or did not fade when it should. Pictures of what went wrong go to
// `outDir` (default: a folder in the system's temp directory). Needs Chrome on this machine.
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import { launch, sleep } from './lib/cdp.mjs';
const [base = 'http://127.0.0.1:4173', out = fs.mkdtempSync(path.join(os.tmpdir(), 'vending-modes-'))] = process.argv.slice(2);
fs.mkdirSync(out, { recursive: true });
let bad = 0;

/** Starts looking: on every frame, how much of the panel shows while it is the panel beside the machine (fixed), and not the sections of the collection. */
const watch = (ms = 700) => `(() => { const rows = (window.__modes = []); const t0 = performance.now(); const f = () => { const p = document.querySelector('.about-panel'); const t = performance.now() - t0; if (p) { const c = getComputedStyle(p); rows.push({ t: Math.round(t), panel: c.position === 'fixed', shows: c.position === 'fixed' && c.visibility === 'visible' ? +c.opacity : 0 }); } if (t < ${ms}) requestAnimationFrame(f); else rows.done = true; }; requestAnimationFrame(f); return true; })()`;

async function run({ name, W, H, touch }) {
  const page = await launch({ width: W, height: H, port: 9400 + Math.floor(Math.random() * 400) });
  await page.viewport(W, H, { mobile: touch });
  const until = async (js, ms = 60000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await page.eval(js)) return true; await sleep(100); } return false; };
  const click = (sel) => page.eval(`(document.querySelector(${JSON.stringify(sel)}).click(), 0)`);
  /**
   * Does `action`, and says how the panel showed in the 0.7 s after it. `want`: 'never'; 'opens' (it fades in);
   * 'stays' (open throughout); 'cut' (open, then gone with no fade); 'fades' (it fades out).
   */
  const step = async (label, want, action) => {
    await page.eval(watch());
    await action();
    await sleep(90);
    const picture = await page.send('Page.captureScreenshot', { format: 'png' });
    await until(`window.__modes.done === true`, 8000);
    const rows = await page.eval('window.__modes');
    const seen = rows.filter((r) => r.shows > 0.02);
    let ok;
    let note;
    if (want === 'never') {
      ok = seen.length === 0;
      note = ok ? 'the panel is not seen' : `the panel shows for ${seen[0].t}–${seen.at(-1).t} ms, as much as ${Math.max(...seen.map((r) => r.shows)).toFixed(2)}`;
    } else if (want === 'opens') {
      ok = rows.at(-1).shows > 0.98 && rows.some((r) => r.shows > 0.02 && r.shows < 0.98);
      note = ok ? 'the panel fades in' : 'the panel did not fade in';
    } else if (want === 'stays') {
      ok = rows.every((r) => r.shows > 0.98);
      note = ok ? 'the panel stays open' : 'the panel did not stay open';
    } else if (want === 'cut') {
      ok = rows.at(-1).shows === 0 && !rows.some((r) => r.shows > 0.02 && r.shows < 0.98);
      note = ok ? 'the panel goes at once' : 'the panel faded across the change of mode';
    } else {
      ok = rows.at(-1).shows === 0 && seen.some((r) => r.shows < 0.98) && seen.at(-1).t > 150;
      note = ok ? `the panel fades out (${seen.at(-1).t} ms)` : 'the panel did not fade out';
    }
    if (!ok) {
      bad++;
      fs.writeFileSync(path.join(out, `modes-${name}-${label.replace(/[^a-z0-9]+/gi, '-')}.png`), Buffer.from(picture.data, 'base64'));
    }
    console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}: ${label}: ${note}`);
    // What was set going has come to rest before the next step.
    await sleep(700);
  };
  const machine = () => until(`document.documentElement.classList.contains('mode-vending') && !!(window.__scene && window.__scene.machine)`);

  // Arriving at the machine. Looked at from before the page's first script runs, for three seconds.
  {
    const { identifier } = await page.send('Page.addScriptToEvaluateOnNewDocument', { source: watch(3000) });
    await page.goto(`${base}/?probe#/`, 1500);
    await page.send('Page.removeScriptToEvaluateOnNewDocument', { identifier });
    await machine();
    await until(`window.__modes.done === true`, 8000);
    const rows = (await page.eval('window.__modes')) ?? [];
    const seen = rows.filter((r) => r.shows > 0.02);
    const ok = rows.length > 0 && seen.length === 0;
    if (!ok) bad++;
    console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}: arriving at the machine: ${!rows.length ? 'the panel was never looked at' : ok ? 'the panel is not seen' : `the panel shows for ${seen[0].t}–${seen.at(-1).t} ms`}`);
  }
  await page.eval('window.scrollTo(0, document.documentElement.scrollHeight)');
  await until(`document.documentElement.classList.contains('at-machine')`, 15000);

  await step('Vending to Collection', 'never', () => click('.modes a[data-mode="collection"]'));
  await step('Collection to Vending', 'never', () => click('.modes a[data-mode="vending"]'));
  await step('About opened', 'opens', () => click('.links a[href="#about"]'));
  await step('About to Contact, the panel stays', 'stays', () => click('.links a[href="#contact"]'));
  await step('Contact open, to Collection', 'cut', () => click('.modes a[data-mode="collection"]'));
  await step('and back to Vending', 'never', () => click('.modes a[data-mode="vending"]'));
  await step('About opened again', 'opens', () => click('.links a[href="#about"]'));
  await step('About shut', 'fades', () => click('.about-close'));
  await step('shut, then to Collection', 'never', () => click('.modes a[data-mode="collection"]'));
  await step('and to Vending once more', 'never', () => click('.modes a[data-mode="vending"]'));

  // Arriving at the collection's own address, and from there to the machine for the first time.
  await page.goto('about:blank', 300);
  await page.goto(`${base}/?probe#/collection`, 1500);
  await until(`document.documentElement.classList.contains('mode-collection')`);
  await step('arrived at Collection, to Vending', 'never', () => click('.modes a[data-mode="vending"]'));
  // Arriving with the panel asked for: it is open, and shutting it fades it.
  await page.goto('about:blank', 300);
  await page.goto(`${base}/?probe#contact`, 1500);
  await machine();
  await until(`document.documentElement.classList.contains('about-open')`, 15000);
  await sleep(800);
  await step('arrived at #contact, panel shut', 'fades', () => click('.about-close'));

  const errors = page.logs.filter((l) => /error|exception/i.test(l));
  if (errors.length) console.log(`${name}: console errors: ${JSON.stringify(errors)}`);
  await page.close().catch(() => {});
}

for (const view of [
  { name: 'wide', W: 1440, H: 900, touch: false },
  { name: 'phone', W: 390, H: 844, touch: true },
  { name: 'phone on its side', W: 844, H: 390, touch: true },
]) await run(view);
console.log(bad ? `${bad} failed. Pictures: ${out}` : 'The About panel keeps to itself.');
process.exit(bad ? 1 : 0);
