/// <reference types="vite/client" />

declare module 'virtual:content' {
  const data: {
    projects: import('./content').Project[];
    // The shape follows src/strings.json and content/site.json (scripts/lib/content.mjs). Kept loose so adding a string there
    // does not need a type change here.
    strings: any;
  };
  export default data;
}

/** Addresses of the two models, each with a version taken from its contents. */
declare const __MODELS__: { machine: string; can: string };

interface Window {
  /** Set by the first lines of the built page (config/boot-plugin.ts): whether this browser has WebGL 2. */
  __webgl2?: boolean;
  /** Set by the same lines: the machine's model, already on its way. Taken once by `loadModel` (src/three/loaders.ts). */
  __early?: { url: string; data: Promise<ArrayBuffer> };
}
