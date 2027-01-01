// Minimal Chrome DevTools Protocol driver, so the scripts that need a browser
// (drawing the can pictures, and the checks of the page in use) add no dependency. Node 22+ (global WebSocket, fetch).
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/** Where a Chromium-based browser usually is, on macOS, Linux and Windows. `CHROME` in the environment comes first. */
function candidates() {
  const list = [process.env.CHROME];
  if (process.platform === 'darwin') {
    for (const app of ['Google Chrome', 'Chromium', 'Microsoft Edge', 'Brave Browser', 'Google Chrome Canary']) {
      list.push(`/Applications/${app}.app/Contents/MacOS/${app}`, path.join(os.homedir(), `Applications/${app}.app/Contents/MacOS/${app}`));
    }
  } else if (process.platform === 'win32') {
    for (const base of [process.env.PROGRAMFILES, process.env['PROGRAMFILES(X86)'], process.env.LOCALAPPDATA]) {
      if (!base) continue;
      list.push(path.join(base, 'Google/Chrome/Application/chrome.exe'), path.join(base, 'Microsoft/Edge/Application/msedge.exe'), path.join(base, 'Chromium/Application/chrome.exe'), path.join(base, 'BraveSoftware/Brave-Browser/Application/brave.exe'));
    }
  } else {
    for (const dir of (process.env.PATH ?? '').split(path.delimiter).concat('/usr/bin', '/snap/bin', '/usr/local/bin')) {
      for (const name of ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser', 'microsoft-edge', 'brave-browser']) list.push(path.join(dir, name));
    }
  }
  return list.filter(Boolean);
}

/** The browser `launch` would start, or undefined when there is none. */
export const findBrowser = () => candidates().find((c) => fs.existsSync(c));

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * The browsers this process started and has not yet shut. Each is `{ proc, dir, end, gone }`: the
 * process, the temporary data directory made for it here (null when the caller gave its own), and how
 * to end it.
 */
const mine = new Set();

/**
 * Ends every browser this process started and removes the directories made for them here. It can be
 * called any number of times, from anywhere, and waited for: a second call waits for the same ending.
 * `launch` arranges for it to run however the script ends (see `watchTheExit`), so a script need
 * not call it; `page.close()` is the same thing for one browser.
 */
export async function shutdown() {
  await Promise.all([...mine].map((b) => b.end()));
  await Promise.all([...after].map((tidy) => tidy()));
}

/** What scripts asked to have done at the end as well (`atShutdown`). */
const after = new Set();
/**
 * For a script with more of its own to clear away than the browsers started here (a process it
 * started itself, a directory): `tidy` is run, once, by `shutdown` after the browsers have ended,
 * and so on every way out that `shutdown` is on. It may take its time; it must not throw.
 */
export function atShutdown(tidy) {
  watchTheExit();
  let done;
  after.add(() => (done ??= Promise.resolve().then(tidy).catch(() => {})));
}

/** What can still be done when there is no time left to wait: the processes killed, the directories removed. */
function shutdownNow() {
  for (const b of mine) {
    try {
      if (!b.gone) b.proc.kill('SIGKILL');
    } catch {}
    try {
      // The browser's own helpers may write a last file as they go: tried again for a second.
      if (b.dir) fs.rmSync(b.dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 });
    } catch {}
  }
  mine.clear();
}

const SIGNALS = { SIGHUP: 1, SIGINT: 2, SIGTERM: 15 };
let watching = false;
/**
 * From the first browser on, however this process ends, its browsers end with it and their
 * directories go: at a normal end, at `process.exit()`, at SIGINT, SIGTERM or SIGHUP (it then exits
 * with the usual 130, 143 or 129), and at an error nobody caught (printed, exit 1). Only SIGKILL
 * cannot be seen coming: a script killed that way leaves its browser and its directory behind.
 */
function watchTheExit() {
  if (watching) return;
  watching = true;
  // Only what can be done at once is possible here.
  process.on('exit', shutdownNow);
  let leaving = false;
  const leave = (code) => {
    if (leaving) return;
    leaving = true;
    shutdown().then(
      () => process.exit(code),
      () => process.exit(code),
    );
  };
  for (const [signal, n] of Object.entries(SIGNALS)) process.on(signal, () => leave(128 + n));
  process.on('uncaughtException', (error) => {
    console.error(error);
    process.exitCode = 1;
    leave(1);
  });
}

