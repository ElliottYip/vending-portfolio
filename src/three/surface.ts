import {
  AdditiveBlending,
  BufferAttribute,
  CanvasTexture,
  DataTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  Matrix3,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  RepeatWrapping,
  RGBAFormat,
  UnsignedByteType,
  Vector2,
  Vector3,
  type MeshPhysicalMaterial,
  type Object3D,
} from 'three';
import { seeded, tileFbm } from './desert/noise';

/**
 * Years of use on the machine's surfaces: enamel that is not perfectly flat,
 * fine scratches, dust, sand gathered at the base, paint chipped at the edges
 * and around the pickup bay, brushed metal, a light box that is not evenly
 * lit. Everything is worked out in the shader from where a point sits on the
 * cabinet, so it needs no UVs and no image files; the one small texture is
 * generated here. The screen, the labels and the cans are left alone; the
 * glass only gets dust laid over its corners and bottom edge.
 */

type Kind = 'paint' | 'metal' | 'rubber' | 'light';

interface Finish {
  kind: Kind;
  /** How uneven the surface is. */
  bump: number;
  scratch: number;
  dust: number;
  /** Paint chipped back to primer and steel along the cabinet's edges. */
  chip: number;
  /** Soft mirror of the lamp in the gloss. */
  sheen?: number;
}

const FINISHES: Record<string, Finish> = {
  Lacquer_Orange_FF590D: { kind: 'paint', bump: 0.03, scratch: 0.8, dust: 1, chip: 1, sheen: 0.045 },
  Orange_Reveal: { kind: 'paint', bump: 0.03, scratch: 0.6, dust: 1.2, chip: 0.6 },
  Racing_Livery: { kind: 'paint', bump: 0.03, scratch: 0.7, dust: 1, chip: 0 },
  Carbon_Enamel: { kind: 'paint', bump: 0.035, scratch: 1, dust: 1.3, chip: 0 },
  Graphite_Anodized: { kind: 'metal', bump: 0.03, scratch: 1, dust: 1.2, chip: 0 },
  Brushed_Aluminium: { kind: 'metal', bump: 0.03, scratch: 0.8, dust: 0.9, chip: 0 },
  Chrome_Edge: { kind: 'metal', bump: 0.02, scratch: 0.7, dust: 0.8, chip: 0 },
  Blued_Steel: { kind: 'metal', bump: 0.03, scratch: 0.8, dust: 1, chip: 0 },
  Seal_Charcoal: { kind: 'rubber', bump: 0.05, scratch: 0, dust: 1.5, chip: 0 },
  Marquee_6500K: { kind: 'light', bump: 0, scratch: 0, dust: 0, chip: 0 },
  Diffuser_Ice: { kind: 'light', bump: 0, scratch: 0, dust: 0, chip: 0 },
};

/** Parts that are cloned or moved after loading; their place on the cabinet is not fixed. */
const MOVING = /^(CanTemplate|GuideTemplate|StopTemplate|Button_(Prev|Next|Vend)|Flap_Hinge)$/;

const SIZE = 256;

/**
 * One repeating tile. RG: the slope of the surface (orange peel over a slow
 * wave). B: scratches. A: cloudy noise, used for dust, wear and chips.
 */
