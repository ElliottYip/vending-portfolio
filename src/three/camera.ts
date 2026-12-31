import { PerspectiveCamera, Vector3, type Object3D } from 'three';
import { clamp, lerp, smooth } from '../motion';

export interface Pose {
  p: Vector3;
  t: Vector3;
  fov: number;
  /**
   * How far the picture is slid across and up without turning the camera, as a
   * share of half the window: a shift lens. Upright lines stay upright.
   */
  sx: number;
  sy: number;
  /**
   * How the far country is drawn: enlarged about the horizon by `zoom`, and
   * slid across by `slide` (a tangent). See `walkPose`.
   */
  zoom: number;
  slide: number;
  /** 0 to 1: how much of the front's depth and of its baked light is in. 0 in the far view. */
  depth: number;
  /** 0 to 1: how much of the eye's looking up or down the far country is drawn for. 0 on `main`'s walk; see buildDesert. */
  level: number;
  /** 0 to 1 over the last stretch of the walk: the eye is close enough that the sand in view is the strip at the machine's feet. */
  close: number;
}

const pose = (px: number, py: number, pz: number, tx: number, ty: number, tz: number, fov: number): Pose => ({
  p: new Vector3(px, py, pz),
  t: new Vector3(tx, ty, tz),
  fov,
  sx: 0,
  sy: 0,
  zoom: 1,
  slide: 0,
  depth: 0,
  level: 0,
  close: 0,
});

export const makePose = () => pose(0, 0, 0, 0, 0, 0, 22);

export function mixPose(a: Pose, b: Pose, k: number, out: Pose) {
  out.p.lerpVectors(a.p, b.p, k);
  out.t.lerpVectors(a.t, b.t, k);
  out.fov = lerp(a.fov, b.fov, k);
  out.sx = lerp(a.sx, b.sx, k);
  out.sy = lerp(a.sy, b.sy, k);
  out.zoom = lerp(a.zoom, b.zoom, k);
  out.slide = lerp(a.slide, b.slide, k);
  out.depth = lerp(a.depth, b.depth, k);
  out.level = lerp(a.level, b.level, k);
  out.close = lerp(a.close, b.close, k);
  return out;
}

export function applyPose(camera: PerspectiveCamera, p: Pose, mount?: Object3D) {
  camera.position.copy(p.p);
  if (camera.fov !== p.fov) {
    camera.fov = p.fov;
    camera.updateProjectionMatrix();
  }
  // Anything that rebuilds the projection (a resize) drops the shift; it is put back here.
  const e = camera.projectionMatrix.elements;
  if (e[8] !== -p.sx || e[9] !== -p.sy) {
    e[8] = -p.sx;
    e[9] = -p.sy;
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
  }
  camera.lookAt(p.t);
  if (mount) {
    // What is held in front of the lens is placed from the middle of the
    // window. Leaning its space over by the lens's shift keeps it there.
    const m = mount.matrix.elements;
    m[8] = p.sx / e[0];
    m[9] = p.sy / e[5];
  }
}

// The machine stands at the origin facing +Z.
export const MACHINE = { width: 1.26, height: 1.94 };
/**
 * The front view. The lens is an ordinary one, so the cabinet has depth: the
 * walls of the window, the tops of the lower shelves and the floor of the
 * pickup bay can be seen. The eye stands in front of the middle of the cabinet
 * and looks straight at it; the picture is slid into place with a shift lens,
 * so the cabinet's front is the same size in the same place whatever the lens,
 * and its upright edges stay upright.
 */
const FRONT_FOV = 28;
/**
 * Height of the eye in the front view, in metres. Any higher and the dust
 * along the foot of the glass lies over the code plates of the lowest shelf.
 */
/**
 * The long lens the front view used to have. The far country (sky and ranges)
 * is still drawn as that lens saw it: under the wider one the ranges would
 * shrink to a line and the band of light on the horizon to a stripe.
 */
const BACKDROP_FOV = 12;
/**
 * How far in front of the door the screen's glass is, in metres. The wider
 * lens is set up so that this plane, not the door's, lands where the long lens
 * put it: the screen is drawn pixel for pixel, so its size on the page must not
 * move by a fraction of one. The door itself comes out 0.3% smaller for it.
 */
