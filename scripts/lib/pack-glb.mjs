// Makes a GLB smaller without changing what the page builds from it.
//
// Two steps, both on the parsed file ({ json, bin }, one buffer):
//
//   mergeStatic   Bakes the machine's fixed parts into one mesh per material,
//                 exactly as src/three/machine.ts used to do in the browser on
//                 every visit. Named parts that move, light up or are clicked
//                 are left alone.
//   compress      Stores vertex and index data with EXT_meshopt_compression.
//                 Positions, normals and texture coordinates stay 32-bit
//                 floats (rounded, see BITS), so nodes, transforms and
//                 attribute types are the same as in the uncompressed file.
//
// Everything else in the JSON (names, materials, images, animation) is kept.
import fs from 'node:fs';
import path from 'node:path';
import { Matrix3, Matrix4, Quaternion, Vector3 } from 'three';
import { MeshoptEncoder } from 'meshoptimizer';
// The decoder the page itself uses, so the check below reads the file as the browser will.
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

/** Mantissa bits kept per component. 16 bits on a 2 m machine is a step of about 0.03 mm. */
const BITS = { POSITION: 16, NORMAL: 12, TEXCOORD: 16, TARGET: 16 };

/**
 * Parts of the machine that stay separate because something moves, lights up
 * or is clicked. Must list everything `KEEP` in src/three/machine.ts lists.
 */
export const MACHINE_KEEP = /^(AboutMe|Screen|Button_(Prev|Next|Vend)|Flap_Hinge|CanTemplate|GuideTemplate|StopTemplate|Code_[A-D][1-5]|Glass|ReadyLED|Fluoro_T8\.?002)$/;

export function readGlb(file) {
  const b = fs.readFileSync(file);
  if (b.readUInt32LE(0) !== 0x46546c67) throw new Error(`${file}: not a GLB`);
  const jsonLen = b.readUInt32LE(12);
  const json = JSON.parse(b.subarray(20, 20 + jsonLen).toString('utf8'));
  const binStart = 20 + jsonLen + 8;
  const binLen = b.readUInt32LE(20 + jsonLen);
  return { json, bin: b.subarray(binStart, binStart + binLen) };
}

/** A model as the bytes of a .glb file. */
export function glbBytes({ json, bin }) {
  let j = Buffer.from(JSON.stringify(json), 'utf8');
  if (j.length % 4) j = Buffer.concat([j, Buffer.alloc(4 - (j.length % 4), 0x20)]);
  const header = Buffer.alloc(12);
  header.writeUInt32LE(0x46546c67, 0);
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(12 + 8 + j.length + 8 + bin.length, 8);
  const jh = Buffer.alloc(8);
  jh.writeUInt32LE(j.length, 0);
  jh.writeUInt32LE(0x4e4f534a, 4);
  const bh = Buffer.alloc(8);
  bh.writeUInt32LE(bin.length, 0);
  bh.writeUInt32LE(0x004e4942, 4);
  return Buffer.concat([header, jh, j, bh, bin]);
}

export function writeGlb(file, json, bin) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, glbBytes({ json, bin }));
}

/**
 * Swaps the bytes of one embedded image, by name, and moves everything stored
 * after it. Works on a packed file too: the compressed geometry sits in the
 * same buffer and is addressed from the extension, so those offsets move as well.
 */
export function replaceImage({ json, bin }, name, data) {
  const image = (json.images ?? []).find((i) => i.name === name);
  if (!image || image.bufferView == null) throw new Error(`replaceImage: no embedded image named ${name}`);
  const view = json.bufferViews[image.bufferView];
  if ((view.buffer ?? 0) !== 0) throw new Error('replaceImage: the image is not in the file\'s own buffer');
  const pad = (n) => (n + 3) & ~3;
  const start = view.byteOffset ?? 0;
  const oldEnd = start + pad(view.byteLength);
  const shift = pad(data.length) - pad(view.byteLength);
  const move = (o) => {
    if ((o.buffer ?? 0) === 0 && (o.byteOffset ?? 0) >= oldEnd) o.byteOffset += shift;
  };
  for (const v of json.bufferViews) {
    if (v === view) continue;
    const packed = v.extensions?.EXT_meshopt_compression;
    if (packed) move(packed);
    else move(v);
  }
  view.byteLength = data.length;
  const out = Buffer.concat([bin.subarray(0, start), data, Buffer.alloc(pad(data.length) - data.length), bin.subarray(Math.min(oldEnd, bin.length))]);
  json.buffers[0].byteLength = out.length;
  return { json, bin: out };
}

