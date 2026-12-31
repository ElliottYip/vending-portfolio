/**
 * A lamp with a fault. Most of the time its value is 1. Every so often, at an
 * irregular interval, it stutters: a dip, sometimes a second one, sometimes a
 * half-beat of near darkness, then steady again.
 *
 * Each stutter has at most three changes of brightness within a second, and
 * they are eased, not stepped. Nothing here needs a frame while the lamp is
 * steady: `update` only counts down, and reports true during a stutter.
 */
export class Flicker {
  /** Current brightness, 0 to 1. */
  value = 1;
  /** Counts stutters, starting at 1. Changes each time one begins. */
  event = 0;
  private wait: number;
  private time = 0;
  private keys: [number, number][] | null = null;
  private seed: number;

  constructor(
    private minGap: number,
    private maxGap: number,
    seed: number,
  ) {
    this.seed = seed;
    this.wait = this.gap();
  }

  private random() {
    this.seed = (this.seed * 1664525 + 1013904223) >>> 0;
    return this.seed / 4294967296;
  }

  private gap() {
    return this.minGap + this.random() * (this.maxGap - this.minGap);
  }

  /** Times in seconds and the brightness to move to from each. */
  private pattern(): [number, number][] {
    const r = this.random();
    // A single shiver.
    if (r < 0.45) return [[0, 0.55 + this.random() * 0.2], [0.14, 1]];
    // Two shivers, a second apart: four changes, never more than three in any one second.
    if (r < 0.8) return [[0, 0.5], [0.16, 0.95], [1.02, 0.62], [1.2, 1]];
    // Half a beat nearly out, then it catches again.
    return [[0, 0.18], [0.42 + this.random() * 0.2, 1]];
  }

  /**
   * Holds the lamp steady, for as long as this is called in place of `update`:
   * a stutter under way is let go of and the lamp comes back up to full, and
   * the wait for the next one starts over. Returns true while it is changing.
   */
  hold(dt: number) {
    if (this.keys) {
      this.keys = null;
      this.wait = this.gap();
    }
    if (this.value === 1) return false;
    this.value += (1 - this.value) * (1 - Math.exp(-dt * 38));
    if (this.value > 0.995) this.value = 1;
    return true;
  }

  /** Advances the lamp. Returns true while it is changing. */
  update(dt: number) {
    if (!this.keys) {
      this.wait -= dt;
      if (this.wait > 0) return false;
      this.keys = this.pattern();
      this.time = 0;
      this.event++;
    }
    this.time += dt;
    let target = 1;
    for (const [at, level] of this.keys) if (this.time >= at) target = level;
    // Eased towards each level: a tube does not switch like a diode.
    this.value += (target - this.value) * (1 - Math.exp(-dt * 38));
    const last = this.keys[this.keys.length - 1][0];
    if (this.time > last + 0.22) {
      this.value = 1;
      this.keys = null;
      this.wait = this.gap();
    }
    return true;
  }
}
