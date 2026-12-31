import {
  Group,
  ACESFilmicToneMapping,
  PerspectiveCamera,
  Raycaster,
  Scene,
  Vector2,
  Vector3,
  WebGLRenderer,
  type FogExp2,
  type Material,
  type Mesh,
  type MeshPhysicalMaterial,
  type Object3D,
  type Texture,
  type WebGLRenderTarget,
  Matrix4,
} from 'three';
import type { Project } from '../content';
import { Animator, damp, reducedMotion } from '../motion';
import { dotPitch } from '../order';
import { BOX, applyPose, frontFrame, input, insets, makePose, walkPose } from './camera';
import { Hand, HAND_LAYER } from './hand';
import { letGo } from './loaders';
import { Machine, SCREEN_STENCIL, SCREEN_X, type Pick } from './machine';
import { Post } from './post';
import { Sign, signCanSet } from './sign';
import { t as strings } from '../content';
import { cancelOpening, playOpening, prepareOpening, type OpeningStage } from './opening';
import type { ScreenState } from './screen';

import { buildWorld, makeEnvironment, type World } from './world';

export type { Origin, Rect } from './hand';
export type { Pick } from './machine';

export type View = 'vending' | 'collection';

export interface SceneEvents {
  /** A can, a physical button or the screen was clicked. */
  pick(pick: Pick): void;
  /** A click that landed on nothing. */
  miss(): void;
  /** The pointer is on the can with this index, or on none (-1). Sent with every move, and where the pointer is. */
  point(index: number, x: number, y: number): void;
  /** The graphics card took the picture away. Nothing can be drawn until `contextRestored`. */
  contextLost?(): void;
  contextRestored?(): void;
}

/** Share of the full pixel ratio drawn at each step down for a slow device. */
const FINENESS = [1, 0.75, 0.5625];

// Addresses that change with the files' contents. See config/boot-plugin.ts.
const MODEL = __MODELS__;

/**
 * One renderer for every mode. It draws only when something changed and stops
 * completely while the canvas is hidden or the page is in the background.
 */
export class Scene3D {
  readonly animator = new Animator();
  readonly camera = new PerspectiveCamera(22, 1, 0.05, 2000);
  readonly size = { width: 1, height: 1 };
  readonly hand: Hand;
  readonly canUrl = MODEL.can;
  machine: Machine | null = null;
  private renderer: WebGLRenderer;
  private composer: Post;
  private scene = new Scene();
  /** What the night sky was drawn into for the surfaces to mirror. `scene.environment` is its texture. */
  private sky: WebGLRenderTarget;
  private world: World;
  private last = 0;
  private raycaster = new Raycaster();
  private pointer = new Vector2();
  private frame = 0;
  private running = false;
  private dirty = 2;
  /** Frames are not drawn while this is above 0: the canvas keeps the picture it has. */
  private held = 0;
  private drawn = false;
  /** One frame is due whatever else holds: the canvas lost its picture. */
  private owed = false;
  /** The graphics context is gone. Time goes on, so nothing waits forever, but nothing is drawn. */
  private lost = false;
  /** How many times the graphics card has been given back. A machine that was loading meanwhile catches up when it arrives. */
  private restores = 0;
  private view: View = 'vending';
  /** Where the walk is, and where the page's scroll position says it should be. */
  private approach = 0;
  private stage: OpeningStage;
  private approachTarget = 0;
  private screenState: ScreenState = { layout: 'list', current: -1, hover: -1, scroll: 0, on: false };
  private machineLoading: Promise<void> | null = null;
  private down: { x: number; y: number } | null = null;
  private safeTop = document.createElement('div');
  /** What is held in front of the lens hangs from this, not from the camera itself: see applyPose. */
  readonly mount = new Group();
  private pose = makePose();
  private poseB = makePose();
  /** Set false to ignore clicks on the machine, e.g. while a can is in hand. */
  interactive = true;

