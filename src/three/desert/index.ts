import { Vector2, Vector3, type PerspectiveCamera, type Scene } from 'three';
import { reducedMotion } from '../../motion';
import { makeAir } from './air';
import { groundMaterial, makeGround } from './ground';
import { makeContact } from './contact';
import { STAND } from './stand';
import { smoothstep } from './noise';
import { makeRanges } from './ranges';
import { makeSky } from './sky';
import { makeStones } from './stones';
import { desertTextures } from './textures';

/** The visitor walks in from one side at about this angle; the ground is kept level under both. */
const WALK_AZIMUTH = 0.44;

function walkPoints() {
  const points: Vector2[] = [];
  for (let r = 10; r <= 76; r += 6) {
    for (const side of [-1, 0, 1]) points.push(new Vector2(Math.sin(side * WALK_AZIMUTH) * r, Math.cos(side * WALK_AZIMUTH) * r));
  }
  return points;
}

/**
 * Everything around the machine that is not a light: sky, far ranges, ground,
 * stones, and the dust in the air. `low` halves the textures and thins out
 * what moves, for phones.
 */
/** Degrees the eye looks down into the pickup bay: up to the first its tube is in plain sight, from the second it is hidden. */
const BAY_SEEN = 5;
const BAY_HIDDEN = 19;

export function buildDesert(scene: Scene, low: boolean) {
  const uGlow = { value: new Vector2(0, 0) };
  // How much of the pickup bay's light is put on its walls: none while the tube itself is in sight.
  const uBay = { value: 0 };
  const uTime = { value: 0 };
  const uBack = { value: new Vector2(1, 0) };
  /** How far the eye looks up (down is negative), radians. The far country is drawn about the horizon whichever way it looks. */
  const uPitch = { value: 0 };
  const forward = new Vector3();
  const textures = desertTextures(low);
  const { macro } = textures;
  const sky = makeSky(macro, uTime, !low, uBack, uPitch);
  const ranges = makeRanges(uBack, uPitch);
  const ground = makeGround(textures, { uGlow }, walkPoints());
  const stones = makeStones(low ? 180 : 340);
  const air = makeAir(macro, { uTime, uGlow }, low);
  // Where the machine stands in it.
  const contact = makeContact(groundMaterial(textures, { uGlow }), uGlow, uBay);
  scene.add(sky, ranges, ground, contact.group, stones.group, air.group);
  let since = 0;
  let distant = true;

  return {
    sky,
    /** What the ground is drawn with, for anything that lies on it or lights it. */
    ground: { textures, material: ground.material, geometry: ground.geometry },
    /** Resolves when the desert's textures are in place. Drawing before that shows bare ground. */
    ready: textures.ready,
    /** Resolves when the shadow and the dust at the machine's feet are drawn. The machine waits for it. */
    standing: contact.ready,
    /** Call before each frame is drawn. `zoom` and `slide`: how the far country is drawn, see `Pose`. */
    update(camera: PerspectiveCamera, pixelHeight: number, zoom = 1, slide = 0, level = 0) {
      uBack.value.set(zoom, slide);
      // `level` is 0 everywhere on `main`'s walk: the far country is then drawn exactly as it always was.
      uPitch.value = level ? Math.asin(camera.getWorldDirection(forward).y) * level : 0;
      // The bay's tube is under its top lip. Seen from low or from far it shows,
      // and its own glow lights the bay; from a standing eye close to, it is
      // hidden and the walls are lit for it.
      const steep = (Math.atan2(camera.position.y - STAND.bay.y1, Math.hypot(camera.position.x, camera.position.z - STAND.front)) * 180) / Math.PI;
      uBay.value = 0.8 * smoothstep(BAY_SEEN, BAY_SEEN + 6, steep) + 0.2 * smoothstep(BAY_HIDDEN - 4, BAY_HIDDEN, steep);
      // Sky and ranges stay centred on the viewer, so they never get closer.
      sky.position.copy(camera.position);
      ranges.position.set(camera.position.x, 0, camera.position.z);
      distant = camera.position.length() > 30;
      air.update(pixelHeight / (2 * Math.tan((camera.fov * Math.PI) / 360)));
    },
    /**
     * Moves the air and the clouds on. Returns true when that is worth a new
     * frame: about thirty times a second, and never with reduced motion.
     */
    tick(dt: number) {
      if (reducedMotion()) return false;
      uTime.value += dt;
      since += dt;
      // From far off only the cloud moves, and it moves slowly.
      if (since < (distant ? 1 / 8 : 1 / 31)) return false;
      since = 0;
      return true;
    },
    /** How bright the machine is: everything it emits, and its tubes. Both 0 to 1. */
    setLight(power: number, tubes: number) {
      uGlow.value.set(power, tubes);
      stones.setLight(tubes);
    },
  };
}
