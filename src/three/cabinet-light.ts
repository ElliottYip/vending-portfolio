// The light inside the cabinet, worked out ahead of time.
//
// What the lamps in the window throw on the cans, the shelves and the walls
// is baked with a path tracer (scripts/bake-cabinet-light.py) into three small
// pictures. Here they are read back and added to the materials inside the
// window, in place of the point lights that used to stand in for the tubes:
// a point light knows nothing of the shelf above a can, or of the can beside it.
//
// Each picture holds three groups of lamps, one to a colour channel: the tubes
// that burn steadily, the one that flickers, and the strips down the sides and
// under the shelves. The machine says how bright each group is, so when the
// bad tube dips, only its share of the light goes with it.
//
// Nothing here is done per frame beyond the texture lookups in the shaders:
// one for a can (a second while it is between two shelves), one for anything
// else inside the window. The two point lights they replace cost every lit
// surface of the machine a light's worth of work each.
import {
  Color,
  DataTexture,
  DataUtils,
  EquirectangularReflectionMapping,
  HalfFloatType,
  LinearFilter,
  LinearSRGBColorSpace,
  NoColorSpace,
  PMREMGenerator,
  RGBAFormat,
  TextureLoader,
  Vector3,
  type MeshPhysicalMaterial,
  type Texture,
  type WebGLRenderer,
  type WebGLRenderTarget,
} from 'three';
import info from './light/cabinet-light.json';
import cansUrl from './light/cans.png?url';
import envUrl from './light/env.png?url';
import wallsUrl from './light/walls.png?url';
import { letGo } from './loaders';
import { INK_MIRRORS } from './print';
import { PALE } from './silver';

/**
 * How bright a lamp is, as the radiance its surface gives off, for each group.
 * The strips count for more than their small faces would give: with the tubes
 * alone the lower shelves are true to life and too dark to read a label by.
 */
const POWER = { steady: 7.5, faulty: 7.5, strips: 10 };
/** Colour of the lamps' light: a cool white. */
const TINT = new Color(0xd8f0ff);
/** Share of the baked light that a metal surface in the window gives back as a broad sheen. */
const METAL_SHEEN = 0.22;
/** The same for the bare metal of a can. */
const CAN_SHEEN = 0.24;

const f = (n: number) => (Number.isInteger(n) ? n.toFixed(1) : String(n));

const VERTEX = /* glsl */ `
  varying vec3 vCabP;
  varying vec3 vCabN;
`;
const VERTEX_MAIN = /* glsl */ `
  vCabP = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;
  vCabN = mat3( modelMatrix ) * objectNormal;
`;
// A can's parts all hang from the middle of the can, so the model matrix says where the can is and how big.
const CAN_VERTEX = /* glsl */ `
  varying vec3 vCabP;
  varying vec3 vCabCentre;
  varying vec3 vCabFrom;
`;
const CAN_VERTEX_MAIN = /* glsl */ `
  vCabP = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;
  vCabCentre = modelMatrix[ 3 ].xyz;
  vCabFrom = ( vCabP - vCabCentre ) / length( modelMatrix[ 0 ].xyz );
`;

