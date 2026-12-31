import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { Plugin } from 'vite';

/**
 * Start-up order.
 *
 * Left alone, a first visit fetches one thing after another: the page, its
 * script, the 3D script, and only then the machine. This plugin writes a few
 * lines into the head of the built page that decide, before anything else has
 * loaded, whether this visit is going to show the machine, and if so ask for
 * the 3D script, the model and the label thumbnails at once. A visit to the
 * collection asks for none of it, nor does the address of a project that is
 * not in this build (it ends on the collection), nor a browser without WebGL 2:
 * the lines ask the browser first, and leave the answer in `window.__webgl2`
 * so the page's script need not ask again.
 *
 * The same lines hide the collection until the page's own script has decided
 * what to show, so a visit to the machine no longer starts with a glimpse of
 * the collection, nor with a request for its pictures.
 *
 * The model is not asked for with `<link rel="preload">`. Safari does not hand
 * a preloaded file to the `fetch` that follows and downloaded the machine
 * twice (counted at the server: two full answers, 0.73 MB each). The lines
 * fetch it themselves and leave the answer in `window.__early`, where the 3D
 * script takes it (`loadModel`, src/three/loaders.ts): one request in every browser.
 *
 * It also gives the two models an address that changes with their contents
 * (`__MODELS__`), so a host may cache them for as long as it likes.
 */

const MODELS = ['machine', 'can'] as const;

function modelUrls(root: string) {
  const urls: Record<string, string> = {};
  for (const name of MODELS) {
    const file = path.join(root, 'public', 'models', `${name}.glb`);
    const hash = crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex').slice(0, 10);
    urls[name] = `models/${name}.glb?v=${hash}`;
  }
  return urls;
}

/** The decision, in plain ES5 so it runs anywhere the page does. Mirrors `parse` in src/main.ts. */
function bootScript(links: { scene: string; machine: string; images: string[]; slugs: string[] }) {
  return `(function(){var d=document,h=d.documentElement,a=location.hash,q=location.search,r=false;
try{r=matchMedia('(prefers-reduced-motion: reduce)').matches}catch(e){}
var L=${JSON.stringify(links)};
var p=/^#\\/project\\/(.*)$/.exec(a);
if(a==='#/collection'||a==='#collection'||/[?&]nowebgl/.test(q)||(p&&(r||L.slugs.indexOf(p[1])<0)))return;
var g=false;try{g=!!d.createElement('canvas').getContext('webgl2')}catch(e){}
window.__webgl2=g;if(!g)return;
h.classList.add('booting');
var done=function(){h.classList.remove('booting')};
try{new MutationObserver(function(m,o){if(/(^| )(no-)?webgl( |$)/.test(h.className)){o.disconnect();done()}}).observe(h,{attributes:true,attributeFilter:['class']})}catch(e){done()}
setTimeout(done,6000);
var add=function(rel,href,as,cors,low){var l=d.createElement('link');l.rel=rel;l.href=href;if(as)l.as=as;if(cors)l.crossOrigin='anonymous';if(low)l.fetchPriority='low';d.head.appendChild(l)};
add('modulepreload',L.scene);
try{var f=fetch(L.machine).then(function(x){if(!x.ok)throw new Error(x.status);return x.arrayBuffer()});f.catch(function(){});window.__early={url:L.machine,data:f}}catch(e){}
L.images.forEach(function(u){add('preload',u,'image',1,1)});
})();`;
}

const STYLE = '.booting .collection,.booting .about,.booting .contact{display:none}';

export function bootPlugin(options: { images: () => string[]; slugs: () => string[] }): Plugin {
  let root = process.cwd();
  return {
    name: 'homepage-boot',
    config(config) {
      root = path.resolve(config.root ?? process.cwd());
      return { define: { __MODELS__: JSON.stringify(modelUrls(root)) } };
    },
    transformIndexHtml: {
      order: 'post',
      handler(html, ctx) {
        // The dev server has no built files to point at; it starts the old way.
        if (!ctx.bundle) return html.replace('<!--@boot-->', '');
        const files = Object.values(ctx.bundle);
        const chunk = (name: string) => files.find((f) => f.type === 'chunk' && f.name === name);
        const scene = chunk('scene');
        if (!scene) throw new Error('boot plugin: the scene chunk is missing from the build');
        const links = {
          scene: scene.fileName,
          machine: modelUrls(root).machine,
          images: options.images(),
          // The projects there are, the one still to come among them: it has no page, but its address
          // leads back to the machine (`onRoute` in src/main.ts), which needs all of this. An address of
          // any other is shown the collection, and asks for none of this.
          slugs: options.slugs(),
        };
        return html.replace('<!--@boot-->', `<style>${STYLE}</style>\n    <script>${bootScript(links)}</script>`);
      },
    },
  };
}
