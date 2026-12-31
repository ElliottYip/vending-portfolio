import {
  Box3,
  BoxGeometry,
  Color,
  CylinderGeometry,
  Group,
  Material,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshPhysicalMaterial,
  Object3D,
  PointLight,
  Scene,
  SpotLight,
  Sprite,
  SpriteMaterial,
  Texture,
  AdditiveBlending,
  CanvasTexture,
  SRGBColorSpace,
  Vector3,
  type WebGLRenderer,
  Vector2,
} from 'three';
import { applySurface } from './surface';
import { CabinetLight } from './cabinet-light';
import { BodyLight } from './body-light';
import { KEY_STEP, Relief } from './relief';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Project } from '../content';
import { clamp, damp, reducedMotion } from '../motion';
import { Flicker } from './flicker';
import type { Slot } from './camera';
import { labelTexture, loadModel } from './loaders';
import { makePrint, printOn, type Print } from './print';
import { ScreenUI } from './screen';
import { screenGlass, type ScreenGlass } from './screen-glass';
import { makeSilver, SILVER } from './silver';

export type Pick =
  | { kind: 'can'; index: number }
  | { kind: 'button'; name: 'prev' | 'next' | 'vend' }
  | { kind: 'screen' }
  | { kind: 'about' };

export interface ShelfCan {
  project: Project;
  group: Group;
  slot: Slot;
  /** The can's body: its metal, with this project's artwork printed on it. */
  wall: MeshPhysicalMaterial;
  print: Print;
  /** 0 to 1, how strongly the can is lit up as the current choice. */
  glow: number;
  /** Every part of the can that is drawn. */
  metal: Mesh[];
  /** What is shown in place of those parts while the can is out of the cabinet (see `Machine.dress`). */
  standIn: Object3D | null;
  /** A few cans stand a little crooked, as if put back by hand. Radians. */
  yaw: number;
  /** 0 to 1: how much of this can's light comes from the faulty tube. */
  share: number;
  /** While true the vend sequence owns the transform. */
  held: boolean;
}

// Shelf geometry of the model, in metres: the cabinet is 1.26 m wide.
const ROW_Y = [1.426, 1.189, 0.953, 0.717];
const CENTRE_X = -0.211;
/** From one can to the next with five on a shelf. Four stand 1.12 of this apart: 13.8 cm. */
const PITCH = 0.1232;
/**
 * How much deeper the cabinet's inside is than in the source model, in metres.
 *
 * As drawn, the shelves come within a centimetre of the glass, so a can
 * leaving its row has nowhere to fall but through the shelves below. Here the
 * shelves, their cans, guides, stops and price tags, the tubes and the back
 * wall all stand this much further in, and the side walls are that much
 * longer. That leaves a clear lane behind the glass, one can wide, for a can
 * to drop down in front of everything (see `Hand.drop`). From the front the
 * cans are under one percent smaller.
 */
export const DEEPER = 0.088;
/** Depth at which the shelf cans stand, and the foremost edge of the shelves: the chrome trim along each. */
export const CAN_Z = -0.083 - DEEPER;
export const SHELF_FRONT = -0.005 - DEEPER;
/** The inside face of the window. */
export const GLASS_Z = -0.004;
/** The window opening, with the frame's inner faces. */
const INSIDE = { x: [-0.565, 0.145], y: [0.55, 1.625] } as const;
/** Where ABOUT ME and its arrow stand on the sign, with room for a fingertip. The sign's face ends at 0.566. */
const ABOUT = { x: [0.225, 0.566] } as const;
/** The middle of the screen. */
export const SCREEN_X = 0.374;
/** Lamps that stay at the front when the inside goes back: whatever hangs above `y`, and what is nearer the glass than `z` and outside `x`. */
const FRONT_LAMPS = { z: -0.062, y: 1.54, x: [INSIDE.x[0] + 0.04, INSIDE.x[1] - 0.04] } as const;
/** Aluminium with no print on it: an empty can all over, and every can above and below its label. */
const BLANK = SILVER;
/**
 * A can's material as that bare metal, gone a little dull and with no varnish:
 * it mirrors the tubes as a soft sheen, not as glints.
 */
function bareMetal(from: MeshPhysicalMaterial) {
  const metal = from.clone();
  metal.map = metal.emissiveMap = null;
  metal.color.copy(BLANK);
  metal.emissive.set(0x000000);
  metal.metalness = 0.92;
  metal.roughness = 0.4;
  metal.clearcoat = 0;
  return metal;
}
/** A can's own materials; the rest of a can is bare metal that all cans share. */
const PER_CAN = /^(Can_Neck|Label_Print)$/;
/** How strongly a can's surfaces mirror the cabinet around them. */
const MIRROR: Record<string, number> = { Label_Print: 0.2, Can_Neck: 1 };
/** The same for bare metal, whichever part of the can it is. */
const BARE_MIRROR = 1;
/** Materials that are lamps: they give light and take none. */
const LAMPS = /^(T8_6500K|T8_Faulty|Diffuser_Ice|Marquee_6500K|VFD_Screen)$/;
/** Strength of the front key light, in candela. */
const KEY = 30;

/** The red button with its lamp on: a deep red from inside the cap, nowhere near white. */
const VEND_LIT = new Color(0.5, 0.035, 0.006);
/** Nodes that stay separate because something moves, lights or is clicked. */
const KEEP = /^(AboutMe|Screen|Button_(Prev|Next|Vend)|Flap_Hinge|CanTemplate|GuideTemplate|StopTemplate|Code_[A-D][1-5]|Glass|ReadyLED|Fluoro_T8\.?002)$/;

/** Lets go of everything a loaded model holds: for one that is not going to be used. */
function discard(model: Object3D) {
  model.traverse((o) => {
    const mesh = o as Mesh;
    if (!mesh.isMesh) return;
    mesh.geometry.dispose();
    for (const material of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
      for (const value of Object.values(material)) if ((value as Texture | null)?.isTexture) (value as Texture).dispose();
      material.dispose();
    }
  });
}

/**
 * Where each can stands, from its shelf code: the letter is the shelf, the
 * number the place on it (scripts/lib/codes.mjs hands the codes out). Five
 * fill a shelf of the source grid exactly. With fewer the shelf is centred and
 * its cans stand a little wider apart, so no slot looks missing.
 */
export function layoutSlots(codes: string[]): Slot[] {
  return layoutShelves(codes).slots;
}

/**
 * The same, with the shelves filled. Every shelf holds four cans (five in a
 * development preview with drafts), and a place no project takes gets an empty
 * can: thirteen projects stand 4, 3, 3, 3, so the three lower shelves get one
 * each; a single project stands among fifteen empty cans. `slots` are the projects' places, in the order of `codes`;
 * `blanks` are where the empty cans stand.
 *
 * The empty cans are scattered: each shelf has a different place for its first
 * one, and the projects keep their order around it.
 */