function wearTexture() {
  const peel = tileFbm(511, 40, 2, 0.6);
  const wave = tileFbm(512, 5, 2);
  const cloud = tileFbm(513, 5, 5, 0.55);
  const height = new Float32Array(SIZE * SIZE);
  const scratch = new Float32Array(SIZE * SIZE);
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const u = x / SIZE;
      const v = y / SIZE;
      height[y * SIZE + x] = (peel(u, v) - 0.5) * 0.22 + (wave(u, v) - 0.5) * 3;
    }
  }
  // Scratches: mostly along the length of the cabinet, a few at any angle.
  const rand = seeded(514);
  for (let k = 0; k < 46; k++) {
    let x = rand() * SIZE;
    let y = rand() * SIZE;
    const angle = rand() < 0.7 ? (rand() - 0.5) * 0.4 : rand() * Math.PI;
    const bend = (rand() - 0.5) * 0.004;
    const length = 14 + Math.pow(rand(), 2) * 130;
    const depth = 0.3 + rand() * 0.7;
    let a = angle;
    for (let s = 0; s < length * 2; s++) {
      const fade = Math.sin((Math.PI * s) / (length * 2));
      const xi = Math.floor(x);
      const yi = Math.floor(y);
      const fx = x - xi;
      const fy = y - yi;
      for (let oy = 0; oy < 2; oy++) {
        for (let ox = 0; ox < 2; ox++) {
          const w = (ox ? fx : 1 - fx) * (oy ? fy : 1 - fy);
          const i = (((yi + oy) % SIZE) + SIZE) % SIZE * SIZE + ((((xi + ox) % SIZE) + SIZE) % SIZE);
          scratch[i] = Math.max(scratch[i], w * depth * fade);
        }
      }
      a += bend;
      x += Math.cos(a) * 0.5;
      y += Math.sin(a) * 0.5;
    }
  }
  const data = new Uint8Array(SIZE * SIZE * 4);
  const at = (x: number, y: number) => height[((y + SIZE) % SIZE) * SIZE + ((x + SIZE) % SIZE)];
  let steepest = 1e-6;
  const slope = new Float32Array(SIZE * SIZE * 2);
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const i = y * SIZE + x;
      slope[i * 2] = at(x - 1, y) - at(x + 1, y);
      slope[i * 2 + 1] = at(x, y - 1) - at(x, y + 1);
      steepest = Math.max(steepest, Math.abs(slope[i * 2]), Math.abs(slope[i * 2 + 1]));
    }
  }
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const i = y * SIZE + x;
      data[i * 4] = Math.round(127.5 + (127.5 * slope[i * 2]) / steepest);
      data[i * 4 + 1] = Math.round(127.5 + (127.5 * slope[i * 2 + 1]) / steepest);
      data[i * 4 + 2] = Math.round(255 * Math.min(1, scratch[i]));
      data[i * 4 + 3] = Math.round(255 * Math.min(1, Math.max(0, (cloud(x / SIZE, y / SIZE) - 0.5) * 2.2 + 0.5)));
    }
  }
  const texture = new DataTexture(data, SIZE, SIZE, RGBAFormat, UnsignedByteType);
  texture.wrapS = texture.wrapT = RepeatWrapping;
  texture.magFilter = LinearFilter;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  return texture;
}

const DECLARE_VERTEX = /* glsl */ `
attribute vec3 surfP;
attribute vec3 surfN;
varying vec3 vSurfP;
varying vec3 vSurfN;
`;

const DECLARE_FRAGMENT = /* glsl */ `
uniform sampler2D uWear;
uniform vec2 uSurfLight;
varying vec3 vSurfP;
varying vec3 vSurfN;
vec3 surfBump = vec3( 0.0 );
vec3 surfGlow = vec3( 0.0 );
float surfCoat = 1.0;
float surfCoatRough = 0.0;
float surfEmit = 1.0;

// Distance to a rectangle with rounded corners: centre, half size, corner radius.
float surfBox( vec2 p, vec2 c, vec2 h, float r ) {
  vec2 d = abs( p - c ) - h + r;
  return length( max( d, 0.0 ) ) + min( max( d.x, d.y ), 0.0 ) - r;
}

// A trail of grime below y0, fading out over len.
float surfRun( float y, float y0, float len ) {
  float below = y0 - y;
  return smoothstep( 0.0, 0.006, below ) * pow( clamp( 1.0 - below / len, 0.0, 1.0 ), 1.6 );
}
`;

