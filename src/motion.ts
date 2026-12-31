export const clamp = (v: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));
export const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
export const smooth = (k: number) => {
  k = clamp(k);
  return k * k * (3 - 2 * k);
};
export const easeInQuad = (k: number) => k * k;
export const easeOutCubic = (k: number) => 1 - Math.pow(1 - k, 3);
export const easeInOutCubic = (k: number) => (k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2);
/** Frame-rate independent approach of `a` toward `b`. */
export const damp = (a: number, b: number, rate: number, dt: number) => lerp(a, b, 1 - Math.exp(-rate * dt));

const query = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;
export const reducedMotion = () => !!query?.matches;
export const onReducedMotionChange = (fn: () => void) => query?.addEventListener('change', fn);

type Step = (dt: number) => boolean;

/** Runs time-based steps from the render loop, so nothing animates while the loop is paused. */
export class Animator {
  private steps = new Set<Step>();

  get busy() {
    return this.steps.size > 0;
  }

  /** Speed of everything it runs. Tests slow it down to look at single frames. */
  rate = 1;

  tick(dt: number) {
    for (const step of [...this.steps]) {
      if (!step(dt * this.rate)) this.steps.delete(step);
    }
  }

  /** Calls `update(k)` with k from 0 to 1 over `seconds`. */
  tween(seconds: number, update: (k: number) => void, ease: (k: number) => number = (k) => k) {
    return new Promise<void>((resolve) => {
      if (seconds <= 0) {
        update(ease(1));
        resolve();
        return;
      }
      let time = 0;
      this.steps.add((dt) => {
        time += dt;
        const k = clamp(time / seconds);
        update(ease(k));
        if (k < 1) return true;
        resolve();
        return false;
      });
    });
  }

  /** Calls `update(elapsed)` every frame until it returns false. */
  run(update: (elapsed: number, dt: number) => boolean) {
    return new Promise<void>((resolve) => {
      let time = 0;
      this.steps.add((dt) => {
        time += dt;
        if (update(time, dt)) return true;
        resolve();
        return false;
      });
    });
  }

  wait(seconds: number) {
    return this.tween(seconds, () => {});
  }
}
