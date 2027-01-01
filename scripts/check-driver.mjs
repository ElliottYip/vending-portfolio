// The browser driver (scripts/lib/cdp.mjs) and other people's browsers: does it leave them alone?
//   npm run check:driver
// Every check that needs a browser starts its own through the driver. On a machine where other
// headless browsers are at work, the driver must talk only to the one it started and shut only that
// one. This starts a bystander of its own (never anybody else's), then starts, uses and shuts
// browsers through the driver beside it, and looks at the bystander after each step: still running,
// same pages, untouched. It also checks that a script which dies without shutting its browser takes
// that browser with it. One line per thing looked at; exits 1 if any went wrong. Needs Chrome.
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { findBrowser, launch, sleep } from './lib/cdp.mjs';

let bad = 0;
const say = (ok, name, note = '') => { if (!ok) bad++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${note ? ': ' + note : ''}`); return ok; };
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
const dies = async (pid, ms = 5000) => { for (const t = Date.now(); Date.now() - t < ms; ) { if (!alive(pid)) return true; await sleep(100); } return !alive(pid); };

const chrome = findBrowser();
if (!chrome) {
  console.log('FAIL no Chromium-based browser was found');
  process.exit(1);
}

// The bystander: a headless browser of this script's own, started without the driver.
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vending-bystander-'));
const bystander = spawn(chrome, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${dir}`, '--no-first-run', '--no-default-browser-check', '--disable-extensions', 'about:blank'], { stdio: 'ignore' });
const stop = () => { try { bystander.kill('SIGKILL'); } catch {} };
process.on('exit', stop);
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

  // A script that starts a browser and dies without shutting it.
  const driver = pathToFileURL(path.join(path.dirname(fileURLToPath(import.meta.url)), 'lib/cdp.mjs')).href;
  const child = spawnSync(process.execPath, ['--input-type=module', '-e', `import { launch } from ${JSON.stringify(driver)}; const p = await launch({ width: 400, height: 300 }); console.log(p.pid); process.exit(3);`], { encoding: 'utf8' });
  const orphan = Number(child.stdout.trim());
  say(child.status === 3 && orphan > 0 && (await dies(orphan)), 'a script that dies without shutting its browser takes it with it', orphan > 0 ? `pid ${orphan}` : 'it did not start one');
  await untouched('after that');
} catch (e) {
  say(false, 'the check ran to its end', e.message);
}

stop();
await dies(bystander.pid);
fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
console.log(bad ? `${bad} went wrong.` : 'The driver keeps to its own browser.');
process.exit(bad ? 1 : 0);