const c = info.cans;
const [X0, X1] = info.cabinet.x;
const [Y0, Y1] = info.cabinet.y;
const [Z0, Z1] = info.cabinet.z;
const CAN_FRAGMENT = /* glsl */ `
  varying vec3 vCabP;
  varying vec3 vCabCentre;
  varying vec3 vCabFrom;
  uniform sampler2D uCabCans;
  uniform vec3 uCabCanLevel;
  uniform vec3 uCabTint;
  // 1 inside the window, 0 below its floor, where a can that has dropped goes on to the bay.
  float cabInside( vec3 p ) {
    return smoothstep( ${f(Y0 - 0.09)}, ${f(Y0 - 0.01)}, p.y );
  }
  // One can's light, unrolled: once round it across, foot to rim up, and its lid in a strip above.
  vec3 cabCell( float col, float row, vec2 at ) {
    vec2 texel = vec2( col * ${f(c.cell)} + at.x, ( ${f(c.rows - 1)} - row ) * ${f(c.cell)} + at.y );
    vec3 stored = texture2D( uCabCans, texel / vec2( ${f(c.size[0])}, ${f(c.size[1])} ) ).rgb;
    return stored * stored;
  }
  // The light at a place on a can. Which can's light it is goes by where the
  // can is, not by which can it is: one on its way down the lane passes
  // through the light of each shelf in turn. \`from\` is the place on the can,
  // measured from its middle.
  vec3 cabCanLight( vec3 centre, vec3 from ) {
    float col = clamp( floor( ( centre.x - ${f(c.firstX)} ) / ${f(c.pitch)} + 0.5 ), 0.0, ${f(c.columns - 1)} );
    float rowAt = clamp( ( ${f(c.firstY)} - centre.y ) / ${f(c.rowPitch)}, 0.0, ${f(c.rows - 1)} );
    float upper = floor( rowAt );
    float lower = min( upper + 1.0, ${f(c.rows - 1)} );
    float round = atan( from.x, from.z ) / 6.2831853 + 0.5;
    float lid = step( ${f(c.half - 0.0065)}, from.y ) * step( length( from.xz ), 0.0292 );
    float side = clamp( ( from.y + ${f(c.half)} ) / ${f(c.half * 2)}, 0.0, 1.0 ) * ${f(c.sideRows)};
    vec2 at = vec2( clamp( round * ${f(c.cell)}, 0.5, ${f(c.cell - 0.5)} ), mix( clamp( side, 0.5, ${f(c.sideRows - 0.5)} ), ${f((c.sideRows + c.cell) / 2)}, lid ) );
    vec3 light = cabCell( col, upper, at );
    float between = rowAt - upper;
    if ( between > 0.02 ) light = mix( light, cabCell( col, lower, at ), between );
    return light * cabInside( centre );
  }
`;
/** What falls on a can is the baked light alone, in place of the sky's; what it mirrors is the cabinet around it. */
const CAN_LIGHT = /* glsl */ `
  #if defined( RE_IndirectDiffuse )
  {
    vec3 cabLight = dot( cabCanLight( vCabCentre, vCabFrom ), uCabCanLevel ) * uCabTint;
    irradiance = cabLight;
    // Bare metal has next to no colour of its own to light. It gives the
    // lamps back as a broad sheen, so the front of a can, which mirrors the
    // dark outside the window, is silver and not black. In plain grey: the
    // lamps' cool white would leave it blue.
    float cabBare = smoothstep( 0.5, 0.8, metalnessFactor );
    reflectedLight.indirectSpecular += vec3( dot( cabLight, vec3( 0.2126, 0.7152, 0.0722 ) ) ) * diffuseColor.rgb * cabBare * ${f(CAN_SHEEN)};
    // What the scene's own lamps put on it keeps its brightness and loses
    // most of its colour: the amber one at the side drew a brown streak down every empty can.
    float cabPale = cabBare * cabInside( vCabCentre ) * ${f(PALE)};
    reflectedLight.directSpecular = mix( reflectedLight.directSpecular, vec3( dot( reflectedLight.directSpecular, vec3( 0.2126, 0.7152, 0.0722 ) ) ), cabPale );
    reflectedLight.directDiffuse = mix( reflectedLight.directDiffuse, vec3( dot( reflectedLight.directDiffuse, vec3( 0.2126, 0.7152, 0.0722 ) ) ), cabPale );
  }
  #endif
  #if defined( USE_ENVMAP ) && defined( RE_IndirectSpecular )
    radiance *= cabInside( vCabCentre );
    ${INK_MIRRORS}
    // And what it mirrors of the cabinet, the same.
    radiance = mix( radiance, vec3( dot( radiance, vec3( 0.2126, 0.7152, 0.0722 ) ) ), smoothstep( 0.5, 0.8, metalnessFactor ) * ${f(PALE)} );
  #endif
`;

