import {
  type Material,
  type MeshPhysicalMaterial,
  type Object3D,
  CanvasTexture,
  Color,
  Group,
  Mesh,
  MeshBasicMaterial,
  PerspectiveCamera,
  PlaneGeometry,
  PointLight,
  Quaternion,
  Vector3,
} from 'three';
import type { Project } from '../content';
import { Animator, clamp, damp, easeInOutCubic, easeOutCubic, lerp, smooth } from '../motion';
import { CanModel, FILM, UNWRAP } from './can';
import { labelTexture } from './loaders';
import { GLASS_Z, SHELF_FRONT, type Machine, type ShelfCan } from './machine';
import { isBareMetal, PALE } from './silver';
import { INK_LIGHT, INK_SILVER } from './print';

export interface Rect {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** Where a can comes from, and so where it goes back to. */
export type Origin =
  | { kind: 'machine'; index: number }
  | { kind: 'card'; rect: Rect }
  | { kind: 'none' };

/** Distance from the camera at which the can is held, in metres. */
const HOLD = 0.7;
/** Share of a pre-rendered collection picture's height that the can fills. */
export const CARD_CAN_HEIGHT = 0.8;
const CAN_HEIGHT = 0.143;
const GRAVITY = 9.81;
/** Height of a can lying in the pickup bay (its axis), and of the bay floor. */
const BAY_FLOOR = 0.36;
const BAY_GROUND = 0.3245;
const CAN_RADIUS = 0.036;
/** Half the height of a can, and the room kept between a falling can and anything else. */
const CAN_HALF = CAN_HEIGHT / 2;
const CLEAR = 0.005;
/**
 * The lane a can falls in: behind the glass, in front of every shelf, price
 * tag and can below. `Machine` sets the shelves far enough in for it
 * (`DEEPER`). A can lying on its side, or standing, fits with `CLEAR` to spare
 * on both sides.
 */
const LANE_Z = (GLASS_Z + SHELF_FRONT) / 2;
/** The most a standing can may lean toward the glass in the lane without touching it. */
const LEAN = 0.05;
/** Behind the pickup flap, where the chute leaves it, and where it rolls out to. */
const BEHIND_Z = -0.168;
const BAY_Z = -0.064;
/** Below the window and above the bay the front panel hides a lying can completely. */
const HIDDEN_Y = 0.527;
/** The flap hangs from here and is this long; it is pushed up by whatever rolls out under it. */
const FLAP_HINGE = { y: 0.476, z: -0.117 };
const FLAP_REACH = CAN_RADIUS + 0.006;

const FLAP_LENGTH = 0.146;

/**
 * How far a can lying at height `y`, depth `z` holds the flap open, in
 * radians: the flap rests along the tangent from its hinge to the can. Null
 * once the can is out of the flap's reach and no longer holds it.
 */
function flapOn(y: number, z: number, radius = FLAP_REACH) {
  const dy = FLAP_HINGE.y - y;
  const dz = z - FLAP_HINGE.z;
  const d = Math.hypot(dy, dz);
  if (d <= radius) return Math.PI / 2;
  if (Math.sqrt(d * d - radius * radius) > FLAP_LENGTH) return null;
  return Math.max(0, Math.atan2(dz, dy) + Math.asin(radius / d));
}

/** Seconds the push takes: the can is seen leaving its shelf. */
const PUSH = 0.46;

/**
 * The visible part of a vend, from the shelf to the moment the front panel
 * hides the can: where it is at `t` seconds. Pure, so the clearances can be
 * worked out for every shelf place without drawing anything (`?probe`).
 *
 * The push carries the can forward along its guides, level, until it stands in
 * the lane with its whole base off the shelf. It leans a little as the base
 * comes off the edge, then drops, rolling onto its side about the axis that
 * points at the viewer, so it never needs more depth than its own width.
 */
export function dropPath(from: { y: number; z: number; lift: number; scale: number; yaw: number }) {
  // Standing level in the lane, a hair above the shelf it leaves.
  const top = from.y + 0.002;
  const fall = (t: number) => top - 0.5 * GRAVITY * Math.max(0, t - PUSH) ** 2;
  const hidden = PUSH + Math.sqrt((2 * (top - HIDDEN_Y)) / GRAVITY);
  const floor = PUSH + Math.sqrt((2 * (top - BAY_FLOOR)) / GRAVITY);
  return {
    hidden,
    floor,
    fall,
    at(t: number) {
      if (t < PUSH) {
        const k = t / PUSH;
        // Off slowly, as a pusher starts, and still moving when it leaves the edge.
        const out = k * k * (1.6 - 0.6 * k);
        // The base is past the shelf edge only at the very end: lean only then.
        const edge = smooth(clamp((k - 0.72) / 0.28));
        return {
          y: lerp(from.y + from.lift, top, smooth(clamp(k * 3))),
          z: lerp(from.z, LANE_Z, out),
          lean: LEAN * edge,
          yaw: from.yaw * (1 - smooth(clamp(k * 2))),
          roll: 0,
          scale: lerp(from.scale, 1, smooth(clamp(k * 2.5))),
        };
      }
      // Falling in the lane, turning onto its side well before the panel hides it.
      const k = smooth(clamp((t - PUSH) / ((hidden - PUSH) * 0.8)));
      return { y: fall(t), z: LANE_Z, lean: LEAN * (1 - smooth(clamp(k * 2.5))), yaw: 0, roll: (Math.PI / 2) * k, scale: 1 };
    },
  };
}

/** For checking: the lane and the sizes the drop is worked out with. */
export const DROP = { LANE_Z, CAN_RADIUS, CAN_HALF, CLEAR, PUSH };

const FOLLOW_HAND = 26;
const FOLLOW_FREE = 6.5;

/** The held can and its lamp are also on this layer, which overlay mode draws alone. */
export const HAND_LAYER = 1;

interface Rig {
  camera: PerspectiveCamera;
  /** Rides with the camera; what is held in front of the lens is added to it. */
  mount: Object3D;
  animator: Animator;
  machine: Machine | null;
  size: { width: number; height: number };
  canUrl: string;
  /** Told once the held can is loaded, so its shaders can be built before it is first shown. */
  prepareCan?(root: Object3D, label: MeshPhysicalMaterial): void;
}

/**
 * The can once it has left the shelf: the fall into the pickup bay, the move
 * to the viewer, the label that follows a drag, and the way back.
 * Everything here is 3D only. The page decides when to call it.
 */
/**
 * The held can carries its own light, so it reads the same in front of the
 * machine and over the page, and nothing else in the scene gets brighter.
 * It is lit as a round thing standing in the dark: one large soft lamp up and
 * to the left of the viewer, which shows as a broad band down the body and as
 * a narrow bright streak in the metal; a faint light from the front; and a
 * cool line along the edges from the machine behind. The lamps are fixed to
 * the view, not to the can: the can turns in their light. All of it is worked
 * out in the can's own shaders, from numbers, with no lights added to the scene.
 */
// What the renderer multiplies light by before its tone curve: the exposure set in scene.ts over the curve's own 0.6.
const TONE_GAIN = 1.05 / 0.6;
const OWN = { key: 1.2, fill: 0.04, rim: new Color(0.16, 0.26, 0.4) };
const ownLight = { uOwnKey: { value: 0 }, uOwnFill: { value: 0 }, uOwnRim: { value: new Color() } };
/** Where the lamp is, seen from the can, in the viewer's own axes: left, up, toward the viewer. */
const KEY_FROM = new Vector3(-0.21, 0.3, 0.93).normalize();
const vec3 = (v: Vector3) => `vec3( ${v.x.toFixed(4)}, ${v.y.toFixed(4)}, ${v.z.toFixed(4)} )`;

/**
 * The wall of the can under the label, seen once the label is pulled off. It shares this material
 * with a sliver under the can, so the wall is told apart by which way the surface faces.
 */
const BARE = 'Can_Aluminium';
/**
 * The bare wall, across the can from its left edge (-1) to its right (1): where the lamp's band
 * sits and how wide it is, the fainter light further round, and how bright the whole is.
 * Then its colour: how far the band is taken to plain silver, how much colour the scene's
 * reflections lose, and the faint warm reflection on the unlit side.
 */
const BARE_SHAPE = `
#define OWN_BARE
#define BARE_LAMP_AT -0.42
#define BARE_LAMP_WIDE 0.26
#define BARE_SECOND 0.16
#define BARE_SECOND_AT 0.16
#define BARE_SECOND_WIDE 0.1
#define BARE_GAIN 0.74
#define BARE_PLAIN 0.6
#define BARE_PALE 0.72
#define BARE_WARM vec3( 0.013, 0.008, 0.003 )
#define BARE_WARM_AT 0.6
#define BARE_WARM_WIDE 0.16
varying float vOwnWall;
`;

/** Turns the can's own lamps up or down together: 0 is off, 1 is the can as held. */
export function ownLightLevel(level: number) {
  ownLight.uOwnKey.value = OWN.key * level;
  ownLight.uOwnFill.value = OWN.fill * level;
  ownLight.uOwnRim.value.copy(OWN.rim).multiplyScalar(level);
}

/** Has a material of the can take the can's own light. Also used for the pictures of the can (scripts/prerender-page.js). */
export function lightItself(material: Material) {
  // The film that comes off the wall is the wall's metal over again, print and all.
  const bare = material.name === BARE || material.name === FILM;
  const film = material.name === FILM;
  const metal = isBareMetal(material);
  const before = material.onBeforeCompile;
  const key = material.customProgramCacheKey();
  material.onBeforeCompile = (shader, renderer) => {
    before.call(material, shader, renderer);
    Object.assign(shader.uniforms, ownLight);
    if (bare) {
      // 1 on the upright wall, 0 where the metal turns in at the top and bottom.
      shader.vertexShader =
        'varying float vOwnWall;\n' +
        shader.vertexShader.replace(
          '#include <beginnormal_vertex>',
          '#include <beginnormal_vertex>\n\tvOwnWall = 1.0 - smoothstep( 0.005, 0.05, abs( objectNormal.y ) );',
        );
    }
    shader.fragmentShader =
      'uniform float uOwnKey;\nuniform float uOwnFill;\nuniform vec3 uOwnRim;\n' +
      (metal ? `#define OWN_METAL\n#define OWN_PALE ${PALE}\n` : '') +
      (bare ? BARE_SHAPE : '') +
      (film ? '#define OWN_FILM\n' : '') +
      shader.fragmentShader.replace(
        '#include <lights_fragment_end>',
        `#include <lights_fragment_end>
        {
          vec3 ownN = geometryNormal;
          vec3 ownV = geometryViewDir;
          // Where the can is printed it is lit as print, where it is not as metal.
          #ifdef HAS_INK
          float ownClear = 1.0 - inkCover;
          #else
          float ownClear = 1.0;
          #endif
          vec3 ownL = ${vec3(KEY_FROM)};
          // The scene's own lamps are for the machine. Here they are turned well down, so the can
          // looks the same wherever it is held and its shape comes from one lamp.
          reflectedLight.directDiffuse *= 0.12;
          reflectedLight.directSpecular *= 0.35;
          #ifdef HAS_INK
          reflectedLight.directSpecular *= mix( 1.0, ${INK_LIGHT.gloss.toFixed(3)}, inkCover );
          #endif
          // A broad band where the surface faces the lamp, falling away smoothly to both edges.
          // Steeper than a bare cosine: the screen's tone curve flattens whatever is bright.
          float ownTurn = pow( saturate( dot( ownN, ownL ) ), 3.8 );
          #ifdef HAS_INK
          // Print is matt: full colour across the middle, darkening gently as it turns away, with no band of lamp in it.
          float ownFacing = saturate( dot( ownN, ownV ) );
          float ownRound = 1.0 - ${INK_LIGHT.edge.toFixed(3)} * max( 0.0, ${INK_LIGHT.from.toFixed(3)} - ownFacing );
          ownRound *= 1.0 - ${INK_LIGHT.lean.toFixed(3)} * ownN.x * ownFacing * ownFacing;
          // Silver ink shows the lamp faintly, in soft upright bands.
          float ownInkAcross = ownN.x / max( length( ownN.xz ), 0.001 );
          float ownSheen = 1.0${INK_SILVER.bands.map(([by, at, wide]) => ` + ${by.toFixed(3)} * exp( - pow( ( ownInkAcross - ${at.toFixed(3)} ) / ${wide.toFixed(3)}, 2.0 ) )`).join('')};
          ownRound *= mix( 1.0, ownSheen, inkSilver );
          ownTurn = mix( ownTurn, ${INK_LIGHT.gain.toFixed(3)} * ownRound, inkCover );
          #endif
          // The tone curve also lifts strong colours toward white. They are given a little less
          // light, so none ends up brighter than its artwork; white and cream get all of it.
          float ownMost = max( material.diffuseColor.r, max( material.diffuseColor.g, material.diffuseColor.b ) );
          float ownLeast = min( material.diffuseColor.r, min( material.diffuseColor.g, material.diffuseColor.b ) );
          vec3 ownPrint = material.diffuseColor * ( 1.0 - 0.32 * ( ownMost - ownLeast ) / max( ownMost, 0.001 ) );
          vec3 ownSoft = ownPrint * ( uOwnKey * ownTurn + uOwnFill * saturate( ownN.z ) );
          #ifdef HAS_INK
          // Dark print: undo the foot of the screen's tone curve (the numbers are that curve's own), so its
          // sides are not crushed. It goes by how bright the colour is as a whole, so the colour itself
          // keeps its hue and strength. Brighter print is past the foot and is not touched.
          float ownDim = dot( ownSoft, vec3( 0.2126, 0.7152, 0.0722 ) ) * ${TONE_GAIN.toFixed(3)};
          float ownFoot = 0.5 * ( sqrt( 0.000605 + ${(4 * 0.238081 * INK_LIGHT.toe).toFixed(4)} * ownDim ) - 0.0245786 );
          ownSoft *= mix( 1.0, max( 1.0, ownFoot / max( ownDim, 0.00001 ) ), inkCover );
          #endif
          // The lamp mirrored in the surface: a narrow streak in polished metal, next to nothing on the print.
          float ownSeen = dot( reflect( - ownV, ownN ), ownL );
          float ownBlur = 0.02 + material.roughness * material.roughness * 0.9;
          float ownMirror = smoothstep( 0.9 - ownBlur, 0.9 + ownBlur * 0.3, ownSeen );
          vec3 ownFresnel = material.specularColor + ( 1.0 - material.specularColor ) * pow( 1.0 - saturate( dot( ownN, ownV ) ), 5.0 );
          vec3 ownShine = ownFresnel * ownMirror * uOwnKey * mix( 0.5, 1.6, saturate( material.specularColor.g * 2.0 ) );
          #ifdef OWN_BARE
          // The broad band above treats the surface as matt, which is right for print and paint. On
          // the bare wall it gave one even pale grey, brighter than the paper beside it. The wall is
          // aluminium brushed round the can: brushing smears whatever it mirrors up and down, so the
          // lamp shows as an upright soft band from top to bottom and the dark room as upright
          // shadows, the same at every height. It is drawn as what such a wall mirrors, from left to
          // right: the lamp, the dark between, a fainter light further round, then the unlit side.
          float ownWall = vOwnWall * ownClear;
          float ownAcross = ownN.x / max( length( ownN.xz ), 0.001 );
          float ownLamp = exp( - pow( ( ownAcross - BARE_LAMP_AT ) / BARE_LAMP_WIDE, 2.0 ) );
          float ownSecond = BARE_SECOND * exp( - pow( ( ownAcross - BARE_SECOND_AT ) / BARE_SECOND_WIDE, 2.0 ) );
          // Aluminium is a cool grey, not blue. The lamp's band is taken most of the way to a plain
          // silver white, with the metal's own tint left only faintly in it.
          vec3 ownMetal = mix( material.specularColorBlended, vec3( dot( material.specularColorBlended, vec3( 0.2126, 0.7152, 0.0722 ) ) ), BARE_PLAIN );
          vec3 ownBrushed = ownMetal * uOwnKey * BARE_GAIN * ( ownLamp + ownSecond );
          #if defined( OWN_FILM ) && defined( HAS_INK )
          // The film once it lies flat. Round the can its bare metal is the wall's: an upright band of
          // lamp and the dark room beside it. A flat sheet mirrors one direction all over, and drawn
          // as the wall it came out one dark grey with the print hard to read on it. Flat, it faces
          // the lamp like a sheet of foil held up to it: bright silver from end to end, a little
          // brighter towards the lamp. What is still curved, on the can or curling off it, is told
          // by the surface turning from one pixel to the next, and stays as the wall.
          float ownFlat = 1.0 - smoothstep( 0.0005, 0.003, length( fwidth( ownN ) ) );
          float ownSheet = 0.6 + 0.28 * exp( - pow( ( vInkUv.x - 0.3 ) / 0.42, 2.0 ) );
          ownBrushed = mix( ownBrushed, ownMetal * uOwnKey * BARE_GAIN * ownSheet, ownFlat );
          #endif
          ownSoft *= 1.0 - ownWall;
          ownShine = mix( ownShine, ownBrushed, ownWall );
          // The machine's lamps would mirror as a hard bar on the unlit side.
          reflectedLight.directSpecular *= 1.0 - 0.7 * ownWall;
          // A trace of the machine's warm paint, low on the unlit side.
          ownShine += BARE_WARM * exp( - pow( ( ownAcross - BARE_WARM_AT ) / BARE_WARM_WIDE, 2.0 ) ) * uOwnKey * ownWall;
          #endif
          vec3 ownRim = uOwnRim;
          #ifdef OWN_METAL
          // Bare metal mirrors the night sky, which left it looking painted blue: the wall under the
          // label on its unlit side, the shoulder and the foot all over. Everything it mirrors of the
          // scene keeps its brightness and loses most of its colour, so the can is the same silver
          // here as on the shelf.
          const vec3 ownGrey = vec3( 0.2126, 0.7152, 0.0722 );
          #ifdef OWN_BARE
          float ownPale = mix( OWN_PALE, BARE_PALE, vOwnWall ) * ownClear;
          #else
          float ownPale = OWN_PALE * ownClear;
          #endif
          reflectedLight.directSpecular = mix( reflectedLight.directSpecular, vec3( dot( reflectedLight.directSpecular, ownGrey ) ), ownPale );
          reflectedLight.indirectSpecular = mix( reflectedLight.indirectSpecular, vec3( dot( reflectedLight.indirectSpecular, ownGrey ) ), ownPale );
          reflectedLight.directDiffuse = mix( reflectedLight.directDiffuse, vec3( dot( reflectedLight.directDiffuse, ownGrey ) ), ownPale );
          reflectedLight.indirectDiffuse = mix( reflectedLight.indirectDiffuse, vec3( dot( reflectedLight.indirectDiffuse, ownGrey ) ), ownPale );
          #ifdef USE_CLEARCOAT
          clearcoatSpecularDirect = mix( clearcoatSpecularDirect, vec3( dot( clearcoatSpecularDirect, ownGrey ) ), ownPale );
          clearcoatSpecularIndirect = mix( clearcoatSpecularIndirect, vec3( dot( clearcoatSpecularIndirect, ownGrey ) ), ownPale );
          #endif
          ownRim = mix( ownRim, vec3( dot( ownRim, ownGrey ) ), ownPale );
          #endif
          reflectedLight.directDiffuse += ownSoft;
          reflectedLight.directSpecular += ownShine;
          // From behind, and more from the right, where the machine's window is.
          float ownEdge = pow( 1.0 - saturate( dot( ownN, ownV ) ), 3.0 );
          #ifdef HAS_INK
          ownEdge *= mix( 1.0, ${INK_LIGHT.rim.toFixed(3)}, inkCover );
          #endif
          reflectedLight.directSpecular += ownRim * ownEdge * ( 0.45 + 0.55 * saturate( ownN.x * 0.5 + 0.5 ) );
        }`,
      );
  };
  material.customProgramCacheKey = () => `${key}|${bare ? 'held-bare' : metal ? 'held-metal' : 'held'}`;
}

export class Hand {
  readonly group = new Group();
  private backdrop: Mesh;
  private light: PointLight;
  private can: CanModel | null = null;
  private loading: Promise<CanModel> | null = null;
  private project: Project | null = null;
  private offset = { x: 0, y: 0, scale: 1 };
  private targetTime = 0;
  /** Rate of change of the clip time, kept so a release carries on at the hand's speed. */
  private timeVelocity = 0;
  /** Stiffness of the follow: tight under the hand, looser once released. */
  private follow = FOLLOW_HAND;
  private settled: (() => void) | null = null;
  /** The clip time from which a label running open counts as there (`roll`). */
  private nearEnough = Infinity;
  private shadow: Mesh | null = null;
  /** The held can's metal, worn by the shelf can on its way to the viewer. */
  private metal: Object3D | null = null;
  /** Counts takings, so the steps of an abandoned one can tell that it is over. */
  private taking = 0;
  private abandon: (() => void) | null = null;
  /**
   * The shelf can that is sliding forward to fill the place of the one just
   * taken. It belongs to no taking: closing leaves it to finish, and only
   * taking that same can again, or the next restocking, ends it early.
   */
  private restocking: ShelfCan | null = null;
  /** Counts the flap's swings shut, so an old one stops when the next can reaches the flap. */
  private swing = 0;
  /** The fade in progress: what the materials were before it, and how far it has gone. */
  private fading: { before: { m: Material; transparent: boolean; opacity: number }[]; left: number } | null = null;
  private backdropTarget = 0;
  /** The drop as a function of time and the sizes it assumes, for measuring scripts (`?probe`). */
  readonly dropCheck = { path: dropPath, ...DROP };
  /** True from take() until the can has gone again. */
  active = false;

