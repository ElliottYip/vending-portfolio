import { BackSide, Color, Mesh, ShaderMaterial, SphereGeometry, Vector2, type Texture } from 'three';

/**
 * Night sky: close to black, a thin band of cold blue on the horizon, a few
 * stars, a veil of cloud that drifts, and a faint warm smudge where a town is,
 * a long way off. Dithered, because a dark gradient bands in 8 bits.
 */
/**
 * `back` is how the far country is drawn (see `Pose.zoom`): x enlarges it
 * about the horizon, y slides it across. At (1, 0) the sky is drawn plainly.
 */
/**
 * The sky is drawn after the machine and the sand, not before them, and at
 * the very back of the depth range: where something stands in front of it, it
 * is not worked out at all. That is most of the picture. It writes no depth
 * and nothing is behind it, so the picture is the same as if it came first.
 * The far ranges follow it in the same way (ranges.ts).
 */
export const SKY_ORDER = 3;

export function makeSky(noise: Texture, time: { value: number }, clouds: boolean, back: { value: Vector2 }, pitch: { value: number }) {
  const material = new ShaderMaterial({
    uniforms: {
      uNoise: { value: noise },
      uBack: back,
      uPitch: pitch,
      uTime: time,
      uTop: { value: new Color(0.00035, 0.0006, 0.0022) },
      uHorizon: { value: new Color(0.0052, 0.019, 0.07) },
      uBelow: { value: new Color(0.0006, 0.0012, 0.004) },
      // Azimuth of the town, from the direction the machine's back faces, and its spread.
      uTown: { value: new Vector2(-0.3, 0.055) },
      uTownColor: { value: new Color(0.022, 0.011, 0.004) },
    },
    defines: clouds ? { DESERT_CLOUDS: '' } : {},
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      varying vec3 vSeen;
      void main() {
        vDir = position;
        vSeen = mat3(modelViewMatrix) * position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        // As far as anything can be: see SKY_ORDER.
        gl_Position.z = gl_Position.w;
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vDir;
      varying vec3 vSeen;
      uniform vec2 uBack;
      uniform float uPitch;
      uniform sampler2D uNoise;
      uniform float uTime;
      uniform vec3 uTop;
      uniform vec3 uHorizon;
      uniform vec3 uBelow;
      uniform vec2 uTown;
      uniform vec3 uTownColor;

      float hash(vec2 p) {
        vec3 q = fract(vec3(p.xyx) * 0.1031);
        q += dot(q, q.yzx + 33.33);
        return fract((q.x + q.y) * q.z);
      }

      void main() {
        vec3 dir = normalize(vDir);
        if (uBack.x != 1.0 || uBack.y != 0.0) {
          // The sky as a longer lens would show it: the same band of light on the horizon, whatever lens the machine is seen through.
          if (uPitch == 0.0) {
            vec2 seen = vSeen.xy / max(-vSeen.z, 0.0001);
            dir = normalize(vec3((seen.x + uBack.y) * uBack.x, seen.y * uBack.x, -1.0) * mat3(viewMatrix));
          } else {
            // An eye that looks up or down: the enlarging is about the horizon, so it is done as a level eye would see it.
            float cp = cos(uPitch);
            float sp = sin(uPitch);
            vec3 level = vec3(vSeen.x, vSeen.y * cp - vSeen.z * sp, vSeen.y * sp + vSeen.z * cp);
            vec2 seen = level.xy / max(-level.z, 0.0001);
            vec3 far = vec3((seen.x + uBack.y) * uBack.x, seen.y * uBack.x, -1.0);
            dir = normalize(vec3(far.x, far.y * cp + far.z * sp, -far.y * sp + far.z * cp) * mat3(viewMatrix));
          }
        }
        float h = dir.y;
        float up = max(h, 0.0);
        vec3 c = mix(uTop, uHorizon, exp(-up * 15.0));
        float azimuth = atan(dir.x, -dir.z);

        // The town: light that has climbed a degree or two into the haze.
        float town = exp(-pow((azimuth - uTown.x) / uTown.y, 2.0)) * exp(-up * 60.0);
        c += uTownColor * town;

        float veil = 0.0;
        #ifdef DESERT_CLOUDS
          // One thin layer far overhead, seen edge on near the horizon.
          vec2 cuv = dir.xz / (up + 0.09) * 0.045;
          float a = texture2D(uNoise, cuv + vec2(uTime * 0.0011, uTime * 0.0004)).r;
          float b = texture2D(uNoise, cuv * 2.3 - vec2(uTime * 0.0007, 0.0)).g;
          veil = smoothstep(0.5, 0.82, a * 0.65 + b * 0.5) * smoothstep(0.0, 0.035, up) * exp(-up * 5.0);
          c += (uHorizon * 0.55 + uTownColor * town * 2.0) * veil;
        #endif

        // Stars: at most one per cell of the sky, most cells empty.
        vec2 sp = vec2(azimuth, asin(clamp(h, -1.0, 1.0))) * 105.0;
        vec2 cell = floor(sp);
        float pick = hash(cell);
        vec2 at = fract(sp) - 0.5 - (vec2(hash(cell + 7.1), hash(cell + 3.7)) - 0.5) * 0.6;
        float star = step(0.986, pick) * smoothstep(0.1, 0.0, length(at)) * (0.25 + 0.75 * hash(cell + 11.3));
        c += vec3(0.75, 0.85, 1.0) * star * 0.05 * smoothstep(0.012, 0.07, up) * (1.0 - veil);

        c = mix(c, uBelow, smoothstep(0.0, -0.03, h));

        // Dither in roughly display-referred units, half a step either way.
        float n = hash(gl_FragCoord.xy) + hash(gl_FragCoord.xy + 17.3) - 1.0;
        vec3 s = sqrt(max(c, 0.0)) + n * (0.9 / 255.0);
        c = s * s;

        gl_FragColor = vec4(c, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
    side: BackSide,
    depthWrite: false,
    fog: false,
  });
  const sky = new Mesh(new SphereGeometry(900, 32, 16), material);
  sky.renderOrder = SKY_ORDER;
  sky.frustumCulled = false;
  return sky;
}
