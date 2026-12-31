import { seeded, smoothstep, tileFbm } from './noise';
import { STAND } from './stand';

/**
 * Where the machine meets the sand: the numbers the sheet of sand at its feet
 * is laid out from, and the pixels of the pictures that lie on it (contact.ts).
 * Like pixels.ts, this file has no part of the 3D library in it, so the
 * pictures can be worked out on a background thread: see contact.worker.ts.
 * On the page's own thread they held the first picture back by most of a second.
 */

/** The cabinet's footprint, metres. */
export const BASE = { x: STAND.half, back: STAND.back, front: STAND.front };
/** Its four feet and their radius. */
export const FEET: [number, number][] = [
  [-STAND.foot.x, STAND.foot.front],
  [STAND.foot.x, STAND.foot.front],
  [-STAND.foot.x, STAND.foot.back],
  [STAND.foot.x, STAND.foot.back],
];
export const FOOT = STAND.foot.r;
/** Underside of the plinth: the sand never stands higher than this under it. */
export const UNDER = STAND.under - 0.007;
/** The sheet. */
export const SHEET = { x0: -STAND.half - 1.0, x1: STAND.half + 1.2, z0: STAND.back - 0.65, z1: STAND.front + 1.5, step: 0.0155 };

/** Distance from the footprint; 0 inside it. */
export function outside(x: number, z: number) {
  const dx = Math.max(Math.abs(x) - BASE.x, 0);
  const dz = Math.max(BASE.back - z, z - BASE.front, 0);
  return Math.hypot(dx, dz);
}

/** The pebbles by the feet: where, and how big. Placed from the feet, so they move with them. */
export const PEBBLES: [number, number, number][] = [
  [-STAND.foot.x + 0.13, STAND.front + 0.07, 0.013],
  [-STAND.half - 0.07, STAND.front + 0.05, 0.009],
  [STAND.foot.x - 0.16, STAND.front + 0.11, 0.01],
  [STAND.foot.x - 0.3, STAND.front + 0.19, 0.007],
  [-0.16, STAND.front + 0.24, 0.011],
  [STAND.half + 0.21, STAND.front - 0.1, 0.016],
];

/** The shadow is a square picture this many pixels wide. */
export const SHADOW_SIZE = 1024;
/** The film of dust on a face of the plinth. */
export const DUST_SIZE = { width: 1024, height: 128 };
/** One film for the front and one for each side (-1, 1). */
export const DUST_SEEDS = { front: 721, side: (side: number) => 723 + side };

/** A foot's shadow is gone, to less than this, further from it than `FOOT_REACH`. */
const FOOT_REACH = 0.6;
const FOOT_LEAST = 0.55 * Math.exp(-FOOT_REACH / 0.045);

/**
 * The shadow, looking straight down on the sheet: black, with how dark in
 * alpha. Worked out once. RGBA, `SHADOW_SIZE` square.
 *
 * Every pixel comes out as it would from the plain sum over four feet and six
 * pebbles: a foot or a pebble is only left out where what it would add is
 * known to be less than what is there already.
 */