  constructor(private rig: Rig) {
    // Hung from the mount, which leans with the lens's shift, so the middle of the window stays the middle.
    const camera = rig.mount;
    this.group.visible = false;
    camera.add(this.group);
    // A dark sheet between the can and the world, so the can reads clearly.
    this.backdrop = new Mesh(
      new PlaneGeometry(1, 1),
      new MeshBasicMaterial({ color: 0x030814, transparent: true, opacity: 0, depthWrite: false, fog: false }),
    );
    this.backdrop.position.z = -(HOLD + 0.45);
    this.backdrop.renderOrder = 50;
    this.backdrop.visible = false;
    camera.add(this.backdrop);
    this.light = new PointLight(0xfff3e4, 0, 4, 2);
    this.light.position.set(-0.35, 0.35, -0.15);
    this.light.layers.enable(HAND_LAYER);
    camera.add(this.light);
  }

  /** Starts fetching the model, so the first vend does not wait for it. */
  preload() {
    this.loading ??= CanModel.load(this.rig.canUrl).then((can) => {
      this.can = can;
      can.root.traverse((o) => {
        o.layers.enable(HAND_LAYER);
        const m = (o as Mesh).material;
        if (m && !Array.isArray(m)) lightItself(m);
      });
      this.group.add(can.root);
      this.rig.prepareCan?.(can.root, can.label);
      return can;
    });
    // A failed fetch is not kept: the next vend asks for the model again.
    const attempt = this.loading;
    attempt.catch(() => {
      if (this.loading === attempt) this.loading = null;
    });
    return this.loading;
  }