  constructor(
    private canvas: HTMLCanvasElement,
    private projects: Project[],
    private events: SceneEvents,
  ) {
    const renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
    renderer.setClearColor(0x000000, 0);
    renderer.toneMapping = ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    // Reading the driver's notes on every shader stops the page each time. Development only.
    renderer.debug.checkShaderErrors = import.meta.env.DEV;
    this.renderer = renderer;

    this.sky = makeEnvironment(renderer);
    this.scene.environment = this.sky.texture;
    this.scene.environmentIntensity = 0.55;
    this.mount.matrixAutoUpdate = false;
    this.camera.add(this.mount);
    this.scene.add(this.camera);
    this.world = buildWorld(this.scene);

    // The glow of the lamps is laid over everything but the screen: its
    // lettering must not move with the faulty tube. See Post.
    this.composer = new Post(renderer, this.scene, this.camera, 0.2, 0.55, 1.1);

    this.hand = new Hand(this);
    // As tall as the notch or status bar over the top of the page, and as wide as the one at its left; 0 without.
    this.safeTop.style.cssText = 'position:fixed;top:0;left:0;width:env(safe-area-inset-left,0px);height:env(safe-area-inset-top,0px);visibility:hidden;pointer-events:none';
    canvas.after(this.safeTop);
    this.resize();

    // The opening switches the sign beside the walk on; without a sign it has nothing to wait for.
    this.stage = {
      light: (catching) => {
        this.sign?.start(catching, reducedMotion());
        this.invalidate();
        return this.sign?.lit ?? Promise.resolve();
      },
    };
    walkPose(this.approach, this.size.width, this.size.height, this.pose, this.sign?.aside ?? 0);
    prepareOpening();
    // The first frame waits for the desert's textures and for its shaders,
    // both of which are made without stopping the page.
    this.held++;
    void this.world.ready
      .then(() => this.warm())
      .then(() => {
        this.held--;
        this.invalidate();
      });
    // `?probe` hands the scene to measuring scripts. Nothing on the page uses it.
    if (import.meta.env.DEV || location.search.includes('probe')) (window as any).__scene = this;
    void this.nextFrame().then(() => performance.mark('hp:frame'));

    canvas.addEventListener('pointermove', (e) => this.onMove(e));
    canvas.addEventListener('pointerleave', (e) => this.events.point(-1, e.clientX, e.clientY));
    canvas.addEventListener('pointerdown', (e) => (this.down = { x: e.clientX, y: e.clientY }));
    canvas.addEventListener('pointerup', (e) => this.onUp(e));
    canvas.addEventListener('webglcontextlost', (e) => {
      // Asks the browser to give the context back when it can.
      e.preventDefault();
      this.lost = true;
      this.events.contextLost?.();
    });
    canvas.addEventListener('webglcontextrestored', () => this.onRestored());
    document.addEventListener('visibilitychange', () => this.syncLoop());
  }

  /**
   * The context is back, empty. three.js sends its own textures and shaders
   * again as they are next used. The sky the surfaces mirror was drawn on the
   * graphics card and has no copy, so it is drawn again here.
   */
  private onRestored() {
    this.lost = false;
    this.restores++;
    const old = this.sky;
    const sky = (this.sky = makeEnvironment(this.renderer));
    // The same for what the cans mirror of the inside of the cabinet.
    const fresh = this.machine?.restoreLight(this.renderer) ?? new Map<Texture, Texture>();
    fresh.set(old.texture, sky.texture);
    this.scene.traverse((o) => {
      const material = (o as Mesh).material as (Material & { envMap?: Texture | null }) | Material[] | undefined;
      const next = material && !Array.isArray(material) && material.envMap ? fresh.get(material.envMap) : undefined;
      if (!next) return;
      (material as Material & { envMap: Texture }).envMap = next;
      (material as Material).needsUpdate = true;
    });
    this.scene.environment = sky.texture;
    letGo(this.renderer, old);
    this.owed = this.drawn;
    this.invalidate(3);
    this.events.contextRestored?.();
  }

  /** How the resting view is laid out for this window. */
  get layout() {
    return frontFrame(this.size.width, this.size.height);
  }

  get slots() {
    return this.machine?.slots ?? [];
  }

