#!/usr/bin/env node
// Draws the picture each card in the collection shows: content/cans/<slug>.webp,
// plus content/cans/<slug>.turn.webp, a strip of frames of the can turning.
//
//   npm run pictures                       every project
//   npm run pictures -- night-bus marmalade   only these
//
// `npm run cans` runs this as its last step, so you seldom need it by itself.
//
// It starts the Vite dev server (which serves every project, drafts too),
// opens it in a Chromium-based browser already on this computer (Chrome, Edge,
// Chromium or Brave; or the one `CHROME` points at), without a window, and
// renders with public/models/can.glb and CanModel from src/three/can.ts, in the
// held can's own light from src/three/hand.ts. Needs WebGL in that browser.
//
// Without such a browser nothing breaks: a card then shows the can's print
// laid flat, until this has been run somewhere that has one.
//
// The pictures are generated files. Run this again after a can's print, the
// can model or the lighting of the held can (src/three/hand.ts, world.ts) changes.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { findBrowser, launch } from './lib/cdp.mjs';
import { loadContent } from './lib/content.mjs';
import { drawPicture } from './lib/printed.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(root, 'content', 'cans');

/** Shared with config/content-plugin.ts and src/styles/collection.css. */
export const RENDER = {
  width: 480,
  height: 720,
  /** CAN_HEIGHT (0.143 in src/three/hand.ts) as a share of the picture height. */
  share: 0.8,
  quality: 0.9,
  turn: { frames: 24, degrees: 360, width: 240, height: 360, quality: 0.8 },
};

const PAGE = `<!doctype html><meta charset="utf-8"><title>prerender</title><script type="module" src="/scripts/prerender-page.js"></script>`;

/**
 * Draws the pictures. Returns 0 when all went well, 1 when not.
 * With `missingBrowserIsFine`, a computer without a browser gets a note instead of an error.
 */
export async function drawPictures({ only = [], missingBrowserIsFine = false } = {}) {
  if (!findBrowser()) {
    const note = 'No Chromium-based browser (Chrome, Edge, Chromium, Brave) was found, so the can pictures of the collection were not redrawn.\nThe cans themselves are printed. Install one of those browsers, or set CHROME to its path, and run: npm run pictures';
    if (missingBrowserIsFine) {
      console.warn(`\nNote: ${note}\n`);
      return 0;
    }
    console.error(note);
    return 1;
  }
  const port = Number(process.env.PRERENDER_PORT || 5183);

  const server = await createServer({
    root,
    logLevel: 'warn',
    server: { port, strictPort: true, host: '127.0.0.1' },
    plugins: [
      {
        name: 'prerender-page',
        configureServer(s) {
          s.middlewares.use('/__prerender', (_req, res) => {
            res.setHeader('Content-Type', 'text/html');
            res.end(PAGE);
          });
        },
      },
    ],
  });
  await server.listen();

  let browser;
  let failed = false;
  try {
    browser = await launch({ width: 800, height: 600, port: Number(process.env.PRERENDER_CDP_PORT || 9343) });
    await browser.goto(`http://127.0.0.1:${port}/__prerender`, 500);
    for (let i = 0; i < 120; i++) {
      if (await browser.eval('!!window.prerender')) break;
      if (browser.logs.some((l) => l.startsWith('[exception]'))) break;
      await new Promise((r) => setTimeout(r, 250));
    }
    if (!(await browser.eval('!!window.prerender'))) throw new Error('The render page did not start:\n' + browser.logs.join('\n'));
    console.log('WebGL:', await browser.eval('window.prerender.gl'));

    const ids = (await browser.eval('window.prerender.ids')).filter((id) => !only.length || only.includes(id));
    const absent = only.filter((id) => !ids.includes(id));
    if (absent.length) throw new Error(`The render page has no can called ${absent.join(', ')}.`);
    fs.mkdirSync(out, { recursive: true });
    let stillBytes = 0;
    let turnBytes = 0;
    const shares = new Set();
    let kept = 0;
    for (const id of ids) {
      let r;
      // Kept only if the can still has the print they were drawn from (scripts/lib/printed.mjs).
      const ok = await drawPicture(root, id, async () => {
        r = await browser.eval(`window.prerender.render(${JSON.stringify(id)}, ${JSON.stringify(RENDER)})`);
        return { still: Buffer.from(r.still, 'base64'), turn: r.turn ? Buffer.from(r.turn, 'base64') : undefined };
      });
      if (!ok) {
        console.log(`${id}  its print changed while it was being drawn: not kept. Run "npm run cans" again.`);
        continue;
      }
      kept++;
      const still = Buffer.from(r.still, 'base64').length;
      const turnSize = r.turn ? Buffer.from(r.turn, 'base64').length : 0;
      stillBytes += still;
      turnBytes += turnSize;
      shares.add(`${(r.box.heightShare * 100).toFixed(1)}% x ${(r.box.widthShare * 100).toFixed(1)}%`);
      console.log(`${id}  still ${(still / 1024).toFixed(1)} kB  turn ${(turnSize / 1024).toFixed(1)} kB  ink rows ${r.box.top}-${r.box.bottom}`);
    }
    console.log(`\n${kept} cans. Stills ${(stillBytes / 1024).toFixed(0)} kB, turn strips ${(turnBytes / 1024).toFixed(0)} kB.`);
    console.log(`Picture ${RENDER.width}x${RENDER.height}. Model height 0.143 is ${RENDER.share * 100}% of the picture height.`);
    console.log(`Visible can (alpha > 50%), height x width of the picture: ${[...shares].join(', ')}`);
    const problems = browser.logs.filter((l) => /^\[(exception|error)|^\[log:error/.test(l) && !l.includes('favicon.ico'));
    if (problems.length) {
      failed = true;
      console.error('Browser reported:\n' + problems.join('\n'));
    }
  } catch (error) {
    failed = true;
    console.error(error);
  } finally {
    await browser?.close();
    await server.close();
  }
  return failed ? 1 : 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  // Slugs to draw; none means all. One that is not a project is a mistake, not "draw everything".
  const only = process.argv.slice(2);
  const known = loadContent(root).registry.map((p) => p.slug);
  const odd = only.filter((slug) => !known.includes(slug));
  if (odd.length) {
    console.error(`Not a project in content/projects.json: ${odd.join(', ')}. The projects are: ${known.join(', ')}.`);
    process.exit(1);
  }
  process.exit(await drawPictures({ only }));
}