  private get unitsToPx() {
    const { camera, size } = this.rig;
    return size.height / (2 * HOLD * Math.tan((camera.fov * Math.PI) / 360));
  }

  /** Scale at which the unrolled label and can fit the viewport. */
  private fitScale() {
    const { camera, size } = this.rig;
    const viewH = 2 * HOLD * Math.tan((camera.fov * Math.PI) / 360);
    const viewW = viewH * (size.width / size.height);
    const portrait = size.width < size.height;
    const bounds = this.can?.unrolledBounds ?? { minX: -0.156, maxX: 0.156, minY: -0.072, maxY: 0.072 };
    const w = bounds.maxX - bounds.minX;
    return Math.min(((portrait ? 0.92 : 0.6) * viewW) / w, ((portrait ? 0.36 : 0.44) * viewH) / CAN_HEIGHT);
  }

  private place() {
    const s = this.fitScale() * this.offset.scale;
    this.group.position.set(this.offset.x, this.offset.y, -HOLD);
    this.group.scale.setScalar(s);
    const { camera, size } = this.rig;
    const d = -this.backdrop.position.z;
    const h = 2 * d * Math.tan((camera.fov * Math.PI) / 360) * 1.3;
    this.backdrop.scale.set(h * Math.max(1, size.width / size.height), h, 1);
  }

