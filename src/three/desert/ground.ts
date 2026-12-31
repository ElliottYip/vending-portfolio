import { BufferAttribute, BufferGeometry, Mesh, MeshStandardMaterial, Vector2, type Texture } from 'three';
import { smoothstep, tileFbm } from './noise';
import { withoutRimGlint } from './rim';
import { MACRO_TILE, PAN_TILE, SAND_TILE } from './textures';
import { STAND, glsl } from './stand';

export interface GroundTextures {
  sand: Texture;
  pan: Texture;
  macro: Texture;
}

export interface GroundUniforms {
  /** x: everything the machine emits, y: its tubes. Both 0 to 1. */
  uGlow: { value: Vector2 };
}

/**
 * Height of the open desert at a point, in metres. Flat around the machine and
 * along the visitor's walk, low dunes elsewhere. `keepClear` are points on the
 * walk.
 */
function makeRelief(keepClear: Vector2[]) {
  const broad = tileFbm(401, 3, 4);
  const p = new Vector2();
  return (x: number, z: number) => {
    const r = Math.hypot(x, z);
    let clear = Infinity;
    for (const c of keepClear) clear = Math.min(clear, p.set(x - c.x, z - c.y).length());
    const open = smoothstep(9, 30, r) * smoothstep(5, 18, clear);
    if (open <= 0) return 0;
    const n = broad(x / 260 + 0.5, z / 260 + 0.5) - 0.42;
    return Math.max(0, n) * 4.2 * open * (0.55 + 0.45 * smoothstep(40, 160, r));
  };
}

/** A disc of rings that get wider with distance: dense where it is looked at closely. */
function makeGeometry(height: (x: number, z: number) => number) {
  const spokes = 144;
  const radii: number[] = [0];
  for (let r = 1.5; r < 760; r *= 1.085) radii.push(r);
  const positions = new Float32Array(radii.length * spokes * 3);
  const index: number[] = [];
  radii.forEach((r, ring) => {
    for (let s = 0; s < spokes; s++) {
      const a = (s / spokes) * Math.PI * 2;
      const x = Math.sin(a) * r;
      const z = Math.cos(a) * r;
      positions.set([x, height(x, z), z], (ring * spokes + s) * 3);
      if (ring === 0) continue;
      const a0 = (ring - 1) * spokes + s;
      const a1 = (ring - 1) * spokes + ((s + 1) % spokes);
      const b0 = ring * spokes + s;
      const b1 = ring * spokes + ((s + 1) % spokes);
      index.push(a0, b0, a1, a1, b0, b1);
    }
  });
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(positions, 3));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  return geometry;
}

/** Shared with the sign beside the walk (src/three/sign.ts), which lights this same surface. */
export const GROUND_DECLARATIONS = /* glsl */ `
uniform sampler2D uSand;
uniform sampler2D uPan;
uniform sampler2D uMacro;
uniform vec2 uGlow;
varying vec3 vDesertPos;
varying vec3 vDesertNormal;

// A soft-edged rectangle on the machine's front, seen along a reflected ray.
float desertPanel(vec2 p, vec2 lo, vec2 hi, float soft) {
  vec2 a = smoothstep(lo - soft, lo + soft, p);
  vec2 b = 1.0 - smoothstep(hi - soft, hi + soft, p);
  return a.x * a.y * b.x * b.y;
}
`;

