import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Color,
  Group,
  IcosahedronGeometry,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PlaneGeometry,
  Quaternion,
  SRGBColorSpace,
  ShaderMaterial,
  Vector2,
  Vector3,
  type Material,
} from 'three';
import { seeded, smoothstep, tileFbm } from './noise';
import { BASE, DUST_SIZE, FEET, FOOT, PEBBLES, SHADOW_SIZE, SHEET, UNDER, contactPixels, outside, type ContactPixels } from './contact-pixels';
import { GROUND_ORDER } from './ground';
import { STAND } from './stand';

// Where the machine meets the sand.
//
// The open desert is a disc of wide rings: within a metre and a half of the
// machine it is one flat fan of triangles, so the cabinet stood on it like a
// cut-out. Here the sand under and around the cabinet is a fine sheet of its
// own, drawn with the ground's material, so it is the same sand under the same
// lamps:
//
//   - the sand stands a centimetre or so higher at the cabinet than out in the
//     open, so the feet are sunk into it, each in a low ring it has pressed up
//   - on the side away from the wind (the dust in the air drifts towards +x) a
//     drift lies against the cabinet and a short tail behind every foot, and
//     along the front the sand is banked unevenly, so its line against the feet
//     and the plinth is not a ruled one
//   - over that, a shadow worked out once and kept as a picture (its pixels and
//     the dust's come from contact-pixels.ts, off the page's thread): nearly black
//     and tight around each foot, a few centimetres of soft edge, the gap
//     under the plinth dark but deeper the further in
//   - a film of sand and dust low on the plinth, and a few pebbles by the feet
//
// Nothing here is lit or shadowed per frame beyond what the ground already is.

function makeHeight() {
  const a = tileFbm(701, 5, 3);
  const b = tileFbm(702, 13, 3);
  const c = tileFbm(703, 29, 2);
  const at = (f: (u: number, v: number) => number, x: number, z: number) => f((x - SHEET.x0) / (SHEET.x1 - SHEET.x0), (z - SHEET.z0) / (SHEET.z1 - SHEET.z0));
  return (x: number, z: number) => {
    const d = outside(x, z);
    // Out to the open desert, which is level here, on every side.
    const edge = Math.min(x - SHEET.x0, SHEET.x1 - x, z - SHEET.z0, SHEET.z1 - z);
    const keep = smoothstep(0.0, 0.45, edge);
    const n1 = at(a, x, z) - 0.5;
    const n2 = at(b, x, z) - 0.5;
    const n3 = at(c, x, z) - 0.5;
    // Blown sand settles against anything that stands in it.
    let h = 0.011 * smoothstep(0.7, 0.0, d) + (n1 * 0.002 + n2 * 0.002) * smoothstep(1.1, 0.1, d);
    // Along the front: banked up against the plinth here, scoured there.
    if (Math.abs(x) < BASE.x + 0.3) {
      const along = 0.5 + n1 * 1.6 + n2 * 1.1;
      // Not over the front feet: they are to be seen standing in it.
      const clear = Math.min(...FEET.slice(0, 2).map(([fx, fz]) => smoothstep(0.08, 0.2, Math.hypot(x - fx, z - fz))));
      h += 0.022 * clear * smoothstep(0.45, 0.95, along) * Math.exp(-Math.max(z - BASE.front, 0) / 0.11) * smoothstep(-0.16, -0.02, z) * smoothstep(BASE.x + 0.3, BASE.x, Math.abs(x));
    }
    // The drift in the cabinet's lee: highest against its side, running out downwind.
    const lee = x - BASE.x;
    if (lee > -0.12 && z > BASE.back - 0.3 && z < BASE.front + 0.45) {
      const span = smoothstep(BASE.back - 0.3, BASE.back + 0.15, z) * smoothstep(BASE.front + 0.45, BASE.front - 0.05, z);
      h += (0.058 + n2 * 0.03) * span * smoothstep(-0.12, 0.0, lee) * Math.exp(-Math.max(lee, 0) / (0.2 + n1 * 0.12));
    }
    // A little on the windward side too, where it piles before it is carried round.
    const wind = -x - BASE.x;
    if (wind > -0.08 && z < BASE.front - 0.16) h += (0.016 + n2 * 0.014) * smoothstep(-0.08, 0.0, wind) * Math.exp(-Math.max(wind, 0) / 0.07) * smoothstep(BASE.back - 0.1, BASE.back + 0.1, z) * smoothstep(BASE.front + 0.12, BASE.front - 0.02, z);
    for (const [fx, fz] of FEET) {
      const dx = x - fx;
      const dz = z - fz;
      const r = Math.hypot(dx, dz);
      // Pressed up in a ring by the weight on the foot, not quite round.
      h += (0.012 + n3 * 0.006) * Math.exp(-(((r - FOOT - 0.016) / 0.02) ** 2));
      // And a tail of sand dropped behind it.
      h += 0.02 * Math.exp(-(((dx - 0.11) / 0.085) ** 2) - (dz / (0.045 + 0.2 * Math.max(dx, 0))) ** 2);
    }
    h += n3 * 0.0035 * smoothstep(0.9, 0.2, d);
    // Under the plinth there is only so much room.
    if (d === 0) h = Math.min(h, UNDER - 0.012 + 0.012 * smoothstep(0.1, 0.0, Math.min(BASE.x - Math.abs(x), z - BASE.back, BASE.front - z)));
    return Math.max(0, h) * keep;
  };
}

