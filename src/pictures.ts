/**
 * Pictures that did not arrive.
 *
 * A picture asked for while the network is away fails, and the browser never
 * asks again by itself: it leaves a broken-picture mark where the picture
 * should be until the page is reloaded. Here a failed picture keeps its place,
 * empty (`is-missing`, src/styles/base.css), and is asked for again: at once
 * when the browser says the network is back, and otherwise after a growing
 * wait. Each picture is asked for a few times and then left alone, so a
 * picture that is really gone does not cost a request every few seconds for
 * as long as the page is open.
 */

/** How many times one picture is asked for again, and how long each wait is. */
const WAITS = [1500, 4000, 10000, 20000, 30000];

interface Failure {
  src: string;
  tries: number;
  timer: number;
}

const failed = new Map<HTMLImageElement, Failure>();

function retry(img: HTMLImageElement) {
  const f = failed.get(img);
  if (!f) return;
  window.clearTimeout(f.timer);
  // Given another picture to show since: that one is on its way already.
  if (img.getAttribute('src') !== f.src) return void failed.delete(img);
  if (f.tries >= WAITS.length) return;
  f.tries++;
  // Setting the same address again starts the request again.
  img.src = f.src;
}

function onError(img: HTMLImageElement) {
  const src = img.getAttribute('src');
  if (!src) return;
  let f = failed.get(img);
  if (!f || f.src !== src) {
    if (f) window.clearTimeout(f.timer);
    f = { src, tries: 0, timer: 0 };
    failed.set(img, f);
  }
  img.classList.add('is-missing');
  window.clearTimeout(f.timer);
  if (f.tries >= WAITS.length) return;
  // Known to be offline: nothing to try until the network is back.
  if (navigator.onLine !== false) f.timer = window.setTimeout(() => retry(img), WAITS[f.tries]);
}

function onLoad(img: HTMLImageElement) {
  const f = failed.get(img);
  if (f) window.clearTimeout(f.timer);
  failed.delete(img);
  img.classList.remove('is-missing');
}

// The network is back: everything still missing is asked for now, with its count started again.
window.addEventListener('online', () => {
  for (const [img, f] of failed) {
    f.tries = 0;
    retry(img);
  }
});

/** Looks after one picture from now on, whatever address it is given later. */
export function keepTrying(img: HTMLImageElement) {
  img.addEventListener('error', () => onError(img));
  img.addEventListener('load', () => onLoad(img));
  // Failed before this ran.
  if (img.getAttribute('src') && img.complete && img.naturalWidth === 0) onError(img);
}
