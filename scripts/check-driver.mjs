// The browser driver (scripts/lib/cdp.mjs) and other people's browsers: does it leave them alone?
//   npm run check:driver
// Every check that needs a browser starts its own through the driver. On a machine where other
// headless browsers are at work, the driver must talk only to the one it started and shut only that
// one. This starts a bystander of its own (never anybody else's), then starts, uses and shuts
// browsers through the driver beside it, and looks at the bystander after each step: still running,
// same pages, untouched. It also checks that a script which dies without shutting its browser takes
// that browser with it, and the directory made for it: ended by `process.exit()`, by SIGTERM, by
// SIGINT (sent to the script alone, not to its browser) or by an error nobody caught. A browser that
// goes away under a script must fail what the script was waiting for, at once. A directory the
// caller gave is left as it was. Everything here is made in a temporary directory of this check's
// own, which must be empty at the end. One line per thing looked at; exits 1 if any went wrong.
// Needs Chrome.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { atShutdown, findBrowser, launch, shutdown, sleep } from './lib/cdp.mjs';

let bad = 0;
const say = (ok, name, note = '') => { if (!ok) bad++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${note ? ': ' + note : ''}`); return ok; };
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
const dies = async (pid, ms = 5000) => { for (const t = Date.now(); Date.now() - t < ms; ) { if (!alive(pid)) return true; await sleep(100); } return !alive(pid); };

const chrome = findBrowser();
if (!chrome) {
  console.log('FAIL no Chromium-based browser was found');
  process.exit(1);
}

// A temporary directory for this check alone: what the driver makes (it follows TMPDIR) is made in
// here, by this script and by the ones it starts, so what is left behind can be told from anybody else's.
const room = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'vending-driver-check-'));
process.env.TMPDIR = room;
const left = () => fs.readdirSync(room).filter((n) => n.startsWith('vending-chrome-'));

// The bystander: a headless browser of this script's own, started without the driver.
const dir = fs.mkdtempSync(path.join(room, 'bystander-'));
const bystander = spawn(chrome, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${dir}`, '--no-first-run', '--no-default-browser-check', '--disable-extensions', 'about:blank'], { stdio: 'ignore' });
const stop = () => { try { bystander.kill('SIGKILL'); } catch {} };
/** The scripts this check has started and that have not ended yet. */
const scripts = new Set();
// Stopped half way (a signal, an error nobody caught), this check clears away what is its own, as the
// driver does for the browsers it started: the scripts are asked to end and given time to shut their
// own browsers, then the bystander goes, then everything made in the room and the room itself.
atShutdown(async () => {
  for (const child of scripts) child.kill('SIGTERM');
  for (let i = 0; i < 100 && scripts.size; i++) await sleep(100);
  for (const child of scripts) child.kill('SIGKILL');
  stop();
  await dies(bystander.pid);
  fs.rmSync(room, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 });
});
// And where nothing can be waited for (`process.exit()`), what can be done at once.
process.on('exit', () => {
  for (const child of scripts) child.kill('SIGKILL');
  stop();
  try { fs.rmSync(room, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 }); } catch {}
});
let port = 0;
for (let i = 0; i < 80 && !port; i++) {
  try { port = Number(fs.readFileSync(path.join(dir, 'DevToolsActivePort'), 'utf8').split('\n')[0]); } catch {}
  if (!port) await sleep(250);
}
/** What the bystander has open: its pages' ids and addresses, or null when it does not answer. */
const pages = async () => {
  try {
    const list = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
    return list.filter((t) => t.type === 'page').map((t) => `${t.id} ${t.url}`).sort().join('\n');
  } catch { return null; }
};
const before = port ? await pages() : null;
if (!say(!!before, 'a bystander browser is running', before ? `pid ${bystander.pid}, port ${port}` : 'it did not start')) process.exit(1);
const untouched = async (when) => {
  const now = await pages();
  say(alive(bystander.pid) && now === before, `${when}: the bystander is running, with the pages it had`, now === null ? 'IT DOES NOT ANSWER' : now === before ? '' : 'ITS PAGES CHANGED');
};

