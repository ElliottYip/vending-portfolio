import {
  type AnimationAction,
  type AnimationClip,
  AnimationMixer,
  Group,
  Mesh,
  MeshPhysicalMaterial,
  type Object3D,
  Texture,
  Vector3,
} from 'three';
import type { Project } from '../content';
import { gltf } from './loaders';
import { makePrint, printOn } from './print';
import { makeSilver } from './silver';

const UP = new Vector3(0, 1, 0);

/** Length of the source Unwrap clip, in seconds. */
export const UNWRAP = 4;
const SAMPLES = 40;
/** Material of the painted collar in the model files. */
const COLLAR = 'Can_Neck';
/** Material of the can's body, which is printed on, and the name the film goes by. */
const WALL = 'Can_Aluminium';
export const FILM = 'Can_Film';
/** The film lies this much closer to the wall while it is still all on the can than the model has it: flush. */
const FLUSH = 0.036 / 0.0368 + 0.002;

export interface Extent {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

/**
 * The can, printed all over, with the print on its upright wall able to come
 * off. One model serves every project: the cans share this geometry and
 * differ only in the artwork.
 *
 * Closed, it is one aluminium can with ink on it and nothing else: the
 * artwork is drawn in the metal's own material (print.ts), so there is no
 * film to see and no seam. Opening it first turns the can a quarter turn, to
 * bring the side where the two ends of the artwork meet to the front. From
 * there the print on the wall is a film that tears off along its top and
 * bottom and unrolls flat, with the same artwork on it, and the wall under it
 * is bare metal. The print on the shoulder and the foot stays on the can. The
 * source model also has a painted collar over the shoulder and the foot; that
 * is left out.
 *
 * The clip is never played. `setTime` scrubs it, so the film can follow a drag.
 */
export class CanModel {
  readonly root = new Group();
  private mixer!: AnimationMixer;
  private action!: AnimationAction;
  private sleeve!: Mesh;
  /** The film's material: the can's own metal with the print on it. */
  label!: MeshPhysicalMaterial;
  /** The artwork, shared by the can's wall and the film. */
  readonly print = makePrint();
  /** The can body, and its authored turn about the vertical axis. */
  private drum: Object3D | null = null;
  private drumTurn: { evaluate(t: number): ArrayLike<number> } | null = null;
  /** Clip time and angle (negative) at which the authored opening turn reverses. */
  private turnEnd = 0;
  private turnAngle = 0;
  /** Sleeve bounds in `root` space at evenly spaced clip times. */
  private table: Extent[] = [];
  time = 0;

  static async load(url: string) {
    const model = new CanModel();
    const file = await gltf.loadAsync(url);
    model.root.add(file.scene);
    let collar: Mesh | null = null;
    let wall: MeshPhysicalMaterial | null = null;
    model.root.traverse((o) => {
      const mesh = o as Mesh;
      if (!mesh.isMesh) return;
      const mat = mesh.material as MeshPhysicalMaterial;
      mat.fog = false;
      // The same silver as the cans on the shelf.
      makeSilver(mat);
      if (mat.name === 'Label_Print') model.sleeve = mesh;
      if (mat.name === WALL) wall = mat;
      if (mat.name === COLLAR) collar = mesh;
      mesh.frustumCulled = false;
    });
    if (!model.sleeve || !collar || !wall || !file.animations[0]) throw new Error('can.glb: unexpected contents');
    // The film is the wall's own material over again, so that at the moment
    // it takes the wall's place nothing about the print changes.
    const paper = model.sleeve.material as MeshPhysicalMaterial;
    model.label = (wall as MeshPhysicalMaterial).clone();
    model.label.name = FILM;
    model.label.side = paper.side;
    // Drawn a hair nearer than it is: it lies on the wall it came off.
    model.label.polygonOffset = true;
    model.label.polygonOffsetFactor = -1;
    model.label.polygonOffsetUnits = -8;
    model.sleeve.material = model.label;
    paper.dispose();
    printOn(wall as MeshPhysicalMaterial, model.print);
    printOn(model.label, model.print, 'film');
    (collar as Mesh).removeFromParent();
    (collar as Mesh).geometry.dispose();
    for (const paint of [(collar as Mesh).material].flat()) paint.dispose();
    model.mixer = new AnimationMixer(file.scene);
    model.action = model.mixer.clipAction(file.animations[0]);
    model.action.play();
    model.action.paused = true;
    model.findTurn(file.animations[0]);
    model.measure();
    model.setTime(0);
    return model;
  }