  /** Loads the machine once. Safe to call again. */
  loadMachine(skipOpening: boolean) {
    this.machineLoading ??= (async () => {
      const machine = new Machine(this.projects);
      const restores = this.restores;
      try {
        await machine.load(MODEL.machine, this.scene, this.renderer);
        // The shadow it stands in is worked out on another thread meanwhile, and is nearly always there first.
        await this.world.standing;
      } catch (error) {
        // No machine, no opening.
        cancelOpening();
        // Not kept: coming back to the machine asks for it again.
        this.machineLoading = null;
        throw error;
      }
      // Its shaders are built before it shows. The desert goes on being drawn
      // without it meanwhile, where building them in the first frame that
      // has the machine in it stopped the page for about half a second.
      // The sign beside the walk is built with it, and shows with it.
      this.buildSign();
      const built = this.warm();
      machine.root.visible = false;
      await built;
      machine.root.visible = true;
      this.machine = machine;
      if (this.restores !== restores) machine.catchUp(this.renderer, this.scene.environment);
      // The twin that keeps the glow off the screen. Without a glow pass it has nothing to do.
      if (!this.composer.plain) machine.screenMesh.add(Post.maskFor(machine.screenMesh, SCREEN_STENCIL));
      machine.onLight = (power, tubes) => this.world.setLight(power, tubes);
      this.world.setLight(machine.power, machine.power);
      this.screenState.on = true;
      this.drawScreen();
      this.syncRest();
      performance.mark('hp:machine');
      void this.nextFrame().then(() => performance.mark('hp:machine-frame'));
      // Lit from its first frame; nothing in the scene waits for the opening.
      machine.setPower(1, 1);
      this.invalidate();
      this.lightsSettled = true;
      this.prepareHeld();
      // Not awaited: the opening never holds anything up.
      void playOpening(skipOpening || reducedMotion(), this.stage).then(() => {
        // The can for the hand is fetched once the machine stands there, not
        // at the first vend, so that vend finds it and its shaders ready.
        if (!reducedMotion()) setTimeout(() => void this.hand.preload().catch(() => {}), 1200);
      });
    })();
    return this.machineLoading;
  }

  private sign: Sign | null = null;

  /** The neon sign in the sand, if the tube font can set what it says. */
  private buildSign() {
    const texts: string[] = strings.site.neon;
    if (!texts.every(signCanSet)) return;
    const sign = new Sign(texts, { ...this.world.ground, fog: (this.scene.fog as FogExp2).density * 0.46 });
    sign.resize(this.size.width, this.size.height, this.renderer.domElement.height);
    // In the scene from here on, hidden, so its shaders are built with the machine's.
    this.scene.add(sign.root);
    this.sign = sign;
  }

  // ---- state from the page ----

  setView(view: View) {
    this.view = view;
    this.invalidate();
  }

  /**
   * What the 3D screen shows: the index, or the vending status while a can is
   * out. `scroll` is how far the list is scrolled, in dots of the display.
   */
  setScreenLayout(layout: ScreenState['layout'], scroll = this.screenState.scroll, hover = -1) {
    this.screenState.layout = layout;
    this.screenState.scroll = scroll;
    this.screenState.hover = hover;
    this.drawScreen();
  }

  /**
   * Position along the walk, 0 to 1. The camera follows it closely rather than
   * exactly, so a jump of the scroll position becomes a short move.
   */
  setApproach(value: number, instant = false) {
    this.approachTarget = value;
    if (instant || reducedMotion()) this.approach = value;
    this.invalidate();
  }

  /** True once the walk has reached the resting view. */
  get arrived() {
    return this.approach > 0.985;
  }

  setCurrent(index: number) {
    if (this.machine) this.machine.current = index;
    this.screenState.current = index;
    this.drawScreen();
    this.invalidate();
  }

  press(name: 'prev' | 'next' | 'vend') {
    this.machine?.press(name);
    this.invalidate();
  }

