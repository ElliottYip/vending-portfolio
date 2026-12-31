// The light on the machine's front, worked out ahead of time.
//
// The front of the cabinet is a shallow relief, and what makes a relief read
// is shadow: under the sign box, along the edge of each plate, in the corners
// of each recess. The lamps here cast none. So the light on the front is baked
// with a path tracer (scripts/bake-body-light.py) into one picture of the
// machine as seen from where the visitor's eye rests in the front view, and
// read back here: a place on the machine finds its light where the line from
// that eye through it meets the picture.
//
// The moon and the sky are stored as shares: how much of each reaches a
// place, 1 on the open door. The scene's own lamps go on lighting the machine,
// colours and all, and are only held back where something is in the way, so
// the open door looks as it did. The sign, the window's lamps and the lamp
// over the pickup bay are stored as light and added; the tube that flickers
// has a channel to itself.
//
// Two texture lookups per fragment, in one picture.
import { Color, LinearFilter, NoColorSpace, TextureLoader, Vector3, type MeshPhysicalMaterial, type Texture } from 'three';
import info from './light/body-light.json';
import bodyUrl from './light/body.jpg?url';

/** Radiance of the sign's face and of a tube, as the bake counts them. */
const SIGN = 2.4;
const LAMPS = 7.5;
const LAMP_TINT = new Color(0xd8f0ff);
/** How strongly a lamp's light glints off an edge turned to mirror it at the eye. */
const GLINT = 0.5;
/** The window's opening: behind its glass the cabinet's own baked light takes over. */
const WINDOW = { x: [-0.565, 0.145], y: [0.55, 1.625], z: -0.0045 };

const f = (n: number) => (Number.isInteger(n) ? n.toFixed(1) : String(n));
const [EX, EY, EZ] = info.eye;

const VERTEX = /* glsl */ `
  varying vec3 vBodyP;
  varying vec3 vBodyN;
`;
const VERTEX_MAIN = /* glsl */ `
  vBodyP = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;
  vBodyN = mat3( modelMatrix ) * objectNormal;
`;
const FRAGMENT = /* glsl */ `
  varying vec3 vBodyP;
  varying vec3 vBodyN;
  uniform sampler2D uBody;
  uniform vec3 uBodyLevel;
  uniform vec3 uBodyLamp;
  uniform float uBodyAmount;
  vec3 bodyNear;
  // A lamp's light caught on an edge: bright only where the surface is turned to mirror the lamp at the eye.
  // \`lamp\` is the nearest place on the lamp, \`see\` the way to the eye.
  float bodyGlint( vec3 p, vec3 n, vec3 see, vec3 lamp ) {
    vec3 h = normalize( normalize( lamp - p ) + see );
    return pow( max( dot( n, h ), 0.0 ), 90.0 );
  }
  // The three groups' light at a place on the front, and in w how far the baked light holds there.
  vec4 bodyLight( vec3 p, vec3 n ) {
    float k = ${f(EZ)} / ( ${f(EZ)} - p.z );
    vec2 at = vec2( ${f(EX)}, ${f(EY)} ) + ( p.xy - vec2( ${f(EX)}, ${f(EY)} ) ) * k;
    vec2 uv = ( at - vec2( ${f(info.x[0])}, ${f(info.y[0])} ) ) / vec2( ${f(info.x[1] - info.x[0])}, ${f(info.y[1] - info.y[0])} );
    // Inside the cabinet's outline every face is one the eye can see. On the outline itself only what faces forward is.
    float inner = step( abs( p.x ), 0.604 ) * step( p.y, 1.9 ) * step( 0.06, p.y );
    float hold = max( inner, smoothstep( 0.02, 0.3, n.z ) ) * step( -0.3, p.z );
    hold *= step( 0.0, uv.x ) * step( uv.x, 1.0 ) * step( 0.0, uv.y ) * step( uv.y, 1.0 );
    // The feet and the plinth keep the light they had: in the bake they stand in the cabinet's own shade and go black.
    hold *= smoothstep( 0.04, 0.15, p.y ) * uBodyAmount;
    if ( p.z < ${f(WINDOW.z)} && p.x > ${f(WINDOW.x[0])} && p.x < ${f(WINDOW.x[1])} && p.y > ${f(WINDOW.y[0])} && p.y < ${f(WINDOW.y[1])} ) hold = 0.0;
    uv.x = clamp( uv.x, 0.002, 0.998 ) * 0.5;
    vec3 far = texture2D( uBody, uv ).rgb;
    vec3 near = texture2D( uBody, uv + vec2( 0.5, 0.0 ) ).rgb;
    bodyNear = near * near;
    return vec4( far * far, hold );
  }
`;
const LIGHT = /* glsl */ `
  vec4 bodyBaked = bodyLight( vBodyP, normalize( vBodyN ) );
  // How much of the moon and of the sky reaches this place: 1 on the open door.
  float bodyMoon = mix( 1.0, min( bodyBaked.r * ${f(info.scale[0])}, 1.0 ), bodyBaked.a );
  float bodySky = mix( 1.0, min( bodyBaked.g * ${f(info.scale[1])}, 1.0 ), bodyBaked.a );
  reflectedLight.directDiffuse *= bodyMoon;
  reflectedLight.directSpecular *= bodyMoon;
`;
const MAPS = /* glsl */ `
  #if defined( RE_IndirectDiffuse )
  {
    irradiance *= bodySky;
    vec3 lit = vec3( bodyBaked.b * uBodyLevel.x, bodyNear.r * uBodyLevel.y, bodyNear.g * uBodyLevel.z ) * bodyBaked.a;
    irradiance += ( lit.x + lit.y + lit.z ) * uBodyLamp;
    // The same light as a thin highlight on whatever edge is turned to catch it:
    // the sign's along the top of the door, the window's round its own frame.
    vec3 bodyN = normalize( vBodyN );
    vec3 bodySee = normalize( cameraPosition - vBodyP );
    float glint = lit.x * bodyGlint( vBodyP, bodyN, bodySee, vec3( clamp( vBodyP.x, -0.54, 0.54 ), 1.7, 0.07 ) );
    glint += ( lit.y + lit.z ) * bodyGlint( vBodyP, bodyN, bodySee, vec3( clamp( vBodyP.x, -0.52, 0.1 ), clamp( vBodyP.y, 0.62, 1.57 ), -0.04 ) );
    reflectedLight.indirectSpecular += glint * uBodyLamp * ${f(GLINT)};
  }
  #endif
  #if defined( RE_IndirectSpecular )
    radiance *= bodySky;
    #ifdef USE_CLEARCOAT
      clearcoatRadiance *= bodySky;
    #endif
  #endif
`;