// Metres, in the machine's own space: it stands on y = 0 and its front is z = 0.
// The rectangles are the outer edges of what is mounted on the front: sign,
// window, screen, key panel, pickup bay and the vent under it.
const SURFACE = /* glsl */ `
// Parts without a fixed place on the cabinet carry no position and are left as they are.
if ( dot( vSurfN, vSurfN ) > 0.25 ) {
  vec3 sp = vSurfP;
  vec3 sn = normalize( vSurfN );
  vec3 sa = abs( sn );
  vec2 suv; vec3 su; vec3 sv;
  if ( sa.x > sa.y && sa.x > sa.z ) { suv = sp.zy; su = vec3( 0.0, 0.0, 1.0 ); sv = vec3( 0.0, 1.0, 0.0 ); }
  else if ( sa.y > sa.z ) { suv = sp.xz; su = vec3( 1.0, 0.0, 0.0 ); sv = vec3( 0.0, 0.0, 1.0 ); }
  else { suv = sp.xy; su = vec3( 1.0, 0.0, 0.0 ); sv = vec3( 0.0, 1.0, 0.0 ); }
  vec4 fine = texture2D( uWear, suv * 2.13 + 0.11 );
  vec4 wide = texture2D( uWear, suv * 0.71 + 0.37 );

  #if SURF_KIND == 4
    // The light box: tubes behind the middle, darker towards the ends, a
    // little dust lying along the bottom of the panel.
    float sy = sp.y - 1.79;
    if ( abs( sy ) < 0.12 ) {
      surfEmit = ( 1.0 - 0.3 * smoothstep( 0.2, 0.57, abs( sp.x ) ) )
        * ( 0.86 + 0.2 * exp( - sy * sy / 0.0032 ) )
        * ( 0.9 + 0.2 * wide.a )
        * ( 1.0 - 0.35 * smoothstep( - 0.05, - 0.088, sy ) * ( 0.4 + fine.a ) );
    } else {
      surfEmit = 0.78 + 0.44 * wide.a;
    }
  #else
    float wall = 1.0 - sa.y;
    float front = step( 0.5, sa.z ) * step( - 0.03, sp.z );
    float dSign = max( surfBox( sp.xy, vec2( 0.0, 1.79 ), vec2( 0.582, 0.106 ), 0.09 ), 0.0 );
    float dWin = max( surfBox( sp.xy, vec2( - 0.211, 1.088 ), vec2( 0.372, 0.552 ), 0.07 ), 0.0 );
    float dScr = max( surfBox( sp.xy, vec2( 0.374, 1.247 ), vec2( 0.188, 0.344 ), 0.035 ), 0.0 );
    float dKey = max( surfBox( sp.xy, vec2( 0.374, 0.777 ), vec2( 0.158, 0.087 ), 0.015 ), 0.0 );
    float dBay = max( surfBox( sp.xy, vec2( 0.0, 0.399 ), vec2( 0.515, 0.108 ), 0.02 ), 0.0 );
    float dVent = max( surfBox( sp.xy, vec2( 0.0, 0.189 ), vec2( 0.568, 0.062 ), 0.01 ), 0.0 );
    float dFrame = min( min( dSign, dWin ), min( min( dScr, dKey ), min( dBay, dVent ) ) );

    // Grime that has run down from the bottom of the sign and of each frame,
    // in narrow columns, and from the screws at the edge of the door.
    float column = smoothstep( 0.42, 0.8, texture2D( uWear, vec2( sp.x * 6.3 + 0.11, 0.37 ) ).a * 0.6 + texture2D( uWear, vec2( sp.x * 19.0, 0.71 ) ).a * 0.4 );
    float runs = surfRun( sp.y, 1.686, 0.1 + 0.12 * column ) * step( abs( sp.x ), 0.57 )
      + surfRun( sp.y, 0.538, 0.1 ) * step( abs( sp.x + 0.211 ), 0.36 )
      + surfRun( sp.y, 0.905, 0.11 ) * step( abs( sp.x - 0.374 ), 0.18 )
      + surfRun( sp.y, 0.692, 0.07 ) * step( abs( sp.x - 0.374 ), 0.15 )
      + surfRun( sp.y, 0.293, 0.06 ) * step( abs( sp.x ), 0.5 );
    float fromScrew = abs( abs( sp.x ) - 0.572 );
    float whichSide = step( 0.0, sp.x );
    float screwRuns = 0.0;
    for ( int k = 0; k < 2; k ++ ) {
      float y0 = k == 0 ? 1.606 : 0.526;
      float len = 0.05 + 0.08 * fract( sin( y0 * 91.7 + whichSide * 37.1 ) * 437.5 );
      float width = 0.003 + ( y0 - sp.y ) * 0.035;
      screwRuns += exp( - fromScrew * fromScrew / ( width * width ) ) * surfRun( sp.y, y0 - 0.004, len );
    }
    float grime = front * clamp( column * runs + screwRuns, 0.0, 1.0 );
    // Dirt packed into the join between the paint and whatever is mounted on it.
    float seat = front * exp( - dFrame / 0.006 );
    float seam = front * exp( - dFrame / 0.03 );

    // Where hands and cans go: the pickup bay, the keys and the lock.
    float bay = front * ( 1.0 - smoothstep( 0.0, 0.075, dBay ) );
    float keys = front * ( 1.0 - smoothstep( 0.0, 0.07, dKey ) );
    float lock = front * ( 1.0 - smoothstep( 0.015, 0.06, length( sp.xy - vec2( 0.509, 0.62 ) ) ) );
    float rub = max( max( bay, keys ), lock );

    // Sand and dust gather at the foot of the cabinet and settle on anything level.
    float sand = smoothstep( 0.55, 0.04, sp.y );
    sand *= sand;
    float streak = texture2D( uWear, vec2( suv.x * 2.6, suv.y * 0.11 + 0.2 ) ).a;
    float dust = SURF_DUST * ( 0.015 + 0.11 * smoothstep( 0.5, 0.85, wide.a ) + 0.1 * wall * smoothstep( 0.5, 0.85, streak ) )
      + sand * ( 0.2 + 0.6 * fine.a ) * min( SURF_DUST, 1.2 )
      + 0.5 * smoothstep( 0.55, 0.95, sn.y );
    // Wiped off where the machine is touched, caught where it is not.
    dust = dust * ( 1.0 - 0.6 * rub ) + 0.4 * grime + seam * 0.14 * ( 0.3 + wide.a );
    dust = clamp( dust, 0.0, 1.0 );

    float cross = texture2D( uWear, mat2( 0.6, 0.8, - 0.8, 0.6 ) * suv * 3.3 ).b;
    float scratch = clamp( ( max( fine.b, wide.b * 0.5 ) * ( 0.5 + 0.9 * rub ) + cross * rub * 0.3 ) * SURF_SCRATCH, 0.0, 1.0 );

    #if SURF_KIND == 1
      // Chips: small, only along an outside edge of the cabinet or the rim of
      // the bay, mostly low down, and bunched where a slow noise says so.
      vec4 away = abs( vec4( 0.63 - abs( sp.x ), sp.z, sp.y - 0.076, sp.z + 0.75 ) );
      vec2 lo = min( away.xy, away.zw );
      vec2 hi = max( away.xy, away.zw );
      float second = min( max( lo.x, lo.y ), min( hi.x, hi.y ) );
      float edge = ( 1.0 - smoothstep( 0.0, 0.024, second ) ) * mix( 0.3, 1.0, smoothstep( 1.3, 0.15, sp.y ) );
      edge = max( edge, front * ( 1.0 - smoothstep( 0.0, 0.02, dBay ) ) * mix( 0.45, 0.9, smoothstep( 0.42, 0.3, sp.y ) ) );
      float chipNoise = texture2D( uWear, suv * 4.37 + 0.19 ).a;
      // Two slow fields decide where the damage is: a stretch of edge has a
      // run of chips or, more often, none.
      float bunch = smoothstep( 0.52, 0.7, texture2D( uWear, suv * 0.53 + 0.61 ).a * 0.55 + texture2D( uWear, suv.yx * 1.37 + 0.23 ).a * 0.45 );
      float worn = ( chipNoise * 0.7 + fine.a * 0.3 + edge * 0.3 + bunch * 0.3 - 0.26 ) * smoothstep( 0.0, 0.2, edge ) * SURF_CHIP;
      float thin = smoothstep( 0.6, 0.66, worn );
      float primer = smoothstep( 0.68, 0.695, worn );
      float steel = smoothstep( 0.75, 0.765, worn );
      float rust = steel * smoothstep( 0.4, 0.62, wide.a + ( fine.a - 0.5 ) * 0.5 );

      // Paint that is handled every day is thinner, paler and polished.
      diffuseColor.rgb = mix( diffuseColor.rgb, diffuseColor.rgb * 1.15 + 0.008, rub * ( 0.15 + 0.4 * wide.a ) );
      diffuseColor.rgb *= 1.0 - 0.5 * seat;
      // Layers, outermost first: paint worn matt, primer, steel, rust.
      diffuseColor.rgb = mix( diffuseColor.rgb, diffuseColor.rgb * 0.75 + vec3( 0.05, 0.03, 0.02 ), thin );
      diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.36, 0.33, 0.29 ), primer );
      diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.2, 0.2, 0.21 ), steel );
      diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.19, 0.065, 0.02 ), rust );
      roughnessFactor = mix( roughnessFactor, 0.85, max( thin * 0.5, primer ) );
      roughnessFactor = mix( roughnessFactor, mix( 0.45, 0.95, rust ), steel );
      metalnessFactor = mix( metalnessFactor, 0.0, primer );
      metalnessFactor = mix( metalnessFactor, 0.8 * ( 1.0 - rust ), steel );
      surfCoat *= ( 1.0 - 0.6 * thin ) * ( 1.0 - primer );
      dust *= 1.0 - 0.6 * steel;
      // A scratch goes through the gloss and shows a paler line.
      diffuseColor.rgb = mix( diffuseColor.rgb, diffuseColor.rgb * 1.5 + 0.015, scratch * 0.25 * ( 1.0 - primer ) );

      // What is left of a sticker on the right-hand side: torn paper, and the
      // dull square of glue where the rest was.
      vec2 tag = mat2( 0.998, - 0.06, 0.06, 0.998 ) * ( sp.zy - vec2( - 0.43, 0.66 ) );
      float inTag = step( 0.5, sa.x ) * step( 0.0, sp.x ) * ( 1.0 - smoothstep( - 0.004, 0.0, surfBox( tag, vec2( 0.0 ), vec2( 0.052, 0.034 ), 0.004 ) + ( chipNoise - 0.5 ) * 0.006 ) );
      float paper = inTag * smoothstep( 0.52, 0.6, chipNoise * 0.6 + fine.a * 0.25 + 0.5 * smoothstep( 0.01, 0.05, abs( tag.x + 0.01 ) ) * step( tag.y, 0.01 ) );
      diffuseColor.rgb = mix( diffuseColor.rgb, diffuseColor.rgb * 0.62 + vec3( 0.05, 0.042, 0.032 ), inTag );
      diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.4, 0.37, 0.3 ) * ( 0.75 + 0.5 * fine.a ), paper );
      roughnessFactor = mix( roughnessFactor, 0.92, inTag );
      surfCoat *= 1.0 - inTag;
    #elif SURF_KIND == 2
      // Brushed along its length, and never quite one tone.
      float brushed = texture2D( uWear, vec2( suv.x * 0.13, suv.y * 5.0 ) ).a;
      roughnessFactor += ( brushed - 0.5 ) * 0.4 + ( wide.a - 0.5 ) * 0.25;
      diffuseColor.rgb *= 0.8 + 0.4 * wide.a;
      diffuseColor.rgb = mix( diffuseColor.rgb, diffuseColor.rgb * 1.4 + 0.02, scratch * 0.4 );
    #endif

    roughnessFactor += scratch * 0.3 + 0.12 * smoothstep( 0.3, 0.75, wide.a ) - 0.08 * rub;
    diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.3, 0.25, 0.19 ), dust * 0.7 );
    roughnessFactor = clamp( mix( roughnessFactor, 0.94, dust ), 0.06, 1.0 );
    metalnessFactor *= 1.0 - 0.8 * dust;
    surfCoat *= 1.0 - 0.9 * dust;
    surfCoatRough = scratch * 0.5 + 0.3 * dust + 0.2 * smoothstep( 0.3, 0.75, wide.a ) * ( 1.0 - rub );
    vec2 wave = wide.rg * 2.0 - 1.0;
    vec2 lean = ( fine.rg * 2.0 - 1.0 ) + wave * 0.7;
    surfBump = ( su * lean.x + sv * lean.y ) * SURF_BUMP;

    // The lamp post out of frame, mirrored in gloss that is not quite flat:
    // a soft sheen that swells and thins with the panel.
    vec3 toEye = normalize( cameraPosition - sp );
    vec3 swell = normalize( sn + ( su * wave.x + sv * wave.y ) * SURF_BUMP * 3.2 );
    float sheen = pow( max( dot( swell, normalize( vec3( 0.235, 0.38, 0.9 ) + toEye ) ), 0.0 ), 90.0 );
    surfGlow = vec3( 1.0, 0.93, 0.86 ) * sheen * SURF_SHEEN * uSurfLight.x * surfCoat * ( 1.0 + rub );

    // The machine's own lamps on its own front: the sign leaks down the
    // paint, the tubes and the screen edge their frames. Scratches and bare
    // patches catch it, dust does not.
    float catchLight = ( 0.45 + 0.9 * wide.a + 0.8 * scratch ) * ( 1.0 - 0.6 * dust );
    vec3 leak = vec3( 1.0, 0.96, 0.88 ) * uSurfLight.x * ( 0.3 * exp( - dSign / 0.02 ) + 0.13 * step( sp.y, 1.79 ) * exp( - dSign / 0.1 ) * ( 0.4 + 1.2 * column ) );
    leak += vec3( 0.72, 0.93, 1.0 ) * uSurfLight.y * ( 0.3 * exp( - dWin / 0.022 ) + 0.05 * exp( - dWin / 0.09 ) );
    leak += vec3( 0.25, 0.8, 0.9 ) * uSurfLight.x * 0.18 * exp( - dScr / 0.03 );
    leak += vec3( 0.72, 0.93, 1.0 ) * uSurfLight.x * 0.2 * exp( - dBay / 0.02 );
    surfGlow += leak * front * catchLight * ( diffuseColor.rgb * 0.5 + 0.03 ) * SURF_LEAK;
  #endif
}
`;