// Everything about the surface, worked out once per fragment. Runs right after
// the base colour is set; the later chunks pick up dRough, dNormal and dMirror.
export const GROUND_SURFACE = /* glsl */ `
vec2 gp = vDesertPos.xz;
float fromEye = length( cameraPosition - vDesertPos );
vec4 sandA = texture2D( uSand, gp / ${SAND_TILE.toFixed(1)} );
// The same sand again, larger and turned, so the repeat does not show.
vec4 sandB = texture2D( uSand, mat2( 0.8, -0.6, 0.6, 0.8 ) * gp / ${(SAND_TILE * 3.7).toFixed(1)} + 0.37 );
vec4 pan = texture2D( uPan, gp / ${PAN_TILE.toFixed(1)} );
vec4 macro = texture2D( uMacro, gp / ${MACRO_TILE.toFixed(1)} + 0.5 );

// Where the hard ground shows through the sand.
float hard = smoothstep( 0.58, 0.7, macro.g + ( sandB.b - 0.5 ) * 0.3 );
float shade = mix( sandA.b * 0.6 + sandB.b * 0.4, 0.55 - pan.b * 0.5, hard );
vec2 tilt = mix( ( sandA.rg * 2.0 - 1.0 ) + ( sandB.rg * 2.0 - 1.0 ) * 0.7, ( pan.rg * 2.0 - 1.0 ) * 1.3, hard );
// Far from the eye the ripples are smaller than a pixel and would only shimmer.
tilt *= 1.0 - 0.8 * smoothstep( 8.0, 40.0, fromEye );

// Damp only here and there: in front of the machine, and in the low spots of the hard ground.
vec2 fromFront = ( gp - vec2( - 0.1, 2.2 ) ) / vec2( 2.6, 2.2 );
float basin = macro.r + exp( - dot( fromFront, fromFront ) ) * 0.14 + hard * 0.06;
// The edge of a damp patch follows the sand: crests dry first.
float soak = basin - ( shade - 0.5 ) * 0.5 - ( sandA.a - 0.5 ) * 0.06;
float damp = smoothstep( 0.8, 0.95, soak );
// It only shines where it faces the machine's lamps; everywhere else it is just darker sand.
vec2 facing = ( gp - vec2( - 0.2, 0.1 ) ) / vec2( 0.9 + 0.25 * max( gp.y, 0.0 ), 5.0 );
float wet = smoothstep( 0.9, 1.0, soak ) * exp( - facing.x * facing.x ) * smoothstep( 1.0, 0.3, facing.y ) * step( 0.0, gp.y );
tilt *= mix( 1.0, 0.3, wet );

// Tyre tracks: two ruts that come in from the open desert and are drifted over before they reach the machine.
vec2 trackP = gp - vec2( 2.2, 1.5 );
float along = dot( trackP, vec2( 0.36, 0.933 ) );
float across = dot( trackP, vec2( 0.933, - 0.36 ) ) - 0.8 * sin( along * 0.07 );
float rut = 1.0 - smoothstep( 0.09, 0.14, abs( abs( across ) - 0.74 ) );
float tread = 0.6 + 0.4 * step( 0.5, fract( along * 5.5 + abs( across ) * 3.0 ) );
float drifted = smoothstep( 2.5, 9.0, along ) * smoothstep( 0.25, 0.5, sandB.b * 0.6 + macro.a * 0.5 ) * ( 1.0 - wet ) * ( 1.0 - 0.7 * hard );
float track = rut * tread * drifted;
// Sand pushed up along each side of a rut.
float berm = ( 1.0 - smoothstep( 0.0, 0.07, abs( abs( abs( across ) - 0.74 ) - 0.19 ) ) ) * drifted;

// A buried road: a few dashes of its centre line still show through the sand.
vec2 roadP = gp - vec2( 0.4, 5.2 );
float roadAlong = dot( roadP, vec2( 0.985, 0.17 ) );
float roadAcross = dot( roadP, vec2( - 0.17, 0.985 ) );
float dash = step( fract( roadAlong / 3.0 ), 0.5 ) * ( 1.0 - smoothstep( 0.05, 0.062, abs( roadAcross ) ) );
float paint = dash * smoothstep( 9.0, 5.0, abs( roadAlong + 0.5 ) ) * smoothstep( 0.36, 0.5, sandA.b * 0.5 + macro.a * 0.6 );

// The machine's light lies in a lane running out from under the window,
// widening and wandering as it goes; outside it the sand gives little back.
vec2 lanePos = gp - vec2( - 0.2, 0.1 );
float laneWidth = 0.5 + 0.2 * max( lanePos.y, 0.0 );
float laneSide = ( lanePos.x + ( sandB.b - 0.5 ) * 1.3 * smoothstep( 0.2, 2.5, lanePos.y ) ) / laneWidth;
float lane = exp( - laneSide * laneSide ) * smoothstep( 0.35, 0.6, shade + 0.12 );
float reach = 1.0 - smoothstep( 4.5, 9.0, length( gp ) );

vec3 dColor = mix( vec3( 0.019, 0.022, 0.028 ), vec3( 0.016, 0.018, 0.022 ), hard );
dColor *= 0.72 + 0.56 * macro.b;
dColor *= 0.8 + 0.4 * sandA.a;
dColor *= 1.0 - 0.7 * pan.b * hard;
dColor *= 0.82 + 0.36 * mix( 0.5, pan.a, hard );
dColor *= 0.72 + 0.56 * shade;
dColor *= ( 1.0 - 0.55 * track ) * ( 1.0 + 0.45 * berm );
dColor = mix( dColor, vec3( 0.075, 0.07, 0.058 ), paint * 0.85 );
dColor *= mix( 1.0, 0.62, damp );
// Close to, the sand is grains. Two sizes of them on grids turned different ways, so no weave shows.
// From six metres off they are gone, and are not worked out.
if ( fromEye < 6.0 ) {
  vec2 gA = mat2( 0.891, - 0.454, 0.454, 0.891 ) * gp * 430.0;
  vec2 gB = mat2( 0.545, 0.839, - 0.839, 0.545 ) * gp * 170.0;
  float dGrain = fract( sin( dot( floor( gA ), vec2( 12.9898, 78.233 ) ) ) * 43758.5453 );
  float dFine = fract( sin( dot( floor( gB ), vec2( 39.346, 11.135 ) ) ) * 24634.6345 );
  dColor *= 1.0 + ( ( dGrain - 0.5 ) * 0.15 + ( dFine - 0.5 ) * 0.07 ) * smoothstep( 6.0, 2.5, fromEye );
}
// Starlight and the glow on the horizon: without it the open desert is a black sheet.
vec3 dNight = dColor * vec3( 0.16, 0.26, 0.55 ) * 1.15;
vec3 dSand = dColor;
dColor *= mix( 1.0, mix( 0.2, 0.62, lane ), reach );
diffuseColor.rgb = dColor;

float dRough = clamp( 0.66 + ( 0.5 - shade ) * 0.5, 0.4, 1.0 );
dRough = mix( dRough, 0.16, wet );
vec3 dNormal = normalize( vDesertNormal + vec3( tilt.x, 0.0, tilt.y ) * 0.5 );
// Slopes that face the horizon behind the machine catch a little more of it.
dNight *= 0.5 + 1.1 * max( dot( dNormal, vec3( - 0.3, 0.33, - 0.9 ) ), 0.0 );

// The lamps that can be seen light the sand at the machine's feet: the window,
// the pickup bay under it, and a little from the sign. It is light thrown
// forwards out of the front: brightest straight ahead of the window, falling
// away with distance and to either side, and fading out round the corners of
// the cabinet with no edge. They are set sums, not lights: nothing else is lit.
// All of it is worked out only where it comes to anything: not behind the front of the
// cabinet, where every one of these lamps gives exactly nothing, nor far out to the side,
// where the pool has thinned to under a hundred-thousandth of itself.
vec3 dPool = vec3( 0.0 );
float dAhead = vDesertPos.z - ${glsl(STAND.front)};
// To either side of the window the pool thins out; it is wider the further it has come.
float dBeside = max( abs( vDesertPos.x - ${glsl((STAND.window.x0 + STAND.window.x1) / 2)} ) - ${glsl((STAND.window.x1 - STAND.window.x0) / 2)}, 0.0 ) / ( 0.45 + 0.32 * max( dAhead, 0.0 ) );
// The finer ripples are read inside the test, so where to read them is settled out here.
vec2 dSmallAt = gp / ${(SAND_TILE / 2.3).toFixed(3)} + 0.19;
vec2 dSmallDx = dFdx( dSmallAt );
vec2 dSmallDy = dFdy( dSmallAt );
if ( dAhead > - 0.14 && dBeside < 3.6 ) {
  vec3 dSharp = normalize( vDesertNormal + vec3( tilt.x, 0.0, tilt.y ) * 1.1 );
  vec3 toWindow = vec3( clamp( vDesertPos.x, ${glsl(STAND.window.x0 + 0.12)}, ${glsl(STAND.window.x1 - 0.1)} ), ${glsl(STAND.window.y)}, ${glsl(STAND.front + 0.04)} ) - vDesertPos;
  vec3 toBay = vec3( clamp( vDesertPos.x, ${glsl(-STAND.bay.half + 0.1)}, ${glsl(STAND.bay.half - 0.1)} ), ${glsl(STAND.bay.lamp)}, ${glsl(STAND.front)} ) - vDesertPos;
  vec3 toSign = vec3( clamp( vDesertPos.x, ${glsl(-STAND.sign.half)}, ${glsl(STAND.sign.half)} ), ${glsl(STAND.sign.y)}, ${glsl(STAND.front + 0.08)} ) - vDesertPos;
  float lWindow = length( toWindow );
  float lBay = length( toBay );
  float lSign = length( toSign );
  // How much of each lamp faces this bit of sand, and how much the sand faces it.
  float eWindow = max( dot( dSharp, toWindow ) / lWindow, 0.0 ) * smoothstep( - 0.14, 0.07, dAhead ) * ( 1.0 + 0.9 * exp( - max( dAhead, 0.0 ) / 0.55 ) ) / ( 0.25 + lWindow * lWindow );
  // The bay's tube is behind its sill: its light clears the sill a step out, and rakes the ripples.
  // Near the eye the ripples would be drawn wider than the ones further off look. A finer set comes in there.
  vec2 dSmall = textureGrad( uSand, dSmallAt, dSmallDx, dSmallDy ).rg * 2.0 - 1.0;
  vec2 dRipple = mix( sandA.rg * 2.0 - 1.0, dSmall, 0.7 * smoothstep( 7.0, 3.0, fromEye ) );
  float dRake = clamp( 1.0 + 2.6 * dot( dRipple, normalize( toBay.xz ) ) + 0.15 * dot( tilt - ( sandA.rg * 2.0 - 1.0 ), normalize( toBay.xz ) ), 0.25, 2.2 );
  float eBay = max( dot( dSharp, toBay ) / lBay, 0.0 ) * smoothstep( 0.14, 0.5, dAhead ) * clamp( dAhead / lBay, 0.0, 1.0 ) / ( 0.15 + lBay * lBay ) * dRake;
  float eSign = max( dot( dSharp, toSign ) / lSign, 0.0 ) * clamp( ( dAhead + 0.12 ) / lSign, 0.0, 1.0 ) / ( 0.5 + lSign * lSign );
  float dLobe = exp( - dBeside * dBeside );
  dPool = dSand * ( vec3( 0.68, 0.9, 1.0 ) * ( eWindow * 2.6 * mix( 1.0, dRake, 0.45 ) + eBay * 1.5 ) * dLobe * uGlow.y + vec3( 1.0, 0.97, 0.9 ) * eSign * 0.9 * dLobe * uGlow.x );
}
// And the enamel gives a little of its colour back to the sand right against it.
vec2 dOff = max( abs( gp - vec2( 0.0, ${glsl((STAND.front + STAND.back) / 2)} ) ) - vec2( ${glsl(STAND.half)}, ${glsl((STAND.front - STAND.back) / 2)} ), 0.0 );
float dOffLen = length( dOff );
if ( dOffLen < 1.3 ) dPool += dSand * vec3( 1.0, 0.3, 0.04 ) * 0.9 * exp( - dOffLen / 0.11 ) * step( 0.0005, dOffLen ) * uGlow.x;
// The machine's front, mirrored in standing water. There is no second render:
// the lit window, the sign, the screen and the orange body are rectangles.
vec3 dView = normalize( cameraPosition - vDesertPos );
vec3 dRay = reflect( - dView, dNormal );
vec3 dMirror = vec3( 0.0 );
if ( dRay.z < - 0.001 && vDesertPos.z > 0.08 ) {
  float span = ( 0.06 - vDesertPos.z ) / dRay.z;
  vec3 hit = vDesertPos + dRay * span;
  float soft = 0.02 + span * 0.012;
  float body = desertPanel( hit.xy, vec2( ${glsl(-STAND.half)}, 0.04 ), vec2( ${glsl(STAND.half)}, 1.93 ), soft );
  float window = desertPanel( hit.xy, vec2( ${glsl(STAND.window.x0 - 0.005)}, 0.55 ), vec2( ${glsl(STAND.window.x1 + 0.005)}, 1.63 ), soft );
  float sign = desertPanel( hit.xy, vec2( ${glsl(-STAND.sign.half - 0.04)}, 1.68 ), vec2( ${glsl(STAND.sign.half + 0.04)}, 1.9 ), soft );
  float screen = desertPanel( hit.xy, vec2( ${glsl(STAND.screen.x0)}, 0.91 ), vec2( ${glsl(STAND.screen.x1)}, 1.59 ), soft );
  float bay = desertPanel( hit.xy, vec2( ${glsl(-STAND.bay.half + 0.105)}, 0.46 ), vec2( ${glsl(STAND.bay.half - 0.105)}, 0.5 ), soft );
  // Brightest at the tubes, along the top of the window.
  float tubeLine = 0.35 + 1.9 * smoothstep( 1.3, 1.6, hit.y );
  dMirror = vec3( 0.42, 0.15, 0.02 ) * body * ( 1.0 - window ) * ( 1.0 - sign ) * uGlow.x * 0.16;
  dMirror += vec3( 0.72, 0.93, 1.0 ) * window * tubeLine * uGlow.y;
  dMirror += vec3( 1.0, 0.97, 0.9 ) * sign * 1.3 * uGlow.x;
  dMirror += vec3( 0.2, 0.75, 0.85 ) * screen * 0.35 * uGlow.x;
  dMirror += vec3( 0.72, 0.93, 1.0 ) * bay * 1.6 * uGlow.y;
  float fresnel = 0.03 + 0.97 * pow( 1.0 - max( dot( dNormal, dView ), 0.0 ), 5.0 );
  dMirror *= fresnel * wet * smoothstep( 9.0, 4.0, span );
}
`;

