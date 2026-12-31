import { seeded, smoothstep, tileFbm } from './noise';

/**
 * The pixels of every texture the desert uses. Nothing is downloaded and all
 * of them tile. This file has no part of the 3D library in it, so it can run
 * on a background thread: see textures.worker.ts.
 */

const byte = (v: number) => Math.max(0, Math.min(255, Math.round(v * 255)));

/**
 * Packs a height field (metres, over a square `world` metres wide) as
 * RG = x and z of the unit surface normal, B and A = two extra channels.
 */
function packNormals(height: Float32Array, size: number, world: number, b: (i: number) => number, a: (i: number) => number) {
  const out = new Uint8Array(size * size * 4);
  const texel = world / size;
  const at = (x: number, y: number) => height[((y + size) % size) * size + ((x + size) % size)];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (at(x + 1, y) - at(x - 1, y)) / (2 * texel);
      const dz = (at(x, y + 1) - at(x, y - 1)) / (2 * texel);
      const inv = 1 / Math.hypot(dx, 1, dz);
      const i = y * size + x;
      out[i * 4] = byte(0.5 - dx * inv * 0.5);
      out[i * 4 + 1] = byte(0.5 - dz * inv * 0.5);
      out[i * 4 + 2] = byte(b(i));
      out[i * 4 + 3] = byte(a(i));
    }
  }
  return out;
}

/** Width in metres of one repeat of the sand texture. */
export const SAND_TILE = 2;
/** Width in metres of one repeat of the cracked-ground texture. */
export const PAN_TILE = 2.3;
/** Width in metres of one repeat of the large-scale map. */
export const MACRO_TILE = 48;

/**
 * Loose sand: wind ripples in patches, and grain.
 * RG normal, B height (0 to 1), A a different value for every grain.
 */
export function sandPixels(size: number) {
  const warp = tileFbm(301, 3, 3);
  const zone = tileFbm(302, 2, 3);
  const body = tileFbm(303, 4, 4);
  const grain = tileFbm(304, 48, 2);
  const height = new Float32Array(size * size);
  const shade = new Float32Array(size * size);
  const speck = new Float32Array(size * size);
  const rand = seeded(305);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const v = y / size;
      // Whole numbers of ridges across the tile, so the pattern closes on itself.
      const phase = v * 15 + u * 2 + warp(u, v) * 2.2;
      const crest = Math.pow(0.5 + 0.5 * Math.sin(phase * Math.PI * 2), 1.7);
      const strength = smoothstep(0.38, 0.62, zone(u, v));
      const h = crest * 0.011 * strength + (body(u, v) - 0.5) * 0.03 + (grain(u, v) - 0.5) * 0.0028;
      height[y * size + x] = h;
      speck[y * size + x] = rand();
      shade[y * size + x] = 0.5 + (body(u, v) - 0.5) * 1.2 + (crest - 0.4) * 0.35 * strength;
    }
  }
  return packNormals(height, size, SAND_TILE, (i) => shade[i], (i) => speck[i]);
}

/**
 * Dried mud: plates with curled edges and the cracks between them.
 * RG normal, B crack, A tone of each plate.
 */
export function panPixels(size: number) {
  const cells = 8;
  const rand = seeded(311);
  const px = new Float32Array(cells * cells);
  const py = new Float32Array(cells * cells);
  const tone = new Float32Array(cells * cells);
  for (let i = 0; i < cells * cells; i++) {
    px[i] = 0.15 + rand() * 0.7;
    py[i] = 0.15 + rand() * 0.7;
    tone[i] = rand();
  }
  const wobble = tileFbm(312, 6, 3);
  const fine = tileFbm(313, 40, 2);
  const height = new Float32Array(size * size);
  const crack = new Float32Array(size * size);
  const plate = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const v = y / size;
      // Bend the lookup a little, so the cracks are not straight.
      const gx = (u + (wobble(u, v) - 0.5) * 0.05) * cells;
      const gy = (v + (wobble(v + 0.37, u) - 0.5) * 0.05) * cells;
      const cx = Math.floor(gx);
      const cy = Math.floor(gy);
      let f1 = 9;
      let f2 = 9;
      let nearest = 0;
      for (let oy = -1; oy <= 1; oy++) {
        for (let ox = -1; ox <= 1; ox++) {
          const id = (((cy + oy) % cells) + cells) % cells * cells + ((((cx + ox) % cells) + cells) % cells);
          const d = Math.hypot(cx + ox + px[id] - gx, cy + oy + py[id] - gy);
          if (d < f1) {
            f2 = f1;
            f1 = d;
            nearest = id;
          } else if (d < f2) f2 = d;
        }
      }
      const edge = f2 - f1;
      const c = 1 - smoothstep(0.012, 0.07, edge);
      const i = y * size + x;
      crack[i] = c;
      plate[i] = tone[nearest];
      // Plates dish slightly: the rim stands a few millimetres above the middle.
      height[i] = -c * 0.014 + (1 - smoothstep(0.05, 0.5, edge)) * 0.005 + (fine(u, v) - 0.5) * 0.0016;
    }
  }
  return packNormals(height, size, PAN_TILE, (i) => crack[i], (i) => plate[i]);
}

/**
 * Three unrelated slow fields over a 48 m tile. The ground reads them as
 * R water, G where the hard ground shows, B tone. Sky and blown sand reuse
 * them as plain noise.
 */
export function macroPixels(size: number) {
  const water = tileFbm(321, 7, 4);
  const pan = tileFbm(322, 5, 4);
  const toneField = tileFbm(323, 9, 4);
  const extra = tileFbm(324, 16, 3);
  const out = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const v = y / size;
      const i = (y * size + x) * 4;
      out[i] = byte(0.5 + (water(u, v) - 0.5) * 1.9);
      out[i + 1] = byte(0.5 + (pan(u, v) - 0.5) * 1.9);
      out[i + 2] = byte(0.5 + (toneField(u, v) - 0.5) * 1.9);
      out[i + 3] = byte(0.5 + (extra(u, v) - 0.5) * 1.9);
    }
  }
  return out;
}

export interface DesertPixels {
  sand: Uint8Array;
  pan: Uint8Array;
  macro: Uint8Array;
}

/** `detail` is the width of the sand and ground textures, `macro` that of the large-scale map. */
export function desertPixels(detail: number, macro: number): DesertPixels {
  return { sand: sandPixels(detail), pan: panPixels(detail), macro: macroPixels(macro) };
}