export function layoutShelves(codes: string[]): { slots: Slot[]; blanks: Slot[] } {
  const place = codes.map((code) => ({ row: code.charCodeAt(0) - 65, col: Number(code.slice(1)) - 1 }));
  const count = (row: number) => place.filter((p) => p.row === row).length;
  // All four shelves, each at least four across: the places no project takes get an empty can.
  const rows = [0, 1, 2, 3];
  const full = Math.max(4, ...rows.map(count));
  const at = (row: number, n: number, of: number): Slot => {
    const pitch = of >= 5 ? PITCH : of === 4 ? PITCH * 1.12 : PITCH * 1.3;
    return { x: CENTRE_X + (n - (of - 1) / 2) * pitch, y: ROW_Y[row], row };
  };
  // Which places on each shelf the empty cans take.
  const empty = new Map<number, number[]>();
  for (const row of rows) {
    const missing = full - count(row);
    const first = (row * 3 + 1) % full;
    empty.set(row, Array.from({ length: missing }, (_, i) => (first + i) % full));
  }
  const slots = place.map(({ row, col }) => {
    // A project's place: its own number, moved along past the empty cans before it.
    const free = Array.from({ length: full }, (_, n) => n).filter((n) => !empty.get(row)!.includes(n));
    return at(row, free[col], full);
  });
  const blanks = rows.flatMap((row) => empty.get(row)!.map((n) => at(row, n, full)));
  return { slots, blanks };
}

interface Glow {
  material: MeshPhysicalMaterial;
  base: number;
  /** What drives it: everything, the tubes as a group, or the one faulty tube. */
  by?: 'tubes' | 'faulty';
}

interface Lamp {
  light: PointLight | SpotLight;
  base: number;
  by?: 'tubes' | 'faulty';
  /** With `tubes`: the part of this light that the faulty tube provides. */
  share?: number;
}

/** How bright a lit tube is along its middle. */
const TUBE_GLOW = 3.2;
/** The tubes in the window, against the other lamps of the same make: held back, so they read as tubes and not as a white bar with a halo. */
const WINDOW_TUBE = 0.6;

/**
 * A lit tube in the window is brightest along the middle and falls away
 * towards its edges, which is what makes it read as round. The lamp over the
 * pickup bay is the same material and is left as it was.
 */
function roundTube(material: MeshPhysicalMaterial) {
  const before = material.onBeforeCompile;
  const key = material.customProgramCacheKey();
  material.onBeforeCompile = (shader, renderer) => {
    before.call(material, shader, renderer);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying float vTubeHeight;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvTubeHeight = ( modelMatrix * vec4( transformed, 1.0 ) ).y;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vTubeHeight;')
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        if ( vTubeHeight > ${INSIDE.y[0].toFixed(3)} ) totalEmissiveRadiance *= ${WINDOW_TUBE.toFixed(2)} * ( 0.3 + 0.7 * pow( clamp( dot( normalize( vNormal ), normalize( vViewPosition ) ), 0.0, 1.0 ), 1.6 ) );`,
      );
  };
  material.customProgramCacheKey = () => `${key}|tube`;
}

/** The strips under the shelves, against the other lamps of the same make. */
const SHELF_STRIP = 0.28;

/**
 * From where the eye rests, the strips under the two upper shelves are seen
 * from below, as a bright line across the cans. They are held back to a faint
 * one as the visitor comes near (`close`, 0 in the far view).
 */
function dimShelfStrips(material: MeshPhysicalMaterial, close: { value: number }) {
  const before = material.onBeforeCompile;
  const key = material.customProgramCacheKey();
  material.onBeforeCompile = (shader, renderer) => {
    before.call(material, shader, renderer);
    shader.uniforms.uStripClose = close;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vStripAt;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvStripAt = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vStripAt;\nuniform float uStripClose;')
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        if ( vStripAt.y < 1.5 && vStripAt.y > ${INSIDE.y[0].toFixed(3)} && vStripAt.x > ${(INSIDE.x[0] + 0.055).toFixed(3)} && vStripAt.x < ${(INSIDE.x[1] - 0.055).toFixed(3)} && vStripAt.z < 0.0 ) totalEmissiveRadiance *= mix( 1.0, ${SHELF_STRIP.toFixed(2)}, uStripClose );`,
      );
  };
  material.customProgramCacheKey = () => `${key}|strip`;
}

/** Lets the page draw and answer input before the next piece of work. */
const breathe = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

/** Stencil value of the pixels where the screen shows. */
export const SCREEN_STENCIL = 1;

export class Machine {
  readonly root = new Group();
  readonly cans: ShelfCan[] = [];
  readonly slots: Slot[];
  /** Where the empty cans stand: they make every shelf as full as the fullest. Not in `cans`, so nothing can point at, choose or vend one. */
  readonly blanks: Slot[];
  private blankCans: MeshPhysicalMaterial[] = [];
  private blankGroups: { group: Group; slot: Slot }[] = [];
  readonly screen: ScreenUI;
  readonly pickables: Object3D[] = [];
  screenMesh!: Mesh;
  flap!: Object3D;
  /** The reflections on the window glass. They follow the cabinet lights. */
  private sheen: MeshBasicMaterial | null = null;
  private buttons = new Map<string, { node: Object3D; z: number; step: number; press: number }>();
  /** The red button has a lamp in it: on, and not brightly, while a can is chosen; a little more as it is pressed. */
  private vendLamp: { material: MeshPhysicalMaterial; off: Color; lit: number } | null = null;
  private glows: Glow[] = [];
  private lights: Lamp[] = [];
  private ready!: MeshPhysicalMaterial;
  private beacon!: Sprite;
  private keyLight!: SpotLight;
  /** 0 is dark, 1 is fully lit. */
  power = 0;
  /** The tubes as a group, 0 to 1. */
  private tubes = 0;
  /** One tube is on its way out. 1 is steady; it dips now and then. */
  private faulty = new Flicker(4, 12, 5);
  /** The VEND lamp has a loose contact. Rarer, and smaller. */
  private contact = new Flicker(9, 22, 17);
  /** True while the visitor is walking up or back: the scene says so each frame. */
  walking = false;
  /** 0 to 1: the other cans step back while one is chosen. */
  private dim = 0;
  current = -1;
  hover = -1;
  /** The display's glass and the dots behind it. */
  private glass: ScreenGlass | null = null;
  private far = 1;

  constructor(private projects: Project[]) {
    ({ slots: this.slots, blanks: this.blanks } = layoutShelves(projects.map((p) => p.code)));
    this.screen = new ScreenUI(projects);
  }

