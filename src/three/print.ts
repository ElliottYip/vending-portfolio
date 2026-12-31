// A can's print: ink straight on the metal, all the way round, from the neck
// down to where the bottom turns in, as on a drinks can. There is no label
// on the can and nothing with an edge: the artwork is drawn in the metal's
// own material, so the ink takes the same light as the metal beside it and
// whatever the artwork leaves clear is the bare can.
//
// The artwork is one picture of the whole way round (see
// scripts/make-labels.mjs). Round the can it is placed by angle, so it
// narrows with the can at the shoulder and the foot as a real print does;
// up and down it is placed by height.
import { Color, Vector4, type MeshPhysicalMaterial, type Texture } from 'three';

/** Where the print is on the can, metres in the model's own space: its top edge, its height, and the upright wall between. */
export const PRINT = { top: 0.067, height: 0.137, wallTop: 0.054, wallBottom: -0.056 };
/** Ink on metal under a matt varnish: no mirror to speak of, and no gloss. */
const INK = { metalness: 0.0, roughness: 0.62 };
/** How much of its surroundings ink mirrors, against bare metal's 1. */
const INK_MIRROR = 0.06;
/**
 * Matt print in the held can's own light (hand.ts). It is lit as the
 * artist's own pictures of the cans are: full colour across the middle,
 * falling away gently to both edges as the surface turns from the viewer,
 * a little brighter on the lamp's side, and no highlight anywhere.
 *   gain   how bright it is where it faces the viewer
 *   from   how far the surface has to turn from the viewer (as the cosine of the angle) before it starts to darken
 *   edge   how fast it darkens from there: the edge of the can keeps `1 - edge * from` of the middle's light
 *   lean   how much brighter the lamp's side is than the other, half way out
 *   rim    how much of the cool line along the can's edges it takes
 *   gloss  how much of the scene's lamps it still shows as gloss
 *   toe    the screen's tone curve crushes what is dark, so a dark print lost its sides (a chestnut
 *          went near black away from the middle) while a pale one did not. Dark print is given back
 *          the light the curve takes: below the point where the curve bends, how bright it is on
 *          the screen follows the light in a straight line of this slope. 0 leaves the curve as it is.
 */
export const INK_LIGHT = { gain: 0.74, from: 0.9, edge: 1.05, lean: 0.2, rim: 0.1, gloss: 0.4, toe: 0.45 };

/**
 * Silver ink: one colour of the print that is not flat. A can whose artwork
 * would leave the name on bare metal is printed all over in it instead (the
 * artwork's copy in content/wraps has it as its ground). It is matt like the
 * rest of the print, but as silver ink does it still shows the lamp faintly:
 * a soft lighter band on the lamp's side and a soft darker one past the
 * middle, as in the artist's pictures of these cans. `bands` are those, each
 * as how much lighter, where across the can (-1 left edge, 1 right) and how wide.
 * The colour is the one scripts/lib/wrap.mjs names SILVER_INK.
 */
export const INK_SILVER = {
  colour: new Color('#9a9da0'),
  bands: [
    [0.7, -0.5, 0.3],
    [-0.15, 0.28, 0.26],
    [0.35, 0.74, 0.22],
  ],
};

const f = (n: number) => (Number.isInteger(n) ? n.toFixed(1) : String(n));

export interface Print {
  uInk: { value: Texture | null };
  /** 1 once the artwork is there. Until then the print is one flat colour, `uInkPaper`. */
  uInkOn: { value: number };
  uInkPaper: { value: Color };
  /** 1 while the print on the upright wall is off the can (it is then a film of its own, see can.ts). */
  uInkPeeled: { value: number };
  /**
   * What the can is under the part of the print that comes off: the print's own
   * ground colour, plain, with none of the artwork on it (the fourth number 1),
   * or bare metal (0). A red can torn open is red from shoulder to foot, and a
   * can printed all over in silver ink is that silver ink.
   */
  uInkGround: { value: Vector4 };
  /**
   * How far the label has come off, 0 to 1. With it the artwork left on the
   * shoulder and the foot goes to the ground colour too, so that the can torn
   * open is its own colour from top to bottom; pushed back, it returns.
   */
  uInkWiped: { value: number };
  /** How much the ink glows by itself, as print does in front of a light box. */
  uInkGlow: { value: number };
  /** Dims the ink, as the material's colour dims the metal. */
  uInkDim: { value: number };
  /**
   * 1 leaves the silver ink off: where the artwork has it, the can shows its own
   * metal. On the shelf every silver can is the same silver, printed or not; the
   * ink comes in as the can leaves the cabinet (see Hand.fly).
   */
  uInkBare: { value: number };
}

export function makePrint(): Print {
  return { uInk: { value: null }, uInkOn: { value: 0 }, uInkPaper: { value: new Color(0.5, 0.5, 0.5) }, uInkPeeled: { value: 0 }, uInkGround: { value: new Vector4(0, 0, 0, 0) }, uInkWiped: { value: 0 }, uInkGlow: { value: 0 }, uInkDim: { value: 1 }, uInkBare: { value: 0 } };
}

/**
 * Prints on a material of the can. `around` is the can's own metal, and the
 * print is placed from where each point is on the can. `film` is the part of
 * the print that comes off: a sheet with the same artwork on it, placed by
 * the sheet's own coordinates, which run once round the can and over the
 * height of its upright wall.
 *
 * What the material did before compiling it still does. Other code that
 * changes the same shader can tell ink from metal by `inkCover` (0 to 1),
 * which exists wherever `HAS_INK` is defined, and silver ink by `inkSilver`.
 */