  setTime(seconds: number) {
    this.time = Math.min(UNWRAP, Math.max(0, seconds));
    this.action.time = this.time;
    this.mixer.update(0);
    if (this.drum) this.drum.quaternion.setFromAxisAngle(UP, this.angleAt(this.time));
    // Until the turn is done the print is on the can. Then the film takes
    // over the wall, flush with it at first and at its own thickness once it
    // has begun to lift.
    const off = this.time >= this.filmFrom;
    this.sleeve.visible = off;
    this.print.uInkPeeled.value = off ? 1 : 0;
    // What the print leaves on the shoulder and the foot goes with the label: gone by the time it is half off.
    const wiped = Math.min(1, Math.max(0, (this.time - this.filmFrom) / ((UNWRAP - this.filmFrom) * 0.5)));
    this.print.uInkWiped.value = wiped * wiped * (3 - 2 * wiped);
    const lift = Math.min(1, Math.max(0, (this.time - this.filmFrom) / 0.3));
    const flush = FLUSH + (1 - FLUSH) * lift * lift * (3 - 2 * lift);
    this.sleeve.scale.set(flush, 1, flush);
  }

  /** Shows the film whatever the time, or goes back to what the time says: for building its shader before it is first seen. */
  showFilm(on: boolean) {
    if (on) this.sleeve.visible = true;
    else this.setTime(this.time);
  }

  /** Clip time from which the print on the wall is the film. */
  private get filmFrom() {
    return this.turnAngle ? this.turnEnd : 1e-4;
  }

  /**
   * The clip turns the can half a turn one way to bring the back round, then
   * rolls it a full turn the other way as the film comes off. Here the two
   * ends of the artwork meet at the can's side, a quarter turn from the
   * front, so the opening turn is a quarter turn, taken the way the can then
   * rolls: it turns one way only from closed to open.
   */
  angleAt(seconds: number) {
    if (!this.drumTurn) return 0;
    const q = this.drumTurn.evaluate(seconds);
    const authored = 2 * Math.atan2(q[1], q[3]);
    if (!this.turnAngle) return authored;
    // The half turn the other way round, as a quarter turn.
    if (seconds < this.turnEnd) return (authored * ((2 * Math.PI + this.turnAngle) / this.turnAngle)) / 2;
    return authored + 2 * Math.PI - Math.PI / 2;
  }

  private findTurn(clip: AnimationClip) {
    const track = clip.tracks.find((t) => t.name.endsWith('.quaternion'));
    const node = track && this.root.getObjectByName(track.name.slice(0, track.name.lastIndexOf('.')));
    if (!track || !node) return;
    // The track's own interpolant, so the angle read here is the one the mixer plays.
    const turn = (track as unknown as { createInterpolant(): { evaluate(t: number): ArrayLike<number> } }).createInterpolant();
    // Only a turn about the vertical axis is handled; anything else plays as authored.
    const steps = 400;
    let low = 0;
    for (let i = 0; i <= steps; i++) {
      const t = (i / steps) * UNWRAP;
      const q = turn.evaluate(t);
      if (Math.abs(q[0]) > 1e-3 || Math.abs(q[2]) > 1e-3) return;
      const a = 2 * Math.atan2(q[1], q[3]);
      if (a < low) {
        low = a;
        this.turnEnd = t;
      }
    }
    this.drum = node;
    this.drumTurn = turn;
    this.turnAngle = low < -0.2 ? low : 0;
  }

  /**
   * The can without its label: a copy that shares this model's geometry and
   * materials, so it looks exactly as the can's own metal does, wherever it is put.
   */
  metalCopy() {
    const copy = new Group();
    this.root.updateWorldMatrix(true, true);
    const toRoot = this.root.matrixWorld.clone().invert();
    this.root.traverse((o) => {
      const mesh = o as Mesh;
      if (!mesh.isMesh || mesh === this.sleeve) return;
      const part = new Mesh(mesh.geometry, mesh.material);
      part.matrix.multiplyMatrices(toRoot, mesh.matrixWorld).decompose(part.position, part.quaternion, part.scale);
      part.frustumCulled = false;
      copy.add(part);
    });
    return copy;
  }

  /** Prints a project's artwork on the can. Without `texture` the print is the artwork's main colour all over. */
  setTexture(texture: Texture | null, project: Project) {
    this.print.uInk.value = texture;
    this.print.uInkOn.value = texture ? 1 : 0;
    this.print.uInkPaper.value.setRGB(...project.paper);
    const ground = project.ground;
    this.print.uInkGround.value.set(ground?.[0] ?? 0, ground?.[1] ?? 0, ground?.[2] ?? 0, ground ? 1 : 0);
  }