  /** Offset and scale that put the held can exactly over a picture on the page. */
  private matchRect(rect: Rect) {
    const { size } = this.rig;
    const px = this.unitsToPx;
    return {
      x: (rect.left + rect.width / 2 - size.width / 2) / px,
      y: -(rect.top + rect.height / 2 - size.height / 2) / px,
      scale: (rect.height * CARD_CAN_HEIGHT) / px / CAN_HEIGHT / this.fitScale(),
    };
  }

  private async dress(project: Project) {
    // The last project asked for is the one the can wears: an earlier one whose
    // artwork arrives later (its taking was abandoned) changes nothing.
    this.project = project;
    const can = await this.preload();
    const thumb = await labelTexture(project.thumb).catch(() => null);
    if (this.project === project) can.setTexture(thumb, project);
    // Sharper artwork for the close view, swapped in when it arrives.
    labelTexture(project.label)
      .then((tex) => {
        if (this.project === project) can.setTexture(tex, project);
      })
      .catch(() => {});
    return can;
  }

  /**
   * The animator for one taking. Once that taking is abandoned its steps stop
   * at the next frame and touch nothing more, so what `abort` put back stays put.
   */
  private stepsOf(taking: number) {
    const { animator } = this.rig;
    const live = () => taking === this.taking;
    return {
      tween: (seconds: number, update: (k: number) => void, ease?: (k: number) => number) =>
        animator.tween(seconds, (k) => { if (live()) update(k); }, ease),
      run: (update: (elapsed: number, dt: number) => boolean) => animator.run((t, dt) => live() && update(t, dt)),
      wait: (seconds: number) => animator.wait(seconds),
      stale: () => !live(),
    };
  }

