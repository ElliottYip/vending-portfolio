/** Small deterministic random source, so the desert looks the same every visit. */
export function seeded(seed: number) {
  return () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

const fade = (t: number) => t * t * (3 - 2 * t);

/** Value noise that repeats every `period` lattice cells. Returns 0 to 1. */
export function tileNoise(seed: number, period: number) {
  const rand = seeded(seed);
  const lattice = new Float32Array(period * period);
  for (let i = 0; i < lattice.length; i++) lattice[i] = rand();
  return (x: number, y: number) => {
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    const fx = fade(x - xi);
    const fy = fade(y - yi);
    // The four corners of the cell, wrapped round. This is asked for some millions
    // of times as the page starts: each wrap is worked out once, not once a corner.
    const x0 = ((xi % period) + period) % period;
    const x1 = x0 + 1 === period ? 0 : x0 + 1;
    const y0 = (((yi % period) + period) % period) * period;
    const y1 = y0 + period === lattice.length ? 0 : y0 + period;
    const a = lattice[y0 + x0];
    const b = lattice[y0 + x1];
    const c = lattice[y1 + x0];
    const d = lattice[y1 + x1];
    return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
  };
}

/**
 * Layered noise over the unit square that tiles at its edges. `period` is the
 * number of cells of the coarsest layer. Returns roughly 0 to 1, centred on 0.5.
 */
export function tileFbm(seed: number, period: number, octaves: number, gain = 0.5) {
  const layers = Array.from({ length: octaves }, (_, o) => ({ noise: tileNoise(seed + o * 131, period << o), scale: period << o, amp: Math.pow(gain, o) }));
  const total = layers.reduce((s, l) => s + l.amp, 0);
  return (u: number, v: number) => {
    let sum = 0;
    for (const l of layers) sum += l.noise(u * l.scale, v * l.scale) * l.amp;
    return sum / total;
  };
}

export const smoothstep = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