/** The bytes of one embedded image, by name. */
export function readImage({ json, bin }, name) {
  const image = (json.images ?? []).find((i) => i.name === name);
  if (!image || image.bufferView == null) throw new Error(`readImage: no embedded image named ${name}`);
  const view = json.bufferViews[image.bufferView];
  return bin.subarray(view.byteOffset ?? 0, (view.byteOffset ?? 0) + view.byteLength);
}

const COMPONENTS = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };
const ARRAYS = { 5120: Int8Array, 5121: Uint8Array, 5122: Int16Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array };

/** A copy of an accessor's data as a typed array. Plain accessors only. */
export function read({ json, bin }, index) {
  const acc = json.accessors[index];
  if (acc.sparse || acc.bufferView == null) throw new Error(`accessor ${index}: sparse or empty, not handled here`);
  const view = json.bufferViews[acc.bufferView];
  const Type = ARRAYS[acc.componentType];
  const size = COMPONENTS[acc.type];
  const stride = view.byteStride || Type.BYTES_PER_ELEMENT * size;
  const start = bin.byteOffset + (view.byteOffset || 0) + (acc.byteOffset || 0);
  const out = new Type(acc.count * size);
  const data = new DataView(bin.buffer, start, (acc.count - 1) * stride + Type.BYTES_PER_ELEMENT * size);
  const get = { 5120: 'getInt8', 5121: 'getUint8', 5122: 'getInt16', 5123: 'getUint16', 5125: 'getUint32', 5126: 'getFloat32' }[acc.componentType];
  for (let i = 0; i < acc.count; i++) for (let c = 0; c < size; c++) out[i * size + c] = data[get](i * stride + c * Type.BYTES_PER_ELEMENT, true);
  return out;
}

/** The name three.js gives a node: what the page's code matches against. */
const sanitize = (name) => (name ?? '').replace(/\s/g, '_').replace(/[[\].:/]/g, '');

function nodeMatrix(node) {
  const m = new Matrix4();
  if (node.matrix) return m.fromArray(node.matrix);
  const t = node.translation ?? [0, 0, 0];
  const r = node.rotation ?? [0, 0, 0, 1];
  const s = node.scale ?? [1, 1, 1];
  return m.compose(new Vector3(...t), new Quaternion(...r), new Vector3(...s));
}

/**
 * Merges the fixed parts under `rootName` into one mesh per material.
 * `keep` matches the (sanitized) names of nodes that stay as they are, with
 * everything under them. Data that is no longer referenced is left behind for
 * `compress` to drop.
 */