/**
 * What has settled on the window: dust in the four corners and along the
 * bottom, where a cloth does not reach. The middle of the pane is kept
 * clean. Light only, on a clear ground, drawn over the pane. Fainter than the
 * reflections already on the glass.
 */
function glassGrime() {
  const width = 512;
  const height = 640;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const c = canvas.getContext('2d')!;
  const image = c.createImageData(width, height);
  const cloud = tileFbm(521, 4, 5, 0.55);
  const grain = seeded(522);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const u = x / width;
      const v = y / height;
      // Distance in from the nearest side, and up from the bottom, as shares of the pane.
      const side = Math.min(u, 1 - u);
      const end = Math.min(v, 1 - v);
      const corner = Math.exp(-(side * side + end * end * 1.5) / 0.012);
      const sill = Math.exp(-(1 - v) / 0.045) * 0.8;
      const rim = Math.exp(-Math.min(side, end) / 0.012) * 0.25;
      const n = cloud(u, v * 1.25);
      const dust = Math.min(1, (corner + sill + rim) * (0.35 + 1.1 * n) + 0.012) * (0.75 + 0.25 * grain());
      const i = (y * width + x) * 4;
      image.data[i] = 205;
      image.data[i + 1] = 198;
      image.data[i + 2] = 182;
      image.data[i + 3] = Math.round(255 * Math.min(1, dust * 0.42));
    }
  }
  c.putImageData(image, 0, 0);
  // To add light where alpha is, the picture has to be on black.
  c.globalCompositeOperation = 'destination-over';
  c.fillStyle = '#000';
  c.fillRect(0, 0, width, height);
  const texture = new CanvasTexture(canvas);
  // The pane's UVs come from the model file, which counts rows from the top.
  texture.flipY = false;
  return texture;
}