const SCREEN_Z = 0.02;
const FAR_FOV = 22;
/** Where the walk starts: well off to one side, so the cabinet turns to face the visitor. */
export const FAR_AZIMUTH = 0.44;
const FAR_DISTANCE = 64;

/**
 * Room the page keeps free at the top of the window, in CSS pixels: a notch or
 * a status bar drawn over the page. 0 on a screen without one. The page sets it.
 */
export const insets = { top: 0, left: 0 };

/**
 * How the page is worked: true where the main input is a finger and nothing
 * hovers (a phone, a tablet). The page sets it. A mouse never gets the layout
 * that depends on it, however small its window.
 */
export const input = { touch: false };
/** A touch screen wider than it is tall and no taller than this is a phone on its side. */
const SHORT = 520;
/** Any window wider than it is tall and shorter than this sets the list out beside the machine too. */
const SHORT_WINDOW = 620;

/**
 * Where the walk ends: square on to the machine, from the eye of someone about
 * 1.72 m tall standing some five metres off, all but level. The cabinet stands on the right-hand golden line
 * of a wide window, with sky and the ranges above it and sand under its feet;
 * the page's words take the column to its left.
 */
export interface Stop {
  /** Where the middle of the cabinet's outline sits across a wide window, 0 to 1. */
  at: number;
  /** Vertical field of view at the stop, degrees. */
  fov: number;
  /** Height of the eye, metres. */
  eye: number;
  /** How far the eye looks down, degrees. 0 keeps every upright edge upright; a little lets them draw together towards the feet. */
  tilt: number;
  /** Height of the cabinet's outline as a share of the window's. */
  fill: number;
  /** Sand left in view under the cabinet's feet, as a share of the window's height. */
  foot: number;
  /**
   * How far the whole picture is slid down beside the words, as a share of the
   * window's height, to give the mode switch above the sign room to breathe.
   * It comes out of the sand under the feet. The lens does it (`Pose.sy`): the
   * eye, the distance and the size of the cabinet are what they were.
   */
  drop: number;
}
export const stop: Stop = { at: 0.618, fov: 28, eye: 1.6, tilt: 1, fill: 0.8, foot: 0.12, drop: 0.037 };
/** The cabinet's box, metres: half its width, its height, and how far it runs in front of and behind the origin. */
export const BOX = { x: MACHINE.width / 2 + 0.015, y: MACHINE.height, front: 0.072, back: -0.77 };

/**
 * The cabinet's outline at the stop, in pixels from where the lens's own axis
 * lands, for an eye square on at distance `d` from the origin.
 */
function outline(s: Stop, d: number, height: number) {
  const focal = height / 2 / Math.tan((s.fov * Math.PI) / 360);
  const tilt = (s.tilt * Math.PI) / 180;
  const sin = Math.sin(tilt);
  const cos = Math.cos(tilt);
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const x of [-BOX.x, BOX.x])
    for (const z of [BOX.back, BOX.front])
      for (const y of [0, BOX.y]) {
        // From the eye: `away` level towards the machine, `up` from eye height; then leaned over by the tilt.
        const away = d - z;
        const up = y - s.eye;
        const depth = away * cos - up * sin;
        const px = (focal * x) / depth;
        const py = (-focal * (up * cos + away * sin)) / depth;
        x0 = Math.min(x0, px);
        x1 = Math.max(x1, px);
        y0 = Math.min(y0, py);
        y1 = Math.max(y1, py);
      }
  return { x0, x1, y0, y1 };
}

/** What the walk needs to end at the stop, besides the frame. */
export interface StopEnd {
  /** The lens's shift, as `Pose.sx` and `Pose.sy`. */
  sx: number;
  sy: number;
  /** Height the eye looks at, at the origin's distance. */
  ty: number;
}