  private environment: Texture | null = null;
  private surface: ReturnType<typeof applySurface> | null = null;
  /** What the lamps in the window throw on everything inside it. */
  private light: CabinetLight | null = null;
  /** What the lamp post, the sign and the window throw on the machine's front. */
  private body: BodyLight | null = null;
  /** The depth of the front: the sign box, the window's frame, the rims and the lip. */
  private relief: Relief | null = null;
  /** 0 to 1: how much of that depth, and of the baked light that goes with it, is in. */
  private depth = 0;
  private spill: SpotLight | null = null;
  private stripClose = { value: 0 };
  /** Told whenever the lamps change: everything the machine emits, and its tubes. Both 0 to 1. */
  onLight: ((power: number, tubes: number) => void) | null = null;

  async load(url: string, scene: Scene, renderer: WebGLRenderer) {
    this.environment = scene.environment;
    // All three are waited for, so that when one fails nothing the others
    // have made by then is left on the graphics card: the next visit to the
    // machine loads all of it again.
    const [model3d, cabinet, outside] = await Promise.allSettled([loadModel(url), CabinetLight.load(renderer), BodyLight.load()]);
    if (model3d.status === 'rejected' || cabinet.status === 'rejected' || outside.status === 'rejected') {
      if (cabinet.status === 'fulfilled') cabinet.value.dispose();
      if (outside.status === 'fulfilled') outside.value.dispose();
      if (model3d.status === 'fulfilled') discard(model3d.value.scene);
      this.screen.dispose();
      throw [model3d, cabinet, outside].find((r) => r.status === 'rejected')!.reason;
    }
    const [file, light, body] = [model3d.value, cabinet.value, outside.value];
    this.light = light;
    this.body = body;
    const model = file.scene.getObjectByName('Vending_Machine');
    if (!model) throw new Error('machine.glb: root node missing');
    // Reading the file and dressing the model are each a good part of a frame's
    // worth of work several times over. The page gets a turn in between.
    await breathe();
    model.updateWorldMatrix(true, true);
    this.root.add(model);
    this.mergeStatic(model);
    this.deepen(model);
    this.relief = new Relief(model);
    // Read again here: the graphics card may have been lost and given back while the files were on their way, and the sky made anew.
    this.environment = scene.environment;
    this.setupMaterials(model);
    await breathe();
    this.surface = applySurface(model);
    await breathe();
    this.setupCans(model);
    this.setupCabinetLight(model);
    this.steadySign(model, renderer);
    this.setupControls(model);
    // After the controls: the red key takes a material of its own there.
    this.setupBodyLight(model);
    this.setupLights();
    this.setupBeacon();
    scene.add(this.root);
    this.setDepth(this.depth, true);
    this.setPower(this.power);
  }

  /**
   * The source has about 300 small fixed parts (screws, louvres, fins). Merged
   * per material they cost a few dozen draw calls instead of hundreds.
   *
   * The shipped model arrives already merged (scripts/lib/pack-glb.mjs does the
   * same thing when the file is written), so this normally finds nothing to
   * do. It stays for a model that was not packed.
   */
  private mergeStatic(model: Object3D) {
    const buckets = new Map<string, { material: Material; sources: Mesh[] }>();
    const visit = (o: Object3D) => {
      if (KEEP.test(o.name)) return;
      const mesh = o as Mesh;
      if (mesh.isMesh && !Array.isArray(mesh.material)) {
        const g = mesh.geometry;
        const key = `${mesh.material.uuid}|${Object.keys(g.attributes).sort().join(',')}|${g.index ? 'i' : 'n'}`;
        let bucket = buckets.get(key);
        if (!bucket) buckets.set(key, (bucket = { material: mesh.material, sources: [] }));
        bucket.sources.push(mesh);
      }
      [...o.children].forEach(visit);
    };
    [...model.children].forEach(visit);
    const inverse = new Matrix4().copy(model.matrixWorld).invert();
    for (const bucket of buckets.values()) {
      if (bucket.sources.length < 2) continue;
      const geometries = bucket.sources.map((mesh) => mesh.geometry.clone().applyMatrix4(new Matrix4().multiplyMatrices(inverse, mesh.matrixWorld)));
      const merged = mergeGeometries(geometries, false);
      geometries.forEach((g) => g.dispose());
      if (!merged) continue;
      bucket.sources.forEach((m) => m.removeFromParent());
      model.add(new Mesh(merged, bucket.material));
    }
  }

  /**
   * Moves what stands inside the window back by `DEEPER`: see there for why.
   *
   * The fixed parts are merged per material, so this goes by connected piece.
   * A piece that lies wholly inside the opening and behind the glass (a shelf,
   * a bracket, a tube, the back wall) moves as it is. A piece that reaches the
   * frame (a side wall) keeps its front and has only its far end moved, which
   * makes it longer. The cans, guides and stops are placed by code and take
   * their depth from `CAN_Z`.
   */
  private deepen(model: Object3D) {
    const done = new Set<unknown>();
    const toModel = new Matrix4().copy(model.matrixWorld).invert();
    const m = new Matrix4();
    const v = new Vector3();
    const back = new Vector3();
    model.traverse((o) => {
      const mesh = o as Mesh;
      if (!mesh.isMesh || done.has(mesh.geometry)) return;
      for (let p: Object3D | null = o; p && p !== model; p = p.parent) if (/Template$/.test(p.name)) return;
      done.add(mesh.geometry);
      const position = mesh.geometry.attributes.position;
      const count = position.count;
      m.multiplyMatrices(toModel, mesh.matrixWorld);
      // In the model's own space: 1 inside the opening, 2 also behind the glass and before the old back wall.
      const lining = /Orange_Reveal/.test(mesh.name);
      const where = new Uint8Array(count);
      const depth = new Float32Array(count);
      let any = false;
      for (let i = 0; i < count; i++) {
        v.fromBufferAttribute(position, i).applyMatrix4(m);
        depth[i] = v.z;
        // The lining sandwiched in the back wall is wider than the opening; it goes back with the wall.
        if (lining && v.z < -0.1 && v.z > -0.3) {
          where[i] = 2;
          any = true;
          continue;
        }
        if (v.x < INSIDE.x[0] || v.x > INSIDE.x[1] || v.y < INSIDE.y[0] || v.y > INSIDE.y[1] || v.z < -0.3 || v.z > 0.05) continue;
        where[i] = v.z < GLASS_Z - 0.0005 ? 2 : 1;
        any = true;
      }
      if (!any) return;
      // Pieces: corners that share a place are one corner, whatever their normals.
      const parent = new Int32Array(count);
      for (let i = 0; i < count; i++) parent[i] = i;
      const find = (i: number) => {
        while (parent[i] !== i) i = parent[i] = parent[parent[i]];
        return i;
      };
      const join = (a: number, b: number) => {
        a = find(a);
        b = find(b);
        if (a !== b) parent[b] = a;
      };
      const places = new Map<string, number>();
      for (let i = 0; i < count; i++) {
        const key = `${Math.round(position.getX(i) * 2e4)},${Math.round(position.getY(i) * 2e4)},${Math.round(position.getZ(i) * 2e4)}`;
        const first = places.get(key);
        if (first === undefined) places.set(key, i);
        else join(first, i);
      }
      const index = mesh.geometry.index;
      const corners = index ? index.count : count;
      for (let i = 0; i < corners; i += 3) {
        const a = index ? index.getX(i) : i;
        join(a, index ? index.getX(i + 1) : i + 1);
        join(a, index ? index.getX(i + 2) : i + 2);
      }
      // A piece is free to move when every corner of it is inside and behind the glass.
      const fixed = new Uint8Array(count);
      for (let i = 0; i < count; i++) if (where[i] !== 2) fixed[find(i)] = 1;
      // The tubes with their holders, and the strips down the two sides, stay
      // where they are: behind the glass and in front of the cans, which is
      // where the light on the labels has to come from.
      const behind = new Uint8Array(count);
      for (let i = 0; i < count; i++) {
        v.fromBufferAttribute(position, i).applyMatrix4(m);
        if (!(v.y > FRONT_LAMPS.y || (v.z > FRONT_LAMPS.z && (v.x < FRONT_LAMPS.x[0] || v.x > FRONT_LAMPS.x[1])))) behind[find(i)] = 1;
      }
      // The shift, in the mesh's own space.
      const inverse = m.clone().invert();
      back.set(0, 0, -DEEPER).applyMatrix4(inverse).sub(v.set(0, 0, 0).applyMatrix4(inverse));
      let moved = false;
      for (let i = 0; i < count; i++) {
        // Of a piece joined to the frame, only the far end goes back.
        if (!where[i] || (fixed[find(i)] && depth[i] > -0.1) || !behind[find(i)]) continue;
        position.setXYZ(i, position.getX(i) + back.x, position.getY(i) + back.y, position.getZ(i) + back.z);
        moved = true;
      }
      if (!moved) return;
      position.needsUpdate = true;
      mesh.geometry.boundingBox = null;
      mesh.geometry.boundingSphere = null;
    });
  }