/** Lays the dust over the window glass. Returns its material, or null without a pane. */
function addGlassGrime(model: Object3D) {
  const glass = model.getObjectByName('Glass') as Mesh | undefined;
  if (!glass?.isMesh || !glass.geometry.getAttribute('uv')) return null;
  const material = new MeshBasicMaterial({ map: glassGrime(), transparent: true, opacity: 0, blending: AdditiveBlending, depthWrite: false, fog: false });
  const grime = new Mesh(glass.geometry, material);
  // After the pane and the reflections on it.
  grime.renderOrder = 7;
  glass.add(grime);
  return material;
}


const KINDS: Record<Kind, number> = { paint: 1, metal: 2, rubber: 3, light: 4 };

function patch(material: MeshPhysicalMaterial, finish: Finish, wear: { value: DataTexture }, light: { value: Vector2 }) {
  const before = material.onBeforeCompile;
  const key = material.customProgramCacheKey();
  const f = (n: number) => n.toFixed(3);
  material.onBeforeCompile = (shader, renderer) => {
    before.call(material, shader, renderer);
    shader.uniforms.uWear = wear;
    shader.uniforms.uSurfLight = light;
    shader.defines = {
      ...shader.defines,
      SURF_KIND: KINDS[finish.kind],
      SURF_BUMP: f(finish.bump),
      SURF_SCRATCH: f(finish.scratch),
      SURF_DUST: f(finish.dust),
      SURF_CHIP: f(finish.chip),
      SURF_SHEEN: f(finish.sheen ?? 0.015),
      SURF_LEAK: f(finish.kind === 'paint' ? 1 : 0.5),
    };
    const after = (source: string, chunk: string, code: string) => {
      const include = `#include <${chunk}>`;
      if (import.meta.env.DEV && !source.includes(include)) console.warn(`surface: <${chunk}> not found`);
      return source.replace(include, `${include}\n${code}`);
    };
    shader.vertexShader = after(after(shader.vertexShader, 'common', DECLARE_VERTEX), 'begin_vertex', 'vSurfP = surfP;\nvSurfN = surfN;');
    let fragment = after(shader.fragmentShader, 'common', DECLARE_FRAGMENT);
    fragment = after(fragment, 'metalnessmap_fragment', SURFACE);
    if (finish.kind === 'light') {
      fragment = after(fragment, 'emissivemap_fragment', 'totalEmissiveRadiance *= surfEmit;');
    } else {
      // The machine stands square in the world, so its own axes are the world's.
      fragment = after(fragment, 'normal_fragment_maps', 'normal = normalize( normal + mat3( viewMatrix ) * surfBump );');
      fragment = after(fragment, 'emissivemap_fragment', 'totalEmissiveRadiance += surfGlow;');
      fragment = after(
        fragment,
        'clearcoat_normal_fragment_maps',
        '#ifdef USE_CLEARCOAT\n  clearcoatNormal = normalize( clearcoatNormal + mat3( viewMatrix ) * surfBump * 0.7 );\n#endif',
      );
      fragment = after(
        fragment,
        'lights_physical_fragment',
        '#ifdef USE_CLEARCOAT\n  material.clearcoat *= surfCoat;\n  material.clearcoatRoughness = clamp( material.clearcoatRoughness + surfCoatRough, 0.0525, 1.0 );\n#endif',
      );
    }
    shader.fragmentShader = fragment;
  };
  material.customProgramCacheKey = () => `${key}|surface:${finish.kind}:${finish.bump}:${finish.scratch}:${finish.dust}:${finish.chip}:${finish.sheen ?? 0}`;
  material.needsUpdate = true;
}