  /**
   * The display's dots lie behind its glass and slide against it as the eye
   * moves. The page lays its list over the glass for the resting view, so
   * that is the view they are lined up in: square on, from the resting distance.
   */
  private syncRest() {
    if (!this.machine) return;
    walkPose(1, this.size.width, this.size.height, this.poseB);
    applyPose(this.camera, this.poseB);
    this.camera.updateMatrixWorld(true);
    const view = new Matrix4().multiplyMatrices(this.camera.projectionMatrix, this.camera.matrixWorldInverse);
    const buffer = this.renderer.getDrawingBufferSize(new Vector2());
    const eye = this.camera.position.clone();
    applyPose(this.camera, this.pose, this.mount);
    this.machine.setRest(eye, view, buffer, dotPitch(this.screenRect().width * this.pixelRatio));
  }

  private drawScreen() {
    if (this.machine?.screen.draw(this.screenState)) this.invalidate();
  }

  /** Runs or stops the frame loop. The page calls this when the canvas is shown or covered. */
  setRunning(on: boolean) {
    this.running = on;
    this.syncLoop();
  }

  private afterFrame: (() => void)[] = [];
  private overlay = false;

  /**
   * Overlay mode draws the held can alone over the page, for a project opened
   * from a card in the collection. The desert and the machine are left out.
   */
  setOverlay(on: boolean) {
    this.overlay = on;
    this.invalidate();
  }


  /** Resolves once the next frame has actually been drawn. */
  nextFrame() {
    this.invalidate();
    return new Promise<void>((resolve) => this.afterFrame.push(resolve));
  }

  invalidate(frames = 2) {
    this.dirty = Math.max(this.dirty, frames);
    // Wakes the loop if it had come to rest (see `rest`).
    if (!this.frame) this.syncLoop();
  }

  /**
   * With reduced motion nothing in the scene moves by itself, so once it is
   * still there is nothing to come back for: the loop stops, and `invalidate`
   * starts it again. Otherwise the air and the lamps keep it going.
   */
  private rest(moving: boolean) {
    if (moving || this.dirty > 0 || this.animator.busy || !reducedMotion()) return;
    cancelAnimationFrame(this.frame);
    this.frame = 0;
  }

  /** Seconds since this was last asked. */
  private elapsed() {
    const now = performance.now();
    const dt = (now - this.last) / 1000;
    this.last = now;
    return dt;
  }

  /**
   * Has the shaders built for everything in the scene, under the lights that
   * are in it now, including what is hidden. The graphics driver does this on
   * its own time; drawing something whose shader is not built makes the page
   * wait for it instead.
   */
  private warm() {
    const renderer = this.renderer;
    // Shaders differ by where the picture goes, so say where it will go.
    renderer.setRenderTarget(this.composer.target);
    const built = renderer.compileAsync(this.scene, this.camera);
    renderer.setRenderTarget(null);
    // Never the reason nothing shows: after a few seconds the frame is drawn regardless.
    const patience = new Promise((resolve) => setTimeout(resolve, 4000));
    return Promise.race([built, patience]).then(
      () => {},
      () => {},
    );
  }

  private lightsSettled = false;
  private held3D: { root: Object3D; label: MeshPhysicalMaterial } | null = null;

  /**
   * The hand calls this when the can it holds has arrived. Its shaders are
   * built ahead of the first vend, which otherwise stops for them.
   */
  prepareCan(root: Object3D, label: MeshPhysicalMaterial) {
    this.held3D = { root, label };
    this.prepareHeld();
  }

