import { desertPixels } from './pixels';

// Works the desert's textures out away from the page's own thread, which is
// busy building the scene and reading the model at that moment.
self.onmessage = (event: MessageEvent<{ detail: number; macro: number }>) => {
  const pixels = desertPixels(event.data.detail, event.data.macro);
  (self as unknown as Worker).postMessage(pixels, [pixels.sand.buffer, pixels.pan.buffer, pixels.macro.buffer]);
};