/**
 * Gives the machine's fixed parts their worn finish. Call once, after the
 * static parts have been merged and the materials set up. The machine tells
 * it how bright its lamps are, so their light on the paint dims with them.
 */
export function applySurface(model: Object3D) {
  const wear = { value: wearTexture() };
  const light = { value: new Vector2(1, 1) };
  model.updateWorldMatrix(true, true);
  const inverse = new Matrix4().copy(model.matrixWorld).invert();
  const local = new Matrix4();
  const turn = new Matrix3();
  const v = new Vector3();
  const patched = new Set<MeshPhysicalMaterial>();
  const visit = (o: Object3D) => {
    if (MOVING.test(o.name)) return;
    const mesh = o as Mesh;
    const material = mesh.material as MeshPhysicalMaterial | undefined;
    const finish = mesh.isMesh && material && !Array.isArray(material) ? FINISHES[material.name] : undefined;
    if (finish && material) {
      const g = mesh.geometry;
      const position = g.getAttribute('position');
      const normal = g.getAttribute('normal');
      if (position && normal && !g.getAttribute('surfP')) {
        local.multiplyMatrices(inverse, mesh.matrixWorld);
        turn.getNormalMatrix(local);
        const p = new Float32Array(position.count * 3);
        const n = new Float32Array(position.count * 3);
        for (let i = 0; i < position.count; i++) {
          v.fromBufferAttribute(position, i).applyMatrix4(local).toArray(p, i * 3);
          v.fromBufferAttribute(normal, i).applyMatrix3(turn).normalize().toArray(n, i * 3);
        }
        g.setAttribute('surfP', new BufferAttribute(p, 3));
        g.setAttribute('surfN', new BufferAttribute(n, 3));
      }
      if (!patched.has(material)) {
        patched.add(material);
        patch(material, finish, wear, light);
      }
    }
    o.children.forEach(visit);
  };
  model.children.forEach(visit);
  const grime = addGlassGrime(model);
  return {
    /** How bright the machine is: everything it emits, and its tubes. Both 0 to 1. */
    setLight(power: number, tubes: number) {
      light.value.set(power, tubes);
      // Dust on glass shows by the light behind it.
      if (grime) grime.opacity = 0.1 + 0.3 * tubes;
    },
  };
}