/**
 * Starts one headless Chrome and attaches to its first page.
 *
 * It only ever talks to the browser it started, and only ever shuts that one. The browser is asked
 * to take any free port (`--remote-debugging-port=0`) and writes the one it got, with an address no
 * other browser has, into `DevToolsActivePort` in its own data directory; that file is where this
 * reads them from. No port number is chosen here, so none can turn out to be somebody else's.
 *
 * `profile` is the user data directory. Without one, a temporary directory is created under
 * os.tmpdir() (so it follows TMPDIR) and removed when the browser ends, however that comes about.
 * One given by the caller is the caller's: nothing in it is removed, before or after, and if it
 * already holds a `DevToolsActivePort` (a browser is using it, or one left it behind) this refuses
 * to start.
 *
 * If the browser goes away by itself, or the connection to it is lost, everything still waiting
 * for an answer is rejected at once with the reason, and so is anything asked afterwards.
 */
export async function launch({ width = 1440, height = 900, profile, flags = [] } = {}) {
  const chrome = findBrowser();
  if (!chrome) throw new Error('No Chromium-based browser (Chrome, Edge, Chromium, Brave) was found. Install one, or set CHROME to the path of one.');
  const ownProfile = !profile;
  if (!ownProfile && fs.existsSync(path.join(profile, 'DevToolsActivePort')))
    throw new Error(`${profile} already holds a DevToolsActivePort: a browser is using that directory, or left the file behind. It is not this script's to remove. Give another directory, or none.`);
  watchTheExit();
  profile ??= fs.mkdtempSync(path.join(os.tmpdir(), 'vending-chrome-'));
  const portFile = path.join(profile, 'DevToolsActivePort');
  const proc = spawn(
    chrome,
    [
      '--headless=new',
      '--remote-debugging-port=0',
      `--user-data-dir=${profile}`,
      `--disk-cache-dir=${path.join(profile, 'cache')}`,
      `--window-size=${width},${height}`,
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-extensions',
      '--disable-background-networking',
      '--disable-component-update',
      '--disable-sync',
      // The graphics back end that draws correctly without a window: Metal on a Mac; elsewhere the browser's own choice.
      ...(process.platform === 'darwin' ? ['--use-angle=metal'] : []),
      '--enable-gpu',
      '--ignore-gpu-blocklist',
      '--hide-scrollbars',
      '--disable-background-timer-throttling',
      '--disable-renderer-backgrounding',
      ...flags,
      'about:blank',
    ],
    { stdio: 'ignore' },
  );
  const pending = new Map();
  /** Why nothing more can be asked of this browser; empty while it can. */
  let lost = '';
  const lose = (why) => {
    if (lost) return;
    lost = why;
    for (const { reject, method } of pending.values()) reject(new Error(`${why} (${method} was waiting for its answer)`));
    pending.clear();
  };
  let ending;
  const own = {
    proc,
    dir: ownProfile ? profile : null,
    gone: false,
    /** Ends the browser started here, and nothing else; removes the directory made for it here. The same ending however often it is asked for. */
    end: () =>
      (ending ??= (async () => {
        lose('The browser was shut.');
        if (!own.gone) proc.kill();
        for (let i = 0; i < 20 && !own.gone; i++) await sleep(100);
        if (!own.gone) proc.kill('SIGKILL');
        for (let i = 0; i < 20 && !own.gone; i++) await sleep(100);
        try {
          if (own.dir) fs.rmSync(own.dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 });
        } finally {
          mine.delete(own);
        }
      })()),
  };
  mine.add(own);
  proc.once('exit', (code, signal) => {
    own.gone = true;
    // Gone by itself: whoever is waiting is told, and what was made for it is cleared away.
    lose(`The browser went away (${signal ?? 'exit ' + code}).`);
    void own.end().catch(() => {});
  });
  const end = own.end;

  // The port it took and its own address, from its own directory.
  let port = 0;
  let address = '';
  for (let i = 0; i < 120 && !address && !own.gone; i++) {
    try {
      const [first, second] = fs.readFileSync(portFile, 'utf8').split('\n');
      if (Number(first) > 0 && second?.startsWith('/devtools/browser/')) {
        port = Number(first);
        address = second.trim();
      }
    } catch {}
    if (!address) await sleep(250);
  }
  if (!address) {
    await end();
    throw new Error('Chrome did not start, or did not say which debugging port it took.');
  }

  // One connection, to the browser itself at the address only it has; its page is reached through it.
  const ws = new WebSocket(`ws://127.0.0.1:${port}${address}`);
  try {
    await new Promise((resolve, reject) => {
      ws.onopen = resolve;
      ws.onerror = () => reject(new Error('The browser started here could not be reached.'));
    });
  } catch (e) {
    await end();
    throw e;
  }
  ws.onclose = () => lose('The connection to the browser was lost.');
  ws.onerror = () => lose('The connection to the browser was lost.');
  let id = 0;
  let session;
  const logs = [];
  ws.onmessage = (m) => {
    const msg = JSON.parse(m.data);
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      msg.error ? reject(new Error(msg.error.message)) : resolve(msg.result);
      return;
    }
    if (msg.method === 'Runtime.consoleAPICalled')
      logs.push(`[${msg.params.type}] ` + msg.params.args.map((a) => a.value ?? a.description ?? '').join(' '));
    if (msg.method === 'Runtime.exceptionThrown')
      logs.push('[exception] ' + (msg.params.exceptionDetails.exception?.description || msg.params.exceptionDetails.text));
    if (msg.method === 'Log.entryAdded') logs.push(`[log:${msg.params.entry.level}] ${msg.params.entry.text} ${msg.params.entry.url || ''}`);
  };
  /** To the browser as a whole. */
  const ask = (method, params = {}, sessionId) =>
    new Promise((resolve, reject) => {
      if (lost) return reject(new Error(`${lost} (${method} was not sent)`));
      pending.set(++id, { resolve, reject, method });
      try {
        ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
      } catch (e) {
        pending.delete(id);
        reject(e);
      }
    });
  /** To its page. */
  const send = (method, params = {}) => ask(method, params, session);
  try {
    let target;
    for (let i = 0; i < 80 && !target; i++) {
      target = (await ask('Target.getTargets')).targetInfos.find((t) => t.type === 'page');
      if (!target) await sleep(250);
    }
    if (!target) throw new Error('The browser started here has no page.');
    session = (await ask('Target.attachToTarget', { targetId: target.targetId, flatten: true })).sessionId;
    await send('Page.enable');
    await send('Runtime.enable');
    await send('Log.enable');
  } catch (e) {
    try {
      ws.close();
    } catch {}
    await end();
    throw e;
  }

  const page = {
    send,
    logs,
    pid: proc.pid,
    /** The debugging port the browser took. */
    port,
    /** Its data directory. */
    profile,
    async viewport(w, h, { dpr = 1, mobile = false } = {}) {
      await send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: dpr, mobile });
      await send('Emulation.setTouchEmulationEnabled', { enabled: mobile });
    },
    async goto(url, wait = 800) {
      await send('Page.navigate', { url });
      await sleep(wait);
    },
    async eval(expression) {
      const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
      return r.result.value;
    },
    async shot(file, opts = {}) {
      const r = await send('Page.captureScreenshot', { format: 'png', ...opts });
      fs.writeFileSync(file, Buffer.from(r.data, 'base64'));
      return file;
    },
    async mouse(type, x, y, extra = {}) {
      await send('Input.dispatchMouseEvent', {
        type,
        x,
        y,
        button: type === 'mouseMoved' ? 'none' : 'left',
        buttons: type === 'mousePressed' ? 1 : 0,
        clickCount: type === 'mouseMoved' ? 0 : 1,
        ...extra,
      });
    },
    async click(x, y) {
      await page.mouse('mouseMoved', x, y);
      await page.mouse('mousePressed', x, y);
      await page.mouse('mouseReleased', x, y);
    },
    async key(key, extra = {}) {
      const vk = { Enter: 13, Escape: 27, ArrowDown: 40, ArrowUp: 38, ArrowLeft: 37, ArrowRight: 39, Tab: 9, ' ': 32 }[key];
      const p = { key, code: key === ' ' ? 'Space' : key, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk, ...(key === 'Enter' ? { text: '\r' } : {}), ...(key === ' ' ? { text: ' ' } : {}), ...extra };
      await send('Input.dispatchKeyEvent', { type: 'keyDown', ...p });
      await send('Input.dispatchKeyEvent', { type: 'keyUp', ...p });
    },
    async close() {
      // Chrome may drop the socket before it answers, so do not wait for long.
      if (!lost) await Promise.race([ask('Browser.close').catch(() => {}), sleep(1500)]);
      lose('The browser was shut.');
      try {
        ws.close();
      } catch {}
      if (!own.gone) await sleep(300);
      await end();
    },
  };
  return page;
}
