import type { Signal } from './tube-text';

/**
 * How a row of old neon tubes comes on, written out as numbers: for each
 * moment (24 a second) the current in each of twelve stretches along the
 * caption, 0 for dark to about 100 for fully on.
 *
 * Nothing here is recorded. `strike` below makes the whole sequence from a
 * handful of rules about how such tubes behave, with a fixed seed, so it is
 * the same on every visit:
 *   - the stretches do not come on in order, or together: each has its own
 *     moment, a few early, most in a cluster, one or two late;
 *   - a tube does not switch on. It jumps to about two thirds, falls back,
 *     tries again once or twice, and then climbs the rest of the way;
 *   - once on it is not quite still: the whole row breathes by a per cent or
 *     two, and now and then one stretch dips for a few frames and recovers.
 *
 * The 3D sign (src/three/sign.ts) plays it softened while the sign catches on
 * a first visit, and borrows the single dips for tubes that are losing power.
 * To change the rhythm, change the numbers in `RHYTHM` and in `catching`.
 */

/** Samples per second. */
const RATE = 24;
/** Milliseconds per sample. */
export const frameDuration = 1000 / RATE;

const RHYTHM = {
  /** Stretches along the caption, and how long the whole sequence is, in samples. */
  columns: 12,
  length: 132,
  /** When a stretch first tries, in samples: most between the first two numbers, a late one up to the third. */
  first: [4, 34, 52],
  /** How many times it tries before it holds, and how long each try and each gap lasts. */
  tries: [1, 3],
  tryFor: [2, 5],
  gapFor: [1, 4],
  /** Where a try reaches, and where it falls back to between tries. */
  reach: [55, 88],
  fall: [0, 28],
  /** Samples to climb from the last try to full. */
  climb: [3, 9],
  /** The breathing of the whole row once on, and the small unevenness of each stretch. */
  breath: 1.6,
  grain: 1.2,
  /** Single dips after a stretch is on: how many in all, how deep, how long down and how long back. */
  dips: 9,
  dipTo: [28, 56],
  dipDown: [1, 3],
  dipUp: [2, 6],
};

/** A repeatable source of numbers from 0 to 1. */
function seeded(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The whole sequence: `length` rows of `columns` numbers. */
function strike(seed: number, R: typeof RHYTHM): Signal[] {
  const random = seeded(seed);
  const between = ([from, to]: number[]) => from + (to - from) * random();
  const whole = (range: number[]) => Math.round(between(range));
  const rows: number[][] = Array.from({ length: R.length }, () => new Array<number>(R.columns).fill(0));
  /** The sample from which each stretch is steadily on. */
  const onAt: number[] = [];

  for (let column = 0; column < R.columns; column++) {
    // One or two stretches in twelve are late.
    let at = random() < 0.15 ? whole([R.first[1], R.first[2]]) : whole([R.first[0], R.first[1]]);
    const trace = rows.map(() => 0);
    const tries = whole(R.tries);
    let level = 0;
    for (let n = 0; n < tries; n++) {
      const reach = between(R.reach);
      const lasts = whole(R.tryFor);
      for (let i = 0; i < lasts && at < R.length; i++) trace[at++] = reach + (random() - 0.5) * 8;
      const fall = between(R.fall);
      const gap = whole(R.gapFor);
      for (let i = 0; i < gap && at < R.length; i++) trace[at++] = fall;
      level = fall;
    }
    const climb = whole(R.climb);
    for (let i = 1; i <= climb && at < R.length; i++) {
      // Quick at first, slow to arrive.
      const u = i / climb;
      trace[at++] = level + (100 - level) * (1 - (1 - u) * (1 - u));
    }
    onAt[column] = at;
    for (; at < R.length; at++) trace[at] = 100;
    trace.forEach((value, i) => (rows[i][column] = value));
  }

  // Single dips, each on one stretch that has been on for a while.
  for (let n = 0; n < R.dips; n++) {
    const column = Math.floor(random() * R.columns);
    const down = whole(R.dipDown);
    const up = whole(R.dipUp);
    const from = Math.round(onAt[column] + 6 + random() * Math.max(1, R.length - onAt[column] - down - up - 10));
    if (from + down + up >= R.length - 2) continue;
    // Not on top of another dip of the same stretch.
    if (rows.slice(from - 2, from + down + up + 2).some((row) => row[column] < 97)) continue;
    const to = between(R.dipTo);
    for (let i = 0; i < down; i++) rows[from + i][column] = 100 + ((to - 100) * (i + 1)) / down;
    for (let i = 1; i <= up; i++) {
      const u = i / up;
      rows[from + down + i - 1][column] = to + (100 - to) * (1 - (1 - u) * (1 - u));
    }
  }

  // The breathing of the row and the grain of each stretch, on whatever is fully on.
  const phase = random() * Math.PI * 2;
  return rows.map((row, i) =>
    row.map((value) => {
      if (value < 99.5) return Math.max(0, Math.round(value));
      const breath = Math.sin(i * 0.19 + phase) * R.breath + Math.sin(i * 0.47 + phase * 2) * R.breath * 0.4;
      return Math.round(100 + breath + (random() - 0.5) * 2 * R.grain);
    }),
  );
}

/**
 * The sequence the sign catches to: the same rules played quickly, a little
 * over a second from dark to steadily on, so nobody waits for the page.
 */
export const catching: Signal[] = strike(20261231, {
  ...RHYTHM,
  length: 28,
  first: [1, 9, 15],
  tries: [1, 2],
  tryFor: [1, 3],
  gapFor: [1, 2],
  climb: [2, 5],
  dips: 0,
});

/** A longer, unhurried run of the same tubes. The sign takes its single dips from this one. */
export const flickers: Signal[] = strike(20270101, RHYTHM);

/** Seconds to samples. */
export const toFrame = (seconds: number) => (seconds * 1000) / frameDuration;
/** Samples to seconds. */
export const toSeconds = (frames: number) => (frames * frameDuration) / 1000;