  /**
   * The held can is drawn four ways: in the scene and alone over the page,
   * each solid and, while it fades away, see-through. Its label gets its
   * picture only when a project is chosen. Each of those is a different
   * shader, so each is asked for here, with the lights the scene ends up with.
   */
  private prepareHeld() {
    const held = this.held3D;
    if (!held || !this.lightsSettled) return;
    this.held3D = null;
    const { renderer, camera, scene } = this;
    const materials = new Set<Material>();
    held.root.traverse((o) => {
      const m = (o as Mesh).material;
      if (m && !Array.isArray(m)) materials.add(m);
    });
    // The film is hidden while the can is closed; its shader is wanted all the same.
    const hidden: Object3D[] = [];
    held.root.traverse((o) => {
      if (!o.visible) hidden.push(o);
    });
    for (const o of hidden) o.visible = true;
    const build = () => {
      for (const alone of [false, true]) {
        renderer.setRenderTarget(alone ? null : this.composer.target);
        camera.layers.set(alone ? HAND_LAYER : 0);
        renderer.compile(held.root, camera, scene);
      }
    };
    build();
    const solid = [...materials].filter((m) => !m.transparent);
    for (const m of solid) {
      m.transparent = true;
      m.needsUpdate = true;
    }
    build();
    for (const m of solid) {
      m.transparent = false;
      m.needsUpdate = true;
    }
    for (const o of hidden) o.visible = false;
    camera.layers.set(0);
    renderer.setRenderTarget(null);
  }

  private syncLoop() {
    const should = this.running && document.visibilityState === 'visible';
    if (should && !this.frame) {
      this.elapsed();
      this.dirty = Math.max(this.dirty, 2);
      this.frame = requestAnimationFrame(this.tick);
    } else if (!should && this.frame) {
      cancelAnimationFrame(this.frame);
      this.frame = 0;
    }
  }

  resize() {
    const width = this.canvas.clientWidth || window.innerWidth;
    const height = this.canvas.clientHeight || window.innerHeight;
    this.size.width = width;
    this.size.height = height;
    insets.top = this.safeTop.offsetHeight;
    insets.left = this.safeTop.offsetWidth;
    // A finger and no hover: a phone or a tablet. Decides the layout of a phone on its side (frontFrame).
    input.touch = matchMedia('(hover: none) and (pointer: coarse)').matches;
    // Capped: beyond this the extra pixels cost more than they show.
    const coarse = matchMedia('(pointer: coarse)').matches;
    const full = Math.min(window.devicePixelRatio || 1, coarse ? 1.5 : 2);
    // A device found too slow draws fewer pixels, though never fewer than one per CSS pixel.
    const ratio = Math.max(Math.min(1, full), full * FINENESS[this.coarser]);
    this.renderer.setPixelRatio(ratio);
    this.renderer.setSize(width, height, false);
    const buffer = this.renderer.getDrawingBufferSize(new Vector2());
    this.composer.setSize(buffer.x, buffer.y);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.sign?.resize(width, height, buffer.y);
    this.syncRest();
    // The lens's shift belongs to the window's shape. It is set here and not
    // left to the next frame: the page places what lies over the can (the pull
    // button, the label's back) from this camera straight after this call.
    walkPose(this.approach, width, height, this.pose, this.sign?.aside ?? 0);
    applyPose(this.camera, this.pose, this.mount);
    // A canvas that changes size is cleared.
    this.owed = this.drawn;
    this.invalidate(3);
  }

  // ---- frame ----

  /** How many steps the picture has been made coarser for a slow device. */
  private coarser = 0;
  /** Frames drawn back to back up to now. */
  private streak = 0;
  private pace: number[] = [];
  private effort: number[] = [];
  private slowRuns = 0;
  private lastEffort = 0;

  /**
   * Watches how long frames take while the picture is moving and, if the
   * graphics card cannot keep up, draws fewer pixels from then on: one step,
   * and after a while a second. It never goes back up during a visit, and a
   * device that keeps up is never touched.
   *
   * `gap` is the time since the frame before, `effort` what the page itself
   * spent on that frame, both in milliseconds. Slow frames only count when the
   * page's own share was small, which is what a slow graphics card looks like;
   * a busy processor is not helped by fewer pixels. The bar is under 22 frames
   * a second: a browser that holds a page to 30 to save power must not set
   * this off.
   */
  private judge(gap: number, effort: number) {
    if (!this.lightsSettled || this.overlay || this.coarser >= FINENESS.length - 1 || gap > 250) return;
    this.pace.push(gap);
    this.effort.push(effort);
    if (this.pace.length < 48) return;
    const middle = (list: number[]) => list.sort((a, b) => a - b)[list.length >> 1];
    const slow = middle(this.pace) > 45 && middle(this.effort) < 10;
    this.pace.length = this.effort.length = 0;
    this.slowRuns = slow ? this.slowRuns + 1 : 0;
    if (this.slowRuns < 2) return;
    this.slowRuns = 0;
    this.coarser++;
    // The page answers a change of size by fitting the scene and the
    // lettering on the machine's screen to the new pixels, all before the
    // frame that follows. So that is what it is told.
    window.dispatchEvent(new Event('resize'));
  }