  private setupMaterials(model: Object3D) {
    const seen = new Set<Material>();
    model.traverse((o) => {
      const mesh = o as Mesh;
      if (!mesh.isMesh) return;
      const mat = mesh.material as MeshPhysicalMaterial;
      if (seen.has(mat)) return;
      seen.add(mat);
      // The machine is the only thing lit out here; fog would swallow it from far away.
      mat.fog = false;
      switch (mat.name) {
        case 'T8_6500K':
          roundTube(mat);
          this.glows.push({ material: mat, base: TUBE_GLOW, by: 'tubes' });
          break;
        case 'Diffuser_Ice':
          dimShelfStrips(mat, this.stripClose);
          this.glows.push({ material: mat, base: 0.8 });
          break;
        case 'Marquee_6500K':
          // Lit only from within, so the lettering keeps its contrast.
          mat.color.set(0x000000);
          mat.clearcoat = 0;
          this.glows.push({ material: mat, base: 1.0 });
          break;
        case 'Shelf_Codes':
          this.glows.push({ material: mat, base: 0.9 });
          break;
        case 'VFD_Screen':
          // The display is drawn by a material of its own: dots behind glass. See screen-glass.ts.
          this.glass = screenGlass(mesh, this.screen.texture, SCREEN_STENCIL);
          mesh.material = this.glass.material;
          model.add(this.glass.rim);
          mat.dispose();
          mesh.renderOrder = 8;
          break;
        case 'Selection_LED':
          this.ready = mat;
          break;
        case 'Chrome_Edge':
        case 'Brushed_Aluminium':
          // Polished strips mirror the interior lamps as hard dots; soften them.
          mat.roughness = Math.max(mat.roughness, 0.62);
          mat.clearcoat = 0;
          break;
        case 'Blued_Steel':
          mat.roughness = Math.max(mat.roughness, 0.5);
          mat.clearcoat = 0;
          break;
        case 'Lacquer_Orange_FF590D':
          // Enamel: the colour comes from the paint, not from the night sky it mirrors.
          mat.envMapIntensity = 0.5;
          mat.clearcoatRoughness = 0.3;
          // The source red-orange goes brick red under this tone curve; a little
          // more green keeps it the orange of the reference render.
          mat.color.setRGB(1, 0.17, 0.012);
          break;
        case 'Can_Aluminium':
        case 'Can_Roll':
        case 'Can_Lid':
          // Bare metal mirrors the tubes as white streaks that wash out the artwork.
          mat.roughness = Math.max(mat.roughness, 0.45);
          mat.clearcoat = 0;
          makeSilver(mat);
          break;
        case 'Can_Score':
          makeSilver(mat);
          break;
      }
    });
    // The glass reflects the sky but takes no highlights from the lamps
    // behind it, which would otherwise sit on it as bright blobs.
    const glass = model.getObjectByName('Glass') as Mesh | undefined;
    if (glass) {
      for (const old of [glass.material].flat()) old.dispose();
      glass.material = new MeshBasicMaterial({
        color: 0x0b1a2c,
        envMap: this.environment,
        reflectivity: 0.5,
        transparent: true,
        opacity: 0.1,
        depthWrite: false,
        fog: false,
      });
      glass.renderOrder = 5;
      // What makes it read as a pane: pale reflections lying across it. They
      // are drawn after everything inside, so they cross the cans on the
      // shelves and a can on its way down alike.
      const sheen = new Mesh(
        glass.geometry,
        new MeshBasicMaterial({
          map: glassSheen(),
          color: 0xbfe2ff,
          transparent: true,
          opacity: 0.5,
          blending: AdditiveBlending,
          depthWrite: false,
          fog: false,
        }),
      );
      sheen.renderOrder = 6;
      glass.add(sheen);
      this.sheen = sheen.material as MeshBasicMaterial;
    }
    this.setupFaultyTube(model);
    this.screenMesh = model.getObjectByName('Screen') as Mesh;
    this.screenMesh.userData.pick = { kind: 'screen' } satisfies Pick;
    this.pickables.push(this.screenMesh);
    this.flap = model.getObjectByName('Flap_Hinge')!;
    // The right-hand end of the sign reads ABOUT ME and opens that panel: from the end of the name to the end of the face.
    const about = new Mesh(new BoxGeometry(ABOUT.x[1] - ABOUT.x[0], 0.16, 0.03), new MeshBasicMaterial({ visible: false }));
    about.position.set((ABOUT.x[0] + ABOUT.x[1]) / 2, 1.79, 0.02);
    about.userData.pick = { kind: 'about' } satisfies Pick;
    model.add(about);
    this.pickables.push(about);
  }

