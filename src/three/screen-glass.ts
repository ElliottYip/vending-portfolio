// The machine's display as a thing: a dot-matrix panel a few millimetres
// behind a pane of glass, in a rim that stands proud of both.
//
// screen.ts says which dots are lit, one texel to a dot. This draws them:
// each dot a small round light with a dark seam to the next, the unlit ones
// just visible, a little spread of light round whatever is lit. In front of
// that, the glass: it mirrors the night sky behind the visitor, carries a
// film of dust that the lamp post lights except where the rim shades it, and
// has a plain black border the panel does not reach. The panel is seen
// through the glass, so it slides a little against the border as the eye
// moves to one side.
//
// The dots are drawn only as finely as the picture can hold them. A grid of
// dots near the size of a pixel beats against the pixels in broad waves, and
// those were ruled out. So the seams between dots fade as the dots shrink:
// under about two pixels to a dot there are none, and the lettering is the
// plain shapes the dots make; smaller still, it thins into rows of light.
// Nothing moves on it by itself.
import {
  AdditiveBlending,
  Box3,
  BufferAttribute,
  BufferGeometry,
  DoubleSide,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  ReplaceStencilOp,
  ShaderMaterial,
  Vector2,
  Vector3,
  Vector4,
  type Texture,
} from 'three';
import { PANEL } from '../order';
import relief from './relief.json';

/** How far behind the front of the glass the dots are, in metres: the pane, and the gap behind it. */
const DEPTH = 0.006;
/** Radius of a dot, as a share of the distance to the next. */
const DOT = 0.4;
/**
 * Pixels to a dot at which the seams between dots start to show, and at which
 * they are fully there. Below the first a dot and its seam are too near the
 * size of a pixel to be drawn without waves.
 */
const SEAMS = [1.7, 1.95];
/** How wide the seam between two small dots is, as a share of the distance between them, and how dark: 0 none, 1 black. */
const SEAM = 0.3;
const DEEP = 0.8;
/** How much each dot differs from the next in brightness, either way. */
const UNEVEN = 0.09;

const f = (n: number) => (Number.isInteger(n) ? n.toFixed(1) : String(n));

const VERTEX = /* glsl */ `
  varying vec3 vAt;
  void main() {
    vec4 world = modelMatrix * vec4( position, 1.0 );
    vAt = world.xyz;
    gl_Position = projectionMatrix * viewMatrix * world;
  }`;

