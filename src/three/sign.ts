import {
  BufferAttribute,
  BufferGeometry,
  Color,
  CustomBlending,
  Group,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  OneFactor,
  OneMinusSrcAlphaFactor,
  PerspectiveCamera,
  ShaderMaterial,
  ShapeUtils,
  Vector4,
  SrcAlphaFactor,
  Vector2,
  Vector3,
  ZeroFactor,
  type Material,
} from 'three';
import { clamp, lerp, smooth } from '../motion';
import outlines from '../neon/assets/outlines.json';
import { catching, flickers, toFrame, toSeconds } from '../neon/tube-timing';
import { FAR_AZIMUTH, MACHINE, applyPose, makePose, walkPose } from './camera';
import { GROUND_DECLARATIONS, GROUND_SURFACE, type GroundTextures } from './desert/ground';

/**
 * The neon sign that stands in the sand beside the walk: two lines of amber
 * tubes, the name and what this page is, on a thin metal frame with its legs
 * in the sand and a cable running off toward the machine.
 *
 * It is a real thing in the scene. The tubes are bent along the outlines of
 * the tube font (src/neon/assets/outlines.json, made from an open font by
 * scripts/make-outlines.mjs); the faces of the letters are dark glass; the
 * light of each stretch of tube falls on the sand in front of it and on the
 * frame behind it.
 *
 * What the tubes do:
 *   - On a first visit they catch, to the rhythm written in
 *     src/neon/tube-timing.ts, softened. After that they are on the way an old sign that
 *     still works is on: see `FLICKER`.
 *   - As the visitor walks up, the sign runs out of power. Each stretch of
 *     tube has its own point along the walk where its voltage starts to
 *     sag, and its own pace, laid out in patches; the colour deepens from
 *     amber through dark orange to a brown ember before it is out. Where
 *     that stands is a pure function of the position along the walk, so
 *     walking back retraces it. Half-lit tubes also sag and struggle back a
 *     little, in time.
 *   - With reduced motion nothing happens in time: no catch, no dips.
 *
 * Once it has slid out of the picture it is hidden and costs nothing.
 */

// ---- the sign, in metres ----

/** Height of the name's em square. */
const EM = 0.62;
/** The second line is set at this share of the first. */
const SMALL = 0.5;
/** Extra space after every letter, and between words, in em of the line. */
const TRACKING = 0.035;
const WORD_GAP = 0.34;
/** Offsets for pairs that would otherwise gape, as in src/neon/tube-text.ts. */
const PAIRS: Record<string, number> = {};
/** Baseline of the lower line above the sand, and the clear space between the lines in em. */
const FOOT = 0.22;
const LINE_GAP = 0.27;
/** Radius of a tube as a share of its line's em. */
const TUBE = 0.0095;
/** The longest straight piece a tube is drawn in, in em of its line: short enough to shade along it. */
const STEP = 0.04;
/**
 * Everything above is the sign at its drawing size; it is built this much
 * larger. It stands 0.618 of the machine's height: small beside it, with the
 * dark left open around the two. On a phone the far view is narrower and the
 * second line would not read at that size, so there it is larger.
 */
const SCALE = 1.125;
const SCALE_NARROW = 1.365;
/**
 * Where it stands, in the machine's own terms (the machine is at the origin,
 * facing +z): its near end this far to the machine's right (less on a phone,
 * where there is less room), on the line of the
 * machine's front, so the two meet at a corner and share a ground line. It
 * faces the visitor at the start of the walk, and from there runs back and
 * away from the machine. It is a thing standing there: it does not turn with
 * the camera.
 */
const BESIDE = { x: 5.85, xNarrow: 3.5, z: 0, yaw: FAR_AZIMUTH };
/** Clear pixels kept either side of the machine and the sign together, in a window they would otherwise not fit. */
const EDGE = 16;
/** The share of the picture's width the machine stands at in the far view; the sign ends at the mirror of it. */
const GOLDEN = 0.382;
/** However wide the window, the sign is out of the scene by this far along the walk: the front view has no sign in it. */
const LATEST = 0.8;
/** The sign runs out of power over at least this much scrolling, in CSS pixels. See `place`. */
const FADE_PIXELS = 560;
/** Scroll distance of the whole walk in window heights, as in src/main.ts. */
const WALK_HEIGHTS = 3;

// ---- its light ----

/**
 * How bright the whole sign is: tubes, halo, light on the sand and on the frame
 * all follow this one number. 1 is the dimmest look tried, 2.15 the brightest.
 */
const GAIN = 1.2;
/**
 * The colour of the gas at full power, linear. The one place to change it:
 * the tubes, their glow, and their light on the sand and the frame all follow.
 * Brighter tubes read yellower after tone mapping; the green is held back to keep the hue.
 */
const TUBE_COLOUR: [number, number, number] = [1, 0.17 * GAIN ** -0.26, 0.035];
/** How bright a tube at full power is drawn. The scene's own exposure and tone mapping take it from there. */
const FULL = 0.35 * GAIN;
/**
 * A tube as its voltage falls: [voltage, brightness, how far the colour has
 * deepened toward a dull red]. Full, sagging, half, an ember, nothing.
 */
const RAMP: [number, number, number][] = [
  [0, 0, 1],
  [0.12, 0.035, 0.85],
  [0.3, 0.15, 0.6],
  [0.6, 0.45, 0.3],
  [1, 1, 0],
];
/** The night air between the sign and the eye: it greys what is far off a little, as it does everything else out here. */
const HAZE = 0.008;
const HAZE_COLOUR = 'vec3( 0.004, 0.007, 0.014 )';
const HAZE_GLSL = `1.0 - exp( - ${(HAZE * HAZE).toFixed(8)} / ( gl_FragCoord.w * gl_FragCoord.w ) )`;
/** Glass with nothing in it. */
const GLASS = new Color(0.034, 0.023, 0.014);
/**
 * The light of the oldest stretch of tube as a share of the newest. On the
 * screen the difference is smaller than the number: at 0.55 the dimmest
 * stretch reads about a third darker than the brightest.
 */
const OLDEST = 0.55;
/** How strongly the tubes light the sand and the frame. */
const ON_SAND = 1.38;
const ON_FRAME = 0.03;
/** Stretches of the sign that light the ground separately. */
const STRETCHES = 8;

// ---- its timing, in seconds ----

const START = 0.3;
const IN = 0.9;
const CATCH_AT = START + 0.45;
/** How much of a drop in that rhythm is kept while the tubes catch. */
const DEPTH = 0.2;
const CATCH = catching;
/**
 * How strongly the steady sign lives: 0 is a sign that never changes, 1 as
 * tuned. It scales the two things below and nothing else.
 *
 * An old sign on one transformer, left on:
 *   - the tubes of a line swell together, slowly and without a beat, a few
 *     per cent to about an eighth below full (`SWELL`); the second line a
 *     moment after the first;
 *   - one stretch of one letter has a poor contact. Every several seconds it
 *     trembles for a moment: not off and on, but hanging somewhere between
 *     six and eight tenths, never the same twice, seldom much lower, and then
 *     climbing back (`TREMOR`). While it does, the rest of its line gives a
 *     little, as it would on a shared supply.
 * Nothing else flickers. All of it runs in continuous time.
 */
const FLICKER = 1;
const SWELL = {
  /** How far below full a line goes at the bottom of a swell. */
  depth: 0.12,
  /** Seconds of the three movements it is made of, slowest first, and how much of it each is. */
  periods: [3.1, 1.3, 0.56],
  shares: [0.5, 0.32, 0.18],
  /** How far behind the first line the second is, in seconds, and how much of its swell is its own. */
  lag: 0.35,
  own: 0.2,
  /** A line has to have changed by this much before a frame is drawn for it alone. */
  worthAFrame: 0.005,
};
const TREMOR = {
  /** Seconds between two: usually, now and then one straight after another, now and then a long calm. */
  every: [4, 10],
  again: 0.15,
  againAfter: [0.4, 1.1],
  calm: 0.12,
  calmFor: [12, 18],
  /** How long one lasts, and how long the tube takes to climb back after it. */
  lasts: [0.3, 1.2],
  recovers: [0.15, 0.4],
  /** Where the tube hangs, as a share of full, and how long it takes to move from one such place to the next. */
  to: [0.6, 0.8],
  moves: [0.3, 0.5],
  /** Now and then it goes this low once. */
  deep: 0.4,
  deepIn: 0.2,
  /** On top, it never holds still: a new nudge this far either way, every so many seconds. */
  nudge: 0.06,
  nudgeEvery: [0.02, 0.08],
  /** How much of its fall the rest of its line shares, and the most that can be. */
  shared: 0.15,
  sharedMost: 0.06,
};
/** What the swell takes off on average is given back, so that the sign is as bright over time as the one that was chosen. */
const LIFT = 0.977 / (1 - SWELL.depth * FLICKER * 0.5);
/** After a tube has sagged it is left alone for this long, in seconds. */
const QUIET = 1;
/** How quickly a tube follows what happens to it in time, while it catches or loses power. */
const EASE = 0.045;
/** While losing power: a half-lit stretch sags this far, this often. */
const SAG_TO = [0.5, 0.75];
const SAG_EVERY = [0.6, 1.5];