/** The stop's frame: the outline of the whole cabinet is what is fitted and placed. */
function stopFrame(s: Stop, width: number, height: number, base: Frame): Frame & { end: StopEnd } {
  const fit = (top: number, room: number, roomWidth: number, centre: (half: number) => number) => {
    let d = base.distance;
    let o = outline(s, d, height);
    for (let i = 0; i < 8; i++) {
      d /= Math.min(room / (o.y1 - o.y0), roomWidth / (o.x1 - o.x0));
      o = outline(s, d, height);
    }
    const half = (o.x1 - o.x0) / 2;
    const cx = centre(half);
    // Where the lens's axis lands.
    return { d, o, half, lookX: cx - (o.x0 + o.x1) / 2, lookY: top - o.y0 };
  };
  let f: ReturnType<typeof fit>;
  let stacked = base.stacked;
  if (base.side) {
    // A phone on its side: the whole height, on the left, a little sand under it.
    f = fit(0.04 * height, 0.88 * height, Infinity, (half) => insets.left + 12 + half);
  } else {
    // Sky and the ranges above it, sand under its feet. On the golden line,
    // or as near it as keeps the cabinet clear of the words' column on its
    // left (which ends 38.2% across) and inside the window on its right.
    if (!stacked) {
      f = fit((1 - s.fill - s.foot + s.drop) * height, s.fill * height, Infinity, (half) => Math.max(s.at * width, (1 - s.at) * width + 16 + half));
      // No room for both: the words go under the machine, as on a narrow window.
      if (f.lookX + (f.o.x0 + f.o.x1) / 2 + f.half > width - 12) stacked = true;
    }
    if (stacked) {
      // The room the machine has on a narrow window, less the sand left under its feet.
      const top = 110 + insets.top;
      const room = Math.min((0.9 * width * MACHINE.height) / MACHINE.width, 0.54 * height - (top - 84));
      f = fit(top, room * (1 - s.foot * 0.6), 0.9 * width, () => width / 2);
    }
  }
  f = f!;
  const scale = height / 2 / Math.tan((s.fov * Math.PI) / 360) / f.d;
  return {
    stacked,
    side: base.side,
    scale,
    cx: f.lookX,
    cy: f.lookY,
    drop: stacked ? 0 : s.drop * height,
    distance: f.d,
    shiftX: 0,
    y: s.eye,
    end: { sx: (f.lookX - width / 2) / (width / 2), sy: -(f.lookY - height / 2) / (height / 2), ty: s.eye - f.d * Math.tan((s.tilt * Math.PI) / 180) },
  };
}

export interface Frame {
  /** The list is beside or under the machine, not on its screen: phones and narrow windows. */
  stacked: boolean;
  /** A phone on its side: the machine on the left at full height, the list to its right. Also `stacked`. */
  side: boolean;
  /** Pixels per metre in the plane of the machine's front. */
  scale: number;
  /** Where the middle of the machine sits on the page, in pixels. */
  cx: number;
  cy: number;
  /** How far down the picture is slid beside the words, in pixels (`Stop.drop`). 0 where the words are not beside it. */
  drop: number;
  /** Camera distance and sideways and vertical shift, in metres. */
  distance: number;
  shiftX: number;
  y: number;
}

/**
 * The resting view: square on to the machine, the whole cabinet in frame.
 * On a wide window the machine takes nearly the full height and sits a little
 * left of centre, leaving the right for the readout. On a narrow one it sits
 * at the top and the console goes underneath.
 */
export function frontFrame(width: number, height: number): Frame & { end: StopEnd } {
  return stopFrame(stop, width, height, squareFrame(width, height));
}

