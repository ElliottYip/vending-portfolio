import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Group,
  Mesh,
  PlaneGeometry,
  Points,
  ShaderMaterial,
  Sprite,
  SpriteMaterial,
  Vector2,
  type Texture,
} from 'three';
import { seeded } from './noise';

export interface AirUniforms {
  uTime: { value: number };
  /** x: everything the machine emits, y: its tubes. Both 0 to 1. */
  uGlow: { value: Vector2 };
}

/**
 * Fine dust hanging in the machine's light. Each mote wanders slowly and is
 * only as bright as the lamps make it, so a few steps away there is nothing
 * to see.
 */
function makeDust(count: number, { uTime, uGlow }: AirUniforms, uPixels: { value: number }) {
  const rand = seeded(601);
  const positions = new Float32Array(count * 3);
  const seeds = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) {
    positions.set([-2.8 + rand() * 5.2, 0.05 + rand() * 2.2, 0.15 + rand() * 3.2], i * 3);
    seeds.set([0.5 + rand(), rand(), 0.5 + rand(), rand()], i * 4);
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(positions, 3));
  geometry.setAttribute('seed', new BufferAttribute(seeds, 4));
  const dust = new Points(
    geometry,
    new ShaderMaterial({
      uniforms: { uTime, uGlow, uPixels },
      vertexShader: /* glsl */ `
        attribute vec4 seed;
        uniform float uTime;
        uniform vec2 uGlow;
        uniform float uPixels;
        varying float vLit;
        void main() {
          vec3 p = position;
          // A slow drift downwind, and a wander on top of it.
          p.x += uTime * 0.035 * seed.x + sin( uTime * 0.13 * seed.x + seed.y * 6.283 ) * 0.25;
          p.y += sin( uTime * 0.09 * seed.z + seed.w * 6.283 ) * 0.16;
          p.z += cos( uTime * 0.11 * seed.z + seed.x * 6.283 ) * 0.22;
          p.x = mod( p.x + 2.8, 5.2 ) - 2.8;
          float edge = smoothstep( 0.0, 0.5, p.x + 2.8 ) * smoothstep( 0.0, 0.5, 2.4 - p.x );
          vec3 fromLamp = p - vec3( - 0.2, 1.15, 0.05 );
          float lit = 1.0 / ( 1.0 + dot( fromLamp, fromLamp ) * 1.6 );
          vec4 mv = modelViewMatrix * vec4( p, 1.0 );
          // Gone before the machine is small in the picture.
          float near = 1.0 - smoothstep( 14.0, 28.0, - mv.z );
          vLit = lit * uGlow.y * edge * near * ( 0.35 + 0.65 * seed.w );
          gl_Position = projectionMatrix * mv;
          gl_PointSize = clamp( ( 0.004 + 0.005 * seed.y ) * uPixels / - mv.z, 1.0, 5.0 );
        }`,
      fragmentShader: /* glsl */ `
        varying float vLit;
        void main() {
          vec2 d = gl_PointCoord - 0.5;
          float a = smoothstep( 0.5, 0.1, length( d ) );
          gl_FragColor = vec4( vec3( 0.7, 0.88, 1.0 ) * a * vLit * 0.32, 1.0 );
        }`,
      blending: AdditiveBlending,
      depthWrite: false,
      transparent: true,
      fog: false,
    }),
  );
  dust.frustumCulled = false;
  dust.renderOrder = 6;
  return dust;
}

/**
 * Sand blown low over the ground: a sheet a hand's height up, streaked along
 * the wind. It is there only while a gust passes.
 */