interface Glyph {
  a: number;
  c: number[][];
}
const GLYPHS = outlines.glyphs as Record<string, Glyph>;
const UNITS = outlines.unitsPerEm;

/** True when the tube font has every character of `text`. */
export const signCanSet = (text: string) => [...text.toUpperCase()].every((char) => char in GLYPHS);

/** A closed outline as points, curves flattened. Font units. */
function flatten(contour: number[]) {
  const count = contour.length / 3;
  const at = (i: number) => {
    const k = ((i % count) + count) % count;
    return { x: contour[k * 3], y: contour[k * 3 + 1], on: contour[k * 3 + 2] === 1 };
  };
  // Start from a point on the curve; two control points in a row imply one between them.
  let first = 0;
  while (first < count && !at(first).on) first++;
  const points: Vector2[] = [];
  const start = first < count ? at(first) : { x: (at(0).x + at(1).x) / 2, y: (at(0).y + at(1).y) / 2 };
  let from = new Vector2(start.x, start.y);
  points.push(from.clone());
  const base = first < count ? first : 0;
  for (let i = 1; i <= count; i++) {
    const p = at(base + i);
    if (p.on) {
      from = new Vector2(p.x, p.y);
      points.push(from.clone());
      continue;
    }
    const next = at(base + i + 1);
    const to = next.on ? new Vector2(next.x, next.y) : new Vector2((p.x + next.x) / 2, (p.y + next.y) / 2);
    const steps = 6;
    for (let s = 1; s <= steps; s++) {
      const t = s / steps;
      const u = 1 - t;
      points.push(new Vector2(u * u * from.x + 2 * u * t * p.x + t * t * to.x, u * u * from.y + 2 * u * t * p.y + t * t * to.y));
    }
    from = to;
    if (next.on) i++;
  }
  // Closed: the last point is the first again.
  if (points.length > 1 && points[points.length - 1].distanceTo(points[0]) < 0.5) points.pop();
  return points;
}

function area(points: Vector2[]) {
  let sum = 0;
  for (let i = 0; i < points.length; i++) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    sum += a.x * b.y - b.x * a.y;
  }
  return sum / 2;
}

function inside(point: Vector2, polygon: Vector2[]) {
  let within = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const a = polygon[i];
    const b = polygon[j];
    if (a.y > point.y !== b.y > point.y && point.x < ((b.x - a.x) * (point.y - a.y)) / (b.y - a.y) + a.x) within = !within;
  }
  return within;
}

