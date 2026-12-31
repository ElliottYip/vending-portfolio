import { contactPixels } from './contact-pixels';

// Works out the pictures that lie where the machine meets the sand, away from
// the page's own thread: it is building the scene and reading the model then.
self.onmessage = () => {
  // Said first: the page gives up on a thread it has not heard from (contact.ts).
  (self as unknown as Worker).postMessage('started');
  const pixels = contactPixels();
  (self as unknown as Worker).postMessage(pixels, [pixels.shadow.buffer, pixels.dustFront.buffer, pixels.dustLeft.buffer, pixels.dustRight.buffer]);
};