  /**
   * Brings a can to the viewer, label still rolled. `onShown` runs once the
   * held can is in the scene, before it starts to move. Resolves to false, at
   * once, if the taking is abandoned on the way (see `abort`).
   */
  async take(project: Project, origin: Origin, onShown?: () => void) {
    const taking = ++this.taking;
    const abandoned = new Promise<void>((resolve) => (this.abandon = resolve));
    await Promise.race([this.bring(taking, project, origin, onShown), abandoned]);
    return taking === this.taking;
  }

  /**
   * Abandons a can that is on its way: the can, the flap and the shelf are as
   * they were before, at once, and `take` resolves.
   */
  abort() {
    this.taking++;
    this.abandon?.();
    this.abandon = null;
    this.shadow?.removeFromParent();
    this.blackout(false);
    this.finish();
  }

  private async bring(taking: number, project: Project, origin: Origin, onShown?: () => void) {
    const { machine } = this.rig;
    const animator = this.stepsOf(taking);
    const stale = animator.stale;
    this.endFade();
    this.active = true;
    this.targetTime = 0;
    this.timeVelocity = 0;
    this.offset = { x: 0, y: 0, scale: 1 };
    this.backdrop.visible = true;
    const dressed = this.dress(project);
    // Looked at below, after the fall. Failing meanwhile is not an unhandled error.
    dressed.catch(() => {});

    if (origin.kind === 'machine' && machine) {
      const shelf = machine.cans[origin.index];
      await this.drop(animator, machine, shelf);
      const can = await dressed;
      if (stale()) return;
      can.setTime(0);
      this.backdropTarget = 0.82;
      this.place();
      await this.fly(animator, shelf, true);
      if (stale()) return;
      this.group.visible = true;
      this.shadow?.removeFromParent();
      // The row restocks while the visitor looks at the can: the next one
      // slides forward out of the dark. Closing later has nothing to put back.
      this.restock(machine, shelf, origin.index);
      return;
    }

    const can = await dressed;
    if (stale()) return;
    can.setTime(0);
    this.backdropTarget = 1;
    this.group.visible = true;
    this.place();
    onShown?.();
    if (origin.kind === 'card') {
      const from = this.matchRect(origin.rect);
      await animator.tween(
        0.55,
        (k) => {
          this.offset.x = lerp(from.x, 0, k);
          this.offset.y = lerp(from.y, 0, k);
          this.offset.scale = lerp(from.scale, 1, k);
        },
        easeInOutCubic,
      );
    } else {
      await animator.tween(0.3, (k) => (this.offset.scale = lerp(0.86, 1, k)), easeOutCubic);
    }
  }

  /**
   * The next can of the row slides forward out of the dark, into the place of
   * the one that was taken. Nothing that ends a taking ends this: it has its
   * own life, and gives the can back to the shelf (`held`) only if it is still
   * the one running when it is done.
   */
  private restock(machine: Machine, shelf: ShelfCan, index: number) {
    this.settleRestock();
    const home = machine.home(index);
    const g = shelf.group;
    machine.dress(shelf, null);
    g.rotation.set(0, 0, 0);
    g.scale.setScalar(1);
    g.position.set(home.x, home.y, home.z - 0.1);
    this.restocking = shelf;
    const live = () => this.restocking === shelf && shelf.held;
    void this.rig.animator
      .tween(0.5, (k) => { if (live()) g.position.z = lerp(home.z - 0.1, home.z, k); }, easeOutCubic)
      .then(() => {
        if (!live()) return;
        this.restocking = null;
        shelf.held = false;
      });
  }