export function mergeStatic(glb, { rootName, keep }) {
  const { json } = glb;
  const rootIndex = json.nodes.findIndex((n) => n.name === rootName);
  if (rootIndex < 0) throw new Error(`mergeStatic: no node named ${rootName}`);
  // Every node's matrix in the scene, as three.js works it out after loading.
  const world = new Map();
  const place = (i, parent) => {
    world.set(i, parent.clone().multiply(nodeMatrix(json.nodes[i])));
    for (const c of json.nodes[i].children ?? []) place(c, world.get(i));
  };
  for (const r of json.scenes[json.scene ?? 0].nodes) place(r, new Matrix4());
  const inverse = world.get(rootIndex).clone().invert();

  // Same grouping as the browser used: material, set of attributes, indexed or not.
  const buckets = new Map();
  const visit = (i) => {
    const node = json.nodes[i];
    if (keep.test(sanitize(node.name))) return;
    if (node.mesh != null) {
      json.meshes[node.mesh].primitives.forEach((prim, p) => {
        if (prim.targets || (prim.mode ?? 4) !== 4) return;
        const key = `${prim.material}|${Object.keys(prim.attributes).sort().join(',')}|${prim.indices != null ? 'i' : 'n'}`;
        if (!buckets.has(key)) buckets.set(key, []);
        buckets.get(key).push({ node: i, prim: p });
      });
    }
    for (const c of node.children ?? []) visit(c);
  };
  for (const c of json.nodes[rootIndex].children ?? []) visit(c);

  const v = new Vector3();
  const local = new Matrix4();
  const turn = new Matrix3();
  const taken = new Map();
  let merged = 0;
  for (const [key, parts] of buckets) {
    if (parts.length < 2) continue;
    const first = json.meshes[json.nodes[parts[0].node].mesh].primitives[parts[0].prim];
    const names = Object.keys(first.attributes);
    const out = Object.fromEntries(names.map((n) => [n, []]));
    const indices = [];
    let base = 0;
    for (const part of parts) {
      const prim = json.meshes[json.nodes[part.node].mesh].primitives[part.prim];
      local.multiplyMatrices(inverse, world.get(part.node));
      turn.getNormalMatrix(local);
      let count = 0;
      for (const name of names) {
        const data = read(glb, prim.attributes[name]);
        count = json.accessors[prim.attributes[name]].count;
        if (name === 'POSITION') for (let i = 0; i < count; i++) v.fromArray(data, i * 3).applyMatrix4(local).toArray(data, i * 3);
        else if (name === 'NORMAL') for (let i = 0; i < count; i++) v.fromArray(data, i * 3).applyNormalMatrix(turn).toArray(data, i * 3);
        else if (!name.startsWith('TEXCOORD')) throw new Error(`mergeStatic: attribute ${name} is not handled`);
        out[name].push(data);
      }
      if (prim.indices != null) for (const x of read(glb, prim.indices)) indices.push(x + base);
      base += count;
      if (!taken.has(part.node)) taken.set(part.node, new Set());
      taken.get(part.node).add(part.prim);
    }
    const attributes = {};
    for (const name of names) {
      const size = name.startsWith('TEXCOORD') ? 2 : 3;
      const data = new Float32Array(base * size);
      let at = 0;
      for (const chunk of out[name]) {
        data.set(chunk, at);
        at += chunk.length;
      }
      attributes[name] = addAccessor(glb, data, size === 2 ? 'VEC2' : 'VEC3', name === 'POSITION');
    }
    const prim = { attributes, material: first.material };
    if (key.endsWith('|i')) prim.indices = addAccessor(glb, base > 65535 ? new Uint32Array(indices) : new Uint16Array(indices), 'SCALAR');
    const material = json.materials[first.material]?.name ?? `material${first.material}`;
    json.meshes.push({ name: `Merged_${material}`, primitives: [prim] });
    json.nodes.push({ name: `Merged_${material}`, mesh: json.meshes.length - 1 });
    json.nodes[rootIndex].children.push(json.nodes.length - 1);
    merged += parts.length;
  }

  // Take the merged primitives off their nodes, then drop nodes left with nothing.
  for (const [nodeIndex, prims] of taken) {
    const node = json.nodes[nodeIndex];
    const mesh = json.meshes[node.mesh];
    if (prims.size === mesh.primitives.length) delete node.mesh;
    else {
      json.meshes.push({ ...mesh, primitives: mesh.primitives.filter((_p, i) => !prims.has(i)) });
      node.mesh = json.meshes.length - 1;
    }
  }
  const empty = (i) => {
    const node = json.nodes[i];
    node.children = (node.children ?? []).filter((c) => !empty(c));
    if (!node.children.length) delete node.children;
    return taken.has(i) && node.mesh == null && !node.children && !keep.test(sanitize(node.name));
  };
  empty(rootIndex);
  return merged;
}

/** Appends data to the file as a new buffer view and accessor. Returns the accessor's index. */
export function addAccessor(glb, data, type, bounds = false) {
  const { json } = glb;
  const bytes = Buffer.from(data.buffer, data.byteOffset, data.byteLength);
  const pad = (4 - (glb.bin.length % 4)) % 4;
  const byteOffset = glb.bin.length + pad;
  glb.bin = Buffer.concat([glb.bin, Buffer.alloc(pad), bytes]);
  json.bufferViews.push({ buffer: 0, byteOffset, byteLength: bytes.length });
  const componentType = Number(Object.keys(ARRAYS).find((k) => data instanceof ARRAYS[k]));
  const size = COMPONENTS[type];
  const acc = { bufferView: json.bufferViews.length - 1, componentType, count: data.length / size, type };
  if (bounds) {
    acc.min = Array(size).fill(Infinity);
    acc.max = Array(size).fill(-Infinity);
    for (let i = 0; i < data.length; i++) {
      acc.min[i % size] = Math.min(acc.min[i % size], data[i]);
      acc.max[i % size] = Math.max(acc.max[i % size], data[i]);
    }
  }
  json.accessors.push(acc);
  return json.accessors.length - 1;
}

