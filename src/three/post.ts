import {
  Color,
  CustomBlending,
  EqualStencilFunc,
  HalfFloatType,
  Mesh,
  MeshBasicMaterial,
  OneFactor,
  RawShaderMaterial,
  Vector2,
  WebGLRenderTarget,
  ZeroFactor,
  type Camera,
  type Scene,
  type WebGLRenderer,
} from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';

const ACROSS = new Vector2(1, 0);
const DOWN = new Vector2(0, 1);

/**
 * The picture after the scene is drawn: the lamps' glow, tone mapping, and the
 * step to the display's colours.
 *
 * The scene is drawn once into a multisampled target. The glow is worked out
 * from that at half size and added in the same pass that writes the canvas,
 * so the large target is filled and resolved once per frame, not twice.
 *
 * The glow stays off the machine's screen. The screen marks its pixels in the
 * stencil; `maskFor` gives a twin of it that is drawn last and sets alpha to 0
 * on exactly those samples. Everywhere else alpha is 1, so after the resolve
 * alpha is the share of each pixel that takes the glow.
 *
 * All of that needs a graphics card that can draw into a half-float picture.
 * Where it cannot (`supported`), there is no target and no glow: the scene is
 * drawn straight to the canvas, which is plainer but is a picture, where the
 * other way would be a black rectangle.
 */
export class Post {
  /** Where the scene is drawn before the glow is added. Null where that is not possible. */
  readonly target: WebGLRenderTarget | null;
  private bloom!: UnrealBloomPass;
  private quad = new FullScreenQuad();
  private output!: RawShaderMaterial;
  private black = new Color(0, 0, 0);
  private was = new Color();

  constructor(
    private renderer: WebGLRenderer,
    private scene: Scene,
    private camera: Camera,
    strength: number,
    radius: number,
    threshold: number,
  ) {
    this.target = Post.supported(renderer) ? new WebGLRenderTarget(1, 1, { type: HalfFloatType, samples: 4, stencilBuffer: true }) : null;
    if (!this.target) return;
    // Nothing reads the depth or the stencil after the scene is drawn.
    this.target.resolveDepthBuffer = false;
    this.target.resolveStencilBuffer = false;
    this.bloom = new UnrealBloomPass(new Vector2(2, 2), strength, radius, threshold);
    this.output = new RawShaderMaterial({
      uniforms: { tScene: { value: this.target.texture }, tGlow: { value: null }, toneMappingExposure: { value: 1 } },
      depthTest: false,
      depthWrite: false,
      vertexShader: /* glsl */ `
        precision highp float;
        uniform mat4 modelViewMatrix;
        uniform mat4 projectionMatrix;
        attribute vec3 position;
        attribute vec2 uv;
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );
        }`,
      fragmentShader: /* glsl */ `
        precision highp float;
        uniform sampler2D tScene;
        uniform sampler2D tGlow;
        #include <tonemapping_pars_fragment>
        #include <colorspace_pars_fragment>
        varying vec2 vUv;
        void main() {
          vec4 scene = texture2D( tScene, vUv );
          vec3 glow = texture2D( tGlow, vUv ).rgb;
          vec3 c = scene.rgb + glow * clamp( scene.a, 0.0, 1.0 );
          c = ACESFilmicToneMapping( c );
          gl_FragColor = sRGBTransferOETF( vec4( c, 1.0 ) );
        }`,
    });
  }

  /** True where there is no glow pass and the scene goes straight to the canvas. */
  get plain() {
    return !this.target;
  }

  /**
   * Whether this graphics card can draw into the kind of picture used here:
   * half-float colour, multisampled, with a stencil. The extension says so,
   * and the driver is asked to confirm with a small one, because a target it
   * will not complete draws nothing and reports nothing.
   */
  static supported(renderer: WebGLRenderer) {
    const extensions = renderer.extensions;
    if (!extensions.has('EXT_color_buffer_float') && !extensions.has('EXT_color_buffer_half_float')) return false;
    const probe = new WebGLRenderTarget(4, 4, { type: HalfFloatType, samples: 4, stencilBuffer: true });
    try {
      renderer.setRenderTarget(probe);
      const gl = renderer.getContext();
      return gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
    } catch {
      return false;
    } finally {
      renderer.setRenderTarget(null);
      probe.dispose();
    }
  }

  /**
   * A twin of the screen's mesh. Add it to the screen, so it moves and hides
   * with it. `stencil` is the value the screen writes.
   */
  static maskFor(screen: Mesh, stencil: number) {
    const material = new MeshBasicMaterial({
      transparent: true,
      depthTest: false,
      depthWrite: false,
      fog: false,
      toneMapped: false,
      // Colour is left as it is; alpha becomes 0.
      blending: CustomBlending,
      blendSrc: ZeroFactor,
      blendDst: OneFactor,
      blendSrcAlpha: ZeroFactor,
      blendDstAlpha: ZeroFactor,
      stencilWrite: true,
      stencilFunc: EqualStencilFunc,
      stencilRef: stencil,
    });
    const mask = new Mesh(screen.geometry, material);
    mask.name = 'Screen_Mask';
    // After everything else, whatever is added to the scene later.
    mask.renderOrder = 1000;
    mask.raycast = () => {};
    return mask;
  }

  /** `width` and `height` in device pixels. */
  setSize(width: number, height: number) {
    if (!this.target) return;
    this.target.setSize(width, height);
    this.bloom.setSize(width, height);
  }

  render() {
    const renderer = this.renderer;
    renderer.setRenderTarget(this.target);
    renderer.render(this.scene, this.camera);
    if (!this.target) return;

    // The glow, as three's bloom pass makes it, without its last step of
    // laying the result back over the large target.
    const bloom = this.bloom;
    const quad = this.quad;
    const alpha = renderer.getClearAlpha();
    renderer.getClearColor(this.was);
    renderer.setClearColor(this.black, 0);
    const pass = (material: typeof quad.material, to: WebGLRenderTarget | null) => {
      quad.material = material;
      renderer.setRenderTarget(to);
      renderer.clear();
      quad.render(renderer);
    };
    const highPass = bloom.materialHighPassFilter.uniforms;
    highPass.tDiffuse.value = this.target.texture;
    highPass.luminosityThreshold.value = bloom.threshold;
    pass(bloom.materialHighPassFilter, bloom.renderTargetBright);
    let from = bloom.renderTargetBright;
    for (let i = 0; i < bloom.nMips; i++) {
      const blur = bloom.separableBlurMaterials[i];
      blur.uniforms.colorTexture.value = from.texture;
      blur.uniforms.direction.value = ACROSS;
      pass(blur, bloom.renderTargetsHorizontal[i]);
      blur.uniforms.colorTexture.value = bloom.renderTargetsHorizontal[i].texture;
      blur.uniforms.direction.value = DOWN;
      pass(blur, bloom.renderTargetsVertical[i]);
      from = bloom.renderTargetsVertical[i];
    }
    const composite = bloom.compositeMaterial;
    composite.uniforms.bloomStrength.value = bloom.strength;
    composite.uniforms.bloomRadius.value = bloom.radius;
    composite.uniforms.bloomTintColors.value = bloom.bloomTintColors;
    pass(composite, bloom.renderTargetsHorizontal[0]);

    this.output.uniforms.tGlow.value = bloom.renderTargetsHorizontal[0].texture;
    this.output.uniforms.toneMappingExposure.value = renderer.toneMappingExposure;
    pass(this.output, null);
    renderer.setClearColor(this.was, alpha);
  }
}