  private tick = () => {
    this.frame = requestAnimationFrame(this.tick);
    const gap = this.elapsed() * 1000;
    const dt = Math.min(gap / 1000, 0.05);
    const wasBusy = this.animator.busy;
    this.animator.tick(dt);
    let moving = wasBusy || this.animator.busy;
    if (this.machine) this.machine.walking = Math.abs(this.approach - this.approachTarget) >= 0.0003 && !reducedMotion();
    if (this.machine?.update(dt)) moving = true;
    if (this.hand.update(dt)) moving = true;
    if (this.updateCamera(dt)) moving = true;
    if (this.sign?.update(dt, this.approach, this.view === 'vending' && !this.overlay)) moving = true;
    if (moving) this.dirty = Math.max(this.dirty, 2);
    // Dust and cloud drift on their own, at their own slower pace.
    if (!this.overlay && this.world.tick(dt)) this.dirty = Math.max(this.dirty, 1);
    if (this.lost || this.dirty <= 0 || (!this.owed && !this.overlay && this.held > 0)) {
      this.streak = 0;
      // Waiting for the desert's textures is not rest: the frame that is due stays due.
      if (this.dirty <= 0) this.rest(moving);
      return;
    }
    if (this.streak++ > 0) this.judge(gap, this.lastEffort);
    this.owed = false;
    this.drawn = true;
    this.dirty--;
    if (this.overlay) {
      // Only what is held in the hand, on a clear canvas: the page shows through.
      this.camera.layers.set(HAND_LAYER);
      this.renderer.setRenderTarget(null);
      this.renderer.clear();
      this.renderer.render(this.scene, this.camera);
      this.camera.layers.set(0);
    } else {
      this.world.update(this.camera, this.renderer.domElement.height, this.pose.zoom, this.pose.slide, this.pose.level);
      this.machine?.setViewer(this.camera.position);
      this.composer.render();
    }
    this.lastEffort = performance.now() - this.last;
    if (this.afterFrame.length) for (const done of this.afterFrame.splice(0)) done();
    this.rest(moving);
  };

  /** The camera answers to the scroll position and to nothing else. */
  private updateCamera(dt: number) {
    let moving = false;
    if (reducedMotion() || Math.abs(this.approach - this.approachTarget) < 0.0003) this.approach = this.approachTarget;
    else {
      this.approach = damp(this.approach, this.approachTarget, 14, dt);
      moving = true;
    }
    walkPose(this.approach, this.size.width, this.size.height, this.pose, this.sign?.aside ?? 0);
    applyPose(this.camera, this.pose, this.mount);
    if (this.machine?.setDepth(this.pose.depth)) this.invalidate();
    if (this.machine?.setClose(this.pose.close)) {
      this.world.setNear(this.pose.close);
      this.invalidate();
    }
    return moving;
  }

  // ---- pointer ----

  private pickAt(x: number, y: number) {
    if (!this.machine || !this.interactive || this.view === 'collection') return null;
    const rect = this.canvas.getBoundingClientRect();
    this.pointer.set(((x - rect.left) / rect.width) * 2 - 1, -((y - rect.top) / rect.height) * 2 + 1);
    this.camera.updateWorldMatrix(true, false);
    this.raycaster.setFromCamera(this.pointer, this.camera);
    const hit = this.raycaster.intersectObjects(this.machine.pickables, false)[0];
    return hit ? { pick: hit.object.userData.pick as Pick, uv: hit.uv ?? null } : null;
  }

  /**
   * The can the page says is pointed at, on the shelf or by its row on the
   * screen, or -1. It lights a little, less than the chosen one.
   */
  setPointed(index: number) {
    if (!this.machine || this.machine.hover === index) return;
    this.machine.hover = index;
    this.invalidate();
  }