const w = info.walls;
const tops = w.shelfTops;
const FIXED_FRAGMENT = /* glsl */ `
  varying vec3 vCabP;
  varying vec3 vCabN;
  uniform sampler2D uCabWalls;
  uniform vec3 uCabWallLevel;
  uniform vec3 uCabTint;
  // Light on what stands inside the window, or nothing for the rest of the machine.
  // Three views of the cabinet side by side in one picture: square on (the back
  // wall and whatever faces the glass), from above (each shelf and the floor),
  // and the two side walls.
  vec3 cabFixedLight( vec3 p, vec3 n ) {
    if ( p.x < ${f(X0)} || p.x > ${f(X1)} || p.y < ${f(Y0)} || p.y > ${f(Y1)} || p.z > ${f(Z1 - 0.002)} || p.z < ${f(Z0 - 0.03)} ) return vec3( 0.0 );
    float across = ( p.x - ${f(X0)} ) / ${f(X1 - X0)};
    float up = ( p.y - ${f(Y0)} ) / ${f(Y1 - Y0)};
    float deep = clamp( ( p.z - ${f(Z0)} ) / ${f(Z1 - Z0)}, 0.0, 1.0 );
    vec2 uv;
    if ( n.y > 0.6 ) {
      // Which shelf this stands on: the highest one not above it.
      float shelf = ${tops.slice(0, -1).map((t) => `step( p.y, ${f(t - 0.012)} )`).join(' + ')};
      float inset = ${f(0.5 / (w.size[1] / tops.length))};
      uv = vec2( ( ${f(w.tops[0])} + across * ${f(w.tops[1])} ) / ${f(w.size[0])}, ( ${f(tops.length - 1)} - shelf + clamp( deep, inset, 1.0 - inset ) ) / ${f(tops.length)} );
    } else if ( abs( n.x ) > 0.7 && ( p.x < ${f(w.sideWalls[0] + 0.035)} || p.x > ${f(w.sideWalls[1] - 0.035)} ) ) {
      float right = step( ${f((X0 + X1) / 2)}, p.x );
      float inset = ${f(0.5 / (w.sides[1] / 2))};
      uv = vec2( ( ${f(w.sides[0])} + ( right + clamp( deep, inset, 1.0 - inset ) ) * ${f(w.sides[1] / 2)} ) / ${f(w.size[0])}, up );
    } else {
      float inset = ${f(0.5 / w.wall[1])};
      uv = vec2( ( ${f(w.wall[0])} + clamp( across, inset, 1.0 - inset ) * ${f(w.wall[1])} ) / ${f(w.size[0])}, up );
    }
    vec3 stored = texture2D( uCabWalls, uv ).rgb;
    // Undersides are in the shade of whatever they are the underside of.
    return stored * stored * ( n.y < -0.6 ? 0.45 : 1.0 );
  }
`;
const FIXED_LIGHT = /* glsl */ `
  #if defined( RE_IndirectDiffuse )
  {
    vec3 cabLight = dot( cabFixedLight( vCabP, normalize( vCabN ) ), uCabWallLevel ) * uCabTint;
    irradiance += cabLight;
    // Metal has next to no colour of its own to light: it gives the lamps back as a broad sheen instead.
    reflectedLight.indirectSpecular += cabLight * diffuseColor.rgb * metalnessFactor * ${f(METAL_SHEEN)};
  }
  #endif
`;

function after(source: string, chunk: string, code: string) {
  const include = `#include <${chunk}>`;
  if (import.meta.env.DEV && !source.includes(include)) console.warn(`cabinet light: <${chunk}> not found`);
  return source.replace(include, `${include}\n${code}`);
}

const loader = new TextureLoader();
async function picture(url: string) {
  const texture = await loader.loadAsync(url);
  texture.colorSpace = NoColorSpace;
  texture.minFilter = texture.magFilter = LinearFilter;
  texture.generateMipmaps = false;
  return texture;
}