export function shadowPixels() {
  const size = SHADOW_SIZE;
  const data = new Uint8ClampedArray(size * size * 4);
  const grain = tileFbm(711, 40, 2);
  const lampX = (STAND.window.x0 + STAND.window.x1) / 2;
  // Each pebble's own shadow, thrown away from the window; behind the front there is no lamp and it is only a dark rim.
  const pebbles = PEBBLES.map(([px, pz, ps]) => {
    const ox = px - lampX;
    const oz = pz - BASE.front;
    const far = Math.hypot(ox, oz) || 1;
    const lit = pz > BASE.front;
    const long = lit ? Math.min(ps * 3.2, (ps * 1.6 * far) / STAND.window.y + ps * 0.6) : ps * 0.5;
    // Further from the pebble than this, along or across, it throws nothing (`reach` below is 1 or more).
    const box = Math.hypot(ps * 1.15, Math.max(ps * 1.25, ps + long)) * 1.01 + 1e-6;
    return { px, pz, ps, ox, oz, far, long, box };
  });
  const xs = new Float64Array(size);
  for (let i = 0; i < size; i++) xs[i] = SHEET.x0 + ((SHEET.x1 - SHEET.x0) * (i + 0.5)) / size;
  for (let j = 0; j < size; j++) {
    const z = SHEET.z0 + ((SHEET.z1 - SHEET.z0) * (j + 0.5)) / size;
    // 1 beside and behind the cabinet, 0 in front of it.
    const round = smoothstep(BASE.front + 0.12, BASE.front - 0.1, z);
    // How dark it is right under the plinth's edge. The front is open to the lamps' light off the sand.
    const edge = 0.58 + 0.39 * round;
    for (let i = 0; i < size; i++) {
      const x = xs[i];
      const d = outside(x, z);
      let dark: number;
      if (d === 0) {
        // The gap under the plinth: dim at its mouth, darker the further in.
        const inside = Math.min(BASE.x - Math.abs(x), z - BASE.back, BASE.front - z);
        dark = edge + (0.97 - edge) * smoothstep(0.0, 0.16, inside);
      } else {
        // In front, where the lamps are: a narrow dark line under the plinth's edge, and little more.
        const ahead = 0.43 * Math.exp(-d / 0.028) + 0.15 * Math.exp(-d / 0.08);
        // Beside and behind there is only the sky, and the cabinet hides a good part of it: a broad soft shadow.
        const beside = 0.37 * Math.exp(-d / 0.03) + 0.6 * Math.exp(-d / 0.42);
        dark = ahead + (beside - ahead) * round;
        // The lamps are on the front, so the cabinet's own shadow lies deepest behind it.
        if (z < BASE.back) dark += 0.3 * Math.exp(-(BASE.back - z) / 0.6) * smoothstep(BASE.x + 0.5, BASE.x - 0.1, Math.abs(x));
      }
      for (const [fx, fz] of FEET) {
        const r = Math.hypot(x - fx, z - fz) - FOOT;
        if (r > FOOT_REACH && dark > FOOT_LEAST) continue;
        // Blackest where the foot goes into the sand, and gone within a few centimetres.
        dark = Math.max(dark, 0.97 * Math.exp(-Math.max(r, 0) / 0.014), 0.55 * Math.exp(-Math.max(r, 0) / 0.045));
      }
      for (const p of pebbles) {
        if (Math.abs(x - p.px) > p.box || Math.abs(z - p.pz) > p.box) continue;
        const u = ((x - p.px) * p.ox + (z - p.pz) * p.oz) / p.far;
        const v = ((x - p.px) * -p.oz + (z - p.pz) * p.ox) / p.far;
        const along = u < 0 ? -u / (p.ps * 1.25) : u / (p.ps + p.long);
        const reach = Math.max(Math.abs(v) / (p.ps * 1.15), along);
        dark = Math.max(dark, 0.8 * smoothstep(1.0, 0.45, reach));
      }
      dark *= 0.94 + 0.12 * grain(i / size, j / size);
      data[(j * size + i) * 4 + 3] = Math.max(0, Math.min(255, Math.round(dark * 255)));
    }
  }
  return data;
}

/**
 * Sand and dust lying on an upright face: one unbroken film along the foot of
 * it, reaching higher here and lower there, thinning upwards to nothing.
 * RGBA, `DUST_SIZE`.
 */
export function dustPixels(seed: number) {
  const w = DUST_SIZE.width;
  const h = DUST_SIZE.height;
  const data = new Uint8ClampedArray(w * h * 4);
  const reach = tileFbm(seed, 9, 4);
  const fine = tileFbm(seed + 1, 90, 2);
  const speck = seeded(seed + 2);
  // How high the film reaches, and its tone, are the same all the way up a column.
  const tops = new Float64Array(w);
  const tones = new Float64Array(w);
  for (let i = 0; i < w; i++) {
    tops[i] = 0.06 + 0.9 * reach(i / w, 0.3) ** 1.8;
    tones[i] = 0.85 + 0.3 * fine((i / w) * 0.5 + 0.3, 0.7);
  }
  for (let j = 0; j < h; j++) {
    // 0 at the foot of the face, 1 at the top of the picture.
    const up = 1 - (j + 0.5) / h;
    for (let i = 0; i < w; i++) {
      const top = tops[i];
      let a = smoothstep(top, top * 0.12, up) ** 1.5;
      a *= 0.7 + 0.5 * fine(i / w, (j / h) * 0.12);
      // Grains thrown a little higher than the film.
      if (up < top * 1.5 && speck() < 0.02) a += 0.2;
      const k = (j * w + i) * 4;
      const tone = tones[i];
      data[k] = 196 * tone;
      data[k + 1] = 188 * tone;
      data[k + 2] = 176 * tone;
      data[k + 3] = Math.max(0, Math.min(255, a * 0.42 * 255));
    }
  }
  return data;
}

export interface ContactPixels {
  shadow: Uint8ClampedArray;
  dustFront: Uint8ClampedArray;
  dustLeft: Uint8ClampedArray;
  dustRight: Uint8ClampedArray;
}

export function contactPixels(): ContactPixels {
  return { shadow: shadowPixels(), dustFront: dustPixels(DUST_SEEDS.front), dustLeft: dustPixels(DUST_SEEDS.side(-1)), dustRight: dustPixels(DUST_SEEDS.side(1)) };
}