function makeSheet(height: (x: number, z: number) => number) {
  const nx = Math.round((SHEET.x1 - SHEET.x0) / SHEET.step);
  const nz = Math.round((SHEET.z1 - SHEET.z0) / SHEET.step);
  const positions = new Float32Array((nx + 1) * (nz + 1) * 3);
  const uvs = new Float32Array((nx + 1) * (nz + 1) * 2);
  const index = new Uint32Array(nx * nz * 6);
  for (let j = 0; j <= nz; j++) {
    for (let i = 0; i <= nx; i++) {
      const x = SHEET.x0 + ((SHEET.x1 - SHEET.x0) * i) / nx;
      const z = SHEET.z0 + ((SHEET.z1 - SHEET.z0) * j) / nz;
      const k = j * (nx + 1) + i;
      positions.set([x, height(x, z), z], k * 3);
      uvs.set([i / nx, j / nz], k * 2);
    }
  }
  let n = 0;
  for (let j = 0; j < nz; j++) {
    for (let i = 0; i < nx; i++) {
      const p = j * (nx + 1) + i;
      index.set([p, p + nx + 1, p + 1, p + 1, p + nx + 1, p + nx + 2], n);
      n += 6;
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new BufferAttribute(uvs, 2));
  geometry.setIndex(new BufferAttribute(index, 1));
  geometry.computeVertexNormals();
  return geometry;
}

/** A picture that is filled in a moment later. Until then it is clear, and what wears it is not seen. */
function picture(width: number, height: number) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const texture = new CanvasTexture(canvas);
  const fill = (pixels: Uint8ClampedArray) => {
    // Through a canvas, as these pictures always went: what the canvas does to
    // a colour that is partly clear is part of how the dust looks.
    canvas.getContext('2d')!.putImageData(new ImageData(pixels as Uint8ClampedArray<ArrayBuffer>, width, height), 0, 0);
    texture.needsUpdate = true;
  };
  return { texture, fill };
}

/**
 * How long the background thread is waited for, milliseconds. It says so as
 * soon as its script is running, and that is waited for a short while: a
 * thread that never starts (its script did not arrive, the browser put it
 * aside) has done no work, and nothing is lost by giving it up. Once it has
 * started it is only arithmetic, and is given far longer than any machine
 * needs: a slow one is left to finish, where giving up would mean working the
 * same pixels out a second time on the page's own thread.
 */
const THREAD = { start: 4000, finish: 20000 };