export class CabinetLight {
  private canLevel = { value: new Vector3() };
  private wallLevel = { value: new Vector3() };
  private tint = { value: TINT };
  private cans = { value: null as Texture | null };
  private walls = { value: null as Texture | null };
  /**
   * What a can on each shelf sees around it, top shelf first. Each is drawn
   * on the graphics card, and it is the target it was drawn into that holds
   * the memory: letting go of its texture alone frees nothing.
   */
  private around: WebGLRenderTarget[] = [];
  /** Materials that mirror `around`, to dim with the lamps. */
  private mirrors: { material: MeshPhysicalMaterial; base: number }[] = [];
  private level = 0;

  private constructor(private renderer: WebGLRenderer) {}

  static async load(renderer: WebGLRenderer) {
    const light = new CabinetLight(renderer);
    const [cans, walls, env] = await Promise.all([picture(cansUrl), picture(wallsUrl), picture(envUrl)]);
    light.cans.value = cans;
    light.walls.value = walls;
    light.readSurroundings(renderer, env);
    env.dispose();
    return light;
  }

  /**
   * The four pictures of the cabinet's inside as light, one per shelf. Kept:
   * the maps made from them live on the graphics card only, and are made
   * again from these when the card's context has been lost (`restore`).
   */
  private surroundings: Uint16Array[] = [];

  /** Reads the four pictures of the cabinet's inside and turns them into maps a material can mirror. */
  private readSurroundings(renderer: WebGLRenderer, env: Texture) {
    const [width, total] = info.env.size;
    const height = total / info.env.rows;
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = total;
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
    ctx.drawImage(env.image as CanvasImageSource, 0, 0);
    const stored = ctx.getImageData(0, 0, width, total).data;
    const power = [POWER.steady, POWER.faulty, POWER.strips].map((p, g) => p * info.env.scale[g]);
    const one = DataUtils.toHalfFloat(1);
    for (let row = 0; row < info.env.rows; row++) {
      // Half floats: every WebGL 2 device can smooth between them. Full floats
      // need an extension for that which not every phone has, and without it
      // the maps come out black.
      const data = new Uint16Array(width * height * 4);
      for (let y = 0; y < height; y++) {
        // The picture's rows run down from the top; a data texture's run up from the bottom.
        const from = ((row * height + (height - 1 - y)) * width) * 4;
        for (let x = 0; x < width; x++) {
          let value = 0;
          for (let g = 0; g < 3; g++) value += power[g] * (stored[from + x * 4 + g] / 255) ** 2;
          const i = (y * width + x) * 4;
          data[i] = DataUtils.toHalfFloat(value * TINT.r);
          data[i + 1] = DataUtils.toHalfFloat(value * TINT.g);
          data[i + 2] = DataUtils.toHalfFloat(value * TINT.b);
          data[i + 3] = one;
        }
      }
      this.surroundings.push(data);
    }
    this.around = this.mirrorMaps(renderer);
  }

  private mirrorMaps(renderer: WebGLRenderer) {
    const [width, total] = info.env.size;
    const height = total / info.env.rows;
    const pmrem = new PMREMGenerator(renderer);
    const maps = this.surroundings.map((data) => {
      const texture = new DataTexture(data, width, height, RGBAFormat, HalfFloatType);
      texture.mapping = EquirectangularReflectionMapping;
      texture.colorSpace = LinearSRGBColorSpace;
      texture.minFilter = texture.magFilter = LinearFilter;
      texture.needsUpdate = true;
      const target = pmrem.fromEquirectangular(texture);
      texture.dispose();
      return target;
    });
    pmrem.dispose();
    return maps;
  }

  /** Lets go of every picture and map. For a light that will not be used after all. */
  dispose() {
    this.cans.value?.dispose();
    this.walls.value?.dispose();
    for (const target of this.around) letGo(this.renderer, target);
    this.around = [];
  }

