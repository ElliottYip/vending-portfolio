import {
  BackSide,
  Color,
  DirectionalLight,
  DoubleSide,
  FogExp2,
  HemisphereLight,
  type BufferGeometry,
  type Material,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  PMREMGenerator,
  Scene,
  ShaderMaterial,
  SphereGeometry,
  WebGLRenderer,
  type PerspectiveCamera,
} from 'three';
import { buildDesert } from './desert';
import type { GroundTextures } from './desert/ground';

// The desert itself (sky, ranges, ground, stones, air) is in ./desert.
// What is left here is the lights, the shadow under the cabinet, and the
// sky the machine's surfaces reflect.

const skyShader = {
  vertexShader: /* glsl */ `
    varying vec3 vDir;
    void main() {
      vDir = normalize(position);
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }`,
  fragmentShader: /* glsl */ `
    varying vec3 vDir;
    uniform vec3 top;
    uniform vec3 horizon;
    uniform vec3 below;
    void main() {
      float h = normalize(vDir).y;
      vec3 c = mix(top, horizon, exp(-max(h, 0.0) * 8.5));
      c = mix(c, below, smoothstep(0.0, -0.04, h));
      gl_FragColor = vec4(c, 1.0);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`,
};

/**
 * Night sky as an environment map, so lacquer, glass and aluminium have
 * something to reflect. What comes back is the target it was drawn into: its
 * `texture` is the map, and the target is what has to be let go of to free it.
 */
export function makeEnvironment(renderer: WebGLRenderer) {
  const scene = new Scene();
  const dome = new Mesh(
    new SphereGeometry(50, 32, 16),
    new ShaderMaterial({
      ...skyShader,
      uniforms: {
        top: { value: new Color(0.01, 0.02, 0.06) },
        horizon: { value: new Color(0.08, 0.22, 0.6) },
        below: { value: new Color(0.004, 0.006, 0.012) },
      },
      side: BackSide,
    }),
  );
  scene.add(dome);
  // A cool strip in front and above, read as the machine's own glow on nearby surfaces.
  const strip = new Mesh(new PlaneGeometry(14, 5), new MeshBasicMaterial({ color: new Color(0.5, 0.7, 0.9), side: DoubleSide }));
  strip.position.set(0, 12, 16);
  strip.lookAt(0, 0, 0);
  scene.add(strip);
  const rim = new Mesh(new PlaneGeometry(8, 8), new MeshBasicMaterial({ color: new Color(0.5, 0.8, 1.8), side: DoubleSide }));
  rim.position.set(-18, 10, -10);
  rim.lookAt(0, 0, 0);
  scene.add(rim);
  const pmrem = new PMREMGenerator(renderer);
  const target = pmrem.fromScene(scene, 0.04);
  pmrem.dispose();
  // Made again each time the graphics context comes back: nothing of the last one is kept.
  for (const mesh of [dome, strip, rim]) {
    mesh.geometry.dispose();
    mesh.material.dispose();
  }
  return target;
}

export interface World {
  sky: Mesh;
  /** What the ground is drawn with, for anything that lies on it or lights it. */
  ground: { textures: GroundTextures; material: Material; geometry: BufferGeometry };
  /** Resolves when the desert can be drawn as it is meant to look. */
  ready: Promise<void>;
  /** Resolves when the shadow and the dust at the machine's feet are drawn. */
  standing: Promise<void>;
  /** Call before each frame is drawn. `pixelHeight` is the height of the picture in device pixels; `zoom`, `slide` and `level` are the pose's. */
  update(camera: PerspectiveCamera, pixelHeight: number, zoom?: number, slide?: number, level?: number): void;
  /** Moves the air on. Returns true when that is worth drawing a frame for. */
  tick(dt: number): boolean;
  /**
   * How bright the machine is, so its light on the ground and in the air
   * follows it: everything it emits, and its tubes. Both 0 to 1.
   */
  setLight(power: number, tubes: number): void;
  /** No longer does anything: kept for the scene's sake. */
  setNear(amount: number): void;
}

/** Lights that do not belong to the machine. Also all a picture of a can on its own needs. */
export function addWorldLights(scene: Scene) {
  scene.add(new HemisphereLight(new Color(0.16, 0.26, 0.55), new Color(0.01, 0.012, 0.02), 0.13));
  // Rim lights, all from behind the machine: they trace its edges without
  // washing over the orange front.
  const rim = (color: Color, intensity: number, x: number, y: number, z: number) => {
    const light = new DirectionalLight(color, intensity);
    light.position.set(x, y, z);
    scene.add(light);
  };
  rim(new Color(0.25, 0.85, 1), 0.55, -7, 4, -6); // cyan, back left
  // Warm and nearly white: under a red lamp the orange enamel on the side
  // turned pink and no longer matched the front.
  rim(new Color(1, 0.8, 0.6), 0.24, 7, 2.5, -5); // back right
  rim(new Color(1, 0.6, 0.2), 0.12, 5, 0.6, 1.5); // amber, low from the side
}

export function buildWorld(scene: Scene): World {
  scene.fog = new FogExp2(new Color(0.001, 0.003, 0.009), 0.03);
  addWorldLights(scene);
  // Phones and small windows get the lighter desert.
  const low = matchMedia('(pointer: coarse)').matches || Math.min(window.innerWidth, window.innerHeight) < 600;
  return {
    ...buildDesert(scene, low),
    // The shadow under the cabinet is the same from every distance now (desert/contact.ts).
    setNear() {},
  };
}