function after(source: string, chunk: string, code: string) {
  const include = `#include <${chunk}>`;
  if (import.meta.env.DEV && !source.includes(include)) console.warn(`body light: <${chunk}> not found`);
  return source.replace(include, `${include}\n${code}`);
}

export class BodyLight {
  private level = { value: new Vector3() };
  private lamp = { value: LAMP_TINT };
  private amount = { value: 0 };
  private map = { value: null as Texture | null };

  static async load() {
    const light = new BodyLight();
    const texture = await new TextureLoader().loadAsync(bodyUrl);
    texture.colorSpace = NoColorSpace;
    texture.minFilter = texture.magFilter = LinearFilter;
    texture.generateMipmaps = false;
    light.map.value = texture;
    return light;
  }

  /** Lets go of the picture. For a light that will not be used after all. */
  dispose() {
    this.map.value?.dispose();
  }

  /** Lights a material of the machine's outside with the baked light, wherever it is on the front. */
  apply(material: MeshPhysicalMaterial) {
    const before = material.onBeforeCompile;
    const key = material.customProgramCacheKey();
    material.onBeforeCompile = (shader, renderer) => {
      before.call(material, shader, renderer);
      shader.uniforms.uBody = this.map;
      shader.uniforms.uBodyLevel = this.level;
      shader.uniforms.uBodyLamp = this.lamp;
      shader.uniforms.uBodyAmount = this.amount;
      shader.vertexShader = after(after(shader.vertexShader, 'common', VERTEX), 'project_vertex', VERTEX_MAIN);
      let fragment = after(shader.fragmentShader, 'common', FRAGMENT);
      fragment = after(fragment, 'lights_fragment_begin', LIGHT);
      fragment = after(fragment, 'lights_fragment_maps', MAPS);
      shader.fragmentShader = fragment;
    };
    material.customProgramCacheKey = () => `${key}|body`;
    material.needsUpdate = true;
  }

  /** How bright each group is, 0 to 1: the sign, the window's steady lamps, its faulty tube. */
  set(sign: number, steady: number, faulty: number) {
    this.level.value.set(sign * SIGN * info.scale[2], steady * LAMPS * info.scale[3], faulty * LAMPS * info.scale[4]);
  }

  /** 0 to 1: how much of the baked light is in. 0 in the far view, where the machine is lit as it always was. */
  fade(amount: number) {
    this.amount.value = amount;
  }
}
