import {
  CanvasTexture,
  Color,
  Group,
  IcosahedronGeometry,
  InstancedMesh,
  Matrix4,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PlaneGeometry,
  Quaternion,
  Vector3,
} from 'three';
import { seeded } from './noise';

/** Where the machine's light comes from, near enough: the middle of its window. */
const LAMP = new Vector3(-0.2, 1.05, 0.1);

function shadowTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 64;
  const ctx = canvas.getContext('2d')!;
  const g = ctx.createRadialGradient(32, 32, 2, 32, 32, 32);
  g.addColorStop(0, 'rgba(0,0,0,1)');
  g.addColorStop(0.45, 'rgba(0,0,0,0.55)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  return new CanvasTexture(canvas);
}

/**
 * Stones near the machine, half sunk in the sand: many small, a few
 * fist-sized. Nothing here casts real shadows, so each stone lays a short dark
 * smear on the side away from the machine's lamps.
 */
export function makeStones(count: number) {
  const rand = seeded(23);
  const stones = new InstancedMesh(
    new IcosahedronGeometry(1, 0),
    new MeshStandardMaterial({ color: new Color(0.11, 0.115, 0.125), roughness: 0.92, flatShading: true }),
    count,
  );
  const flat = new PlaneGeometry(1, 1);
  flat.rotateX(-Math.PI / 2);
  // Unit square lying on the ground, starting at the stone and running along +z.
  flat.translate(0, 0, 0.5);
  const shadowMaterial = new MeshBasicMaterial({ map: shadowTexture(), color: 0x000000, transparent: true, opacity: 0, depthWrite: false, fog: false });
  const shadows = new InstancedMesh(flat, shadowMaterial, count);
  shadows.renderOrder = 1;
  const m = new Matrix4();
  const q = new Quaternion();
  const axis = new Vector3();
  const up = new Vector3(0, 1, 0);
  for (let i = 0; i < count; i++) {
    const r = 0.6 + Math.pow(rand(), 1.6) * 11;
    const a = rand() * Math.PI * 2;
    let x = Math.sin(a) * r;
    let z = Math.cos(a) * r + 0.6;
    const large = rand() > 0.94;
    const s = large ? 0.03 + rand() * 0.045 : 0.004 + Math.pow(rand(), 3) * 0.018;
    axis.set(rand() - 0.5, rand() - 0.5, rand() - 0.5).normalize();
    q.setFromAxisAngle(axis, rand() * Math.PI);
    // Keep the cabinet's footprint clear, and the larger stones out of the light in front of it.
    if (Math.abs(x) < 0.85 && z > -0.95 && z < 0.15) z += 1.3;
    if (large && Math.abs(x) < 1.6 && z > 0 && z < 4.5) x += x < 0 ? -1.6 : 1.6;
    const tall = s * (large ? 0.5 : 0.6);
    // Sunk to about its middle.
    m.compose(new Vector3(x, tall * 0.12, z), q, new Vector3(s, tall, s * (0.7 + rand() * 0.5)));
    stones.setMatrixAt(i, m);

    // The smear points away from the lamp and is longer the lower the lamp sits in the stone's sky.
    const dx = x - LAMP.x;
    const dz = z - LAMP.z;
    const reach = Math.hypot(dx, dz);
    const length = Math.min(0.45, 2.2 * s + (tall * reach) / LAMP.y);
    // Behind the machine, and out past its light, there is nothing to cast one.
    const lit = z > 0.05 && reach < 8 ? 1 : 0;
    q.setFromAxisAngle(up, Math.atan2(dx, dz));
    m.compose(new Vector3(x, 0.003, z), q, new Vector3(s * 2.4 * lit, 1, length * lit));
    shadows.setMatrixAt(i, m);
  }
  stones.instanceMatrix.needsUpdate = true;
  shadows.instanceMatrix.needsUpdate = true;
  const group = new Group();
  group.add(stones, shadows);
  return {
    group,
    /** The smears are only there while the tubes are lit. */
    setLight(tubes: number) {
      shadowMaterial.opacity = 0.7 * tubes;
    },
  };
}