/** The sand's material. Every copy runs the one program. */
export function groundMaterial(textures: GroundTextures, uniforms: GroundUniforms) {
  const material = new MeshStandardMaterial({ color: 0xffffff, roughness: 1, metalness: 0, envMapIntensity: 0.12, dithering: true });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uSand = { value: textures.sand };
    shader.uniforms.uPan = { value: textures.pan };
    shader.uniforms.uMacro = { value: textures.macro };
    shader.uniforms.uGlow = uniforms.uGlow;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vDesertPos;\nvarying vec3 vDesertNormal;')
      .replace(
        '#include <project_vertex>',
        '#include <project_vertex>\nvDesertPos = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvDesertNormal = normalize(mat3(modelMatrix) * objectNormal);',
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\n' + GROUND_DECLARATIONS)
      .replace('#include <map_fragment>', '#include <map_fragment>\n' + GROUND_SURFACE)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = dRough;')
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal = normalize((viewMatrix * vec4(dNormal, 0.0)).xyz);')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += dMirror + dNight + dPool;');
  };
  material.customProgramCacheKey = () => 'desert-ground';
  withoutRimGlint(material);
  return material;
}

/** Where the open sand comes among the solid things. The sheet at the machine's feet comes just before it (contact.ts), the sky after (sky.ts). */
export const GROUND_ORDER = 2;

export function makeGround(textures: GroundTextures, uniforms: GroundUniforms, keepClear: Vector2[]) {
  const material = groundMaterial(textures, uniforms);
  const ground = new Mesh(makeGeometry(makeRelief(keepClear)), material);
  ground.frustumCulled = false;
  // After the machine and whatever else stands on it: the sand they hide is then never shaded.
  ground.renderOrder = GROUND_ORDER;
  return ground;
}
