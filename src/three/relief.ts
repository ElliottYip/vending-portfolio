// Depth for the machine's front.
//
// As drawn, nothing on the front stands more than three centimetres off the
// door and the sign is flush with it, so however it is lit it reads as a
// printed panel. Here the parts are pulled forward, and only forward: the sign
// becomes a box, the window gets a frame with a wall to it, the key panel
// stands off the door, the screen sits inside a raised rim. Seen square on,
// outlines, sizes and colours are what they were. The pickup bay gets a raised
// surround and a lip, the vent real slats, the sign a slot of light along its
// underside.
//
// The measurements are in relief.json, which the light bake reads too. The
// model file is not touched: like the deeper cabinet, this is done on loading.
//
// None of it is moved for good. Each corner that moves remembers where it was
// and how far it goes, and is put at that times `amount`, which is 0 in the
// far view: there the machine is, to the pixel, the one that was drawn. The
// corners are moved here and not in the materials' programs, because a program
// with one more sum in it rounds differently, and from far off that is enough
// to change which of two nearly touching faces wins a pixel.
import {
  AdditiveBlending,
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Group,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  Vector3,
  type Material,
  type Object3D,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import spec from './relief.json';

interface Pull {
  x: number[];
  y: number[];
  z: number[];
  dz: number;
  only?: string[];
}
type Ring = (typeof spec.rings)[number];

const starts = (name: string, list: string[]) => list.some((p) => name.startsWith(p));

/** A closed loop round a rectangle with rounded corners, `grow` outside it. */
function loop(x: number[], y: number[], radius: number, grow: number, segments: number) {
  const points: [number, number][] = [];
  const r = radius + grow;
  const corners = [
    [x[1] - radius, y[1] - radius, 0],
    [x[0] + radius, y[1] - radius, 1],
    [x[0] + radius, y[0] + radius, 2],
    [x[1] - radius, y[0] + radius, 3],
  ];
  for (const [cx, cy, q] of corners) {
    for (let s = 0; s <= segments; s++) {
      const a = ((q + s / segments) * Math.PI) / 2;
      points.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]);
    }
  }
  return points;
}

/** A raised rim round an opening: a strip between each two stations of its profile. */
function ring({ x, y, radius, profile, segments }: Ring) {
  const positions: number[] = [];
  for (let k = 0; k < profile.length - 1; k++) {
    const a = loop(x, y, radius, profile[k][0], segments);
    const b = loop(x, y, radius, profile[k + 1][0], segments);
    const [za, zb] = [profile[k][1], profile[k + 1][1]];
    for (let i = 0; i < a.length; i++) {
      const j = (i + 1) % a.length;
      positions.push(a[i][0], a[i][1], za, a[j][0], a[j][1], za, b[j][0], b[j][1], zb);
      positions.push(a[i][0], a[i][1], za, b[j][0], b[j][1], zb, b[i][0], b[i][1], zb);
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3));
  geometry.computeVertexNormals();
  return geometry;
}

/** The light under the sign: brightest along the middle, fading out to nothing at its ends and edges. */
function slotGlow() {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 16;
  const c = canvas.getContext('2d')!;
  const along = c.createLinearGradient(0, 0, 256, 0);
  along.addColorStop(0, '#000');
  along.addColorStop(0.14, '#9a9a9a');
  along.addColorStop(0.5, '#fff');
  along.addColorStop(0.86, '#9a9a9a');
  along.addColorStop(1, '#000');
  c.fillStyle = along;
  c.fillRect(0, 0, 256, 16);
  c.globalCompositeOperation = 'multiply';
  const across = c.createLinearGradient(0, 0, 0, 16);
  across.addColorStop(0, '#000');
  across.addColorStop(0.5, '#fff');
  across.addColorStop(1, '#000');
  c.fillStyle = across;
  c.fillRect(0, 0, 256, 16);
  return new CanvasTexture(canvas);
}

/** How far each key's node comes forward with its panel, in metres. */
export const KEY_STEP: Record<string, number> = spec.nodes;

export class Relief {
  /** 0 to 1: how much of the depth is in. */
  amount = 0;
  private pulled: { position: BufferAttribute; from: Float32Array; by: Float32Array }[] = [];
  private added: { object: Object3D; back: number }[] = [];
  /** The slot of light under the sign. */
  readonly slot: MeshBasicMaterial;

