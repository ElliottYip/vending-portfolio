/**
 * Where the machine stands, and what on its front gives light: the numbers the
 * sand at its feet is worked out from (contact.ts, and the light pool in
 * ground.ts). Metres; x across, y up, z towards the eye, the front face at z = 0.
 *
 * If the cabinet changes width, these change and nothing else here needs to.
 * They are the cabinet as narrowed to 1.26 m.
 */
export const STAND = {
  /** Half the width of the body. */
  half: 0.63,
  /** The front and back faces. */
  front: 0,
  back: -0.77,
  /** The four feet: how far out, how far back, how thick. */
  foot: { x: 0.54, front: -0.06, back: -0.7, r: 0.056 },
  /** The underside of the plinth, and how far its front stands proud of the body. */
  under: 0.057,
  proud: 0.026,
  /** The lit window: its span, and the height its light is taken to come from. */
  window: { x0: -0.565, x1: 0.145, y: 0.95 },
  /** The pickup bay: half its opening, the flap at its back, the tube under its top lip. */
  bay: { half: 0.495, y0: 0.325, y1: 0.48, flap: -0.11, lamp: 0.43 },
  /** The sign's face. */
  sign: { half: 0.54, y: 1.79 },
  /** The screen's bezel, for its glint in standing water. */
  screen: { x0: 0.2, x1: 0.56 },
} as const;

/** A number written into shader source. */
export const glsl = (n: number) => (Number.isInteger(n) ? n.toFixed(1) : String(n));
