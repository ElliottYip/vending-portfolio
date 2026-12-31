import { ShaderChunk, type MeshStandardMaterial } from 'three';

/**
 * The directional lights in world.ts are rim lights for the machine. On the
 * ground, which is smooth enough to carry a reflection, each of them mirrors
 * as a large bright patch, in the direction opposite the light: from the
 * right front the cyan one fills a corner of the picture.
 *
 * This keeps their diffuse light on a material and drops their glint. Point
 * and spot lights, which are the machine's own, are not touched.
 */
export function withoutRimGlint(material: MeshStandardMaterial) {
  const chunk = ShaderChunk.lights_fragment_begin;
  const start = chunk.indexOf('#if ( NUM_DIR_LIGHTS > 0 ) && defined( RE_Direct )');
  const end = chunk.indexOf('#pragma unroll_loop_end', start);
  if (start < 0 || end < 0) {
    // three.js changed this chunk. The material still works, with the glint.
    if (import.meta.env.DEV) console.warn('withoutRimGlint: lights_fragment_begin changed, rim glint not removed');
    return material;
  }
  const close = end + '#pragma unroll_loop_end'.length;
  const patched =
    chunk.slice(0, start) +
    'vec3 rimGlintKept = reflectedLight.directSpecular;\n' +
    chunk.slice(start, close) +
    '\nreflectedLight.directSpecular = rimGlintKept;\n' +
    chunk.slice(close);
  const before = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    before.call(material, shader, renderer);
    shader.fragmentShader = shader.fragmentShader.replace('#include <lights_fragment_begin>', patched);
  };
  const key = material.customProgramCacheKey.bind(material);
  material.customProgramCacheKey = () => key() + '|no-rim-glint';
  return material;
}
