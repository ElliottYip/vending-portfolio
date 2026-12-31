import { reducedMotion } from './motion';
import { TubeText, tubeCanSet } from './neon/tube-text';

/**
 * The Collection sign: the heading's text rebuilt as amber neon tubes. A
 * screen reader still gets one heading with the same name.
 *
 * It comes on once, the whole word together, short and smooth, the first time
 * it is seen, and then it is simply on: it does not flicker. The light on the
 * wall comes up with it. With reduced motion it is on from the start.
 *
 * The tube font has to be there first. If it does not arrive, the heading
 * stays as the stylesheet draws it: solid amber letters.
 */

const FONT = '800 32px "Neon Tube"';
/** Milliseconds the word takes to come on. */
const RISE = 450;

export function setupSign() {
  const heading = document.getElementById('collection-h')!;
  const text = heading.textContent ?? '';
  if (!tubeCanSet(text) || !document.fonts?.load) return void (heading.dataset.sign = 'plain');
  // Out of sight while the font is fetched, so the sign is not seen changing make.
  heading.dataset.sign = 'wait';
  const caption = text.toUpperCase();
  const wait = new Promise<void>((resolve) => setTimeout(resolve, 2500));
  void Promise.race([document.fonts.load(FONT, caption).then(() => {}, () => {}), wait]).then(() => {
    if (!document.fonts.check(FONT, caption)) return void (heading.dataset.sign = 'plain');
    // The heading keeps its name; the tubes are only its picture.
    const tube = new TubeText(text, { tone: 'amber', decorative: true });
    heading.setAttribute('aria-label', text);
    heading.replaceChildren(tube.element);
    heading.dataset.sign = 'tube';
    run(heading, tube);
  });
}

function run(heading: HTMLElement, tube: TubeText) {
  const wall = heading.closest<HTMLElement>('.collection');
  /** Sets the tubes, 0 dark to 1 on, and the light on the wall behind them. */
  const show = (level: number) => {
    tube.setSignal(level >= 1 ? null : [level * 100]);
    wall?.style.setProperty('--sign-level', level.toFixed(3));
  };
  if (reducedMotion() || !('IntersectionObserver' in window)) return show(1);

  show(0);
  const seen = new IntersectionObserver((entries) => {
    if (!entries.some((entry) => entry.isIntersecting)) return;
    seen.disconnect();
    const start = performance.now();
    const step = (now: number) => {
      // A frame's own time can lie a little before the moment it was asked for.
      const t = Math.min(1, Math.max(0, (now - start) / RISE));
      show(t * t * (3 - 2 * t));
      if (t < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  });
  seen.observe(heading);
}