/**
 * Rewrites the file with its geometry compressed. Returns { json, bin } and a
 * report of the largest rounding error, measured by decoding the result.
 */
export async function compress(glb) {
  await MeshoptEncoder.ready;
  await MeshoptDecoder.ready;
  const { json } = glb;
  if ((json.extensionsUsed ?? []).includes('EXT_meshopt_compression')) throw new Error('compress: file is already compressed');
  if (json.buffers.length !== 1) throw new Error('compress: expected a single buffer');

  // ---- what is reachable, and how each accessor is used ----
  const usedNodes = new Set();
  const reach = (i) => {
    if (usedNodes.has(i)) return;
    usedNodes.add(i);
    (json.nodes[i].children ?? []).forEach(reach);
  };
  json.scenes.forEach((s) => s.nodes.forEach(reach));
  const usedMeshes = new Set([...usedNodes].map((i) => json.nodes[i].mesh).filter((m) => m != null));
  /** accessor index -> class of data */
  const role = new Map();
  const uses = new Map();
  const claim = (index, kind) => {
    if (role.has(index) && role.get(index) !== kind) throw new Error(`accessor ${index} is used as ${role.get(index)} and ${kind}`);
    role.set(index, kind);
    uses.set(index, (uses.get(index) ?? 0) + 1);
  };
  const prims = [];
  for (const m of usedMeshes) {
    for (const prim of json.meshes[m].primitives) {
      prims.push(prim);
      for (const [name, a] of Object.entries(prim.attributes)) claim(a, name.startsWith('TEXCOORD') ? 'TEXCOORD' : name);
      if (prim.indices != null) claim(prim.indices, 'INDEX');
      for (const t of prim.targets ?? []) for (const a of Object.values(t)) claim(a, 'TARGET');
    }
  }
  for (const a of json.animations ?? []) for (const s of a.samplers) for (const k of [s.input, s.output]) claim(k, 'ANIMATION');

  // ---- read everything out ----
  const data = new Map();
  for (const [index, kind] of role) {
    const acc = json.accessors[index];
    if (acc.sparse) continue;
    data.set(index, read(glb, index));
    if (kind === 'INDEX' && acc.componentType === 5121) {
      // The triangle codec has no 8-bit form.
      data.set(index, Uint16Array.from(data.get(index)));
      acc.componentType = 5123;
    }
  }

  // ---- order triangles and vertices for the codec, where nothing is shared ----
  for (const prim of prims) {
    const own = [prim.indices, ...Object.values(prim.attributes)];
    if (prim.indices == null || prim.targets || (prim.mode ?? 4) !== 4 || own.some((a) => uses.get(a) !== 1 || !data.has(a))) continue;
    const indices = Uint32Array.from(data.get(prim.indices));
    const [remap, unique] = MeshoptEncoder.reorderMesh(indices, true, false);
    data.set(prim.indices, json.accessors[prim.indices].componentType === 5123 ? Uint16Array.from(indices) : indices);
    for (const a of Object.values(prim.attributes)) {
      const acc = json.accessors[a];
      const size = COMPONENTS[acc.type];
      const before = data.get(a);
      const after = new before.constructor(unique * size);
      for (let i = 0; i < acc.count; i++) {
        if (i >= remap.length || remap[i] === 0xffffffff) continue;
        for (let c = 0; c < size; c++) after[remap[i] * size + c] = before[i * size + c];
      }
      acc.count = unique;
      data.set(a, after);
    }
  }

  // ---- lay the streams out ----
  /** One compressed buffer view per kind of data. */
  const streams = new Map();
  const streamFor = (kind, acc) => {
    const size = COMPONENTS[acc.type];
    const bytes = ARRAYS[acc.componentType].BYTES_PER_ELEMENT * size;
    if (kind === 'INDEX') return [`INDEX${bytes}`, { mode: 'TRIANGLES', stride: bytes, filter: 'NONE', target: 34963 }];
    if (acc.componentType !== 5126 || !BITS[kind] || acc.sparse) return null;
    return [`${kind}${bytes}`, { mode: 'ATTRIBUTES', stride: bytes, filter: 'EXPONENTIAL', bits: BITS[kind], target: 34962 }];
  };
  const keptViews = new Set();
  for (const [index, kind] of role) {
    const acc = json.accessors[index];
    const found = streamFor(kind, acc);
    if (!found) {
      // Left as it is: animation, sparse morph targets.
      if (acc.bufferView != null) keptViews.add(acc.bufferView);
      if (acc.sparse) {
        keptViews.add(acc.sparse.indices.bufferView);
        keptViews.add(acc.sparse.values.bufferView);
      }
      continue;
    }
    const [key, spec] = found;
    if (!streams.has(key)) streams.set(key, { ...spec, parts: [], length: 0 });
    const stream = streams.get(key);
    stream.parts.push({ index, at: stream.length });
    stream.length += data.get(index).byteLength;
  }
  for (const image of json.images ?? []) if (image.bufferView != null) keptViews.add(image.bufferView);

  const chunks = [];
  let offset = 0;
  const push = (bytes) => {
    const pad = (4 - (offset % 4)) % 4;
    if (pad) chunks.push(Buffer.alloc(pad));
    offset += pad;
    const at = offset;
    chunks.push(bytes);
    offset += bytes.length;
    return at;
  };

  const views = [];
  const viewMap = new Map();
  for (const old of [...keptViews].sort((a, b) => a - b)) {
    const view = json.bufferViews[old];
    const bytes = glb.bin.subarray(view.byteOffset || 0, (view.byteOffset || 0) + view.byteLength);
    viewMap.set(old, views.length);
    views.push({ ...view, buffer: 0, byteOffset: push(bytes) });
  }

  const morphPositions = new Set();
  for (const mesh of json.meshes ?? []) for (const prim of mesh.primitives) for (const t of prim.targets ?? []) if (t.POSITION != null) morphPositions.add(t.POSITION);

  const report = {};
  let fallback = 0;
  for (const [key, stream] of streams) {
    const raw = new Uint8Array(stream.length);
    for (const part of stream.parts) {
      const d = data.get(part.index);
      raw.set(new Uint8Array(d.buffer, d.byteOffset, d.byteLength), part.at);
    }
    const count = stream.length / stream.stride;
    let encoded;
    if (stream.mode === 'TRIANGLES') encoded = MeshoptEncoder.encodeGltfBuffer(raw, count, stream.stride, 'TRIANGLES');
    else {
      const floats = new Float32Array(raw.buffer, 0, stream.length / 4);
      // One grid for the whole stream: every value is a multiple of the same step.
      const filtered = MeshoptEncoder.encodeFilterExp(floats, count, stream.stride, stream.bits, 'SharedComponent');
      encoded = MeshoptEncoder.encodeGltfBuffer(filtered, count, stream.stride, 'ATTRIBUTES');
    }
    // Decode again: this is what the browser will see.
    const decoded = new Uint8Array(stream.length);
    MeshoptDecoder.decodeGltfBuffer(decoded, count, stream.stride, encoded, stream.mode, stream.filter);
    if (stream.mode === 'TRIANGLES') {
      // The codec may start a triangle at another of its corners. The triangle and its facing stay the same.
      const View = stream.stride === 2 ? Uint16Array : Uint32Array;
      const a = new View(raw.buffer, 0, count);
      const b = new View(decoded.buffer, 0, count);
      for (let i = 0; i < count; i += 3) {
        const same = (k) => a[i] === b[i + k] && a[i + 1] === b[i + ((k + 1) % 3)] && a[i + 2] === b[i + ((k + 2) % 3)];
        if (!same(0) && !same(1) && !same(2)) throw new Error(`${key}: triangle ${i / 3} changed in compression`);
      }
    } else {
      const a = new Float32Array(raw.buffer, 0, stream.length / 4);
      const b = new Float32Array(decoded.buffer, 0, stream.length / 4);
      let worst = 0;
      for (let i = 0; i < a.length; i++) worst = Math.max(worst, Math.abs(a[i] - b[i]));
      report[key] = { bytes: stream.length, packed: encoded.length, maxError: worst };
    }
    if (!report[key]) report[key] = { bytes: stream.length, packed: encoded.length, maxError: 0 };
    const view = {
      buffer: 1,
      byteOffset: fallback,
      byteLength: stream.length,
      extensions: {
        EXT_meshopt_compression: { buffer: 0, byteOffset: push(Buffer.from(encoded)), byteLength: encoded.length, byteStride: stream.stride, count, mode: stream.mode, ...(stream.filter !== 'NONE' ? { filter: stream.filter } : {}) },
      },
    };
    if (stream.mode === 'ATTRIBUTES') view.byteStride = stream.stride;
    view.target = stream.target;
    fallback += stream.length + ((4 - (stream.length % 4)) % 4);
    for (const part of stream.parts) {
      const acc = json.accessors[part.index];
      acc.bufferView = views.length;
      if (part.at) acc.byteOffset = part.at;
      else delete acc.byteOffset;
      // Bounds must describe what is really stored. The positions of a morph
      // target need them as much as the mesh's own: the loader warns without.
      if (role.get(part.index) === 'POSITION' || morphPositions.has(part.index)) {
        const d = new Float32Array(decoded.buffer, part.at, acc.count * 3);
        acc.min = [Infinity, Infinity, Infinity];
        acc.max = [-Infinity, -Infinity, -Infinity];
        for (let i = 0; i < d.length; i++) {
          acc.min[i % 3] = Math.min(acc.min[i % 3], d[i]);
          acc.max[i % 3] = Math.max(acc.max[i % 3], d[i]);
        }
      } else if (role.get(part.index) !== 'INDEX') {
        delete acc.min;
        delete acc.max;
      }
    }
    views.push(view);
  }

  // ---- point everything at the new views, and drop what nothing uses ----
  for (const [index] of role) {
    const acc = json.accessors[index];
    if (streamFor(role.get(index), acc)) continue;
    if (acc.bufferView != null) acc.bufferView = viewMap.get(acc.bufferView);
    if (acc.sparse) {
      acc.sparse.indices.bufferView = viewMap.get(acc.sparse.indices.bufferView);
      acc.sparse.values.bufferView = viewMap.get(acc.sparse.values.bufferView);
    }
  }
  for (const image of json.images ?? []) if (image.bufferView != null) image.bufferView = viewMap.get(image.bufferView);
  json.bufferViews = views;

  const nodeMap = new Map();
  const meshMap = new Map();
  const accMap = new Map();
  json.nodes = json.nodes.filter((_n, i) => usedNodes.has(i) && nodeMap.set(i, nodeMap.size));
  json.meshes = json.meshes.filter((_m, i) => usedMeshes.has(i) && meshMap.set(i, meshMap.size));
  json.accessors = json.accessors.filter((_a, i) => role.has(i) && accMap.set(i, accMap.size));
  for (const s of json.scenes) s.nodes = s.nodes.map((i) => nodeMap.get(i));
  for (const n of json.nodes) {
    if (n.children) n.children = n.children.map((i) => nodeMap.get(i));
    if (n.mesh != null) n.mesh = meshMap.get(n.mesh);
  }
  for (const m of json.meshes) {
    for (const p of m.primitives) {
      for (const k of Object.keys(p.attributes)) p.attributes[k] = accMap.get(p.attributes[k]);
      if (p.indices != null) p.indices = accMap.get(p.indices);
      for (const t of p.targets ?? []) for (const k of Object.keys(t)) t[k] = accMap.get(t[k]);
    }
  }
  for (const a of json.animations ?? []) {
    for (const c of a.channels) c.target.node = nodeMap.get(c.target.node);
    for (const s of a.samplers) {
      s.input = accMap.get(s.input);
      s.output = accMap.get(s.output);
    }
  }

  const bin = Buffer.concat([...chunks, Buffer.alloc((4 - (offset % 4)) % 4)]);
  json.buffers = [{ byteLength: bin.length }, { byteLength: fallback, extensions: { EXT_meshopt_compression: { fallback: true } } }];
  json.extensionsUsed = [...new Set([...(json.extensionsUsed ?? []), 'EXT_meshopt_compression'])];
  json.extensionsRequired = [...new Set([...(json.extensionsRequired ?? []), 'EXT_meshopt_compression'])];
  return { json, bin, report };
}