/** A repeatable number from 0 to 1 for a pair of whole numbers. */
function hash(a: number, b: number) {
  let h = (Math.imul(a | 0, 374761393) + Math.imul(b | 0, 668265263)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Smooth repeatable noise over the face of the sign: what makes patches. */
function patch(x: number, y: number) {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = smooth(x - ix);
  const fy = smooth(y - iy);
  return lerp(lerp(hash(ix, iy), hash(ix + 1, iy), fx), lerp(hash(ix, iy + 1), hash(ix + 1, iy + 1), fx), fy);
}

/** One stretch of tube that has its own voltage. */
interface Piece {
  letter: number;
  /** Middle of the stretch on the face of the sign, metres. */
  x: number;
  y: number;
  /** How this tube burns at full power: no two are the same age, or quite the same colour. */
  tint: [number, number, number];
  /** Position along the walk, 0 to 1 of the sign's share of it, where it starts to sag, and how long that takes. */
  from: number;
  span: number;
}

interface Letter {
  /** Which line it is on: 0 the name, 1 below it. */
  line: number;
  /** 0 to 1 along its caption, for the catch. */
  progress: number;
  pieces: number[];
}

/** A tube, a box or a cable: a ring of `sides` swept along `path`. */
function sweep(path: Vector3[], radius: number, sides: number, positions: number[], index: number[]) {
  const base = positions.length / 3;
  const tangent = new Vector3();
  const side = new Vector3();
  const up = new Vector3();
  path.forEach((point, i) => {
    tangent.copy(path[Math.min(i + 1, path.length - 1)]).sub(path[Math.max(i - 1, 0)]).normalize();
    // Any direction that is not along the path will do to start the ring.
    side.set(Math.abs(tangent.y) > 0.9 ? 1 : 0, Math.abs(tangent.y) > 0.9 ? 0 : 1, 0).cross(tangent).normalize();
    up.copy(tangent).cross(side);
    for (let s = 0; s < sides; s++) {
      const a = ((s + 0.5) / sides) * Math.PI * 2;
      positions.push(
        point.x + (side.x * Math.cos(a) + up.x * Math.sin(a)) * radius,
        point.y + (side.y * Math.cos(a) + up.y * Math.sin(a)) * radius,
        point.z + (side.z * Math.cos(a) + up.z * Math.sin(a)) * radius,
      );
    }
    if (i === 0) return;
    for (let s = 0; s < sides; s++) {
      const a0 = base + (i - 1) * sides + s;
      const a1 = base + (i - 1) * sides + ((s + 1) % sides);
      const b0 = base + i * sides + s;
      const b1 = base + i * sides + ((s + 1) % sides);
      index.push(a0, a1, b0, a1, b1, b0);
    }
  });
}

/** A smooth line through `points`, `steps` to a span. */
function through(points: Vector3[], steps: number) {
  const out: Vector3[] = [];
  const at = (i: number) => points[clamp(i, 0, points.length - 1)];
  for (let i = 0; i < points.length - 1; i++) {
    for (let s = 0; s < steps; s++) {
      const t = s / steps;
      const [p0, p1, p2, p3] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
      const f = (a: number, b: number, c: number, d: number) =>
        0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t * t * t);
      out.push(new Vector3(f(p0.x, p1.x, p2.x, p3.x), f(p0.y, p1.y, p2.y, p3.y), f(p0.z, p1.z, p2.z, p3.z)));
    }
  }
  out.push(points[points.length - 1].clone());
  return out;
}

/**
 * In a very wide window the place the sign stands in never leaves the picture.
 * There it is taken away just before the front view by thinning out, pixel by
 * pixel, which needs no see-through materials.
 */
const LEAVING = 'if ( uLeave > 0.0 && fract( 52.9829189 * fract( dot( gl_FragCoord.xy, vec2( 0.06711056, 0.00583715 ) ) ) ) < uLeave ) discard;';
const leaves = (fragment: string) => 'uniform float uLeave;\n' + fragment.replace('#include <fog_fragment>', `${LEAVING}\n${HAZED}`);

/** In place of the scene's fog, which is thick enough to swallow anything this far off: the same air, thinner. */
const HAZED = `#include <fog_fragment>\ngl_FragColor.rgb = mix( gl_FragColor.rgb, ${HAZE_COLOUR}, ${HAZE_GLSL} );`;

const TUBE_VERTEX = /* glsl */ `
uniform vec4 uPiece[PIECES];
uniform vec2 uView;
uniform float uMinPx;
uniform float uHalo;
uniform float uScale;
attribute vec3 aStart;
attribute vec3 aEnd;
attribute vec4 aInfo;
varying vec2 vAt;
varying float vBurn;
varying vec3 vShape;
varying vec4 vLamp;
void main() {
  vec4 a = modelViewMatrix * vec4( aStart, 1.0 );
  vec4 b = modelViewMatrix * vec4( aEnd, 1.0 );
  // A stretch that crosses behind the eye is cut there; one wholly behind is not drawn.
  float near = - 0.08;
  if ( a.z > near && b.z > near ) { gl_Position = vec4( 2.0, 2.0, 2.0, 1.0 ); return; }
  if ( a.z > near ) a = mix( b, a, ( near - b.z ) / ( a.z - b.z ) );
  else if ( b.z > near ) b = mix( a, b, ( near - a.z ) / ( b.z - a.z ) );
  vec4 ca = projectionMatrix * a;
  vec4 cb = projectionMatrix * b;
  vec2 sa = ca.xy / ca.w * uView;
  vec2 sb = cb.xy / cb.w * uView;
  float len = length( sb - sa );
  vec2 dir = len > 0.001 ? ( sb - sa ) / len : vec2( 1.0, 0.0 );
  vec2 across = vec2( - dir.y, dir.x );
  vec4 c = position.x < 0.5 ? ca : cb;
  // Never thinner than a pixel or so: from far off a true tube would only shimmer.
  float r = max( aInfo.y * uScale * projectionMatrix[ 1 ][ 1 ] * uView.y / c.w, uMinPx );
  // The glow is the air around the tube, a hand's width of it, not an outline.
  float air = max( 0.075 * uScale * projectionMatrix[ 1 ][ 1 ] * uView.y / c.w, 3.0 );
  float reach = mix( r + 1.0, air, uHalo );
  vec2 off = ( dir * ( position.x * 2.0 - 1.0 ) + across * position.y ) * reach;
  gl_Position = vec4( c.xy + off / uView * c.w, c.z, c.w );
  vAt = vec2( position.x < 0.5 ? - reach : len + reach, position.y * reach );
  vShape = vec3( len, r, reach );
  vLamp = uPiece[ int( aInfo.x ) ];
  vBurn = mix( aInfo.z, aInfo.w, position.x );
}
`;

const TUBE_FRAGMENT = /* glsl */ `
uniform vec3 uGlass;
uniform float uLeave;
uniform float uHalo;
varying vec2 vAt;
varying vec3 vShape;
varying vec4 vLamp;
varying float vBurn;
void main() {
  float haze = ${HAZE_GLSL};
  float along = clamp( vAt.x, 0.0, vShape.x );
  float dist = length( vec2( vAt.x - along, vAt.y ) );
  if ( uHalo > 0.5 ) {
    // The glow around a lit tube. Stretches overlap, so each gives by its length.
    float fall = dist / vShape.z;
    float glow = exp( - fall * fall * 4.0 ) * min( vShape.x / vShape.z, 1.0 );
    gl_FragColor = vec4( vLamp.rgb * vBurn * glow * 0.19 * ( 1.0 - haze ), 0.0 );
    return;
  }
  float cover = clamp( vShape.y + 0.5 - dist, 0.0, 1.0 );
  if ( cover <= 0.0 ) discard;
  float x = dist / vShape.y;
  // As the voltage falls the light draws back to the middle of the tube.
  float width = mix( 0.4, 1.05, vLamp.a );
  // A tube a pixel wide has no middle to show.
  float core = mix( 1.0 - smoothstep( width * 0.45, width, x ), 1.0, clamp( 2.2 - vShape.y, 0.0, 1.0 ) * vLamp.a );
  gl_FragColor = vec4( mix( uGlass * ( 0.55 + 0.45 * x ) + vLamp.rgb * vBurn * core, ${HAZE_COLOUR}, haze ), cover * ( 1.0 - uLeave ) );
}
`;

const SAND_VERTEX = /* glsl */ `
varying vec3 vDesertPos;
varying vec3 vDesertNormal;
void main() {
  vDesertPos = ( modelMatrix * vec4( position, 1.0 ) ).xyz;
  vDesertNormal = normalize( mat3( modelMatrix ) * normal );
  // Exactly as the ground works it out, so the two lie in the same place to the last bit.
  gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );
}
`;

// The ground's own surface (src/three/desert/ground.ts), lit by the sign alone
// and added on top of it: the same ripples and cracks, so they show in the light.
const SAND_FRAGMENT = /* glsl */ `
${GROUND_DECLARATIONS}
uniform vec3 uLamp[ ${STRETCHES} ];
uniform vec3 uFrom[ ${STRETCHES} ];
uniform float uFog;
uniform vec3 uFront;
uniform vec4 uAround;
uniform float uSize;
void main() {
  // Drawn over the whole ground; all but the sand near the sign is dropped at once.
  vec2 away = vDesertPos.xz - uAround.xy;
  float far2 = dot( away, away ) / ( uAround.z * uAround.z );
  if ( far2 > 1.0 ) discard;
  vec4 diffuseColor = vec4( 1.0 );
  ${GROUND_SURFACE}
  vec3 toward = normalize( vDesertNormal + vec3( tilt.x, 0.0, tilt.y ) * 1.1 );
  vec3 light = vec3( 0.0 );
  for ( int i = 0; i < ${STRETCHES}; i ++ ) {
    // Measured in the sign's own size, so a larger sign throws a larger pool of the same brightness.
    vec3 to = ( uFrom[ i ] - vDesertPos ) / uSize;
    float d2 = dot( to, to );
    // The tubes face forward: their light carries further in front of the sign than to its sides or behind it.
    float ahead = max( - dot( to, uFront ), 0.0 );
    float spread = d2 - ahead * ahead * 0.8;
    light += uLamp[ i ] * max( dot( toward, to * inversesqrt( d2 ) ), 0.0 ) / ( spread + 1.4 );
  }
  // The sand as it is with no lane of the machine's light across it.
  vec3 sand = dNight / ( vec3( 0.16, 0.26, 0.55 ) * 1.15 ) * 50.0;
  float seen = exp( - uFog * uFog * fromEye * fromEye );
  gl_FragColor = vec4( light * sand * seen * ( 1.0 - smoothstep( 0.5, 1.0, far2 ) ), 0.0 );
}
`;

/**
 * Every stretch of the long rhythm in which one tube, having been on, dips and
 * comes back: the brightness of that tube sample by sample, ending on. Only
 * dips with a single way down and a single way up are kept, so one flicker is
 * two changes of light, well inside three a second.
 */
function recordedDips(): number[][] {
  const rows = flickers;
  const dips: number[][] = [];
  for (let column = 0; column < rows[0].length; column++) {
    const trace = rows.map((row) => row[column]);
    for (let start = 1; start < trace.length; start++) {
      if (trace[start - 1] < 60 || trace[start] > trace[start - 1] - 15) continue;
      const end = trace.findIndex((value, i) => i > start && value >= 97);
      if (end < 0) break;
      const dip = trace.slice(start, end + 1);
      if (dip.length <= 16 && Math.min(...dip) < 60 && turns([100, ...dip]) <= 2) dips.push(dip);
      start = end;
    }
  }
  return dips;
}

/** How many times a trace changes direction by a visible amount. */
function turns(trace: number[]) {
  let direction = 0;
  let from = trace[0];
  let count = 0;
  for (const value of trace.slice(1)) {
    if (direction >= 0 && value <= from - 20) {
      count++;
      direction = -1;
      from = value;
    } else if (direction <= 0 && value >= from + 20) {
      count++;
      direction = 1;
      from = value;
    } else if (direction < 0) from = Math.min(from, value);
    else if (direction > 0) from = Math.max(from, value);
  }
  return count;
}

export class Sign {
  readonly root = new Group();
  /** Resolves when the tubes are steadily on. */
  readonly lit: Promise<void>;
  private settle!: () => void;

  private pieces: Piece[] = [];
  private letters: Letter[] = [];
  private width = 0;
  private top = 0;
  /** rgb light and voltage of each piece, as the tubes' shader reads them. */
  private pieceData: Float32Array;
  private shown: Float32Array;
  private lamps: Float32Array;
  private sources: Float32Array;
  private tubeUniforms: { uView: { value: Vector2 }; uMinPx: { value: number }; uScale: { value: number } };
  private frameLamp = { value: new Float32Array(STRETCHES * 3) };
  private front = { value: new Vector3(0, 0, 1) };
  /** Where on the ground the sign's light is worth working out: x, z, radius. */
  private around = { value: new Vector4(0, 0, 24, 0) };
  private size = { value: 1 };
  /** 0 to 1: how much of the sign has been taken away, where it cannot leave by the edge of the picture. */
  private leave = { value: 0 };
  private leaveFrom = 1;
  /** Where the cable goes under the sand, in the sign's own space. */
  private cableEnd = new Vector3();
  /** The sign itself, stood in its place; `root` also holds its light on the ground, which lies where the ground does. */
  private stand = new Group();
  private materials: Material[] = [];
  private geometries: BufferGeometry[] = [];

  /** Seconds since the tubes were switched on; negative while they wait. */
  private clock = -1;
  private catching = false;
  private still = false;
  private dips: { pieces: number[]; from: number; trace: number[] }[] = [];
  private recorded = recordedDips();
  /** When the next of each kind of flicker is due, on `clock`. */
  private nextSag = 0;
  private nextTremor = 0;
  /** The tremor under way: where the tube hangs and when, the nudges on top, and when it is over. */
  private tremor: { levels: number[][]; nudges: number[][]; until: number; settled: number } | null = null;
  /** Where each of the swell's movements starts, different on every visit. */
  private seed = [Math.random() * 1000, Math.random() * 1000, Math.random() * 1000, Math.random() * 1000];
  /** Each line's brightness when a frame was last asked for on its account. */
  private drawnAt = [1, 1];
  /** Until when each piece is left alone, on `clock`. */
  private quiet: Float32Array;
  /** The one stretch of tube with the poor contact. */
  private loose = -1;
  /** When the tubes were first steadily on, on `clock`. */
  private steadyAt = 0;
  /** Each piece's light as last handed to the shaders, swell and all. */
  private given: Float32Array;
  /** Share of the walk over which the sign runs out of power, and after which it is out of the picture. */
  /** How far the far view is slid to the left to compose the machine with the sign, as a share of the window's width. */
  aside = 0;
  private fadeEnd = 0.14;
  private goneAt = 0.3;
  private power = -1;

  constructor(texts: string[], ground: { textures: GroundTextures; material: Material; geometry: BufferGeometry; fog: number }) {
    this.lit = new Promise((resolve) => (this.settle = resolve));
    const root = this.root;
    root.visible = false;

    // ---- lettering ----
    const sizes = [EM, EM * SMALL];
    const captions = texts.map((text) => text.toUpperCase());
    const natural = captions.map((caption, line) => this.measure(caption, sizes[line], 0));
    this.width = Math.max(...natural);
    const cap = (outlines.capHeight / UNITS) * EM;
    const baselines = [FOOT + cap * SMALL + LINE_GAP * EM, FOOT];
    this.top = baselines[0] + cap;

    const starts: number[] = [];
    const ends: number[] = [];
    const info: number[] = [];
    const facePositions: number[] = [];
    const faceIndex: number[] = [];
    captions.forEach((caption, line) => {
      const size = sizes[line];
      const scale = size / UNITS;
      const gaps = [...caption].length - 1;
      // The narrower line is spaced out to the width of the other.
      const spread = gaps > 0 ? (this.width - natural[line]) / gaps : 0;
      let x = 0;
      [...caption].forEach((char, place) => {
        const glyph = GLYPHS[char];
        const pair = PAIRS[caption.slice(Math.max(0, place - 1), place + 1)] ?? 0;
        if (place > 0) x += pair * size;
        if (char !== ' ') {
          const letter: Letter = { line, progress: place / Math.max(1, caption.length - 1), pieces: [] };
          const loops = glyph.c.map(flatten).filter((loop) => loop.length > 2);
          const areas = loops.map(area);
          const outer = Math.sign(areas.reduce((a, b) => (Math.abs(b) > Math.abs(a) ? b : a), 0));
          const to3 = (p: Vector2, z: number) => new Vector3(x + p.x * scale, baselines[line] + p.y * scale, z);
          loops.forEach((loop, l) => {
            // The face: each outline with the counters cut out of it.
            if (Math.sign(areas[l]) === outer) {
              const holes = loops.filter((other, o) => Math.sign(areas[o]) !== outer && inside(other[0], loop));
              const all = [loop, ...holes].flat();
              const base = facePositions.length / 3;
              for (const p of all) facePositions.push(...to3(p, 0).toArray());
              for (const face of ShapeUtils.triangulateShape(loop, holes)) faceIndex.push(base + face[0], base + face[1], base + face[2]);
            }
            // The tube along it, in stretches that each have their own voltage.
            const lengths = loop.map((p, i) => p.distanceTo(loop[(i + 1) % loop.length]) * scale);
            const total = lengths.reduce((a, b) => a + b, 0);
            const count = clamp(Math.round(total / 0.85), 1, 3);
            // Not every letter breaks in the same place.
            const offset = hash(this.letters.length * 7 + l, 31) * total;
            const made: number[] = [];
            for (let k = 0; k < count; k++) {
              made.push(this.pieces.length);
              letter.pieces.push(this.pieces.length);
              this.pieces.push({ letter: this.letters.length, x: 0, y: 0, tint: [1, 1, 1], from: 0, span: 0 });
            }
            const sums = made.map(() => ({ x: 0, y: 0, n: 0 }));
            const each = total / count;
            // A real tube has to be joined somewhere: once a letter at most, on the
            // outline's lowest edge, short, and only a little dimmer than the rest.
            let joint = -1;
            if (l === loops.findIndex((_, o) => Math.sign(areas[o]) === outer)) {
              let along = 0;
              let lowest = Infinity;
              loop.forEach((p, i) => {
                const q = loop[(i + 1) % loop.length];
                const y = (p.y + q.y) / 2;
                // A level edge, low down, long enough to hide a joint in.
                if (Math.abs(q.y - p.y) < Math.abs(q.x - p.x) * 0.3 && lengths[i] > 0.08 * size && y < lowest) {
                  lowest = y;
                  joint = along + lengths[i] * lerp(0.35, 0.65, hash(this.letters.length, 61));
                }
                along += lengths[i];
              });
            }
            /** Which stretch a place along the outline is in, and how brightly the tube burns there. */
            const burn = (along: number) => {
              const u = ((((along + offset) % total) + total) % total) / each;
              const k = Math.min(count - 1, Math.floor(u));
              const t = u - k;
              // Never quite even along its length, but never so uneven as to look broken.
              const seed = made[k] * 17 + l;
              let glow = 0.94 + 0.06 * Math.sin(t * (3 + 3 * hash(seed, 7)) + hash(seed, 11) * 6.28);
              if (joint >= 0) {
                const d = Math.min(Math.abs(along - joint), total - Math.abs(along - joint));
                glow *= lerp(0.6, 1, smooth(d / (0.03 * size)));
              }
              return { k, glow };
            };
            let run = 0;
            loop.forEach((p, i) => {
              const q = loop[(i + 1) % loop.length];
              const a = to3(p, 0.012);
              const b = to3(q, 0.012);
              const parts = Math.max(1, Math.ceil(lengths[i] / (STEP * size)));
              for (let part = 0; part < parts; part++) {
                const s0 = run + (lengths[i] * part) / parts;
                const s1 = run + (lengths[i] * (part + 1)) / parts;
                const from = a.clone().lerp(b, part / parts);
                const to = a.clone().lerp(b, (part + 1) / parts);
                const { k } = burn((s0 + s1) / 2);
                starts.push(from.x, from.y, from.z);
                ends.push(to.x, to.y, to.z);
                info.push(made[k], TUBE * size, burn(s0 + 0.0005).glow, burn(s1 - 0.0005).glow);
                sums[k].x += (from.x + to.x) / 2;
                sums[k].y += (from.y + to.y) / 2;
                sums[k].n++;
              }
              run += lengths[i];
            });
            made.forEach((piece, k) => {
              this.pieces[piece].x = sums[k].x / Math.max(1, sums[k].n);
              this.pieces[piece].y = sums[k].y / Math.max(1, sums[k].n);
            });
          });
          this.letters.push(letter);
          x += (glyph.a / UNITS + TRACKING) * size + spread;
        } else x += WORD_GAP * size + spread;
      });
    });

    const count = this.pieces.length;
    this.pieceData = new Float32Array(count * 4);
    this.shown = new Float32Array(count).fill(-1);
    this.given = new Float32Array(count).fill(-1);
    this.quiet = new Float32Array(count);
    this.lamps = new Float32Array(STRETCHES * 3);
    this.sources = new Float32Array(STRETCHES * 3);

    const segments = new InstancedBufferGeometry();
    segments.setAttribute('position', new BufferAttribute(new Float32Array([0, -1, 0, 1, -1, 0, 0, 1, 0, 1, 1, 0]), 3));
    segments.setIndex([0, 1, 2, 2, 1, 3]);
    segments.setAttribute('aStart', new InstancedBufferAttribute(new Float32Array(starts), 3));
    segments.setAttribute('aEnd', new InstancedBufferAttribute(new Float32Array(ends), 3));
    segments.setAttribute('aInfo', new InstancedBufferAttribute(new Float32Array(info), 4));
    segments.instanceCount = info.length / 4;
    const shared = { uPiece: { value: this.pieceData }, uView: { value: new Vector2(1, 1) }, uMinPx: { value: 0.6 }, uGlass: { value: GLASS }, uScale: { value: SCALE }, uLeave: this.leave };
    this.tubeUniforms = shared;
    const tubeMaterial = (halo: boolean) =>
      new ShaderMaterial({
        defines: { PIECES: count },
        uniforms: { ...shared, uHalo: { value: halo ? 1 : 0 } },
        vertexShader: TUBE_VERTEX,
        fragmentShader: TUBE_FRAGMENT,
        transparent: true,
        depthWrite: false,
        blending: CustomBlending,
        blendSrc: halo ? OneFactor : SrcAlphaFactor,
        blendDst: halo ? OneFactor : OneMinusSrcAlphaFactor,
        // The picture's alpha says how much of a pixel takes the glow of the lamps (see Post): left as it is.
        blendSrcAlpha: halo ? ZeroFactor : OneFactor,
        blendDstAlpha: halo ? OneFactor : OneMinusSrcAlphaFactor,
      });
    const halo = new Mesh(segments, tubeMaterial(true));
    halo.renderOrder = 2;
    const tubes = new Mesh(segments, tubeMaterial(false));
    tubes.renderOrder = 3;

    // ---- the faces of the letters: dark glass ----
    const faceGeometry = new BufferGeometry();
    faceGeometry.setAttribute('position', new BufferAttribute(new Float32Array(facePositions), 3));
    faceGeometry.setIndex(faceIndex);
    const faceMaterial = new MeshBasicMaterial({ color: new Color(0.02, 0.013, 0.009), fog: false });
    faceMaterial.onBeforeCompile = (shader) => {
      shader.uniforms.uLeave = this.leave;
      shader.fragmentShader = leaves(shader.fragmentShader);
    };
    faceMaterial.customProgramCacheKey = () => 'sign-face';
    const faces = new Mesh(faceGeometry, faceMaterial);

    // ---- frame, legs, cable ----
    const W = this.width;
    const positions: number[] = [];
    const index: number[] = [];
    const posts = [0.07, 0.5, 0.93].map((share) => share * W);
    for (const x of posts) {
      // A leg into the sand, and a strut behind it so it stands.
      sweep([new Vector3(x, -0.2, -0.05), new Vector3(x, this.top + 0.05, -0.05)], 0.02, 4, positions, index);
      sweep([new Vector3(x, this.top * 0.72, -0.06), new Vector3(x, -0.15, -0.62)], 0.013, 4, positions, index);
    }
    // Two rails behind each line, which the letters are fixed to.
    baselines.forEach((baseline, line) => {
      for (const share of [0.14, 0.86]) {
        const y = baseline + cap * (line ? SMALL : 1) * share;
        sweep([new Vector3(-0.04, y, -0.028), new Vector3(W + 0.04, y, -0.028)], 0.011, 4, positions, index);
      }
    });
    // The transformer on the first leg, and its cable, in and out of the sand toward the machine.
    const box = posts[0];
    sweep([new Vector3(box, 0.2, -0.1), new Vector3(box, 0.38, -0.1)], 0.065, 4, positions, index);
    // It lies along the line of the machine's front, toward the machine, and goes under before it gets there.
    const along = [-Math.cos(BESIDE.yaw), -Math.sin(BESIDE.yaw)];
    const out = [-Math.sin(BESIDE.yaw), Math.cos(BESIDE.yaw)];
    const lay = (a: number, y: number, o: number) => new Vector3(box + a * along[0] + o * out[0], y, a * along[1] + o * out[1]);
    const run = [new Vector3(box, 0.22, -0.02), lay(0.1, 0.02, 0.28), lay(0.3, 0.013, 0.34), lay(0.46, -0.014, 0.26), lay(0.56, -0.04, 0.2), lay(0.62, -0.1, 0.16)];
    this.cableEnd.copy(run[run.length - 1]).setY(0);
    const cable = through(run, 8);
    sweep(cable, 0.011, 5, positions, index);
    const frameGeometry = new BufferGeometry();
    frameGeometry.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3));
    frameGeometry.setIndex(index);
    frameGeometry.computeVertexNormals();
    // How much of the tubes' light each point of the frame gets: most behind the letters, little at the feet.
    const reach = new Float32Array((positions.length / 3) * 2);
    for (let i = 0; i < positions.length / 3; i++) {
      const [x, y, z] = [positions[i * 3], positions[i * 3 + 1], positions[i * 3 + 2]];
      const below = Math.max(0, FOOT - y);
      const behind = Math.max(0, -z - 0.1) + Math.max(0, z - 0.1);
      const beside = Math.max(0, -x) + Math.max(0, x - W);
      reach[i * 2] = clamp(x / W);
      reach[i * 2 + 1] = Math.exp(-below * 3.2 - behind * 2.5 - beside * 2);
    }
    frameGeometry.setAttribute('aReach', new BufferAttribute(reach, 2));
    // Dark painted steel, worn like the machine's own.
    const frameMaterial = new MeshStandardMaterial({ color: new Color(0.03, 0.032, 0.036), metalness: 0.55, roughness: 0.5, fog: false });
    frameMaterial.onBeforeCompile = (shader) => {
      shader.uniforms.uLamp = this.frameLamp;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `#include <common>\nattribute vec2 aReach;\nuniform vec3 uLamp[ ${STRETCHES} ];\nvarying vec3 vOwnLight;`)
        .replace(
          '#include <project_vertex>',
          `#include <project_vertex>\nfloat ownAt = aReach.x * ${(STRETCHES - 1).toFixed(1)};\nint ownI = int( floor( ownAt ) );\nvOwnLight = mix( uLamp[ ownI ], uLamp[ min( ownI + 1, ${STRETCHES - 1} ) ], fract( ownAt ) ) * aReach.y;`,
        );
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vOwnLight;')
        .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += vOwnLight;');
      shader.uniforms.uLeave = this.leave;
      shader.fragmentShader = leaves(shader.fragmentShader);
    };
    frameMaterial.customProgramCacheKey = () => 'sign-frame';
    const frame = new Mesh(frameGeometry, frameMaterial);

    // ---- sand heaped at the feet, and the light on the sand ----
    const heapPositions: number[] = [];
    const heapIndex: number[] = [];
    const heap = (cx: number, cz: number, radius: number, height: number, long: number) => {
      const base = heapPositions.length / 3;
      const rings = 4;
      const around = 12;
      heapPositions.push(cx, height, cz);
      for (let r = 1; r <= rings; r++) {
        const share = r / rings;
        for (let s = 0; s < around; s++) {
          const a = (s / around) * Math.PI * 2;
          // Not a perfect cone: the wind has been at it.
          const reachOut = radius * share * (0.85 + 0.3 * hash(Math.round(cx * 50) + s, Math.round(cz * 50)));
          // Longer one way than the other, and trailing off downwind.
          const lee = 1 + 0.35 * Math.max(0, Math.cos(a - cx * 3));
          heapPositions.push(cx + Math.cos(a) * reachOut * long * lee, height * Math.pow(1 - share * share, 2) - (r === rings ? 0.01 : 0), cz + (Math.sin(a) * reachOut) / long);
          const here = base + 1 + (r - 1) * around + s;
          const next = base + 1 + (r - 1) * around + ((s + 1) % around);
          if (r === 1) heapIndex.push(base, next, here);
          else heapIndex.push(here - around, next - around, here, next - around, next, here);
        }
      }
    };
    posts.forEach((x, i) => {
      // No two alike: each drifted up to its own size, a little off its leg.
      const vary = (n: number, low: number, high: number) => lerp(low, high, hash(i * 13 + n, 91));
      heap(x + vary(1, -0.07, 0.07), -0.05 + vary(2, -0.03, 0.06), vary(3, 0.2, 0.4), vary(4, 0.05, 0.11), vary(5, 0.7, 1.5));
      heap(x + vary(6, -0.05, 0.05), -0.6 + vary(7, -0.05, 0.05), vary(8, 0.14, 0.27), vary(9, 0.03, 0.07), vary(10, 0.7, 1.4));
    });
    const heapGeometry = new BufferGeometry();
    heapGeometry.setAttribute('position', new BufferAttribute(new Float32Array(heapPositions), 3));
    heapGeometry.setIndex(heapIndex);
    heapGeometry.computeVertexNormals();
    // The ground's own material, and its own copy only so that it can leave with the rest.
    const heapMaterial = ground.material.clone();
    heapMaterial.onBeforeCompile = (shader, renderer) => {
      ground.material.onBeforeCompile(shader, renderer);
      shader.uniforms.uLeave = this.leave;
      shader.fragmentShader = 'uniform float uLeave;\n' + shader.fragmentShader.replace('#include <fog_fragment>', `${LEAVING}\n#include <fog_fragment>`);
    };
    heapMaterial.customProgramCacheKey = () => 'sign-heap';
    const heaps = new Mesh(heapGeometry, heapMaterial);

    // The light on the sand is the ground drawn once more, lit by the sign alone, and the heaps likewise.
    const sheetMaterial = new ShaderMaterial({
      uniforms: {
        uSand: { value: ground.textures.sand },
        uPan: { value: ground.textures.pan },
        uMacro: { value: ground.textures.macro },
        uGlow: { value: new Vector2(0, 0) },
        uLamp: { value: this.lamps },
        uFrom: { value: this.sources },
        uFog: { value: ground.fog },
        uFront: this.front,
        uAround: this.around,
        uSize: this.size,
      },
      vertexShader: SAND_VERTEX,
      fragmentShader: SAND_FRAGMENT,
      transparent: true,
      depthWrite: false,
      blending: CustomBlending,
      blendSrc: OneFactor,
      blendDst: OneFactor,
      // The ground drawn twice does not land on quite the same depth; this settles which is in front.
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
      blendSrcAlpha: ZeroFactor,
      blendDstAlpha: OneFactor,
    });
    const onGround = new Mesh(ground.geometry, sheetMaterial);
    const onHeaps = new Mesh(heapGeometry, sheetMaterial);
    onGround.renderOrder = onHeaps.renderOrder = 1;

    this.materials = [halo.material, tubes.material, faceMaterial, frameMaterial, heapMaterial, sheetMaterial];
    this.geometries = [segments, faceGeometry, frameGeometry, heapGeometry];
    for (const mesh of [faces, frame, heaps, onHeaps, halo, tubes]) this.stand.add(mesh);
    root.add(this.stand, onGround);
    root.traverse((object) => (object.frustumCulled = false));
  }

  /** Width of a caption in metres with `spread` more after every letter. */
  private measure(caption: string, size: number, spread: number) {
    let x = 0;
    [...caption].forEach((char, place, all) => {
      if (place > 0) x += (PAIRS[caption.slice(place - 1, place + 1)] ?? 0) * size;
      const last = place === all.length - 1;
      if (char === ' ') x += WORD_GAP * size + spread;
      else x += (GLYPHS[char].a / UNITS + (last ? 0 : TRACKING)) * size + (last ? 0 : spread);
    });
    return x;
  }

  /**
   * Decides, repeatably, when along the walk each stretch of tube loses its
   * power. Each starts to sag early and takes long over it, so at any moment
   * most are somewhere in between; the order they finally go out in is
   * scattered over both lines and within letters, and a stretch is out before
   * the walk carries it out of the picture (`leaves`: that moment for a
   * place along the sign, as a share of the fade).
   */
  private plan(leaves: (x: number) => number) {
    const pieces = this.pieces;
    const order = pieces
      .map((piece, i) => ({ i, value: patch(piece.x / 0.45 + 3.7, piece.y / 0.3 + 1.3) * 0.55 + hash(i, 17) * 0.45 }))
      .sort((a, b) => a.value - b.value);
    // No two tubes are the same age. Some letters are older than the rest, and
    // a stretch of one may have been replaced since: the newest burns at full
    // light, the oldest at `OLDEST` of it, the rest in between.
    const wear = pieces.map((piece, i) => 0.55 * hash(piece.letter, 3) + 0.45 * hash(i, 3));
    const [least, most] = [Math.min(...wear), Math.max(...wear)];
    const ages = wear.map((w) => (most > least ? (w - least) / (most - least) : 1));
    order.forEach(({ i }, rank) => {
      const piece = pieces[i];
      const share = order.length > 1 ? rank / (order.length - 1) : 1;
      // Out before it leaves the picture, unless it leaves almost at once: then it leaves lit.
      const left = leaves(piece.x);
      const dead = Math.min(0.62 + 0.38 * Math.pow(share, 1.1), left < 0.3 ? 1 : left * 0.96);
      // For the first third of it only one or two stretches give way; the rest start to sag after that.
      const from = rank < 2 ? 0.05 + 0.1 * rank : lerp(0.3, 0.62, hash(i, 5));
      piece.from = Math.max(0.01, Math.min(from, dead - 0.16));
      piece.span = (rank < 2 ? Math.min(dead, 0.5 + 0.12 * rank) : dead) - piece.from;
      const age = lerp(OLDEST, 1, ages[i]);
      piece.tint = [age, age * lerp(0.75, 1.3, hash(i, 29)), age * lerp(0.7, 1.3, hash(i, 41))];
    });
    // The poor contact: on the second line, the stretch that gives way first.
    const first = order.find(({ i }) => this.letters[pieces[i].letter].line === 1);
    this.loose = first ? first.i : -1;
  }

  /**
   * Stands the sign in the scene for a window of this size and works out the
   * part of the walk it is in the picture for.
   */
  place(width: number, height: number) {
    const narrow = width < height * 1.05;
    const full = narrow ? SCALE_NARROW : SCALE;
    const point = new Vector3();
    const probe = new PerspectiveCamera();
    probe.aspect = width / height;
    const pose = makePose();
    const look = () => {
      probe.fov = pose.fov;
      probe.updateProjectionMatrix();
      applyPose(probe, pose);
      probe.updateMatrixWorld();
      probe.matrixWorldInverse.copy(probe.matrixWorld).invert();
    };
    /** Where a point stands across the picture, as a share of its width. */
    const across = (v: Vector3) => (v.applyMatrix4(probe.matrixWorldInverse).applyMatrix4(probe.projectionMatrix).x + 1) / 2;
    const stand = (scale: number) => {
      // Turned about its near end, which stands on the line of the machine's front: the two meet at a corner.
      this.stand.position.set(narrow ? BESIDE.xNarrow : BESIDE.x, 0, BESIDE.z);
      this.stand.rotation.y = BESIDE.yaw;
      this.stand.scale.setScalar(scale);
      this.stand.updateMatrixWorld(true);
    };
    walkPose(0, width, height, pose);
    look();
    stand(full);
    const machineLeft = across(point.set(-MACHINE.width / 2, MACHINE.height / 2, 0));
    const farEnd = () => across(point.set(this.width, this.top / 2, 0).applyMatrix4(this.stand.matrixWorld));
    // Smaller only where the two would not fit the window side by side.
    const nearEnd = across(point.set(0, this.top / 2, 0).applyMatrix4(this.stand.matrixWorld));
    const room = 1 - (2 * EDGE) / width - (nearEnd - machineLeft);
    // Never nothing or less: in a window too narrow to have any room beside the
    // machine the sign is small, and the sand's light is not divided by zero.
    const scale = Math.max(0.1 * full, Math.min(full, (full * room) / (farEnd() - nearEnd)));
    stand(scale);
    this.tubeUniforms.uScale.value = scale;
    // It stands further off than it was drawn for, and the ground lies flatter to the eye there: the pool reaches a little further.
    this.size.value = scale / 0.95;
    this.front.value.set(Math.sin(BESIDE.yaw), 0, Math.cos(BESIDE.yaw));
    point.set(this.width / 2, 0, 3).applyMatrix4(this.stand.matrixWorld);
    this.around.value.set(point.x, point.z, 22, 0);
    for (let k = 0; k < STRETCHES; k++) {
      point.set(((k + 0.5) / STRETCHES) * this.width, (FOOT + this.top) / 2, 0.08).applyMatrix4(this.stand.matrixWorld);
      this.sources.set([point.x, point.y, point.z], k * 3);
    }

    // The far view is composed around the machine and the sign together.
    walkPose(0, width, height, pose);
    look();
    const machine = across(point.set(0, MACHINE.height / 2, 0));
    const signRight = farEnd();
    const centred = (machineLeft + signRight) / 2 - 0.5;
    if (narrow) this.aside = centred;
    else {
      // The machine on one golden section and the sign ending on the other;
      // in a window too narrow for that, the two centred together.
      const golden = machine - GOLDEN;
      this.aside = lerp(golden, centred, smooth((signRight - golden - (1 - GOLDEN)) / 0.05));
    }

    // Walk the walk once: when does each part of the sign leave the picture, and when all of it?
    const shares = [0, 0.25, 0.5, 0.75, 1];
    const corners = shares.flatMap((share) => [new Vector3(share * this.width, 0, 0), new Vector3(share * this.width, this.top, 0)]);
    const out = (corner: number) => {
      const p = point.copy(corners[corner]).applyMatrix4(this.stand.matrixWorld).applyMatrix4(probe.matrixWorldInverse);
      if (p.z > -0.3) return true;
      p.applyMatrix4(probe.projectionMatrix);
      return Math.abs(p.x) > 0.98 || Math.abs(p.y) > 1.02;
    };
    const exits = shares.map(() => LATEST);
    // The cable runs out to the left of the letters before it goes under.
    corners.push(this.cableEnd);
    let gone = LATEST;
    for (let a = 0; a <= LATEST; a += 0.004) {
      walkPose(a, width, height, pose, this.aside);
      look();
      shares.forEach((_, k) => {
        if (exits[k] === LATEST && out(k * 2) && out(k * 2 + 1)) exits[k] = a;
      });
      if (corners.every((_, i) => out(i))) {
        gone = a;
        break;
      }
    }
    // Long enough to be watched, and over while some of the sign is still in the picture.
    this.fadeEnd = clamp(Math.max(FADE_PIXELS / (WALK_HEIGHTS * height), Math.min(exits[0], exits[1])), 0.05, 0.5);
    this.goneAt = Math.max(gone, this.fadeEnd) + 0.01;
    this.leaveFrom = gone >= LATEST ? this.goneAt - 0.05 : 1;
    this.plan((x) => {
      const at = clamp(x / this.width) * (shares.length - 1);
      const k = Math.min(shares.length - 2, Math.floor(at));
      return lerp(exits[k], exits[k + 1], at - k) / this.fadeEnd;
    });
    this.power = -1;
  }

  /** `pixelHeight` is the height of the picture in device pixels. */
  resize(width: number, height: number, pixelHeight: number) {
    this.tubeUniforms.uView.value.set(((width / height) * pixelHeight) / 2, pixelHeight / 2);
    this.tubeUniforms.uMinPx.value = 0.68 * (pixelHeight / height);
    this.place(width, height);
  }

  /** Switches the tubes on. With `catching` they catch first, as on a first visit. */
  start(catching: boolean, still: boolean) {
    this.still = still;
    this.catching = catching && !still;
    this.clock = 0;
    this.dips = [];
    this.tremor = null;
    this.quiet.fill(0);
    this.steadyAt = 0;
    this.schedule(0);
    if (!this.catching) this.settle();
  }

  /**
   * Moves the sign on. `approach` is the position along the walk, `seen`
   * whether the far view is being shown at all. Returns true when the picture
   * has changed and should be drawn again.
   */
  update(dt: number, approach: number, seen: boolean) {
    const visible = seen && this.clock >= 0 && approach < this.goneAt;
    if (visible !== this.root.visible) {
      this.root.visible = visible;
      this.power = -1;
      if (!visible) return true;
    }
    if (!visible) return false;
    const power = clamp(approach / this.fadeEnd);
    const leave = this.leaveFrom < this.goneAt ? clamp((approach - this.leaveFrom) / (this.goneAt - this.leaveFrom)) : 0;
    const moved = power !== this.power || leave !== this.leave.value;
    this.leave.value = leave;
    this.power = power;
    let alive = false;

    // In time: the catch, and tubes that dip.
    if (!this.still) {
      this.clock += dt;
      const t = this.clock;
      if (this.catching && t >= START + IN && toFrame(t - CATCH_AT) >= CATCH.length) {
        this.catching = false;
        this.steadyAt = t;
        this.schedule(t);
        this.settle();
      }
      if (!this.catching) this.flicker(power, t);
      this.dips = this.dips.filter((dip) => toFrame(t - dip.from) < dip.trace.length);
      if (this.tremor && t >= this.tremor.settled) this.tremor = null;
      alive = this.catching || this.tremor !== null || this.dips.some((dip) => t >= dip.from);
    }
    // The steady sign: each line's swell, and the stretch that trembles with what its line gives to it.
    const living = !this.still && !this.catching && FLICKER > 0;
    const come = living ? smooth(this.clock - this.steadyAt) : 0;
    const lines = [1, 1];
    let loose = 1;
    if (living) {
      const hangs = this.tremor ? this.trembling(this.clock) : 1;
      loose = 1 - (1 - hangs) * FLICKER * come;
      const gives = Math.min(TREMOR.sharedMost, TREMOR.shared * (1 - loose));
      for (let line = 0; line < 2; line++) {
        lines[line] = lerp(1, LIFT * (1 - SWELL.depth * FLICKER * this.swell(this.clock, line)), come) * (line === 1 ? 1 - gives : 1);
        // The swell is too slow to be worth every frame: one is asked for when a line has moved enough to see.
        if (Math.abs(lines[line] - this.drawnAt[line]) > SWELL.worthAFrame) alive = true;
      }
      if (alive) this.drawnAt = lines.slice();
    }
    if (!moved && !alive && this.shown[0] >= 0 && !this.easing && !living) return false;

    const pieces = this.pieces;
    const ease = this.still || this.shown[0] < 0 ? 1 : 1 - Math.exp(-dt / EASE);
    let changed = false;
    let given = false;
    this.easing = false;
    for (let i = 0; i < pieces.length; i++) {
      const piece = pieces[i];
      // The voltage sags quickly at first and lingers as an ember.
      let level = Math.pow(1 - clamp((power - piece.from) / piece.span), 1.5);
      if (this.catching) level *= this.caught(this.letters[piece.letter].progress);
      for (const dip of this.dips) {
        if (this.clock >= dip.from && dip.pieces.includes(i)) level *= dip.trace[Math.floor(toFrame(this.clock - dip.from))] ?? 1;
      }
      // What follows the walk follows it at once; only what happens in time is eased.
      const from = this.shown[i] < 0 || moved ? level : this.shown[i];
      const next = Math.abs(level - from) < 0.002 ? level : from + (level - from) * ease;
      if (next !== level) this.easing = true;
      if (next !== this.shown[i]) {
        this.shown[i] = next;
        changed = true;
      }
      // A tube that is down is also deeper in colour, the way it is when it loses power: its light is taken from
      // the same ramp, at the voltage that gives that brightness. What is above full is only brighter.
      const share = lines[this.letters[piece.letter].line] * (i === this.loose ? loose : 1);
      const lit = living ? next * voltageFor(Math.min(1, share)) : next;
      const over = Math.max(1, share);
      // One number for both, to tell whether anything about this piece is new.
      const both = Math.fround(lit + over * 8);
      if (both === this.given[i]) continue;
      this.given[i] = both;
      given = true;
      const [r, g, b] = lampAt(lit);
      this.pieceData.set([r * piece.tint[0] * over, g * piece.tint[1] * over, b * piece.tint[2] * over, lit], i * 4);
    }
    if (!given) return false;

    // What each stretch of the sign throws on the sand and on its own frame.
    const sums = new Float32Array(STRETCHES * 4);
    for (let i = 0; i < pieces.length; i++) {
      const k = Math.min(STRETCHES - 1, Math.floor((pieces[i].x / this.width) * STRETCHES));
      for (let c = 0; c < 3; c++) sums[k * 4 + c] += this.pieceData[i * 4 + c];
      sums[k * 4 + 3]++;
    }
    for (let k = 0; k < STRETCHES; k++) {
      const n = Math.max(1, sums[k * 4 + 3]);
      for (let c = 0; c < 3; c++) {
        this.lamps[k * 3 + c] = (sums[k * 4 + c] / n) * ON_SAND;
        this.frameLamp.value[k * 3 + c] = (sums[k * 4 + c] / n) * ON_FRAME;
      }
    }
    return changed || alive;
  }

  /**
   * How far down a line's swell is at `t`, 0 to 1: three slow movements of
   * different lengths laid over each other, so that it never repeats in a way
   * that can be counted. The second line follows the first a little late and
   * has a little of its own.
   */
  private swell(t: number, line: number) {
    const wave = (x: number, k: number) => {
      const whole = Math.floor(x);
      return lerp(hash(whole, 61 + k), hash(whole + 1, 61 + k), smooth(x - whole));
    };
    const at = t - line * SWELL.lag;
    let sum = 0;
    for (let k = 0; k < 3; k++) sum += SWELL.shares[k] * wave(at / SWELL.periods[k] + this.seed[k], k);
    if (line) sum = lerp(sum, wave(t / 1.7 + this.seed[3], 3), SWELL.own);
    // Three laid over each other seldom reach either end: spread, so that most of the depth is used, but not so far
    // that it lies flat against an end for seconds.
    return smooth((sum - 0.5) * 1.5 + 0.5);
  }

  /** Lays out a tremor of the loose stretch from `t`: where it hangs and when, and the nudges on top. Returns when it is over. */
  private tremble(t: number) {
    const between = (range: number[]) => lerp(range[0], range[1], Math.random());
    const until = t + between(TREMOR.lasts);
    const settled = until + between(TREMOR.recovers);
    // It drops quickly, hangs at one level after another without coming back up, and climbs out at the end.
    const levels = [[t, 1], [t + lerp(0.04, 0.07, Math.random()), between(TREMOR.to)]];
    for (let at = levels[1][0] + between(TREMOR.moves); at < until - 0.1; at += between(TREMOR.moves)) levels.push([at, between(TREMOR.to)]);
    if (levels.length > 2 && Math.random() < TREMOR.deepIn) levels[1 + Math.floor(Math.random() * (levels.length - 1))][1] = TREMOR.deep;
    levels.push([until, between(TREMOR.to)], [settled, 1]);
    const nudges: number[][] = [[t, 0]];
    for (let at = t + between(TREMOR.nudgeEvery); at < settled; at += between(TREMOR.nudgeEvery)) nudges.push([at, (Math.random() * 2 - 1) * TREMOR.nudge]);
    nudges.push([settled, 0]);
    this.tremor = { levels, nudges, until, settled };
    return settled;
  }

  /** Where the loose stretch hangs at `t` of the tremor under way, as a share of full. */
  private trembling(t: number) {
    const { levels, nudges, until, settled } = this.tremor!;
    const read = (points: number[][], shape: (u: number, last: boolean) => number) => {
      let k = 1;
      while (k < points.length - 1 && points[k][0] <= t) k++;
      const [a, b] = [points[k - 1], points[k]];
      return lerp(a[1], b[1], shape(clamp((t - a[0]) / Math.max(1e-4, b[0] - a[0])), k === points.length - 1));
    };
    // Between two levels it moves smoothly; the way back up is quick at first and slow to arrive.
    const hangs = read(levels, (u, last) => (last ? 1 - (1 - u) * (1 - u) : smooth(u)));
    // The nudges die away as it climbs back, and have nothing to push against when it is nearly full.
    const nudge = read(nudges, (u) => u) * (1 - clamp((t - until) / (settled - until))) * clamp((1 - hangs) / 0.2);
    return clamp(hangs + nudge);
  }
  private easing = false;

  /** The softened catch for a letter at `progress` along its caption, under the slow rise of the whole sign. */
  private caught(progress: number) {
    const t = this.clock;
    const rise = smooth((t - START) / IN);
    const sample = Math.floor(toFrame(t - CATCH_AT));
    if (sample < 0 || sample >= CATCH.length) return rise;
    const row = CATCH[sample];
    const recorded = row.length ? row[Math.round(progress * (row.length - 1))] : 0;
    return rise * Math.min(1, (100 + (Math.min(recorded, 104) - 100) * DEPTH) / 100);
  }

  /** Sets when each kind of flicker first comes, counted from `t`. */
  private schedule(t: number) {
    const within = (every: number[], share: number) => t + lerp(every[0], every[1], Math.random()) * share;
    this.nextSag = within(SAG_EVERY, 1);
    // The first comes sooner than the ones after it: nobody watches a steady sign for long.
    this.nextTremor = within(TREMOR.every, 0.45);
  }

  /** Starts whatever flicker is due at `t`. */
  private flicker(power: number, t: number) {
    const between = (range: number[]) => lerp(range[0], range[1], Math.random());
    if (t >= this.nextSag) {
      this.nextSag = t + between(SAG_EVERY);
      if (power > 0.02) this.sag(t);
    }
    if (FLICKER <= 0 || this.loose < 0 || this.tremor || t < this.nextTremor) return;
    // Usually several seconds on; now and then again straight away, now and then a long calm.
    const chance = Math.random();
    this.nextTremor = t + (chance < TREMOR.again ? between(TREMOR.againAfter) : chance < TREMOR.again + TREMOR.calm ? between(TREMOR.calmFor) : between(TREMOR.every));
    // A stretch that has all but lost its power has nothing left to tremble with.
    if (this.shown[this.loose] > 0.3) this.nextTremor += this.tremble(t) - t;
  }

  /** While the sign is losing power: one half-lit stretch sags and struggles back. */
  private sag(t: number) {
    if (!this.recorded.length) return;
    const half = this.pieces.flatMap((_, i) => (this.shown[i] > 0.12 && this.shown[i] < 0.92 && this.quiet[i] <= t ? [i] : []));
    if (!half.length) return;
    const pick = half[Math.floor(Math.random() * half.length)];
    // Its neighbour on the same letter sometimes goes with it.
    const mate = this.letters[this.pieces[pick].letter].pieces.find((i) => i !== pick && half.includes(i));
    const chosen = mate !== undefined && Math.random() < 0.4 ? [pick, mate] : [pick];
    const to = lerp(SAG_TO[0], SAG_TO[1], Math.random());
    const trace = this.recorded[Math.floor(Math.random() * this.recorded.length)];
    const depth = (1 - to) / (1 - Math.min(...trace) / 100);
    this.dips.push({ pieces: chosen, from: t, trace: trace.map((level) => 1 + ((Math.min(level, 100) - 100) / 100) * depth) });
    for (const i of chosen) this.quiet[i] = Math.max(this.quiet[i], t + toSeconds(trace.length) + QUIET / 2);
  }

  dispose() {
    for (const material of this.materials) material.dispose();
    for (const geometry of this.geometries) geometry.dispose();
  }
}