/** The pixels, from a background thread where there is one. */
function pixelsOffThread() {
  return new Promise<ContactPixels>((resolve) => {
    let settled = false;
    let worker: Worker | null = null;
    let timer = 0;
    const finish = (pixels?: ContactPixels) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      worker?.terminate();
      // Without a background thread, or with one that does not answer, the page
      // works them out itself. The machine waits for these (`standing`), and
      // must never wait for ever.
      resolve(pixels ?? contactPixels());
    };
    const within = (ms: number) => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => finish(), ms);
    };
    try {
      worker = new Worker(new URL('./contact.worker.ts', import.meta.url), { type: 'module' });
      worker.onmessage = (event: MessageEvent<ContactPixels | 'started'>) => {
        if (event.data === 'started') {
          if (!settled) within(THREAD.finish);
        } else finish(event.data);
      };
      worker.onerror = () => finish();
      // An answer that could not be read is no answer.
      worker.onmessageerror = () => finish();
      within(THREAD.start);
      worker.postMessage(0);
    } catch {
      finish();
    }
  });
}

/** The light the bay's tube throws down a wall of the bay: brightest under the lip, gone by the sill. */
function bayTexture() {
  const w = 64;
  const h = 128;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  const image = ctx.createImageData(w, h);
  for (let j = 0; j < h; j++) {
    for (let i = 0; i < w; i++) {
      const down = (j + 0.5) / h;
      const along = Math.abs((i + 0.5) / w - 0.5) * 2;
      const v = (1 / (1 + (down / 0.22) ** 2)) * (1 - down) ** 0.8 * (1 - 0.7 * along ** 4);
      const k = (j * w + i) * 4;
      image.data[k] = image.data[k + 1] = image.data[k + 2] = Math.round(255 * Math.min(1, v));
      image.data[k + 3] = 255;
    }
  }
  ctx.putImageData(image, 0, 0);
  return new CanvasTexture(canvas);
}

/**
 * `sand` is the ground's own material (a second copy of it, so this sheet can
 * be told to win over the flat ground it lies on). `uGlow` is how bright the
 * lamps are (x: everything, y: the tubes). `uBay`: how much of the bay tube's
 * light to put on the walls of the pickup bay, for an eye too high to see the
 * tube itself.
 *
 * `ready` resolves when the shadow and the dust are in their pictures. The
 * machine is not shown before that: it never stands on sand without its shadow.
 */