  constructor(model: Object3D) {
    model.updateWorldMatrix(true, true);
    const toModel = new Matrix4().copy(model.matrixWorld).invert();
    const m = new Matrix4();
    const v = new Vector3();
    const moved = new Vector3();
    const materials = new Map<string, Material>();
    const done = new Set<unknown>();
    model.traverse((o) => {
      const mesh = o as Mesh;
      if (!mesh.isMesh || Array.isArray(mesh.material)) return;
      const name = mesh.material.name;
      if (!materials.has(name)) materials.set(name, mesh.material);
      if (done.has(mesh.geometry)) return;
      // The keys move with their nodes, and the templates are placed by code.
      for (let p: Object3D | null = o; p && p !== model; p = p.parent) if (p.name in spec.nodes || /Template$/.test(p.name)) return;
      done.add(mesh.geometry);
      const pulls = (spec.pulls as Pull[]).filter((p) => (p.only ? starts(name, p.only) : !starts(name, spec.paint)));
      if (!pulls.length) return;
      const position = mesh.geometry.attributes.position as BufferAttribute;
      m.multiplyMatrices(toModel, mesh.matrixWorld);
      const inverse = m.clone().invert();
      let relief: Float32Array | null = null;
      for (let i = 0; i < position.count; i++) {
        v.fromBufferAttribute(position, i);
        moved.copy(v).applyMatrix4(m);
        const pull = pulls.find((p) => moved.x >= p.x[0] && moved.x <= p.x[1] && moved.y >= p.y[0] && moved.y <= p.y[1] && moved.z >= p.z[0] && moved.z <= p.z[1]);
        if (!pull) continue;
        moved.z += pull.dz;
        moved.applyMatrix4(inverse).sub(v);
        relief ??= new Float32Array(position.count * 3);
        relief.set([moved.x, moved.y, moved.z], i * 3);
      }
      if (relief && position.itemSize === 3 && position.array instanceof Float32Array) this.pulled.push({ position, from: position.array.slice(), by: relief });
    });
    const find = (prefix: string) => [...materials].find(([name]) => name.startsWith(prefix))?.[1];
    // What is added lies flat and out of sight at depth `back` until the depth comes in.
    const add = (geometry: BufferGeometry, material: Material | undefined, name: string, back: number) => {
      if (!material) return;
      geometry.translate(0, 0, -back);
      const mesh = new Mesh(geometry, material);
      mesh.name = name;
      const holder = new Group();
      holder.add(mesh);
      holder.position.z = back;
      model.add(holder);
      this.added.push({ object: holder, back });
    };
    for (const r of spec.rings) add(ring(r), find(r.material), r.name, -0.002);
    const s = spec.slats;
    const slats: BufferGeometry[] = [];
    // They fold away into the cavity behind them.
    const cavity = -0.032;
    for (let k = 0; k < s.count; k++) {
      const slat = new BoxGeometry(s.x[1] - s.x[0], s.chord, s.thick);
      // Top edge leaning out, like a rain louvre: what faces the eye faces the ground, and is dark.
      slat.rotateX(-s.tilt);
      slat.translate((s.x[0] + s.x[1]) / 2, s.y[0] + ((s.y[1] - s.y[0]) * k) / (s.count - 1), s.z);
      slats.push(slat);
    }
    const vent = mergeGeometries(slats, false);
    if (vent) add(vent, find(s.material), 'Vent_Slats', cavity);
    slats.forEach((g) => g.dispose());
    const t = spec.slit;
    const slot = new PlaneGeometry(t.x[1] - t.x[0], t.z[1] - t.z[0]);
    // Facing down, under the sign box.
    slot.rotateX(Math.PI / 2);
    slot.translate((t.x[0] + t.x[1]) / 2, t.y, (t.z[0] + t.z[1]) / 2);
    this.slot = new MeshBasicMaterial({ map: slotGlow(), color: 0xcfeaff, blending: AdditiveBlending, transparent: true, opacity: 0, depthWrite: false, fog: false });
    add(slot, this.slot, 'Sign_Slot', 0);
    this.set(0, true);
    model.updateWorldMatrix(true, true);
  }

  /** Brings the depth in, 0 to 1. Returns true when that changed anything. */
  set(amount: number, force = false) {
    if (amount === this.amount && !force) return false;
    this.amount = amount;
    for (const { position, from, by } of this.pulled) {
      const at = position.array;
      if (amount === 0) at.set(from);
      else for (let i = 0; i < at.length; i++) at[i] = from[i] + by[i] * amount;
      position.needsUpdate = true;
    }
    for (const { object } of this.added) {
      object.visible = amount > 0;
      object.scale.z = Math.max(amount, 1e-4);
    }
    return true;
  }
}
