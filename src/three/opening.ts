import { reducedMotion } from '../motion';

/**
 * Opening: the far view as it always is, and beside the walk a neon sign that
 * says whose page this is (src/three/sign.ts). On a first visit its tubes
 * catch; once they are steadily on, the scroll hint appears under them. The
 * sign then simply stands there, lit, for as long as the far view is shown.
 *
 * This file decides whether the tubes catch or are found already on, and
 * holds the scroll hint back meanwhile.
 *
 * Rules it keeps:
 *   - the catch plays once per visit, only on the vending view at the top of
 *     the page; every other time the sign is found lit
 *   - never with reduced motion, never when `skip` is true
 *   - nothing is locked and nothing dismisses it: the page works throughout
 *   - `?opening` in the address plays the catch again
 */

/** What the scene lends to the opening. */
export interface OpeningStage {
  /** Switches the sign on, with or without the catch. Resolves when it is steadily lit. */
  light(catching: boolean): Promise<void>;
}

const SEEN = 'opening-seen';
const html = document.documentElement;

function seen() {
  try {
    return sessionStorage.getItem(SEEN) === '1';
  } catch {
    return false;
  }
}

function markSeen() {
  try {
    sessionStorage.setItem(SEEN, '1');
  } catch {
    // Private mode: it may show again after a reload, which is harmless.
  }
}

/** Decided once, when the scene is created. */
let planned = false;
let settled = false;

function shouldPlay() {
  if (reducedMotion()) return false;
  // Only the vending view at its very start has room for it.
  if (!['', '#', '#/'].includes(location.hash) || window.scrollY > 2) return false;
  return new URLSearchParams(location.search).has('opening') || !seen();
}

/**
 * Lets the scroll hint show. `quiet` shows it at once, for visits where
 * nothing played; otherwise it fades in.
 */
function releasePage(quiet: boolean) {
  if (settled) return;
  settled = true;
  html.classList.add('opening-done');
  html.classList.toggle('opening-quiet', quiet);
}

/** Called when the scene is created. Returns whether the tubes are going to catch. */
export function prepareOpening() {
  planned = shouldPlay();
  if (!planned) releasePage(true);
  return planned;
}

/** Called if the machine cannot be loaded: nothing will show. */
export function cancelOpening() {
  planned = false;
  releasePage(true);
}

/** Called once the machine stands in the scene, lit. Resolves when the sign is steadily on. */
export async function playOpening(skip: boolean, stage: OpeningStage) {
  // The visitor may have moved on while the model was loading.
  const play = !skip && planned && shouldPlay();
  planned = false;
  if (!play) {
    releasePage(true);
    return stage.light(false);
  }
  markSeen();
  performance.mark('hp:opening-start');
  await stage.light(true);
  performance.mark('hp:opening-end');
  releasePage(false);
}