export function makeContact(sand: Material, uGlow: { value: Vector2 }, uBay: { value: number }) {
  const group = new Group();
  const pixels = pixelsOffThread();
  const height = makeHeight();
  const geometry = makeSheet(height);

  sand.polygonOffset = true;
  sand.polygonOffsetFactor = -2;
  sand.polygonOffsetUnits = -8;
  const sheet = new Mesh(geometry, sand);
  sheet.name = 'Sand_At_Feet';
  sheet.frustumCulled = false;
  // After the machine, which hides a good part of it, and before the open
  // ground: what it covers of that is then never shaded.
  sheet.renderOrder = GROUND_ORDER - 1;
  group.add(sheet);

  const shadowMap = picture(SHADOW_SIZE, SHADOW_SIZE);
  shadowMap.texture.flipY = false;
  shadowMap.texture.anisotropy = 8;
  const shadow = new Mesh(
    geometry,
    new MeshBasicMaterial({ map: shadowMap.texture, color: 0x000000, transparent: true, depthWrite: false, fog: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -16 }),
  );
  shadow.name = 'Contact_Shadow';
  shadow.renderOrder = 1;
  shadow.frustumCulled = false;
  group.add(shadow);

  // Dust along the foot of the plinth: the front, and both sides. Sand-coloured, and no brighter than the sand beside it.
  const dust = (map: CanvasTexture) => new MeshBasicMaterial({ map, color: new Color(0.07, 0.068, 0.066), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 });
  const film = () => {
    const map = picture(DUST_SIZE.width, DUST_SIZE.height);
    map.texture.colorSpace = SRGBColorSpace;
    map.texture.anisotropy = 4;
    return map;
  };
  const films = { front: film(), left: film(), right: film() };
  const face = (width: number, tall: number, map: CanvasTexture) => {
    const mesh = new Mesh(new PlaneGeometry(width, tall), dust(map));
    mesh.renderOrder = 2;
    group.add(mesh);
    return mesh;
  };
  const TALL = 0.11;
  const front = face(STAND.half * 2 - 0.06, TALL, films.front.texture);
  front.position.set(0, STAND.under + TALL / 2, STAND.front + STAND.proud + 0.002);
  front.name = 'Dust_Front';
  for (const side of [-1, 1]) {
    const mesh = face(BASE.front - BASE.back - 0.02, TALL, (side < 0 ? films.left : films.right).texture);
    mesh.rotation.y = (side * Math.PI) / 2;
    mesh.position.set(side * (BASE.x + 0.003), STAND.under + TALL / 2, (BASE.front + BASE.back) / 2);
    mesh.name = 'Dust_Side';
  }

  // A few pebbles by the feet, a third of each sunk in the sand.
  const rand = seeded(731);
  const pebbles = new InstancedMesh(new IcosahedronGeometry(1, 1), new MeshStandardMaterial({ color: new Color(0.3, 0.3, 0.31), roughness: 0.95, flatShading: true }), PEBBLES.length);
  const m = new Matrix4();
  const q = new Quaternion();
  const axis = new Vector3();
  PEBBLES.forEach(([x, z, s], i) => {
    axis.set(rand() - 0.5, rand() - 0.5, rand() - 0.5).normalize();
    q.setFromAxisAngle(axis, rand() * Math.PI);
    m.compose(new Vector3(x, height(x, z) + s * 0.12, z), q, new Vector3(s, s * 0.6, s * (0.75 + rand() * 0.5)));
    pebbles.setMatrixAt(i, m);
  });
  pebbles.instanceMatrix.needsUpdate = true;
  pebbles.name = 'Pebbles';
  group.add(pebbles);

  {
    // The tube is tucked under the bay's top lip. From a standing eye it is
    // out of sight, and so is the glow it had: the flap and the side walls
    // went black. This is that tube's light on them, added on top.
    const lit = new ShaderMaterial({
      uniforms: { uMap: { value: bayTexture() }, uGlow, uBay, uTint: { value: new Color(0.1, 0.42, 0.5) } },
      vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 ); }',
      fragmentShader: 'uniform sampler2D uMap; uniform vec2 uGlow; uniform float uBay; uniform vec3 uTint; varying vec2 vUv; void main() { gl_FragColor = vec4( uTint * texture2D( uMap, vUv ).r * uGlow.y * uBay, 1.0 ); \n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n }',
      blending: AdditiveBlending,
      transparent: true,
      depthWrite: false,
    });
    const dim = lit.clone();
    dim.uniforms.uMap = lit.uniforms.uMap;
    dim.uniforms.uGlow = uGlow;
    dim.uniforms.uBay = uBay;
    dim.uniforms.uTint = { value: new Color(0.04, 0.17, 0.2) };
    const B = STAND.bay;
    const tall = B.y1 - B.y0;
    const back = new Mesh(new PlaneGeometry(B.half * 2, tall), lit);
    back.position.set(0, B.y0 + tall / 2, B.flap + 0.004);
    back.name = 'Bay_Light';
    back.renderOrder = 3;
    group.add(back);
    for (const side of [-1, 1]) {
      const deep = STAND.front - B.flap;
      const wall = new Mesh(new PlaneGeometry(deep, tall), dim);
      wall.rotation.y = (-side * Math.PI) / 2;
      wall.position.set(side * (B.half - 0.002), B.y0 + tall / 2, B.flap + deep / 2);
      wall.name = 'Bay_Light';
      wall.renderOrder = 3;
      group.add(wall);
    }
  }
  const ready = pixels.then((p) => {
    shadowMap.fill(p.shadow);
    films.front.fill(p.dustFront);
    films.left.fill(p.dustLeft);
    films.right.fill(p.dustRight);
  });
  return { group, ready };
}
