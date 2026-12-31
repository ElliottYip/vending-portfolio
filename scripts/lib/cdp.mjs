// Minimal Chrome DevTools Protocol driver, so the scripts that need a browser
// (drawing the can pictures, and the two interaction checks) add no dependency. Node 22+ (global WebSocket, fetch).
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
 * Starts one headless Chrome and attaches to its first page.
 * `profile` is the user data directory. Without one, a temporary directory is
 * created under os.tmpdir() (so it follows TMPDIR) and removed on close.
 */
export async function launch({ width = 1440, height = 900, port = 9343, profile, flags = [] } = {}) {
  const chrome = findBrowser();
  if (!chrome) throw new Error('No Chromium-based browser (Chrome, Edge, Chromium, Brave) was found. Install one, or set CHROME to the path of one.');
  const ownProfile = !profile;
  profile ??= fs.mkdtempSync(path.join(os.tmpdir(), 'homepage-chrome-'));
  const proc = spawn(
    chrome,
    [
      '--headless=new',
      `--remote-debugging-port=${port}`,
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

  let target;
  for (let i = 0; i < 80 && !target; i++) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
      target = list.find((t) => t.type === 'page');
    } catch {}
    if (!target) await sleep(250);
  }
  if (!target) {
    proc.kill();
    throw new Error(`Chrome did not open a debugging port on ${port}`);
  }

  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.onopen = resolve;
    ws.onerror = reject;
  });
  let id = 0;
  const pending = new Map();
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
  const send = (method, params = {}) =>
    new Promise((resolve, reject) => {
      pending.set(++id, { resolve, reject });
      ws.send(JSON.stringify({ id, method, params }));
    });
  await send('Page.enable');
  await send('Runtime.enable');
  await send('Log.enable');

  const page = {
    send,
    logs,
    pid: proc.pid,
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
      await Promise.race([send('Browser.close').catch(() => {}), sleep(1500)]);
      try {
        ws.close();
      } catch {}
      await sleep(300);
      proc.kill();
      await sleep(200);
      if (ownProfile) fs.rmSync(profile, { recursive: true, force: true });
    },
  };
  return page;
}