  private onMove(e: PointerEvent) {
    if (e.pointerType === 'touch') return;
    const hit = this.pickAt(e.clientX, e.clientY);
    // Nothing happens on a click at a can that is only announced, so the pointer does not say it would.
    const idle = hit?.pick.kind === 'can' && this.projects[hit.pick.index]?.soon;
    this.canvas.style.cursor = hit && !idle ? 'pointer' : '';
    this.events.point(hit?.pick.kind === 'can' ? hit.pick.index : -1, e.clientX, e.clientY);
  }

  private onUp(e: PointerEvent) {
    const down = this.down;
    this.down = null;
    // A press that moved was a scroll or a drag, not a click.
    if (!down || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 8) return;
    const hit = this.pickAt(e.clientX, e.clientY);
    if (!hit) {
      if (this.interactive && this.view !== 'collection') this.events.miss();
      return;
    }
    this.events.pick(hit.pick);
  }

  // ---- queries for the page ----

  /** Device pixels per CSS pixel of the canvas. */
  get pixelRatio() {
    return this.renderer.getPixelRatio();
  }

  /** where points on the machine land on the page in the resting view. Metres in, pixels out. */
  private restPoints(points: [number, number, number][]) {
    walkPose(1, this.size.width, this.size.height, this.poseB);
    applyPose(this.camera, this.poseB);
    this.camera.updateWorldMatrix(true, false);
    const { width, height } = this.size;
    const out = points.map(([x, y, z]) => {
      const v = new Vector3(x, y, z).project(this.camera);
      return { x: ((v.x + 1) / 2) * width, y: ((1 - v.y) / 2) * height };
    });
    applyPose(this.camera, this.pose);
    return out;
  }

  /**
   * the four corners of the screen's glass on the
   * page in the resting view, from top left clockwise, or null when the stop
   * is square on. Seen from the side the glass is not a rectangle.
   */
  screenQuad() {
    const [x0, y0, x1, y1] = SCREEN;
    return this.restPoints([
      [x0, y1, 0.02],
      [x1, y1, 0.02],
      [x1, y0, 0.02],
      [x0, y0, 0.02],
    ]);
  }

  /**
   * The glass of the machine's screen, in the resting view. At an angled stop
   * this is the glass as it would be seen square on from the same distance,
   * about its middle: the lettering is laid out on that and the glass's own
   * perspective then narrows it.
   */
  screenRect() {
    const [x0, y0, x1, y1] = SCREEN;
    const quad = this.screenQuad();
    const height = (quad[3].y - quad[0].y + quad[2].y - quad[1].y) / 2;
    const width = (height * (x1 - x0)) / (y1 - y0);
    const cx = (quad[0].x + quad[1].x + quad[2].x + quad[3].x) / 4;
    const cy = (quad[0].y + quad[1].y + quad[2].y + quad[3].y) / 4;
    return { left: cx - width / 2, top: cy - height / 2, width, height };
  }

  /** The whole cabinet, in the resting view. At an angled stop, the box its outline fits in. */
  machineRect() {
    const corners: [number, number, number][] = [];
    for (const x of [-BOX.x, BOX.x]) for (const y of [0, BOX.y]) for (const z of [BOX.back, BOX.front]) corners.push([x, y, z]);
    const at = this.restPoints(corners);
    const left = Math.min(...at.map((p) => p.x));
    const top = Math.min(...at.map((p) => p.y));
    return { left, top, width: Math.max(...at.map((p) => p.x)) - left, height: Math.max(...at.map((p) => p.y)) - top };
  }
}

/** The screen's glass on the machine's front, metres: left, bottom, right, top. */
const SCREEN = [SCREEN_X - 0.1715, 1.247 - 0.3275, SCREEN_X + 0.1715, 1.247 + 0.3275] as const;

export function createScene(canvas: HTMLCanvasElement, projects: Project[], events: SceneEvents) {
  return new Scene3D(canvas, projects, events);
}
