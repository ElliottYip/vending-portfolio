import { contactPixels } from './contact-pixels';

// Works out the pictures that lie where the machine meets the sand, away from
// the page's own thread: it is building the scene and reading the model then.
self.onmessage = () => {
  const pixels = contactPixels();
  (self as unknown as Worker).postMessage(pixels, [pixels.shadow.buffer, pixels.dustFront.buffer, pixels.dustLeft.buffer, pixels.dustRight.buffer]);
};