function squareFrame(width: number, height: number): Frame {
  const tan = Math.tan((FRONT_FOV * Math.PI) / 360);
  let scale = (0.94 * height) / MACHINE.height;
  const machineWidth = scale * MACHINE.width;
  // A phone on its side has no height to stack in, and its machine is too
  // small for a finger to pick from its screen. The machine keeps the whole
  // height, on the left, and the list is set out in the room to its right.
  // A window with a mouse that is this short has the same trouble a little later: the rows on the
  // machine's screen would be under a dozen pixels high.
  const side = width > height && height <= (input.touch ? SHORT : SHORT_WINDOW) && width - machineWidth >= 300;
  const stacked = side || width < 720 || width - machineWidth < 420;
  let cx: number;
  let cy: number;
  if (side) {
    cx = insets.left + 12 + machineWidth / 2;
    cy = height / 2;
  } else if (stacked) {
    // Leave the lower part of the page for the list, and never run wider than the page.
    // The top bar has two rows here; the sign starts clear of the second one.
    // The cabinet ends where it always did, so the list keeps its room.
    const top = 110 + insets.top;
    scale = Math.min((0.9 * width) / MACHINE.width, (0.54 * height - (top - 84)) / MACHINE.height);
    cx = width / 2;
    cy = top + (scale * MACHINE.height) / 2;
  } else {
    const free = width - machineWidth;
    // A larger share of the free space goes to the right, for the readout.
    cx = Math.max(machineWidth / 2 + 16, free * 0.4 + machineWidth / 2);
    cy = height / 2;
  }
  // As far back as it takes for the screen's plane to be the size the long lens drew it.
  const long = height / scale / 2 / Math.tan((BACKDROP_FOV * Math.PI) / 360);
  const distance = SCREEN_Z + (height / scale / 2 / tan) * (1 - SCREEN_Z / long);
  return {
    stacked,
    side,
    scale,
    cx,
    cy,
    drop: 0,
    distance,
    shiftX: (width / 2 - cx) / scale,
    y: MACHINE.height / 2 + (cy - height / 2) / scale,
  };
}

/**
 * The camera along the walk: 0 is far out and off to one side, 1 is the front
 * view. It moves on an arc around the machine, so the cabinet seems to turn to
 * face the visitor, and it slows into the end. Pure, so scrolling back
 * retraces it exactly. Nothing but scrolling moves the camera.
 */
export function walkPose(approach: number, width: number, height: number, out: Pose, aside = 0) {
  const f = frontFrame(width, height);
  const a = clamp(approach);
  // Distance closes early; the turn finishes late and gently.
  const near = 1 - Math.pow(1 - a, 2.4);
  const turn = smooth(smooth(a));
  const endFov = stop.fov;
  const azimuth = FAR_AZIMUTH * (1 - turn);
  const distance = Math.exp(lerp(Math.log(FAR_DISTANCE), Math.log(f.distance), near));
  const fov = lerp(FAR_FOV, endFov, near);
  // `aside` slides the far view to the left by that share of the window's
  // width, to compose it with what stands beside the machine. It is given back
  // at the rate the machine grows in the picture, the same rate the front
  // view's own shift comes in at, so the machine travels across one way only.
  const perMetre = height / 2 / Math.tan((fov * Math.PI) / 360) / distance;
  const frontPerMetre = height / 2 / Math.tan((endFov * Math.PI) / 360) / f.distance;
  // Where the eye ends up, and how far the lens has to slide the picture to put the cabinet where the page wants it.
  const eyeX = 0;
  const eyeY = stop.eye;
  const shift = eyeX * near + ((aside * width) / perMetre) * (1 - (near * perMetre) / frontPerMetre);
  // The stop says where the lens's axis lands; the shift comes in as the machine grows, as `aside` goes out.
  out.sx = (f.end.sx * near * perMetre) / frontPerMetre;
  out.sy = (f.end.sy * near * perMetre) / frontPerMetre;
  const sin = Math.sin(azimuth);
  const cos = Math.cos(azimuth);
  const ty = lerp(2.4, f.end.ty, smooth(near));
  // Sideways shift is along the camera's own right, so it slides the picture without turning it.
  out.t.set(cos * shift, ty, -sin * shift);
  // The eye is one person's, at one height from the far view to the stop.
  out.p.set(sin * distance + cos * shift, eyeY, cos * distance - sin * shift);
  out.fov = fov;
  const half = Math.tan((fov * Math.PI) / 360);
  out.zoom = Math.tan((lerp(FAR_FOV, BACKDROP_FOV, near) * Math.PI) / 360) / half;
  out.slide = (out.sx * half * width) / height;
  // In by a quarter of the way: from far off none of it is a pixel's worth.
  out.depth = smooth(clamp(a / 0.25));
  // The far country is drawn about a level line of sight; by the stop it follows the eye down.
  out.level = smooth(near);
  // The sand in front of the machine stays in view to the end, and so does the light on it.
  out.close = 0;
  return out;
}

export interface Slot {
  x: number;
  y: number;
  row: number;
}