export function printOn(material: MeshPhysicalMaterial, print: Print, kind: 'around' | 'film' = 'around') {
  const before = material.onBeforeCompile;
  const key = material.customProgramCacheKey();
  const wall0 = (PRINT.top - PRINT.wallTop) / PRINT.height;
  const wall1 = (PRINT.top - PRINT.wallBottom) / PRINT.height;
  material.onBeforeCompile = (shader, renderer) => {
    before.call(material, shader, renderer);
    Object.assign(shader.uniforms, print);
    shader.vertexShader =
      'varying vec3 vInkAt;\nvarying vec2 vInkUv;\n' +
      shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n\tvInkAt = position;\n\tvInkUv = uv;');
    const place =
      kind === 'film'
        ? /* glsl */ `
        vec2 inkUv = vec2( vInkUv.x, mix( ${f(wall0)}, ${f(wall1)}, vInkUv.y ) );
        vec2 inkDx = dFdx( inkUv );
        vec2 inkDy = dFdy( inkUv );
        float inkInside = 1.0;`
        : /* glsl */ `
        // The angle round the can jumps by a whole turn somewhere. Its rate of
        // change is taken from a second count of the same angle that jumps on
        // the other side, whichever is further from its jump here.
        float inkTurn = atan( vInkAt.x, vInkAt.z ) / 6.2831853;
        float inkOther = atan( - vInkAt.x, - vInkAt.z ) / 6.2831853;
        bool inkNear = abs( inkTurn ) < 0.25;
        float inkUp = ( ${f(PRINT.top)} - vInkAt.y ) / ${f(PRINT.height)};
        vec2 inkUv = vec2( fract( 0.25 + inkTurn ), inkUp );
        vec2 inkDx = vec2( inkNear ? dFdx( inkTurn ) : dFdx( inkOther ), dFdx( inkUp ) );
        vec2 inkDy = vec2( inkNear ? dFdy( inkTurn ) : dFdy( inkOther ), dFdy( inkUp ) );
        // The print stops in a clean line at its top and bottom. While the part on the upright wall is off the can, the wall shows what is under it.
        float inkSoft = max( fwidth( inkUp ), 1e-5 );
        float inkInside = smoothstep( 0.0, inkSoft, inkUp ) * smoothstep( 1.0, 1.0 - inkSoft, inkUp );
        inkOff = uInkPeeled * smoothstep( ${f(wall0)} - inkSoft, ${f(wall0)}, inkUp ) * smoothstep( ${f(wall1)} + inkSoft, ${f(wall1)}, inkUp );
        inkOff = max( inkOff, uInkWiped );
        // Only the outside of the can is printed.
        inkInside *= step( 0.0001, dot( vInkAt.xz, vInkAt.xz ) );`;
    shader.fragmentShader =
      '#define HAS_INK\nuniform sampler2D uInk;\nuniform float uInkOn;\nuniform vec3 uInkPaper;\nuniform float uInkPeeled;\nuniform vec4 uInkGround;\nuniform float uInkWiped;\nuniform float uInkGlow;\nuniform float uInkDim;\nuniform float uInkBare;\nvarying vec3 vInkAt;\nvarying vec2 vInkUv;\nfloat inkCover = 0.0;\nfloat inkSilver = 0.0;\nvec3 inkColour = vec3( 0.0 );\n' +
      shader.fragmentShader
        .replace(
          '#include <map_fragment>',
          /* glsl */ `#include <map_fragment>
        {
          float inkOff = 0.0;${place}
          vec4 inkDrawn = mix( vec4( uInkPaper, 1.0 ), textureGrad( uInk, inkUv, inkDx, inkDy ), uInkOn );
          inkDrawn = mix( inkDrawn, uInkGround, inkOff );
          inkCover = inkDrawn.a * inkInside;
          inkColour = inkDrawn.rgb * uInkDim;
          float inkIsSilver = 1.0 - smoothstep( 0.015, 0.05, distance( inkDrawn.rgb, vec3( ${f(INK_SILVER.colour.r)}, ${f(INK_SILVER.colour.g)}, ${f(INK_SILVER.colour.b)} ) ) );
          inkCover *= 1.0 - uInkBare * inkIsSilver;
          inkSilver = inkCover * inkIsSilver;
          diffuseColor.rgb = mix( diffuseColor.rgb, inkColour, inkCover );
        }`,
        )
        .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>\n\troughnessFactor = mix( roughnessFactor, ${f(INK.roughness)}, inkCover );`)
        .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>\n\tmetalnessFactor = mix( metalnessFactor, ${f(INK.metalness)}, inkCover );`)
        .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n\ttotalEmissiveRadiance += inkColour * inkCover * uInkGlow;');
  };
  material.customProgramCacheKey = () => `${key}|ink-${kind}`;
  material.needsUpdate = true;
}

/** For shaders that mirror the can's surroundings: ink mirrors hardly any of what bare metal does. */
export const INK_MIRRORS = /* glsl */ `
  #ifdef HAS_INK
    radiance *= mix( 1.0, ${f(INK_MIRROR)}, inkCover );
  #endif
`;