  /**
   * One of the four tubes gets its own material, so it can flicker alone, and
   * a darkened end like a tube that has been burning for years.
   */
  private setupFaultyTube(model: Object3D) {
    const tube = model.getObjectByName('Fluoro_T8002') ?? model.getObjectByName('Fluoro_T8.002');
    const mesh = tube as Mesh | undefined;
    if (!mesh?.isMesh) return;
    const material = (mesh.material as MeshPhysicalMaterial).clone();
    material.name = 'T8_Faulty';
    roundTube(material);
    mesh.material = material;
    this.glows.push({ material, base: TUBE_GLOW, by: 'faulty' });

    mesh.geometry.computeBoundingBox();
    const box = mesh.geometry.boundingBox!;
    const size = box.getSize(new Vector3());
    // The tube runs along its longest side.
    const axis = size.x >= size.y && size.x >= size.z ? 'x' : size.y >= size.z ? 'y' : 'z';
    const radius = (size.x + size.y + size.z - size[axis]) / 4;
    const length = Math.min(0.075, size[axis] * 0.24);
    const canvas = document.createElement('canvas');
    canvas.width = 4;
    canvas.height = 64;
    const ctx = canvas.getContext('2d')!;
    const g = ctx.createLinearGradient(0, 0, 0, 64);
    g.addColorStop(0, 'rgba(14,9,5,0.96)');
    g.addColorStop(0.35, 'rgba(22,14,8,0.7)');
    g.addColorStop(1, 'rgba(30,20,10,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 4, 64);
    const soot = new Mesh(
      new CylinderGeometry(radius * 1.04, radius * 1.04, length, 16, 1, true),
      new MeshBasicMaterial({ map: new CanvasTexture(canvas), transparent: true, depthWrite: false, fog: false }),
    );
    // Cylinders stand along Y, with the texture's dark end at the top: lay it along the tube.
    if (axis === 'x') soot.rotation.z = -Math.PI / 2;
    else if (axis === 'z') soot.rotation.x = Math.PI / 2;
    const centre = box.getCenter(new Vector3());
    centre[axis] = box.max[axis] - length / 2;
    soot.position.copy(centre);
    soot.renderOrder = 3;
    mesh.add(soot);
  }

  private setupCans(model: Object3D) {
    const template = model.getObjectByName('CanTemplate')!;
    const guide = model.getObjectByName('GuideTemplate') as Mesh;
    const stop = model.getObjectByName('StopTemplate') as Mesh;
    const proxyMaterial = new MeshBasicMaterial({ visible: false });
    const proxy = new CylinderGeometry(0.05, 0.05, 0.17, 8);
    const usedCodes = new Set<string>();

    // Every can, empty ones too, stands between two guides, with a stop
    // between it and the next one along the same shelf.
    const standing = [...this.slots, ...this.blanks];
    const rails = (slot: Slot) => {
      for (const side of [-0.043, 0.043]) {
        const g = guide.clone();
        g.position.set(slot.x + side, slot.y - 0.07, -0.091 - DEEPER);
        model.add(g);
      }
      const next = standing.filter((s) => s.row === slot.row && s.x > slot.x).sort((a, b) => a.x - b.x)[0];
      if (next) {
        const s = stop.clone();
        s.position.set((slot.x + next.x) / 2, slot.y - 0.062, -0.051 - DEEPER);
        model.add(s);
      }
    };

    // Empty cans: the same can with no label printed on it, bare metal that
    // has gone a little dull. No artwork, no code plate under them, and
    // nothing to click: they only keep the shelves evenly full.
    this.blanks.forEach((slot) => {
      const group = template.clone(true) as Group;
      group.name = '';
      group.position.set(slot.x, slot.y, CAN_Z);
      group.traverse((o) => {
        const mesh = o as Mesh;
        if (!mesh.isMesh) return;
        const mat = mesh.material as MeshPhysicalMaterial;
        if (mat.name !== 'Can_Neck' && mat.name !== 'Label_Print') return;
        const paint = bareMetal(mat);
        mesh.material = paint;
        this.blankCans.push(paint);
      });
      model.add(group);
      this.blankGroups.push({ group, slot });
      rails(slot);
    });

    this.projects.forEach((project, index) => {
      const slot = this.slots[index];
      const group = template.clone(true) as Group;
      group.name = '';
      group.position.set(slot.x, slot.y, CAN_Z);
      // One aluminium can, printed all over: the artwork goes on the body's
      // own metal (print.ts). The source's paper label and painted collar are not drawn.
      let wall!: MeshPhysicalMaterial;
      const print = makePrint();
      // In the cabinet a can printed silver shows its own metal there, the same silver as every other can.
      print.uInkBare.value = 1;
      print.uInkPaper.value.setRGB(...project.paper);
      const metal: Mesh[] = [];
      group.traverse((o) => {
        const mesh = o as Mesh;
        if (!mesh.isMesh) return;
        const mat = mesh.material as MeshPhysicalMaterial;
        if (PER_CAN.test(mat.name)) {
          mesh.visible = false;
          return;
        }
        metal.push(mesh);
        if (mat.name === 'Can_Aluminium') {
          wall = mat.clone();
          wall.userData.ownCan = true;
          printOn(wall, print);
          mesh.material = wall;
        }
      });
      const hit = new Mesh(proxy, proxyMaterial);
      hit.userData.pick = { kind: 'can', index } satisfies Pick;
      group.add(hit);
      this.pickables.push(hit);
      model.add(group);
      // Two or three in twenty are a little off square. Chosen by position, so it never changes.
      const odd = (index * 7 + 3) % 9 === 0;
      const yaw = odd ? ((index % 2 ? 1 : -1) * (0.16 + 0.05 * (index % 3))) : 0;
      // Cans nearer the faulty tube lose more light when it dips.
      const share = clamp(0.22 + ((slot.x - (CENTRE_X - 2 * PITCH)) / PITCH) * 0.11 - slot.row * 0.05, 0.1, 0.5);
      this.cans.push({ project, group, slot, wall, print, metal, standIn: null, glow: 0, held: false, yaw, share });

      labelTexture(project.thumb).then((tex) => {
        print.uInk.value = tex;
        print.uInkOn.value = 1;
        this.relight();
        // Without its artwork the can stays its artwork's main colour.
      }, () => {});

      rails(slot);
      // The plate under the can shows the code printed on its label.
      const code = model.getObjectByName(`Code_${project.code}`);
      if (code) {
        code.position.x = slot.x;
        // From a standing eye the rail along the front of the shelf would hide
        // half of a plate under the shelf. It hangs from that rail, just inside
        // the glass, leant back to face the eye. The lower the shelf, the lower
        // the rail shows against it.
        code.position.y = slot.y - 0.075 - 0.0042 * slot.row;
        code.updateWorldMatrix(true, false);
        code.position.z += GLASS_Z - 0.008 - code.matrixWorld.elements[14];
        code.rotation.x -= 0.3;
        usedCodes.add(code.name);
      }
    });

    template.visible = false;
    guide.visible = false;
    stop.visible = false;
    model.traverse((o) => {
      if (/^Code_/.test(o.name) && !usedCodes.has(o.name)) o.visible = false;
    });
  }

  /**
   * Hands everything inside the window to the baked light. A can takes the
   * light of the place it stands in and mirrors the cabinet as seen from its
   * own shelf, so the bare metal the cans share is copied once per shelf.
   */
  private setupCabinetLight(model: Object3D) {
    const light = this.light;
    if (!light) return;
    // A glossy varnish mirrors each tube as a row of hard glints; a satin one
    // draws it out into the soft streak a printed can shows.
    const soften = (mat: MeshPhysicalMaterial) => {
      mat.clearcoatRoughness = Math.max(mat.clearcoatRoughness, 0.5);
    };
    const own = new Set<Material>();
    const perShelf = new Map<string, MeshPhysicalMaterial>();
    const cans = new Set<Object3D>();
    for (const { group, slot } of [...this.cans, ...this.blankGroups]) {
      cans.add(group);
      const shelf = light.shelfAt(slot.y);
      group.traverse((o) => {
        const mesh = o as Mesh;
        const mat = mesh.material as MeshPhysicalMaterial;
        if (!mesh.isMesh || !mat.isMeshPhysicalMaterial) return;
        if (PER_CAN.test(mat.name) || mat.userData.ownCan) {
          if (own.has(mat)) return;
          own.add(mat);
          soften(mat);
          // An empty can's wall is bare metal under the label's name.
          light.can(mat, shelf, mat.metalness > 0.5 ? BARE_MIRROR : (MIRROR[mat.name] ?? 1));
          return;
        }
        const key = `${mat.uuid}|${shelf}`;
        let copy = perShelf.get(key);
        if (!copy) {
          copy = mat.clone();
          copy.onBeforeCompile = mat.onBeforeCompile;
          copy.customProgramCacheKey = mat.customProgramCacheKey;
          soften(copy);
          if (mat.name === 'Can_Aluminium') {
            // The printed collar lies a twentieth of a millimetre over this metal,
            // which showed through it as bright specks once it had lamps to mirror.
            copy.polygonOffset = true;
            copy.polygonOffsetFactor = 1;
            copy.polygonOffsetUnits = 4;
          }
          light.can(copy, shelf, MIRROR[mat.name] ?? 1);
          perShelf.set(key, copy);
        }
        mesh.material = copy;
      });
    }
    // The rest: whatever has a part of it inside the window.
    const inside = new Box3(new Vector3(INSIDE.x[0], INSIDE.y[0], -0.3), new Vector3(INSIDE.x[1], INSIDE.y[1], GLASS_Z));
    const box = new Box3();
    const done = new Set<Material>();
    const visit = (o: Object3D) => {
      if (cans.has(o) || /Template$/.test(o.name)) return;
      const mesh = o as Mesh;
      const mat = mesh.material as MeshPhysicalMaterial;
      if (mesh.isMesh && mat.isMeshPhysicalMaterial && !done.has(mat) && !LAMPS.test(mat.name)) {
        if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
        mesh.updateWorldMatrix(true, false);
        if (box.copy(mesh.geometry.boundingBox!).applyMatrix4(mesh.matrixWorld).intersectsBox(inside)) {
          done.add(mat);
          light.fixed(mat);
        }
      }
      o.children.forEach(visit);
    };
    visit(model);
  }

  /**
   * The sign's face is a lit panel with dark lettering on it. As a glossy
   * surface it also mirrored the moon, in a pale patch that slid across the
   * face as the visitor walked and, where it lay over the lettering, took the
   * strokes away: from far off the name came and went, and square on its right
   * half went grey. A lit diffuser throws its own light and shows no such
   * mirror, so it has none here. Its picture is also filtered along the slant
   * it is seen at, which keeps the small lettering whole from the side.
   */
  private steadySign(model: Object3D, renderer: WebGLRenderer) {
    const face = (model.getObjectByName('AboutMe') as Mesh | undefined)?.material as MeshPhysicalMaterial | undefined;
    if (!face) return;
    face.specularIntensity = 0;
    const sharp = Math.min(8, renderer.capabilities.getMaxAnisotropy());
    for (const map of [face.map, face.emissiveMap]) {
      if (!map) continue;
      map.anisotropy = sharp;
      map.needsUpdate = true;
    }
  }

  /** Hands the outside of the machine to its baked light: everything but the lamps and the cans. */
  private setupBodyLight(model: Object3D) {
    const body = this.body;
    if (!body) return;
    const cans = new Set<Object3D>([...this.cans, ...this.blankGroups].map((c) => c.group));
    const done = new Set<Material>();
    const visit = (o: Object3D) => {
      if (cans.has(o) || /Template$/.test(o.name)) return;
      const mesh = o as Mesh;
      const mat = mesh.material as MeshPhysicalMaterial;
      if (mesh.isMesh && mat.isMeshPhysicalMaterial && !done.has(mat) && !LAMPS.test(mat.name)) {
        done.add(mat);
        body.apply(mat);
      }
      o.children.forEach(visit);
    };
    visit(model);
  }

  private setupControls(model: Object3D) {
    const proxyMaterial = new MeshBasicMaterial({ visible: false });
    for (const name of ['prev', 'next', 'vend'] as const) {
      const node = model.getObjectByName(`Button_${name[0].toUpperCase()}${name.slice(1)}`)!;
      this.buttons.set(name, { node, z: node.position.z, step: KEY_STEP[node.name] ?? 0, press: 0 });
      // Larger than the key itself, so a fingertip can land on it.
      const hit = new Mesh(new BoxGeometry(name === 'vend' ? 0.075 : 0.05, 0.085, 0.04), proxyMaterial);
      hit.userData.pick = { kind: 'button', name } satisfies Pick;
      node.add(hit);
      this.pickables.push(hit);
    }
    const cap = this.buttons.get('vend')!.node.getObjectByName('Key_Vend') as Mesh | undefined;
    if (cap) {
      // Its own copy: the glow is this button's alone. Red, and kept well under white.
      const material = (cap.material as MeshPhysicalMaterial).clone();
      cap.material = material;
      this.vendLamp = { material, off: material.emissive.clone(), lit: 0 };
    }
  }

  private setupLights() {
    const add = (lamp: Omit<Lamp, 'light' | 'base'>, color: number, intensity: number, distance: number, x: number, y: number, z: number) => {
      const light = new PointLight(color, intensity, distance, 2);
      light.position.set(x, y, z);
      this.root.add(light);
      this.lights.push({ light, base: intensity, ...lamp });
    };
    // Nothing here lights the shelves: what the tubes and strips throw on the
    // cans, the shelves and the walls is worked out ahead of time (cabinet-light.ts).
    // Spill onto the ground. It hangs just in front of the window and points
    // away from the machine, so it lights the ground and nothing on the shelves.
    const spill = new SpotLight(0xbfe6ff, 5.5, 9, 1.15, 1, 2);
    spill.position.set(CENTRE_X, 1.05, 0.12);
    spill.target.position.set(-0.2, 0, 2.3);
    this.root.add(spill, spill.target);
    this.spill = spill;
    this.lights.push({ light: spill, base: 5.5, by: 'tubes', share: 0.3 });
    add({}, 0xbfe6ff, 0.05, 0.6, 0, 0.47, -0.07); // pickup bay lamp
    // The display's own light, on what is round it: the inside of its rim, the
    // door beside it, the top of the key panel under it. Close to the glass
    // and short of reach, so it is a glow on those and nothing further off.
    add({}, 0x8fe3f2, 0.3, 0.9, SCREEN_X, 1.2, 0.12);

    // A soft key from the front, as if from a lamp post out of frame. It is
    // what makes the enamel read as orange. Its reach ends just behind the
    // machine, so the desert beyond stays black.
    const key = new SpotLight(0xfff0e2, KEY, 9.6, 0.2, 1, 2);
    key.position.set(1.6, 3.6, 6.2);
    // Aimed high: the cone's soft edge lets the base of the cabinet fall away.
    key.target.position.set(0, 1.45, 0);
    this.root.add(key, key.target);
    this.keyLight = key;
    // A cool wash from above the sign, grazing down the front, so the door is
    // brighter at the top than at the base. It hangs above the cabinet: seen
    // square on, a lamp in front of a glossy panel mirrors straight back as a dot.
    add({}, 0xeaf4ff, 1.1, 2.6, -0.1, 2.3, 0.75);
  }

  /** A soft point of light, so the machine can be found from far across the desert. */
  private setupBeacon() {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 64;
    const ctx = canvas.getContext('2d')!;
    const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0, 'rgba(190,225,255,0.55)');
    g.addColorStop(0.25, 'rgba(150,205,255,0.16)');
    g.addColorStop(0.6, 'rgba(130,190,255,0.04)');
    g.addColorStop(1, 'rgba(120,180,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 64, 64);
    this.beacon = new Sprite(
      new SpriteMaterial({ map: new CanvasTexture(canvas), blending: AdditiveBlending, depthWrite: false, fog: false, transparent: true }),
    );
    this.beacon.position.set(-0.1, 1.25, 0.2);
    this.root.add(this.beacon);
  }

  /**
   * A faint halo for the far view: small, so the machine reads as a lit shape
   * and not a ball of light. Gone by the time the machine fills the view.
   */
  setViewer(position: Vector3) {
    const d = position.distanceTo(this.beacon.position);
    const k = clamp((d - 9) / 30);
    this.beacon.material.opacity = k * 0.3 * this.power;
    this.beacon.scale.setScalar(Math.max(0.01, d * 0.022 + 1.2));
    this.beacon.visible = k > 0.001 && this.power > 0.01;
    // Far away the lamps would bloom into one white blob; hold them back.
    const far = 1 - 0.55 * clamp((d - 12) / 40);
    if (far !== this.far) {
      this.far = far;
      this.relight();
    }
  }

  /**
   * Brings in the depth of the front and the light baked for it: 0 in the far
   * view, where the machine is the one that was drawn, 1 by the time it is
   * near. Returns true when that changed the picture.
   */
  setDepth(amount: number, force = false) {
    if (amount === this.depth && !force) return false;
    this.depth = amount;
    this.relief?.set(amount, force);
    this.body?.fade(amount);
    this.stripClose.value = amount;
    this.glass?.setDepth(amount);
    for (const b of this.buttons.values()) b.node.position.z = b.z + b.step * amount - b.press * 0.005;
    if (this.relief) this.relief.slot.opacity = 0.5 * this.power * amount;
    return true;
  }

  /**
   * 0 to 1 over the last stretch of the walk. Close to, the sand in view is
   * the strip at the machine's feet, which the window lights: the spill is
   * turned down to reach it.
   */
  setClose(amount: number) {
    if (!this.spill || amount === this.close) return false;
    this.close = amount;
    this.spill.target.position.z = 2.3 - 1.1 * amount;
    this.spill.angle = 1.15 + 0.2 * amount;
    // And it stops short: on a tall window the sand further out is in view below the machine, and a far pool there glitters.
    this.spill.distance = 9 - 6.4 * amount;
    return true;
  }
  private close = 0;

  /** `power` is everything, `tubes` the shelf lighting. Both 0 to 1. */
  setPower(power: number, tubes = power) {
    this.power = power;
    this.tubes = tubes;
    this.relight();
  }

  /** Sets every lamp and glowing surface from the current state. */
  private relight() {
    // The pane catches the cabinet's own light and a little of the night.
    if (this.sheen) this.sheen.opacity = 0.22 + 0.6 * this.tubes;
    if (this.relief) this.relief.slot.opacity = 0.5 * this.power * this.depth;
    const faulty = this.tubes * this.faulty.value;
    const level = (by: Glow['by'], share = 0.5) =>
      by === 'faulty' ? faulty : by === 'tubes' ? this.tubes * (1 - share * (1 - this.faulty.value)) : this.power;
    for (const g of this.glows) {
      const by = g.by === 'tubes' ? this.tubes : level(g.by);
      g.material.emissiveIntensity = g.base * by * (g.by ? this.far : 1);
    }
    for (const l of this.lights) l.light.intensity = l.base * level(l.by, l.share ?? 0);
    if (this.keyLight) this.keyLight.intensity = KEY * this.power;
    const tubes = this.tubes * (1 - 0.3 * (1 - this.faulty.value));
    this.surface?.setLight(this.power, tubes);
    this.light?.set(this.tubes, faulty, this.tubes);
    this.body?.set(this.power, this.tubes, faulty);
    this.onLight?.(this.power, tubes);
    if (this.ready) this.ready.emissiveIntensity = (0.4 + 3 * this.power) * this.contact.value;
    this.glass?.setPower(this.power, this.power);
    // Labels glow a little on their own, as printed film does in front of a
    // light box. That part follows the tubes, more so near the faulty one.
    for (const can of this.cans) {
      // The chosen can is picked out by size and light; the rest only ease back a little.
      const back = 1 - this.dim * (1 - can.glow) * 0.26;
      can.wall.color.copy(BLANK).multiplyScalar(back);
      const lit = this.tubes * (1 - can.share * (1 - this.faulty.value));
      can.print.uInkDim.value = back;
      can.print.uInkGlow.value = (0.07 + can.glow * 0.22) * lit;
    }
    // The empty cans ease back with the rest while one is chosen.
    for (const paint of this.blankCans) paint.color.copy(BLANK).multiplyScalar(1 - this.dim * 0.26);
  }

  /**
   * Shows `metal` in place of a can's own metal parts, for as long as the can
   * is outside the cabinet's light (see `Hand.fly`). `null` puts its own back.
   * The label is not touched.
   */
  dress(can: ShelfCan, metal: Object3D | null) {
    if (can.standIn === metal) return;
    can.standIn?.removeFromParent();
    can.standIn = metal;
    if (metal) can.group.add(metal);
    for (const part of can.metal) part.visible = !metal;
  }

  /** After a lost graphics context has come back: what the cans mirror is made again. See CabinetLight.restore. */
  restoreLight(renderer: WebGLRenderer) {
    return this.light?.restore(renderer) ?? new Map<Texture, Texture>();
  }

  /**
   * For a machine that was still being loaded when the graphics card came
   * back: the scene did not have it yet, so nothing of it was renewed then.
   * Its baked surroundings are made again, and whatever mirrors the sky is
   * given the sky there is now.
   */
  catchUp(renderer: WebGLRenderer, environment: Texture | null) {
    const fresh = this.restoreLight(renderer);
    if (this.environment && environment) fresh.set(this.environment, environment);
    this.environment = environment;
    this.root.traverse((o) => {
      const material = (o as Mesh).material as (Material & { envMap?: Texture | null }) | Material[] | undefined;
      const next = material && !Array.isArray(material) && material.envMap ? fresh.get(material.envMap) : undefined;
      if (!next) return;
      (material as Material & { envMap: Texture }).envMap = next;
      (material as Material).needsUpdate = true;
    });
  }

  press(name: 'prev' | 'next' | 'vend') {
    const b = this.buttons.get(name);
    if (b) b.press = 1;
  }

  /** Eases can highlights, button travel and the lamps. Returns true while anything is still moving. */
  update(dt: number) {
    let moving = false;
    // True when a value the lamps depend on took its last small step this frame.
    let landed = false;
    const ease = (value: number, target: number, rate: number) => {
      if (value === target) return target;
      if (Math.abs(value - target) <= 0.002) return (landed = true), target;
      moving = true;
      return damp(value, target, rate, dt);
    };
    this.dim = ease(this.dim, this.current >= 0 ? 1 : 0, 6);
    this.cans.forEach((can, i) => {
      can.glow = ease(can.glow, i === this.current ? 1 : i === this.hover ? 0.45 : 0, 9);
      if (!can.held) {
        // The chosen can comes forward to the edge of its shelf.
        // Never as far as the glass, 4 mm in front of the cabinet's inside face.
        can.group.position.z = CAN_Z + can.glow * 0.03;
        can.group.rotation.y = can.yaw * (1 - can.glow);
        // Seen square on, coming forward shows as size, so the step is a clear one.
        can.group.scale.setScalar(1 + can.glow * 0.12);
        can.group.position.y = can.slot.y + can.glow * 0.008;
      }
    });
    for (const b of this.buttons.values()) {
      if (b.press > 0.001) {
        b.press = damp(b.press, 0, 14, dt);
        moving = true;
      } else b.press = 0;
      b.node.position.z = b.z + b.step * this.depth - b.press * 0.005;
    }
    if (this.vendLamp) {
      const lamp = this.vendLamp;
      lamp.lit = ease(lamp.lit, this.current >= 0 ? 1 : 0, 7);
      const on = Math.min(1, lamp.lit + 0.6 * this.buttons.get('vend')!.press);
      lamp.material.emissive.copy(lamp.off).lerp(VEND_LIT, on);
    }
    // The faults. With reduced motion every lamp is steady.
    // Not on the walk either: a lamp dipping while the whole picture moves reads as the shelves flickering.
    if (this.power > 0.99 && !reducedMotion()) {
      if (this.walking ? this.faulty.hold(dt) : this.faulty.update(dt)) moving = true;
      if (this.walking ? this.contact.hold(dt) : this.contact.update(dt)) moving = true;
    }
    // The lamps are set again only when something they depend on changed.
    if (moving || landed) this.relight();
    return moving;
  }

  /** Tells the display where the eye is in the resting view, which the list on the page is laid over the glass for. */
  setRest(eye: Vector3, view: Matrix4, buffer: Vector2, pitch: number) {
    this.glass?.setRest(eye, view, buffer, pitch);
  }

  /** Shelf position of a can, in the machine's own space. */
  home(index: number) {
    const s = this.slots[index];
    return { x: s.x, y: s.y, z: CAN_Z };
  }
}

/**
 * Reflections for the window: two soft bands running down across it, a paler
 * top edge under the sign, and a few faint wipe marks. Light only, on a clear
 * ground, to be added over what is behind the glass.
 */
function glassSheen() {
  const canvas = document.createElement('canvas');
  // The pane is 0.681 m by 1.04 m. 640 pixels to its height, as when it was wider, so the bands keep their width.
  const wide = 436;
  canvas.width = wide;
  canvas.height = 640;
  const c = canvas.getContext('2d')!;
  c.fillStyle = '#000';
  c.fillRect(0, 0, wide, 640);
  const band = (x: number, width: number, strength: number) => {
    c.save();
    c.translate(x, 0);
    c.transform(1, 0, -0.42, 1, 0, 0);
    const g = c.createLinearGradient(0, 0, width, 0);
    // A clean leading edge and a long tail: that is what says flat, hard, glass.
    g.addColorStop(0, 'rgba(255,255,255,0)');
    g.addColorStop(0.06, `rgba(255,255,255,${strength})`);
    g.addColorStop(0.5, `rgba(255,255,255,${strength * 0.55})`);
    g.addColorStop(1, 'rgba(255,255,255,0)');
    c.fillStyle = g;
    c.fillRect(-300, 0, width + 600, 640);
    c.restore();
  };
  c.globalCompositeOperation = 'lighter';
  band(183, 150, 0.36);
  band(342, 34, 0.26);
  band(385, 12, 0.2);
  band(553, 170, 0.17);
  // Fading towards the bottom, where less of the sky is caught.
  c.globalCompositeOperation = 'multiply';
  const fade = c.createLinearGradient(0, 0, 0, 640);
  fade.addColorStop(0, '#fff');
  fade.addColorStop(1, '#555');
  c.fillStyle = fade;
  c.fillRect(0, 0, wide, 640);
  c.globalCompositeOperation = 'lighter';
  const topEdge = c.createLinearGradient(0, 0, 0, 70);
  topEdge.addColorStop(0, 'rgba(255,255,255,0.16)');
  topEdge.addColorStop(1, 'rgba(255,255,255,0)');
  c.fillStyle = topEdge;
  c.fillRect(0, 0, wide, 70);
  // Wipe marks: long faint arcs.
  c.strokeStyle = 'rgba(255,255,255,0.035)';
  c.lineWidth = 9;
  for (const [x, y, r] of [
    [102, 420, 210],
    [324, 250, 260],
    [256, 610, 180],
  ]) {
    c.beginPath();
    c.arc(x, y, r, Math.PI * 1.05, Math.PI * 1.5);
    c.stroke();
  }
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  return texture;
}