  /**
   * After the graphics card's context has come back: the maps are made again.
   * Returns which new map stands for which old one, for whoever holds the
   * materials to change them over.
   */
  restore(renderer: WebGLRenderer) {
    const old = this.around;
    this.around = this.mirrorMaps(renderer);
    const swapped = new Map<Texture, Texture>();
    old.forEach((target, i) => {
      swapped.set(target.texture, this.around[i].texture);
      letGo(renderer, target);
    });
    return swapped;
  }

  /** The shelf, counted from the top, whose surroundings a can at this height mirrors. */
  shelfAt(y: number) {
    return Math.max(0, Math.min(info.cans.rows - 1, Math.round((info.cans.firstY - y) / info.cans.rowPitch)));
  }

  /**
   * Lights a can's material with the baked light and has it mirror the inside
   * of the cabinet as seen from `shelf`. `mirror` is how strongly.
   */
  can(material: MeshPhysicalMaterial, shelf: number, mirror = 1) {
    const before = material.onBeforeCompile;
    const key = material.customProgramCacheKey();
    material.onBeforeCompile = (shader, renderer) => {
      before.call(material, shader, renderer);
      shader.uniforms.uCabCans = this.cans;
      shader.uniforms.uCabCanLevel = this.canLevel;
      shader.uniforms.uCabTint = this.tint;
      shader.vertexShader = after(after(shader.vertexShader, 'common', CAN_VERTEX), 'project_vertex', CAN_VERTEX_MAIN);
      let fragment = after(shader.fragmentShader, 'common', CAN_FRAGMENT);
      fragment = after(fragment, 'lights_fragment_maps', CAN_LIGHT);
      shader.fragmentShader = fragment;
    };
    material.customProgramCacheKey = () => `${key}|cabinet-can`;
    material.envMap = this.around[shelf].texture;
    material.envMapIntensity = mirror * this.level;
    this.mirrors.push({ material, base: mirror });
    material.needsUpdate = true;
  }

  /** Lights a material of the machine's fixed parts with the baked light, wherever it is inside the window. */
  fixed(material: MeshPhysicalMaterial) {
    const before = material.onBeforeCompile;
    const key = material.customProgramCacheKey();
    material.onBeforeCompile = (shader, renderer) => {
      before.call(material, shader, renderer);
      shader.uniforms.uCabWalls = this.walls;
      shader.uniforms.uCabWallLevel = this.wallLevel;
      shader.uniforms.uCabTint = this.tint;
      shader.vertexShader = after(after(shader.vertexShader, 'common', VERTEX), 'project_vertex', VERTEX_MAIN);
      let fragment = after(shader.fragmentShader, 'common', FIXED_FRAGMENT);
      fragment = after(fragment, 'lights_fragment_begin', FIXED_LIGHT);
      shader.fragmentShader = fragment;
    };
    material.customProgramCacheKey = () => `${key}|cabinet-fixed`;
    material.needsUpdate = true;
  }

  /** How bright each group of lamps is, 0 to 1: the steady tubes, the faulty one, the strips. */
  set(steady: number, faulty: number, strips: number) {
    const level = [steady * POWER.steady, faulty * POWER.faulty, strips * POWER.strips];
    // Baked values are the light given back by a white surface under a lamp of radiance 1.
    this.canLevel.value.set(level[0] * info.cans.scale[0], level[1] * info.cans.scale[1], level[2] * info.cans.scale[2]).multiplyScalar(Math.PI);
    this.wallLevel.value.set(level[0] * info.walls.scale[0], level[1] * info.walls.scale[1], level[2] * info.walls.scale[2]).multiplyScalar(Math.PI);
    // The mirrored surroundings are one picture of all the lamps together; they dim as a whole.
    const all = (steady * 3 + faulty + strips * 2) / 6;
    if (all !== this.level) {
      this.level = all;
      for (const m of this.mirrors) m.material.envMapIntensity = m.base * all;
    }
  }
}