  /** Ends a restocking at once, the can in its place on the shelf. */
  private settleRestock() {
    const shelf = this.restocking;
    const machine = this.rig.machine;
    if (!shelf) return;
    this.restocking = null;
    if (!machine || !shelf.held) return;
    const home = machine.home(machine.cans.indexOf(shelf));
    shelf.group.position.set(home.x, home.y, home.z);
    shelf.group.rotation.set(0, 0, 0);
    shelf.group.scale.setScalar(1);
    shelf.held = false;
  }

  /**
   * Out of the machine the way a real one does it, and inside the cabinet all
   * the way. The can is pushed forward along its guides until it stands clear
   * of its shelf, in the lane behind the glass; it tips, and falls there, in
   * front of every shelf, tag and can below, lit by the same tubes. It goes
   * out of sight behind the front panel, lands behind the pickup flap, then
   * rolls out under the flap, which rides up over it and stays resting on it.
   * Nothing is drawn over the glass or the frame: every position here is
   * behind them, and the depth buffer does the rest.
   *
   * `dropPath` is the same movement as a function of time, so it can be checked.
   */
  private async drop(animator: ReturnType<Hand['stepsOf']>, machine: Machine, shelf: ShelfCan) {
    const g = shelf.group;
    const flap = machine.flap;
    // The same can again while it was still sliding into place: it goes from where it is.
    if (this.restocking === shelf) this.restocking = null;
    shelf.held = true;
    machine.current = -1;
    const x = g.position.x;
    const path = dropPath({ y: shelf.slot.y, z: g.position.z, lift: g.position.y - shelf.slot.y, scale: g.scale.x, yaw: g.rotation.y });
    await animator.run((t) => {
      const at = path.at(Math.min(t, path.hidden));
      g.position.set(x, at.y, at.z);
      g.rotation.set(at.lean, at.yaw, at.roll);
      g.scale.setScalar(at.scale);
      return t < path.hidden;
    });
    if (animator.stale()) return;
    // Behind the front panel now, on its way down the chute to the back of the bay.
    g.rotation.set(0, 0, Math.PI / 2);
    g.scale.setScalar(1);
    await animator.run((t) => {
      g.position.set(x, Math.max(BAY_FLOOR, path.fall(path.hidden + t)), BEHIND_Z);
      return path.hidden + t < path.floor;
    });
    if (animator.stale()) return;
    // It lands against the back of the flap, which jumps. From here the flap
    // is this can's: a swing shut left over from the one before stops.
    this.swing++;
    void animator.run((t) => {
      if (g.position.z > BEHIND_Z + 0.002) return false;
      flap.rotation.x = -0.07 * Math.exp(-t * 16) * Math.abs(Math.cos(t * 34));
      return t < 0.3;
    });
    await animator.wait(0.2);
    if (animator.stale()) return;
    // Rolls out under the flap. The flap is carried by the can, not timed.
    const lie = new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), Math.PI / 2);
    const axis = new Vector3(1, 0, 0);
    const shadow = this.shadowFor(machine);
    shadow.position.set(x, BAY_GROUND + 0.001, BAY_Z);
    const travel = BAY_Z - BEHIND_Z;
    await animator.run((t) => {
      // Out quickly, then a short rock back as it comes to rest.
      const k = clamp(t / 0.5);
      const out = 1 - (1 - k) ** 3;
      const rock = 0.006 * Math.exp(-Math.max(0, t - 0.42) * 9) * Math.sin(Math.max(0, t - 0.42) * 17);
      const z = BEHIND_Z + travel * out - rock;
      g.position.set(x, BAY_FLOOR, z);
      g.quaternion.setFromAxisAngle(axis, (z - BEHIND_Z) / CAN_RADIUS).multiply(lie);
      flap.rotation.x = -(flapOn(BAY_FLOOR, z) ?? 0);
      shadow.position.z = z;
      (shadow.material as MeshBasicMaterial).opacity = 0.62 * smooth(clamp((z - FLAP_HINGE.z) / 0.045));
      return t < 0.95;
    });
  }

  /** The soft shadow under a can lying in the bay. */
  private shadowFor(machine: Machine) {
    if (!this.shadow) {
      const canvas = document.createElement('canvas');
      canvas.width = 128;
      canvas.height = 64;
      const c = canvas.getContext('2d')!;
      c.translate(64, 32);
      c.scale(1, 0.5);
      const fill = c.createRadialGradient(0, 0, 6, 0, 0, 62);
      fill.addColorStop(0, 'rgba(0, 0, 0, 1)');
      fill.addColorStop(0.55, 'rgba(0, 0, 0, 0.55)');
      fill.addColorStop(1, 'rgba(0, 0, 0, 0)');
      c.fillStyle = fill;
      c.fillRect(-64, -64, 128, 128);
      this.shadow = new Mesh(
        new PlaneGeometry(0.2, 0.1),
        new MeshBasicMaterial({ map: new CanvasTexture(canvas), transparent: true, opacity: 0, depthWrite: false, fog: false }),
      );
      this.shadow.rotation.x = -Math.PI / 2;
      this.shadow.renderOrder = 2;
    }
    machine.flap.parent!.add(this.shadow);
    return this.shadow;
  }

  /** Moves the shelf can between the pickup bay and the held position. */
  private fly(animator: ReturnType<Hand['stepsOf']>, shelf: ShelfCan, toHand: boolean) {
    const { camera } = this.rig;
    const g = shelf.group;
    const bay = g.position.clone();
    const bayQ = g.quaternion.clone();
    const shade = this.shadow ? (this.shadow.material as MeshBasicMaterial) : null;
    const shade0 = shade?.opacity ?? 0;
    // Up over the lip of the bay, then out.
    const ctrl = bay.clone().add(new Vector3(0, 0.08, 0.5));
    const { machine } = this.rig;
    let released = !machine;
    // Out of the cabinet the shelf can's metal is the held can's own metal, in
    // the held can's own light: nothing of the cabinet is left for it to
    // mirror, and where the held can takes its place the two are the same.
    // That light comes up as the can leaves the dark of the bay.
    if (toHand && this.can) machine?.dress(shelf, (this.metal ??= this.can.metalCopy()));
    const held = new Vector3();
    const heldQ = new Quaternion();
    const a = new Vector3();
    const b = new Vector3();
    return animator.tween(
      toHand ? 0.72 : 0.5,
      (raw) => {
        const k = toHand ? raw : 1 - raw;
        camera.updateWorldMatrix(true, true);
        this.group.getWorldPosition(held);
        camera.getWorldQuaternion(heldQ);
        a.lerpVectors(bay, ctrl, k);
        b.lerpVectors(ctrl, held, k);
        g.position.lerpVectors(a, b, k);
        g.quaternion.slerpQuaternions(bayQ, heldQ, smooth(k));
        g.scale.setScalar(lerp(1, this.group.scale.x, k));
        if (shade) shade.opacity = shade0 * clamp(1 - k * 5);
        // On the shelf a silver can shows its own metal where its print is silver ink. The ink comes in on the way out.
        if (toHand && this.can) this.can.print.uInkBare.value = 1 - smooth(clamp((k - 0.1) / 0.75));
        if (machine && !released) {
          // The flap lies on the can for as long as it can reach it, then drops
          // shut and swings out twice, less each time.
          const held = flapOn(g.position.y, g.position.z, FLAP_REACH * g.scale.x);
          if (held !== null) machine.flap.rotation.x = -held;
          else {
            released = true;
            const open = -machine.flap.rotation.x;
            const swinging = ++this.swing;
            void animator.run((t) => {
              // The next can has reached the flap meanwhile.
              if (swinging !== this.swing) return false;
              const fallen = clamp(t / 0.2);
              const swing = t > 0.2 ? 0.15 * Math.exp(-(t - 0.2) * 9) * Math.abs(Math.sin((t - 0.2) * 15)) : 0;
              machine.flap.rotation.x = -(open * (1 - fallen * fallen) + swing);
              return t < 1 || ((machine.flap.rotation.x = 0), false);
            });
          }
        }
      },
      easeInOutCubic,
    );
  }

  /** Label follows the pointer: `dx` is how far it has been dragged, in CSS pixels. */
  pull(dx: number) {
    if (!this.can) return 0;
    this.follow = FOLLOW_HAND;
    this.targetTime = this.can.timeForPull(dx / (this.unitsToPx * this.group.scale.x));
    return this.targetTime / UNWRAP;
  }

  get progress() {
    return this.targetTime / UNWRAP;
  }

  /**
   * Takes hold of the label where it is now, on its way somewhere by itself. Whatever was waiting
   * for it to get there is told it has stopped. Returns how far a pull has it out this much, in
   * CSS pixels, for the drag that follows to start from.
   */
  hold() {
    if (!this.can) return 0;
    const time = this.can.time;
    const px = this.unitsToPx * this.group.scale.x;
    // `timeForPull` never goes down as the pull grows: the pull that gives this moment is found by halving.
    let low = 0;
    let high = 1;
    while (this.can.timeForPull(high) < time && high < 64) high *= 2;
    for (let i = 0; i < 40; i++) {
      const mid = (low + high) / 2;
      if (this.can.timeForPull(mid) < time) low = mid;
      else high = mid;
    }
    this.follow = FOLLOW_HAND;
    this.targetTime = time;
    this.settled?.();
    return high * px;
  }

  /**
   * Lets go: the label runs on to fully open or back to closed. It carries on
   * from where it is and at the speed it had, so nothing jumps at the release.
   * Opening, `early` is the share of the way that may still be ahead of it when
   * this returns: what comes next then begins over the end of the label's own
   * movement, which carries on underneath, and not after it.
   */
  async roll(open: boolean, early = 0) {
    if (!this.can) return;
    this.follow = FOLLOW_FREE;
    this.targetTime = open ? UNWRAP : 0;
    this.settled?.();
    this.nearEnough = open ? UNWRAP * (1 - early) : Infinity;
    await new Promise<void>((resolve) => (this.settled = resolve));
    this.settled = null;
    this.nearEnough = Infinity;
  }

  async swap(project: Project) {
    await this.dress(project);
  }

  /**
   * Closing: the held can fades out where it is, quickly. It does not travel
   * back; the shelf was restocked when it left.
   */
  async vanish(seconds = 0.24) {
    // Nothing in the hand to fade: the taking was abandoned, or the can has
    // already gone behind the project's page (`recede`).
    if (!this.active || !this.group.visible) return this.finish();
    this.backdropTarget = 0;
    await this.fade(seconds, easeOutCubic);
    this.finish();
  }

  /**
   * The project's page has come over the can: the can and its unrolled label
   * fade away behind it, so that nothing of them is left beside a page that is
   * narrower than they are. `after` is how long the page needs to get there.
   * The hand stays as it is otherwise; closing ends it (`vanish`).
   */
  async recede(after = 0.22, seconds = 0.38) {
    if (!this.active || !this.group.visible) return;
    const taking = this.taking;
    await this.rig.animator.wait(after);
    // Closed or taken again meanwhile: that has dealt with the can.
    if (taking !== this.taking || !this.active || !this.group.visible) return;
    await this.fade(seconds, smooth);
  }

  /**
   * Fades the can's materials to nothing, hides it, and leaves the materials
   * as they were. One fade at a time: a second one (closing while the can is
   * already going behind the page) carries on from where the first has got to
   * and is the one that ends it, so the materials are put back once, to what
   * they were before either.
   */
  private async fade(seconds: number, ease: (k: number) => number) {
    let fading = this.fading;
    if (!fading) {
      const materials = new Set<Material>();
      this.can?.root.traverse((o) => {
        const m = (o as Mesh).material;
        if (m && !Array.isArray(m)) materials.add(m);
      });
      fading = { before: [...materials].map((m) => ({ m, transparent: m.transparent, opacity: m.opacity })), left: 1 };
      for (const m of materials) m.transparent = true;
    }
    // A new object each time: the fade that finds another in its place has been taken over.
    const mine = (this.fading = { before: fading.before, left: fading.left });
    const from = mine.left;
    await this.rig.animator.tween(seconds, (k) => {
      if (this.fading !== mine) return;
      mine.left = from * (1 - k);
      for (const { m, opacity } of mine.before) m.opacity = opacity * mine.left;
    }, ease);
    if (this.fading !== mine) return;
    this.group.visible = false;
    this.endFade();
  }

  /** Puts the can's materials back as they were before a fade, and ends it. */
  private endFade() {
    const fading = this.fading;
    if (!fading) return;
    this.fading = null;
    for (const { m, transparent, opacity } of fading.before) {
      m.transparent = transparent;
      m.opacity = opacity;
      m.needsUpdate = true;
    }
  }

  /** Drops everything at once. Used when a sequence is abandoned. */
  finish() {
    const { machine } = this.rig;
    this.active = false;
    this.group.visible = false;
    this.backdropTarget = 0;
    this.targetTime = 0;
    this.can?.setTime(0);
    // Shown without a flight (over the Collection page), the can is printed in full.
    if (this.can) this.can.print.uInkBare.value = 0;
    this.shadow?.removeFromParent();
    this.endFade();
    if (machine) {
      // The flap is shut from here on: a swing shut still playing must not open it again by a hair.
      this.swing++;
      machine.flap.rotation.x = 0;
      machine.cans.forEach((c, i) => {
        // Every can that is off its shelf or in the held can's metal goes back,
        // whatever it says of itself. Not the one sliding into place: that is
        // on its shelf already, and finishes on its own.
        if (c === this.restocking || (!c.held && !c.standIn)) return;
        const home = machine.home(i);
        c.group.position.set(home.x, home.y, home.z);
        c.group.rotation.set(0, 0, 0);
        c.group.scale.setScalar(1);
        c.group.visible = true;
        c.held = false;
        machine.dress(c, null);
      });
    }
  }

  /** Screen rectangle of the label as it is drawn now: its outermost points, projected. */
  labelRect(open = false): Rect | null {
    if (!this.can) return null;
    const { camera, size } = this.rig;
    this.place();
    // `open` asks where it will be once fully unrolled, while it is still easing in.
    const now = this.can.time;
    if (open) this.can.setTime(UNWRAP);
    camera.updateWorldMatrix(true, true);
    let left = Infinity;
    let right = -Infinity;
    let top = Infinity;
    let bottom = -Infinity;
    this.can.eachLabelPoint((v) => {
      v.project(camera);
      const x = ((v.x + 1) / 2) * size.width;
      const y = ((1 - v.y) / 2) * size.height;
      left = Math.min(left, x);
      right = Math.max(right, x);
      top = Math.min(top, y);
      bottom = Math.max(bottom, y);
    });
    if (open) this.can.setTime(now);
    return { left, top, width: right - left, height: bottom - top };
  }

  /** Screen rectangle of the can as it is held now. */
  canRect(): Rect {
    const a = this.toScreen(-0.037, 0.072);
    const b = this.toScreen(0.037, -0.072);
    return { left: a.x, top: a.y, width: b.x - a.x, height: b.y - a.y };
  }

  private toScreen(x: number, y: number) {
    const { camera, size } = this.rig;
    this.place();
    camera.updateWorldMatrix(true, true);
    const v = new Vector3(x, y, 0);
    this.group.localToWorld(v).project(camera);
    return { x: ((v.x + 1) / 2) * size.width, y: ((1 - v.y) / 2) * size.height };
  }

  /** Called every frame. Returns true while something is still settling. */
  update(dt: number) {
    const material = this.backdrop.material as MeshBasicMaterial;
    let moving = false;
    if (Math.abs(material.opacity - this.backdropTarget) > 0.004) {
      material.opacity = damp(material.opacity, this.backdropTarget, 7, dt);
      moving = true;
    } else material.opacity = this.backdropTarget;
    this.backdrop.visible = material.opacity > 0.004;
    const lit = clamp(material.opacity * 1.4);
    this.light.intensity = 0.55 * lit;
    ownLightLevel(lit);
    if (!this.active) return moving;
    this.place();
    if (this.can) {
      // A critically damped spring towards the target: position and speed are
      // both continuous, whether the hand is leading or has let go.
      const w = this.follow;
      const gap = this.targetTime - this.can.time;
      if (Math.abs(gap) > 0.0015 || Math.abs(this.timeVelocity) > 0.01) {
        // Small steps keep the spring stable at any frame rate.
        const steps = Math.max(1, Math.ceil(dt / 0.008));
        const h = dt / steps;
        let time = this.can.time;
        for (let i = 0; i < steps; i++) {
          this.timeVelocity += (w * w * (this.targetTime - time) - 2 * w * this.timeVelocity) * h;
          time += this.timeVelocity * h;
        }
        // The ends are hard stops.
        if (time <= 0 || time >= UNWRAP) {
          time = clamp(time, 0, UNWRAP);
          this.timeVelocity = 0;
        }
        this.can.setTime(time);
        moving = true;
        // As good as there: whatever follows starts now, joined to this
        // movement, while the last fraction eases out underneath.
        if (Math.abs(this.targetTime - time) < 0.01 && Math.abs(this.timeVelocity) < 0.12) this.settled?.();
        else if (time >= this.nearEnough) this.settled?.();
      } else {
        if (this.can.time !== this.targetTime) this.can.setTime(this.targetTime);
        this.timeVelocity = 0;
        this.settled?.();
      }
    }
    return moving;
  }

  /** Makes the backdrop fully opaque at once, for views with no machine behind. */
  blackout(on: boolean) {
    this.backdropTarget = on ? 1 : 0;
    (this.backdrop.material as MeshBasicMaterial).opacity = this.backdropTarget;
    this.backdrop.visible = on;
  }
}