/** The light of a tube at a voltage from 0 to 1: its colour, deeper, a dull ember, nothing. */
function lampAt(level: number): [number, number, number] {
  const v = clamp(level);
  let brightness = 1;
  let deepened = 0;
  for (let i = 1; i < RAMP.length; i++) {
    if (v > RAMP[i][0]) continue;
    const a = RAMP[i - 1];
    const b = RAMP[i];
    const t = (v - a[0]) / (b[0] - a[0]);
    brightness = lerp(a[1], b[1], t);
    deepened = lerp(a[2], b[2], t);
    break;
  }
  const b = brightness * FULL;
  // Deeper: the weaker parts of the colour go first.
  return [TUBE_COLOUR[0] * b, TUBE_COLOUR[1] * b * (1 - 0.8 * deepened), TUBE_COLOUR[2] * b * (1 - 0.8 * deepened)];
}

/** The voltage at which a tube is this bright, 0 to 1 of full: `lampAt` the other way round. */
function voltageFor(brightness: number) {
  const b = clamp(brightness);
  for (let i = 1; i < RAMP.length; i++) {
    if (b > RAMP[i][1]) continue;
    const from = RAMP[i - 1];
    const to = RAMP[i];
    return lerp(from[0], to[0], (b - from[1]) / (to[1] - from[1]));
  }
  return 1;
}