try {
  // Two at once, as two checks run side by side would have them.
  const [a, b] = await Promise.all([launch({ width: 800, height: 600 }), launch({ width: 800, height: 600 })]);
  say(new Set([a.pid, b.pid, bystander.pid]).size === 3 && new Set([a.port, b.port, port]).size === 3, 'two browsers started through the driver are their own, each on a port of its own', `pids ${a.pid}, ${b.pid}; ports ${a.port}, ${b.port}`);
  await a.goto('data:text/html,<title>one</title>', 300);
  await b.goto('data:text/html,<title>two</title>', 300);
  say((await a.eval('document.title')) === 'one' && (await b.eval('document.title')) === 'two', 'each is driven by its own script and no other');
  await untouched('while they are driven');
  await a.close();
  say(await dies(a.pid), 'the first, shut, is gone');
  say(alive(b.pid) && (await b.eval('document.title')) === 'two', 'the second is still there and answers');
  await untouched('after the first is shut');
  await b.close();
  say(await dies(b.pid), 'the second, shut, is gone');
  await untouched('after both are shut');

  say(left().length === 0, 'shut, they leave no directory behind', left().join(', '));

  // A browser that goes away under its script: what the script was waiting for fails at once, with the reason.
  {
    const c = await launch({ width: 400, height: 300 });
    const waiting = c.eval('new Promise(() => {})').then(() => 'answered', (e) => e.message);
    await sleep(300);
    const t = Date.now();
    process.kill(c.pid, 'SIGKILL');
    const said = await Promise.race([waiting, sleep(3000).then(() => 'STILL WAITING after 3 s')]);
    say(/went away|was lost/.test(said), 'a browser that goes away fails what was waiting for it, at once', `${Date.now() - t} ms: ${said}`);
    const then = await c.eval('1 + 1').then(() => 'answered', (e) => e.message);
    say(/went away|was lost/.test(then), 'and what is asked of it afterwards', then);
    await c.close();
    await c.close();
    say((await dies(c.pid)) && !fs.existsSync(c.profile), 'its directory goes with it, and shutting it twice over is harmless');
    await untouched('after that');
  }

  // A directory the caller gave is the caller's.
  {
    const given = fs.mkdtempSync(path.join(room, 'given-'));
    fs.writeFileSync(path.join(given, 'keep.txt'), 'mine');
    const d = await launch({ width: 400, height: 300, profile: given });
    await d.close();
    say((await dies(d.pid)) && fs.readFileSync(path.join(given, 'keep.txt'), 'utf8') === 'mine', 'a directory the caller gave is still there after the browser is shut');
    const stale = path.join(given, 'DevToolsActivePort');
    fs.writeFileSync(stale, '1\n/devtools/browser/not-ours\n');
    const refused = await launch({ width: 400, height: 300, profile: given }).then((x) => x.close().then(() => 'IT STARTED'), (e) => e.message);
    say(/already holds a DevToolsActivePort/.test(refused) && fs.readFileSync(stale, 'utf8') === '1\n/devtools/browser/not-ours\n', 'one that already holds a DevToolsActivePort is refused, and the file is left as it was', refused.slice(0, 60));
    fs.rmSync(given, { recursive: true, force: true });
  }

  // Scripts that start a browser and end without shutting it, each in its own way. Signals go to the
  // script alone (by its pid), as a task runner stopping it would send them; its browser gets none.
  const driver = pathToFileURL(path.join(path.dirname(fileURLToPath(import.meta.url)), 'lib/cdp.mjs')).href;
  const ended = async (how, then, act, want) => {
    const child = spawn(process.execPath, ['--input-type=module', '-e', `import { launch } from ${JSON.stringify(driver)}; const p = await launch({ width: 400, height: 300 }); console.log(JSON.stringify({ pid: p.pid, dir: p.profile })); ${then}`], { stdio: ['ignore', 'pipe', 'ignore'], env: process.env });
    scripts.add(child);
    let out = '';
    child.stdout.on('data', (d) => (out += d));
    const done = new Promise((r) => child.once('exit', (code, signal) => (scripts.delete(child), r(signal ?? code))));
    for (let i = 0; i < 240 && !out.includes('\n'); i++) await sleep(250);
    let its = null;
    try { its = JSON.parse(out); } catch {}
    // (One that ends by itself may have ended already; that it started one is all that is asked here.)
    if (!say(!!its && its.pid > 0 && its.dir.startsWith(room), `${how}: a script has started a browser`, its ? `pid ${its.pid}` : 'it did not')) { child.kill('SIGKILL'); return; }
    act(child);
    const code = await Promise.race([done, sleep(15000).then(() => 'STILL RUNNING after 15 s')]);
    if (code === 'STILL RUNNING after 15 s') child.kill('SIGKILL');
    const dead = await dies(its.pid);
    if (!dead) process.kill(its.pid, 'SIGKILL');
    say(code === want && dead && !fs.existsSync(its.dir), `${how}: its browser is gone, the directory is gone, and it ended with ${want}`, `ended with ${code}${dead ? '' : ', THE BROWSER WAS LEFT'}${fs.existsSync(its.dir) ? ', THE DIRECTORY WAS LEFT' : ''}`);
    await untouched(`${how}: after that`);
  };
  const idle = 'setInterval(() => {}, 1000);';
  await ended('process.exit()', 'process.exit(3);', () => {}, 3);
  await ended('SIGTERM', idle, (child) => child.kill('SIGTERM'), 143);
  await ended('SIGINT', idle, (child) => child.kill('SIGINT'), 130);
  await ended('an error nobody caught', 'setTimeout(() => { throw new Error("nobody catches this"); }, 200);', () => {}, 1);
} catch (e) {
  say(false, 'the check ran to its end', e.message);
}

stop();
await dies(bystander.pid);
fs.rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 });
{
  const rest = fs.readdirSync(room);
  say(rest.length === 0 && scripts.size === 0, 'nothing is left behind by this check', rest.join(', '));
}
await shutdown();
console.log(bad ? `${bad} went wrong.` : 'The driver keeps to its own browser.');
process.exit(bad ? 1 : 0);
