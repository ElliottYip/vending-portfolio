import { LoaderUtils, SRGBColorSpace, Texture, TextureLoader, type WebGLRenderer, type WebGLRenderTarget } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

// The models are stored compressed (scripts/lib/pack-glb.mjs).
export const gltf = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);

/**
 * Loads a model. The first lines of the built page may have asked for this
 * very file already (config/boot-plugin.ts); then their answer is used and
 * nothing is requested here. It is taken once: if it failed, or a later load
 * asks again, the file is fetched in the ordinary way.
 */
export async function loadModel(url: string) {
  const early = window.__early;
  if (early?.url === url) {
    delete window.__early;
    try {
      return await gltf.parseAsync(await early.data, LoaderUtils.extractUrlBase(url));
    } catch {
      // That request did not work out. This one may.
    }
  }
  return gltf.loadAsync(url);
}

const textures = new TextureLoader();
const cache = new Map<string, Promise<Texture>>();

/** Loads label artwork with the settings glTF materials expect. */
export function labelTexture(url: string) {
  let p = cache.get(url);
  if (!p) {
    p = textures.loadAsync(url).then(
      (tex) => {
        tex.flipY = false;
        tex.colorSpace = SRGBColorSpace;
        tex.anisotropy = 8;
        return tex;
      },
      (error) => {
        // Not kept: the next request for this picture tries again.
        cache.delete(url);
        throw error;
      },
    );
    cache.set(url, p);
  }
  return p;
}

/**
 * Lets go of a picture that was drawn on the graphics card (an environment
 * map), so that the card's memory for it is given back. Letting go of the
 * target's texture alone frees nothing: the memory hangs on the target.
 *
 * A target from before a lost context is left alone. What it held went with
 * that context, and asking the new one to delete it only earns a warning for
 * each piece.
 */
export function letGo(renderer: WebGLRenderer, target: WebGLRenderTarget) {
  if (renderer.properties.has(target)) target.dispose();
}