function makeGust(noise: Texture, { uTime, uGlow }: AirUniforms, uGust: { value: number }) {
  const geometry = new PlaneGeometry(18, 11, 1, 1);
  geometry.rotateX(-Math.PI / 2);
  const gust = new Mesh(
    geometry,
    new ShaderMaterial({
      uniforms: { uNoise: { value: noise }, uTime, uGlow, uGust },
      vertexShader: /* glsl */ `
        varying vec2 vAt;
        void main() {
          vec4 world = modelMatrix * vec4( position, 1.0 );
          vAt = world.xz;
          gl_Position = projectionMatrix * viewMatrix * world;
        }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D uNoise;
        uniform float uTime;
        uniform vec2 uGlow;
        uniform float uGust;
        varying vec2 vAt;
        void main() {
          // Wisps, a little longer than they are wide, thick in some places and absent in most.
          float a = texture2D( uNoise, vec2( vAt.x * 0.11 - uTime * 0.13, vAt.y * 0.27 ) ).r;
          float b = texture2D( uNoise, vec2( vAt.x * 0.31 - uTime * 0.24, vAt.y * 0.62 + 0.3 ) ).g;
          float patches = smoothstep( 0.3, 0.62, texture2D( uNoise, vec2( vAt.x * 0.035 - uTime * 0.05, vAt.y * 0.05 + 0.6 ) ).b );
          float wisps = smoothstep( 0.36, 0.78, a * 0.55 + b * 0.55 ) * patches;
          vec2 fromFront = vAt - vec2( - 0.2, 0.6 );
          float lit = uGlow.y / ( 1.0 + dot( fromFront, fromFront ) * 0.22 );
          // Faded at the rim of the sheet, so its edge never shows, and kept clear of the cabinet.
          vec2 rim = smoothstep( vec2( 9.0, 5.5 ), vec2( 5.0, 2.5 ), abs( vAt - vec2( 0.0, 3.0 ) ) );
          float clear = smoothstep( 0.35, 1.3, length( max( abs( vAt - vec2( 0.0, - 0.38 ) ) - vec2( 0.7, 0.4 ), 0.0 ) ) );
          gl_FragColor = vec4( vec3( 0.6, 0.66, 0.7 ) * wisps * uGust * rim.x * rim.y * clear * ( 0.002 + 0.044 * lit ), 1.0 );
        }`,
      blending: AdditiveBlending,
      depthWrite: false,
      transparent: true,
      fog: false,
    }),
  );
  gust.position.set(0, 0.025, 3);
  gust.renderOrder = 3;
  return gust;
}

/** Thin haze low over the ground near the machine: a few large, faint sprites. */
function makeHaze() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, 'rgba(120,170,230,0.5)');
  g.addColorStop(0.5, 'rgba(90,140,210,0.16)');
  g.addColorStop(1, 'rgba(80,130,200,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  const map = new CanvasTexture(canvas);
  const rand = seeded(41);
  const sprites: { material: SpriteMaterial; base: number }[] = [];
  const group = new Group();
  for (let i = 0; i < 5; i++) {
    const base = 0.014 + rand() * 0.014;
    const material = new SpriteMaterial({ map, transparent: true, opacity: base, depthWrite: false, fog: false, blending: AdditiveBlending });
    const sprite = new Sprite(material);
    const a = rand() * Math.PI * 2;
    const r = 1.5 + rand() * 4.5;
    sprite.position.set(Math.sin(a) * r, 0.3 + rand() * 0.4, Math.cos(a) * r - 0.5);
    sprite.scale.set(5 + rand() * 4, 1.1 + rand() * 0.9, 1);
    sprites.push({ material, base });
    group.add(sprite);
  }
  return { group, sprites };
}

export function makeAir(noise: Texture, uniforms: AirUniforms, low: boolean) {
  const uPixels = { value: 900 };
  const uGust = { value: 0 };
  const haze = makeHaze();
  const group = new Group();
  const gust = makeGust(noise, uniforms, uGust);
  group.add(haze.group, gust, makeDust(low ? 70 : 150, uniforms, uPixels));
  return {
    group,
    /** `pixels`: height of the picture in pixels divided by twice the tangent of half the field of view. */
    update(pixels: number) {
      uPixels.value = pixels;
      const t = uniforms.uTime.value;
      // A gust every half minute or so, never quite regular, a few seconds long.
      const wave = Math.max(Math.sin(t * 0.17 - 1.9), Math.sin(t * 0.113 + 4.0));
      uGust.value = Math.pow(Math.max(0, wave), 8);
      // Between gusts there is nothing of it to see, and so nothing to draw.
      gust.visible = uGust.value > 0.002;
      // The haze is air lit by the machine: no light, no haze.
      for (const s of haze.sprites) s.material.opacity = s.base * (0.25 + 0.75 * uniforms.uGlow.value.x);
    },
  };
}