const FRAGMENT = /* glsl */ `
  uniform sampler2D uDots;
  uniform vec2 uCount;
  uniform vec3 uCorner;
  uniform vec2 uSize;
  uniform vec3 uRest;
  uniform mat4 uRestView;
  uniform vec4 uField;
  uniform float uPitch;
  uniform vec2 uGlassPx;
  uniform float uPower;
  uniform float uLamp;
  uniform vec2 uSeams;
  uniform float uDeep;
  varying vec3 vAt;

  float hash( vec2 p ) {
    vec3 q = fract( vec3( p.xyx ) * 0.1031 );
    q += dot( q, q.yzx + 33.33 );
    return fract( ( q.x + q.y ) * q.z );
  }
  // Distance to the edge of a rectangle with rounded corners, in metres: below 0 inside.
  float edge( vec2 p, vec2 reach, float radius ) {
    vec2 d = abs( p ) - reach + radius;
    return length( max( d, 0.0 ) ) + min( max( d.x, d.y ), 0.0 ) - radius;
  }

  void main() {
    vec3 toEye = cameraPosition - vAt;
    // Where on the glass, 0 to 1 from its lower left corner.
    vec2 glass = ( vAt.xy - uCorner.xy ) / uSize;
    vec2 fromMiddle = ( glass - 0.5 ) * uSize;

    // The panel lies behind the glass, so the line of sight meets it a little
    // to one side of where it met the glass. Measured from the view the page
    // lays its list over, where the two must agree to the pixel.
    vec3 toRest = uRest - vAt;
    vec2 lean = toEye.xy / toEye.z - toRest.xy / toRest.z;
    vec3 behind = vec3( vAt.xy - lean * ${f(DEPTH)}, vAt.z );
    // The dots are counted in the pixels of that view, not in metres on the
    // glass: there a dot is a whole step of pixels wide (see dotPitch), so
    // its seams fall on the pixels the same way all over the panel.
    vec4 rest = uRestView * vec4( behind, 1.0 );
    vec2 px = ( rest.xy / rest.w * 0.5 + 0.5 ) * uField.zw;
    vec2 d = vec2( px.x - uField.x, uField.y - px.y ) / uPitch;
    vec2 q = d / uCount;
    // How far inside the field's edge, in metres near enough.
    vec2 reach = uPitch * uCount / uGlassPx * uSize * 0.5;
    float inField = edge( ( q - 0.5 ) * 2.0 * reach, reach, 0.009 );
    float field = smoothstep( 0.0, -0.0012, inField );

    // The dots. Between two of them the picture is taken from one or the
    // other, with one pixel of blend, so a dot is a clean square of light
    // when it is too small to be round.
    vec2 wide = max( fwidth( d ), vec2( 1e-4 ) );
    float perDot = 1.0 / max( wide.x, wide.y );
    vec2 cell = floor( d );
    vec2 off = d - cell - 0.5;
    vec2 blend = min( wide, vec2( 1.0 ) );
    vec2 pick = cell + 0.5 + sign( off ) * clamp( ( abs( off ) - 0.5 ) / blend + 0.5, 0.0, 0.5 );
    // Under a pixel and a half to a dot a stroke one dot wide is brighter when
    // it lands on a pixel than between two, and the lettering would shimmer as
    // the machine moves. There it is taken a little softer, so it never does.
    float steady = mix( 1.35, 1.0, smoothstep( 1.0, 1.8, perDot ) );
    vec3 lit = textureGrad( uDots, pick / uCount, dFdx( q ) * steady, dFdy( q ) * steady ).rgb;
    // Round, with a dark seam, where there are the pixels for it. The light a
    // dot gives is the same either way, so nothing dims as the seams come in.
    float seams = smoothstep( uSeams.x, uSeams.y, perDot );
    float soft = max( 0.75 / perDot, 0.06 );
    float disc = smoothstep( ${f(DOT)} + soft, ${f(DOT)} - soft, length( off ) );
    // While the dots are small the seam is a dark line a share of a dot wide,
    // and each pixel is given exactly the part of it that falls inside that
    // pixel. Nothing is sampled at a point, so the light of any patch of the
    // panel is the same wherever the pixels happen to fall on the dots, and
    // no waves come of it. The disc takes over as the dots grow.
    vec2 foot = min( wide, vec2( 1.0 ) );
    // The seam is the first part of each dot, so where a dot starts on a
    // pixel its seam is inside that pixel and not shared with the one before.
    vec2 t0 = d - 0.5 * foot;
    vec2 t1 = t0 + foot;
    vec2 dark = ( ( floor( t1 ) - floor( t0 ) ) * ${f(SEAM)} + min( fract( t1 ), ${f(SEAM)} ) - min( fract( t0 ), ${f(SEAM)} ) ) / foot;
    vec2 line = ( 1.0 - uDeep * dark ) / ( 1.0 - uDeep * ${f(SEAM)} );
    float shape = mix( 1.0, mix( line.x * line.y, disc * ${f(1 / (Math.PI * DOT * DOT))}, smoothstep( 3.6, 6.0, perDot ) ), seams );
    // No two dots are quite alike.
    float uneven = 1.0 + ( hash( cell ) - 0.5 ) * ${f(UNEVEN * 2)} * smoothstep( 1.5, 3.0, perDot );
    // Light spread in the glass and the air round what is lit.
    vec3 spread = texture2D( uDots, q, 2.0 ).rgb;
    // A dot that is off still shows, faintly: the panel is not a black hole.
    vec3 off0 = vec3( 0.003, 0.008, 0.011 );
    vec3 shown = ( lit * uneven * 1.12 + off0 ) * shape + spread * 0.16;
    // The field ends in a shallow well: a little darker right at its edge.
    shown *= field * ( 0.7 + 0.3 * smoothstep( 0.0, -0.006, inField ) ) * uPower;

    // The glass. It mirrors the sky behind the visitor: the band of light on
    // the horizon, dark sand under it. A pane has two faces and gives back
    // about a twelfth of what falls on it square on. (The colours are the sky's own, from world.ts.)
    vec3 see = normalize( toEye );
    vec3 back = reflect( - see, vec3( 0.0, 0.0, 1.0 ) );
    vec3 sky = mix( vec3( 0.01, 0.02, 0.06 ), vec3( 0.08, 0.22, 0.6 ), exp( - max( back.y, 0.0 ) * 8.5 ) );
    sky = mix( sky, vec3( 0.004, 0.006, 0.012 ), smoothstep( 0.03, -0.09, back.y ) );
    float fresnel = 0.08 + 0.92 * pow( 1.0 - max( see.z, 0.0 ), 5.0 );
    vec3 mirrored = sky * fresnel * 0.55;

    // Dust on the glass, lit by the lamp post in front and above to the
    // right. The rim stands 28 mm proud: it shades a strip under its top edge
    // and a narrower one inside its right edge, and keeps some of the sky off
    // the glass all the way round.
    float inGlass = edge( fromMiddle, uSize * 0.5, 0.027 );
    float open = smoothstep( 0.0, -0.03, inGlass );
    float shade = smoothstep( 0.003, 0.016, ( 1.0 - glass.y ) * uSize.y ) * smoothstep( 0.001, 0.008, ( 1.0 - glass.x ) * uSize.x );
    vec3 dust = vec3( 0.0052, 0.0048, 0.0043 ) * uLamp * ( 0.25 + 0.75 * shade ) * ( 0.45 + 0.55 * open );

    gl_FragColor = vec4( shown + mirrored * ( 0.6 + 0.4 * open ) + dust, 1.0 );
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;

/** The display's light where it falls on the inside of the rim, right at the glass: about what a dim panel gives a dark wall beside it. */
const ON_RIM = [0.026, 0.066, 0.08];

/**
 * The wall of the rim that faces in over the glass, as a strip of light that
 * is brightest where it meets the glass and gone by the rim's front edge.
 * `amount` is how far the rim stands out, 0 to 1, as the relief has it.
 */
function rimLight(glassZ: number) {
  const rim = relief.rings.find((r) => r.name === 'Screen_Rim')!;
  const front = Math.max(...rim.profile.filter(([grow]) => grow === 0).map(([, z]) => z));
  const [x0, x1] = rim.x;
  const [y0, y1] = rim.y;
  const r = rim.radius;
  const loop: [number, number][] = [];
  const corners = [
    [x1 - r, y1 - r],
    [x0 + r, y1 - r],
    [x0 + r, y0 + r],
    [x1 - r, y0 + r],
  ];
  corners.forEach(([cx, cy], q) => {
    for (let k = 0; k <= 8; k++) {
      const a = ((q + k / 8) * Math.PI) / 2;
      // A hair inside the wall, so it is the strip that is seen and not the wall.
      loop.push([cx + (r - 0.0004) * Math.cos(a), cy + (r - 0.0004) * Math.sin(a)]);
    }
  });
  const positions: number[] = [];
  const colours: number[] = [];
  const steps = 4;
  for (let i = 0; i < loop.length; i++) {
    const a = loop[i];
    const b = loop[(i + 1) % loop.length];
    for (let k = 0; k < steps; k++) {
      const [t0, t1] = [k / steps, (k + 1) / steps];
      // `z` holds 0 to 1 from the glass to the rim's front; the mesh is stretched to the real depth.
      positions.push(a[0], a[1], t0, b[0], b[1], t0, b[0], b[1], t1, a[0], a[1], t0, b[0], b[1], t1, a[0], a[1], t1);
      for (const t of [t0, t0, t1, t0, t1, t1]) {
        const level = Math.exp(-t * 3.2) * (1 - t);
        colours.push(ON_RIM[0] * level, ON_RIM[1] * level, ON_RIM[2] * level);
      }
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3));
  geometry.setAttribute('color', new BufferAttribute(new Float32Array(colours), 3));
  const material = new MeshBasicMaterial({ vertexColors: true, blending: AdditiveBlending, transparent: true, depthWrite: false, side: DoubleSide, fog: false });
  const mesh = new Mesh(geometry, material);
  mesh.name = 'Screen_RimLight';
  mesh.renderOrder = 7;
  mesh.raycast = () => {};
  const place = (amount: number) => {
    const reach = front * amount - glassZ;
    mesh.visible = reach > 0.002;
    mesh.position.z = glassZ;
    mesh.scale.z = Math.max(reach, 1e-4);
  };
  place(1);
  return { mesh, material, place };
}

export interface ScreenGlass {
  material: ShaderMaterial;
  /** The display's light on the inside of its rim. Add it to the machine. */
  rim: Mesh;
  /** How far the rim stands out, 0 to 1. */
  setDepth(amount: number): void;
  /** How bright the panel is and how bright the lamp post, both 0 to 1. */
  setPower(panel: number, lamp: number): void;
  /** Where the eye is in the view the page lays its list over the glass in. */
  setRest(eye: Vector3, view: Matrix4, buffer: Vector2, pitch: number): void;
}

/**
 * The display's material, for the mesh that is its glass. `stencil` is
 * written to every pixel it covers, so the glow of the lamps can be kept off it.
 */
export function screenGlass(mesh: Mesh, dots: Texture, stencil: number): ScreenGlass {
  mesh.updateWorldMatrix(true, false);
  if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
  const box = new Box3().copy(mesh.geometry.boundingBox!).applyMatrix4(mesh.matrixWorld);
  const uniforms = {
    uDots: { value: dots },
    uCount: { value: new Vector2(PANEL.cols, PANEL.rows) },
    uCorner: { value: box.min.clone() },
    uSize: { value: new Vector2(box.max.x - box.min.x, box.max.y - box.min.y) },
    uRest: { value: new Vector3(0, 1, 4) },
    uRestView: { value: new Matrix4() },
    // Left and top edge of the field in the resting view's pixels (from the bottom left), and that view's size.
    uField: { value: new Vector4(0, 0, 1, 1) },
    uPitch: { value: 1 },
    uGlassPx: { value: new Vector2(1, 1) },
    uPower: { value: 0 },
    uLamp: { value: 0 },
    uSeams: { value: new Vector2(SEAMS[0], SEAMS[1]) },
    uDeep: { value: DEEP },
  };
  const material = new ShaderMaterial({
    name: 'VFD_Screen',
    uniforms,
    vertexShader: VERTEX,
    fragmentShader: FRAGMENT,
    fog: false,
    // Drawn after the dust and haze in the air, and over them: a mote
    // crossing the lettering, or the air dimming with the faulty tube,
    // reads as the screen flickering. Things in front of it still hide it.
    transparent: true,
    // Marks its pixels, so the scene can keep the lamps' bloom off them:
    // that spill dipped with the faulty tube and took the lettering with it.
    stencilWrite: true,
    stencilRef: stencil,
    stencilZPass: ReplaceStencilOp,
  });
  const rim = rimLight(box.max.z);
  return {
    material,
    rim: rim.mesh,
    setDepth: rim.place,
    setPower(panel, lamp) {
      uniforms.uPower.value = panel;
      uniforms.uLamp.value = lamp;
      rim.material.color.setScalar(panel);
    },
    setRest(eye, view, buffer, pitch) {
      uniforms.uRest.value.copy(eye);
      uniforms.uRestView.value.copy(view);
      uniforms.uPitch.value = pitch;
      const at = (x: number, y: number) => {
        const v = new Vector3(x, y, box.max.z).applyMatrix4(view);
        return new Vector2(((v.x + 1) / 2) * buffer.x, ((v.y + 1) / 2) * buffer.y);
      };
      const middle = at((box.min.x + box.max.x) / 2, (box.min.y + box.max.y) / 2);
      const left = at(box.min.x, (box.min.y + box.max.y) / 2);
      const right = at(box.max.x, (box.min.y + box.max.y) / 2);
      const low = at((box.min.x + box.max.x) / 2, box.min.y);
      const high = at((box.min.x + box.max.x) / 2, box.max.y);
      uniforms.uGlassPx.value.set(right.x - left.x, high.y - low.y);
      // On whole pixels, so a seam is a row of pixels and not two half rows.
      uniforms.uField.value.set(Math.round(middle.x - (PANEL.cols * pitch) / 2), Math.round(middle.y + (PANEL.rows * pitch) / 2), buffer.x, buffer.y);
    },
  };
}