  /**
   * Every point of the label as it is now, in world space, handed to `each`.
   * The page lays its paper on the label from these, so the edges agree.
   */
  eachLabelPoint(each: (v: Vector3) => void) {
    const v = new Vector3();
    this.root.updateWorldMatrix(true, true);
    const count = this.sleeve.geometry.attributes.position.count;
    for (let i = 0; i < count; i++) {
      this.sleeve.getVertexPosition(i, v);
      each(this.sleeve.localToWorld(v));
    }
  }

  /** Sleeve bounds at a clip time, interpolated from the table. */
  extent(seconds: number): Extent {
    const f = (Math.min(UNWRAP, Math.max(0, seconds)) / UNWRAP) * SAMPLES;
    const i = Math.min(SAMPLES - 1, Math.floor(f));
    const k = f - i;
    const a = this.table[i];
    const b = this.table[i + 1];
    return {
      minX: a.minX + (b.minX - a.minX) * k,
      maxX: a.maxX + (b.maxX - a.maxX) * k,
      minY: a.minY + (b.minY - a.minY) * k,
      maxY: a.maxY + (b.maxY - a.maxY) * k,
    };
  }

  /**
   * Clip time at which the label's free edge has travelled `distance` (in
   * `root` units) to the right. This is what makes the label follow the hand:
   * the clip is not linear in distance, and it begins with the can turning.
   */
  timeForPull(distance: number) {
    const d = Math.max(0, distance);
    // The clip opens with the can turning its seam to the front, and the edge
    // of the label does not travel during that. The first part of the pull is
    // given to the turn, so the angle follows the hand like everything else
    // and the whole thing is one continuous, reversible function of distance.
    const lead = this.lead;
    const first = this.firstMove;
    if (d <= lead) {
      const end = (first / SAMPLES) * UNWRAP;
      // Even in angle, so the can turns at one rate under the hand.
      return this.drumTurn ? this.timeForAngle((d / lead) * this.angleAt(end), end) : (d / lead) * end;
    }
    const want = this.reach(first) + (d - lead);
    if (want >= this.reach(SAMPLES)) return UNWRAP;
    for (let i = first; i < SAMPLES; i++) {
      const a = this.reach(i);
      const b = this.reach(i + 1);
      if (want <= b) {
        const k = b > a ? (want - a) / (b - a) : 1;
        return ((i + k) / SAMPLES) * UNWRAP;
      }
    }
    return UNWRAP;
  }

  /** Clip time in [0, end] at which the can has turned by `angle`. The turn only grows. */
  private timeForAngle(angle: number, end: number) {
    let a = 0;
    let b = end;
    for (let i = 0; i < 24; i++) {
      const m = (a + b) / 2;
      if (this.angleAt(m) < angle) a = m;
      else b = m;
    }
    return (a + b) / 2;
  }

  /** Last sample before the label's edge starts to travel. */
  private get firstMove() {
    const start = this.reach(0);
    for (let i = 1; i <= SAMPLES; i++) if (this.reach(i) > start + 1e-5) return i - 1;
    return 0;
  }

  /** Pull distance given to the opening turn. */
  private get lead() {
    return (this.reach(SAMPLES) - this.reach(0)) * 0.4;
  }

  /** Bounds of can plus flat label when fully unrolled. */
  get unrolledBounds(): Extent {
    const flat = this.table[SAMPLES];
    return { minX: -flat.maxX, maxX: flat.maxX, minY: -0.072, maxY: 0.072 };
  }

  /** Running maximum of the right edge, so the lookup never goes backwards. */
  private reach(i: number) {
    let m = -Infinity;
    for (let k = 0; k <= i; k++) m = Math.max(m, this.table[k].maxX);
    return m;
  }

  private measure() {
    const v = new Vector3();
    const count = this.sleeve.geometry.attributes.position.count;
    this.table = [];
    for (let s = 0; s <= SAMPLES; s++) {
      this.setTime((s / SAMPLES) * UNWRAP);
      this.root.updateWorldMatrix(true, true);
      const e: Extent = { minX: Infinity, maxX: -Infinity, minY: Infinity, maxY: -Infinity };
      for (let i = 0; i < count; i++) {
        this.sleeve.getVertexPosition(i, v);
        this.sleeve.localToWorld(v);
        this.root.worldToLocal(v);
        e.minX = Math.min(e.minX, v.x);
        e.maxX = Math.max(e.maxX, v.x);
        e.minY = Math.min(e.minY, v.y);
        e.maxY = Math.max(e.maxY, v.y);
      }
      this.table.push(e);
    }
  }
}

