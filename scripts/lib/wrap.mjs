// The measures of a can's print, shared by what draws it (scripts/make-labels.mjs),
// what checks it (scripts/check-dist.mjs) and the page (src/three/print.ts has
// the same numbers in metres).

/** The artwork: all the way round the can, one unit a tenth of a millimetre. `front` is the middle of the side the can shows. */
export const WRAP = { width: 2262, height: 1370, front: 565.5 };
/**
 * The part of the print on the can's upright wall, which comes off when the
 * can is opened: from 13 mm under the top of the print to 14 mm above its
 * bottom, the height of the sleeve in public/models/can.glb.
 */
export const BAND = { top: 130, bottom: 1230 };
/** The print as the held can wears it, and as the cans on the shelf do. */
export const PRINT = { width: 1440, height: 872 };
export const THUMB = { width: 432, height: 262 };
/**
 * The band laid flat, on bright silver: the can's metal as a flat sheet shows
 * it, lighter towards the lamp and falling off gently to both ends. `silver`
 * is that fall, as places across the sheet and the colour at each.
 */
export const FLAT = {
  width: 1440,
  height: 700,
  silver: [
    [0, '#c9ccd0'],
    [0.3, '#e6e8ea'],
    [0.62, '#d2d5d8'],
    [1, '#c2c5c9'],
  ],
};
/** Silver ink, for a can printed silver all over (src/three/print.ts lights this one colour as silver, not as flat print). */
export const SILVER_INK = '#9a9da0';
