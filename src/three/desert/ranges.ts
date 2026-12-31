import { AdditiveBlending, BufferAttribute, BufferGeometry, Color, DoubleSide, Group, Mesh, MeshBasicMaterial, Points, PointsMaterial, type Material, type Vector2 } from 'three';
import { seeded, smoothstep, tileFbm } from './noise';
import { SKY_ORDER } from './sky';

interface Layer {
  radius: number;
  /** Height in metres at an azimuth given as 0 to 1 around the circle. */
  height(u: number): number;
  /** Colour at the crest, and at the foot where the haze is thickest. */
  crest: Color;
  foot: Color;
}

/** Draws a material of the far country as a longer lens would show it. `back`: see makeSky. */
function farAway(material: Material, back: { value: Vector2 }, pitch: { value: number }, atBack = false) {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uBack = back;
    shader.uniforms.uPitch = pitch;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform vec2 uBack;\nuniform float uPitch;')
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>
        if ( uBack.x != 1.0 || uBack.y != 0.0 ) {
          if ( uPitch == 0.0 ) {
            mvPosition.xy = mvPosition.xy / uBack.x + vec2( uBack.y * mvPosition.z, 0.0 );
          } else {
            // As a level eye would see it, then back to the eye that looks up or down. See makeSky.
            float cp = cos( uPitch );
            float sp = sin( uPitch );
            vec3 level = vec3( mvPosition.x, mvPosition.y * cp - mvPosition.z * sp, mvPosition.y * sp + mvPosition.z * cp );
            level.xy = level.xy / uBack.x + vec2( uBack.y * level.z, 0.0 );
            mvPosition.xyz = vec3( level.x, level.y * cp + level.z * sp, - level.y * sp + level.z * cp );
          }
          gl_Position = projectionMatrix * mvPosition;
        }` +
          // Drawn after the sand and at the very back, like the sky: see SKY_ORDER.
          (atBack ? '\ngl_Position.z = gl_Position.w;' : ''),
      );
  };
  return material;
}

function ring({ radius, height, crest, foot }: Layer, order: number, back: { value: Vector2 }, pitch: { value: number }) {
  const segments = 720;
  const positions = new Float32Array((segments + 1) * 2 * 3);
  const colors = new Float32Array((segments + 1) * 2 * 3);
  const index: number[] = [];
  for (let i = 0; i <= segments; i++) {
    const u = (i % segments) / segments;
    const a = u * Math.PI * 2;
    const x = Math.sin(a) * radius;
    const z = Math.cos(a) * radius;
    positions.set([x, -6, z, x, height(u), z], i * 6);
    colors.set([foot.r, foot.g, foot.b, crest.r, crest.g, crest.b], i * 6);
    if (i < segments) index.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(positions, 3));
  geometry.setAttribute('color', new BufferAttribute(colors, 3));
  geometry.setIndex(index);
  const mesh = new Mesh(geometry, farAway(new MeshBasicMaterial({ vertexColors: true, side: DoubleSide, fog: false, depthWrite: false }), back, pitch, true));
  mesh.renderOrder = order;
  mesh.frustumCulled = false;
  return mesh;
}

/**
 * The far country: a mountain range, mesas in front of it, low hills in front
 * of those. Each nearer layer is darker, so the haze between them reads as
 * distance. They ride with the camera and never get closer.
 *
 * The machine's back faces azimuth 0.5. Just to the right of that, where the
 * page puts its readout over the picture, every layer is kept low.
 */
export function makeRanges(back: { value: Vector2 }, pitch: { value: number }) {
  const group = new Group();
  // 1 nearly everywhere, lower behind the readout and behind the machine itself.
  const calm = (u: number) => 1 - 0.55 * smoothstep(0.06, 0.015, Math.abs(u - 0.482));
  // Placed by hand for the first view, which looks towards 0.57: a massif to
  // its left, a lower one to the right, a mesa between them.
  const bell = (u: number, at: number, width: number) => Math.exp(-(((u - at) / width) ** 2));
  const peaks = tileFbm(501, 9, 5, 0.55);
  const massif = tileFbm(502, 3, 2);
  const mesa = tileFbm(503, 14, 3);
  const mesaGate = tileFbm(504, 5, 2);
  const hills = tileFbm(505, 22, 3);

  group.add(
    ring(
      {
        radius: 690,
        height: (u) => (5 + 30 * Math.pow(peaks(u, 0.3), 1.6) * Math.max(0.35 + 0.65 * smoothstep(0.35, 0.65, massif(u, 0.7)), bell(u, 0.612, 0.03), 0.7 * bell(u, 0.54, 0.018))) * calm(u),
        crest: new Color(0.0016, 0.005, 0.017),
        foot: new Color(0.003, 0.0105, 0.04),
      },
      SKY_ORDER + 1,
      back,
      pitch,
    ),
    ring(
      {
        radius: 640,
        // Terraced: flat tops and steep sides.
        height: (u) => {
          const n = mesa(u, 0.5);
          const step = smoothstep(0.5, 0.54, n) * 6.5 + smoothstep(0.6, 0.63, n) * 4.5;
          return (2.2 + step * Math.max(smoothstep(0.38, 0.6, mesaGate(u, 0.2)), bell(u, 0.588, 0.014)) + (n - 0.5) * 2) * calm(u);
        },
        crest: new Color(0.0009, 0.0027, 0.009),
        foot: new Color(0.002, 0.0068, 0.025),
      },
      SKY_ORDER + 2,
      back,
      pitch,
    ),
    ring(
      {
        radius: 590,
        height: (u) => 1.2 + 4.2 * Math.pow(hills(u, 0.8), 2) * calm(u),
        crest: new Color(0.0005, 0.0013, 0.0042),
        foot: new Color(0.0011, 0.0034, 0.012),
      },
      SKY_ORDER + 3,
      back,
      pitch,
    ),
  );

  // The town's own lights: a handful of points low on the last hills.
  const rand = seeded(511);
  const count = 5;
  const positions = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    const a = Math.PI + 0.3 + (rand() - 0.5) * 0.05;
    positions.set([Math.sin(a) * 585, 2.6 + rand() * 1.6, Math.cos(a) * 585], i * 3);
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(positions, 3));
  const lights = new Points(
    geometry,
    farAway(new PointsMaterial({ color: new Color(0.22, 0.13, 0.055), size: 1.4, sizeAttenuation: false, fog: false, depthWrite: false, blending: AdditiveBlending, transparent: true }), back, pitch),
  );
  lights.renderOrder = -6;
  lights.frustumCulled = false;
  group.add(lights);
  return group;
}
