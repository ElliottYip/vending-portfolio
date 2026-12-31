import { DataTexture, LinearFilter, LinearMipmapLinearFilter, RepeatWrapping, RGBAFormat, UnsignedByteType } from 'three';
import { desertPixels, type DesertPixels } from './pixels';

export { MACRO_TILE, PAN_TILE, SAND_TILE } from './pixels';

function dataTexture(size: number, anisotropy: number) {
  const tex = new DataTexture(new Uint8Array(size * size * 4), size, size, RGBAFormat, UnsignedByteType);
  tex.wrapS = tex.wrapT = RepeatWrapping;
  tex.magFilter = LinearFilter;
  tex.minFilter = LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = anisotropy;
  return tex;
}

/**
 * The desert's three textures. They are handed out empty and filled in a
 * moment later: the pixels are worked out on a background thread, so the page
 * does not stand still for it. `ready` resolves when they can be drawn.
 */
export function desertTextures(low: boolean) {
  const detail = low ? 256 : 512;
  const wide = low ? 128 : 256;
  const anisotropy = low ? 4 : 8;
  const sand = dataTexture(detail, anisotropy);
  const pan = dataTexture(detail, anisotropy);
  const macro = dataTexture(wide, 4);
  const fill = (pixels: DesertPixels) => {
    for (const [texture, data] of [[sand, pixels.sand], [pan, pixels.pan], [macro, pixels.macro]] as const) {
      texture.image.data = data;
      texture.needsUpdate = true;
    }
  };
  const ready = new Promise<void>((resolve) => {
    let settled = false;
    let worker: Worker | null = null;
    const finish = (pixels?: DesertPixels) => {
      if (settled) return;
      settled = true;
      worker?.terminate();
      // Without a background thread the page works them out itself.
      fill(pixels ?? desertPixels(detail, wide));
      resolve();
    };
    try {
      worker = new Worker(new URL('./textures.worker.ts', import.meta.url), { type: 'module' });
      worker.onmessage = (event: MessageEvent<DesertPixels>) => finish(event.data);
      worker.onerror = () => finish();
      worker.postMessage({ detail, macro: wide });
    } catch {
      finish();
    }
  });
  return { sand, pan, macro, ready };
}
