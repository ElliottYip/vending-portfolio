// Runs in the browser, served by the Vite dev server that
// scripts/prerender-cans.mjs starts. Draws one can at a time with the same
// model, artwork, environment and lights the held can has on the site, so the
// picture on a card and the 3D can that takes its place look alike.
import { ACESFilmicToneMapping, PerspectiveCamera, PointLight, Scene, WebGLRenderer } from 'three';
import data from 'virtual:content';
import { CanModel } from '/src/three/can.ts';
import { lightItself, ownLightLevel } from '/src/three/hand.ts';
import { labelTexture } from '/src/three/loaders.ts';
import { isBareMetal } from '/src/three/silver.ts';
import { addWorldLights, makeEnvironment } from '/src/three/world.ts';

/** Model height the site treats as the can (CAN_HEIGHT in src/three/hand.ts). */
const CAN_HEIGHT = 0.143;
/** Distance at which the site holds the can (HOLD in src/three/hand.ts). */
const HOLD = 0.7;
/** Each frame is drawn this many times larger, then scaled down, for clean edges. */
const SUPERSAMPLE = 3;
/** How bright the bare metal's own lamp is, as a share of the held can's. */
const BARE_LIGHT = 0.6;

const renderer = new WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true });
renderer.setClearColor(0x000000, 0);
// As in src/three/scene.ts. Bloom is left out: nothing on the can reaches it.
renderer.toneMapping = ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;

const scene = new Scene();
scene.environment = makeEnvironment(renderer);
scene.environmentIntensity = 0.55;
// The site's own lights, so a change there carries over on the next run.
// Nothing else of the world (sky, ground, air) is built.
addWorldLights(scene);

// Where a visitor stands in front of the machine, looking level at it.
const camera = new PerspectiveCamera(30, 2 / 3, 0.05, 10);
camera.position.set(0, 1.1, 3);
camera.lookAt(0, 1.1, 0);
scene.add(camera);
// The lamp the hand carries (src/three/hand.ts), at full strength.
const lamp = new PointLight(0xfff3e4, 0.55, 4, 2);
lamp.position.set(-0.35, 0.35, -0.15);
camera.add(lamp);

const can = await CanModel.load('/models/can.glb');
can.root.position.z = -HOLD;
// All the bare metal (the wall, the shoulder, the foot, the rim and the lid)
// is drawn as the held can draws it:
// under the scene's lights alone it mirrors the night and comes out dark blue.
// Its lamp is turned down to sit with the label, which keeps the light it had.
can.root.traverse((o) => {
  if (o.isMesh && isBareMetal(o.material)) lightItself(o.material);
});
ownLightLevel(BARE_LIGHT);
camera.add(can.root);

function frame(width, height, share, angle) {
  // `share` of the picture height equals CAN_HEIGHT.
  camera.fov = (2 * Math.atan(CAN_HEIGHT / share / 2 / HOLD) * 180) / Math.PI;
  camera.aspect = width / height;
  camera.updateProjectionMatrix();
  renderer.setPixelRatio(1);
  renderer.setSize(width * SUPERSAMPLE, height * SUPERSAMPLE, false);
  can.root.rotation.y = angle;
  renderer.render(scene, camera);
  return renderer.domElement;
}

function sheet(width, height) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  return { canvas, ctx };
}

const encode = (canvas, quality) =>
  new Promise((resolve, reject) =>
    canvas.toBlob(
      (blob) => {
        if (!blob) return reject(new Error('toBlob failed'));
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result).split(',')[1]);
        reader.onerror = reject;
        reader.readAsDataURL(blob);
      },
      'image/webp',
      quality,
    ),
  );

/** Rows and columns that hold any ink, as shares of the picture. */
function inkBox({ canvas, ctx }) {
  const { width, height } = canvas;
  const px = ctx.getImageData(0, 0, width, height).data;
  let top = height, bottom = -1, left = width, right = -1;
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++)
      if (px[(y * width + x) * 4 + 3] > 127) {
        if (y < top) top = y;
        if (y > bottom) bottom = y;
        if (x < left) left = x;
        if (x > right) right = x;
      }
  return { top, bottom, left, right, heightShare: (bottom - top + 1) / height, widthShare: (right - left + 1) / width };
}

window.prerender = {
  ids: data.projects.map((p) => p.slug),
  gl: renderer.getContext().getParameter(renderer.getContext().VERSION),
  /**
   * @param {string} id
   * @param {{ width: number, height: number, share: number, quality: number,
   *   turn: { frames: number, degrees: number, width: number, height: number, quality: number } | null }} o
   */
  async render(id, o) {
    const project = data.projects.find((p) => p.slug === id);
    can.setTime(0);
    can.setTexture(await labelTexture('/' + project.label), project);

    const still = sheet(o.width, o.height);
    still.ctx.drawImage(frame(o.width, o.height, o.share, 0), 0, 0, o.width, o.height);
    const result = { still: await encode(still.canvas, o.quality), box: inkBox(still), turn: null };

    if (o.turn) {
      const t = o.turn;
      const strip = sheet(t.width * t.frames, t.height);
      for (let i = 0; i < t.frames; i++) {
        // Frame 0 is the still. The last frame stops one step short of a full
        // turn when the turn is a whole one, so a loop does not repeat a frame.
        const whole = Math.abs(t.degrees) === 360;
        const angle = ((t.degrees * Math.PI) / 180) * (i / (whole ? t.frames : t.frames - 1));
        strip.ctx.drawImage(frame(t.width, t.height, o.share, angle), i * t.width, 0, t.width, t.height);
      }
      result.turn = await encode(strip.canvas, t.quality);
    }
    can.root.rotation.y = 0;
    return result;
  },
};
