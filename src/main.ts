import { bySlug, fill, open, projects, t, type Project } from './content';
import { DetailView } from './detail';
import { clamp, onReducedMotionChange, reducedMotion } from './motion';
import { setupCollection } from './collection';
import { listMetrics, OrderPanel } from './order';
import { guardSelection } from './select';
import type { Origin, Pick, Rect, Scene3D, View } from './three/scene';

const html = document.documentElement;
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
html.classList.add('js');
guardSelection();

// ---------------------------------------------------------------- capability

/** three.js draws with WebGL 2 and nothing older. */
function hasWebGL() {
  // The first lines of the built page may have asked already (config/boot-plugin.ts).
  if (typeof window.__webgl2 === 'boolean') return window.__webgl2;
  try {
    return !!document.createElement('canvas').getContext('webgl2');
  } catch {
    return false;
  }
}

let webgl = hasWebGL() && !new URLSearchParams(location.search).has('nowebgl');
html.classList.add(webgl ? 'webgl' : 'no-webgl');
html.classList.toggle('reduced', reducedMotion());

// A finger, and nothing that hovers: what the page says about how to work it
// does not mention keys, and a phone on its side gets its own layout (`side`).
const touchQuery = window.matchMedia('(hover: none) and (pointer: coarse)');
const touch = () => touchQuery.matches;
html.classList.toggle('touch', touch());

// ---------------------------------------------------------------- routing
// Addresses: #/ the walk up to the machine, #/order straight to the front of
// it, #/collection, #/project/<slug>. #about and #contact open the panel beside
// the machine while it is on show, and are plain anchors otherwise.

type Route = { view?: View; front?: boolean; slug?: string; anchor?: string; skip?: boolean };

function parse(hash: string): Route {
  if (hash === '' || hash === '#' || hash === '#/') return { view: 'vending' };
  if (hash === '#/order') return { view: 'vending', front: true };
  if (hash === '#/collection') return { view: 'collection' };
  // The skip link. Its address is a plain fragment, so it also works without script.
  if (hash === '#collection') return { view: 'collection', skip: true };
  // Anything under #/project/ is a project's address, whether or not there is such a project.
  const project = /^#\/project\/(.*)$/.exec(hash);
  if (project) return { slug: project[1] };
  return { anchor: hash.slice(1) };
}

const routeOf = (view: View) => (view === 'vending' ? (location.hash === '#/order' ? '#/order' : '#/') : `#/${view}`);

let view: View = 'collection';
/** False until `setView` has run once. Until then `view` is only a default and the page carries no mode. */
let viewSet = false;
const scrollMemory: Record<string, number> = { vending: 0, collection: 0 };

/**
 * The addresses visited inside this page, newest last. Closing something goes
 * Back when Back leads to the right place, so the history never piles up.
 */
const trail: string[] = [location.hash];
let replacing = false;
const sameHash = (a: string, b: string) => a === b || (a.length <= 2 && b.length <= 2);

function trackHash() {
  const hash = location.hash;
  if (replacing) trail[trail.length - 1] = hash;
  else if (trail.length > 1 && sameHash(trail[trail.length - 2], hash)) trail.pop();
  else trail.push(hash);
  replacing = false;
}

function leave(to: string) {
  if (sameHash(location.hash, to)) return;
  if (trail.length > 1 && sameHash(trail[trail.length - 2], to)) return history.back();
  replacing = true;
  location.replace(to);
}

/** Rewrites the current entry without a navigation. */
function rewrite(to: string) {
  history.replaceState(history.state, '', to);
  trail[trail.length - 1] = to;
}

// ---------------------------------------------------------------- scene (lazy)

let scene: Scene3D | null = null;
let sceneLoading: Promise<Scene3D | null> | null = null;

/** Loads three.js and creates the renderer. Resolves null where WebGL fails. */
function ensureScene() {
  if (!webgl) return Promise.resolve(null);
  sceneLoading ??= import('./three/scene')
    .then(({ createScene }) => {
      scene = createScene($<HTMLCanvasElement>('scene'), projects, { pick: onPick, miss: onMiss, point, contextLost, contextRestored });
      return scene;
    })
    .catch((error) => {
      console.error(error);
      degrade();
      return null;
    });
  return sceneLoading;
}

/**
 * WebGL did not start, or stopped and did not come back. From here on the
 * page is the collection, as in a browser without WebGL, and says why.
 */
function degrade() {
  if (!webgl) return;
  webgl = false;
  html.classList.replace('webgl', 'no-webgl');
  markModes();
  announce(t.vending.failed);
  // A can on its way is not waited for: there is nothing left to draw it with.
  if (session?.stage === 'taking') scene?.hand.abort();
  // An open project stays open, as a plain sheet, with the collection behind it.
  if (session) void enqueue(() => (session?.three ? flatten(session) : undefined));
  else scene?.setRunning(false);
  if (view === 'collection') return;
  if (session) setView('collection');
  else leave('#/collection');
}

// A lost graphics context usually comes straight back. When it does not, the
// machine is a black rectangle: after a short wait the page stops relying on it.
const LOST_PATIENCE = 2000;
let lost = false;
let lostTimer = 0;

function watchLost() {
  window.clearTimeout(lostTimer);
  // Not while the page is in the background: a phone hands the context back on return.
  if (lost && document.visibilityState === 'visible') lostTimer = window.setTimeout(degrade, LOST_PATIENCE);
}

function contextLost() {
  lost = true;
  watchLost();
}

function contextRestored() {
  lost = false;
  window.clearTimeout(lostTimer);
  if (!webgl) return;
  // The screen's lettering and the overlays are set again on the new context.
  placeOverlays();
  applyScroll(true);
}

document.addEventListener('visibilitychange', watchLost);

async function ensureMachine() {
  const s = await ensureScene();
  if (!s) return null;
  note(s.machine ? '' : t.vending.loading);
  try {
    await s.loadMachine(false);
  } catch (error) {
    console.error(error);
    // No machine this time. The collection has every project, and going back
    // to Vending asks for the machine again.
    note('');
    announce(t.vending.failed);
    if (view !== 'collection') {
      // An open project stays open, with the collection behind it.
      if (session) setView('collection');
      else leave('#/collection');
    }
    return null;
  }
  if (noteEl.textContent === t.vending.loading) note('');
  // WebGL went for good while the model was on its way (`degrade`): the model
  // has come, but there is nothing to draw it with. The line that says so
  // stays up for its time, and nothing more is set up for a machine.
  if (!webgl) return null;
  // The machine is here after all: the line that said it could not start goes at once.
  retract(t.vending.failed);
  s.setCurrent(selected);
  applyScroll(true);
  placeOverlays();
  return s;
}

// ---------------------------------------------------------------- the walk

const track = $('vending');
const noteEl = $('hud-note');
const hud = { tagline: $('hud-tagline'), hint: $('hud-hint') };
/** The project chosen on the machine, or -1. It survives opening and closing a project. */
let selected = -1;
/** True once the walk has reached the machine: the console is live. */
let atMachine = false;
/** How long the list under the machine takes to come in on arrival, with a little to spare (order.css: 0.2 s). */
const ARRIVING = 260;
let arrivingTimer = 0;

function note(text: string) {
  noteEl.textContent = text;
}

// A line for news that must be seen in either mode, such as the machine
// giving up. It shows for a while and goes; screen readers are told once.
const notice = document.createElement('p');
notice.className = 'site-note';
notice.setAttribute('role', 'status');
document.body.append(notice);
let noticeTimer = 0;

function announce(text: string) {
  notice.textContent = text;
  notice.classList.add('is-on');
  window.clearTimeout(noticeTimer);
  noticeTimer = window.setTimeout(() => notice.classList.remove('is-on'), 12000);
}

/** Takes that line away before its time, if it is still the one showing. */
function retract(text: string) {
  if (notice.textContent !== text) return;
  window.clearTimeout(noticeTimer);
  notice.classList.remove('is-on');
}

/**
 * Scroll distance of the walk, in pixels: three windows high. It ends in front
 * of the machine and goes no further.
 *
 * The height it is measured from is held, not read each time. A phone's
 * toolbar sliding away changes the window's height while the visitor scrolls,
 * and a walk that changed length under them would move the camera by itself.
 */
let walkBasis = window.innerHeight;
const walkLength = () => 3 * walkBasis;
const walkEnd = () => track.offsetTop + walkLength();
/** More than any browser toolbar: a change of height this large is a different window. */
const TOOLBAR = 160;

/** Takes the window's height as the new measure if it has really changed. True when the walk changed length. */
function measureWalk() {
  if (Math.abs(window.innerHeight - walkBasis) <= TOOLBAR) return false;
  walkBasis = window.innerHeight;
  return true;
}

function layoutTrack() {
  track.style.height = reducedMotion() ? '' : `${walkLength() + window.innerHeight}px`;
}

/** 0 far away, 1 in front of the machine. Reduced motion stands at the machine throughout. */
function approach() {
  if (reducedMotion()) return 1;
  return clamp((window.scrollY - track.offsetTop) / walkLength());
}

/** Where the walk stood when the page last looked: `approach()` as of the last scroll. */
let along = 0;

function applyScroll(instant = false) {
  if (view === 'collection') return;
  const a = approach();
  along = a;
  scene?.setApproach(a, instant);
  html.style.setProperty('--arrive', String(clamp((a - 0.93) / 0.06)));
  const hint = 1 - clamp(window.scrollY / 120);
  hud.hint.style.opacity = String(hint);
  // Out of the tab order once it has faded.
  hud.hint.tabIndex = hint > 0 ? 0 : -1;
  setAtMachine(a > 0.985, !instant);
  if (!session) scene?.setRunning(true);
}

function setAtMachine(on: boolean, walked = false) {
  if (on === atMachine) return;
  atMachine = on;
  html.classList.toggle('at-machine', on);
  // Walked up to: under a narrow window's machine the list comes in over a moment (order.css). It is
  // there to be used from the first instant, as before; only what is drawn of it takes its time.
  // Put there in one go (a change of mode, a page opened at the machine), it is a cut, as before.
  window.clearTimeout(arrivingTimer);
  html.classList.toggle('arriving', on && walked);
  if (on && walked) arrivingTimer = window.setTimeout(() => html.classList.remove('arriving'), ARRIVING);
  syncScreen();
  if (on && focusOnArrival) $('order-list').focus({ preventScroll: true });
  focusOnArrival = false;
}

// The hint is a link to the front of the machine. Activated from the
// keyboard, focus goes on to the list on the machine's screen at arrival.
let focusOnArrival = false;
hud.hint.addEventListener('click', () => {
  focusOnArrival = !atMachine;
  hud.hint.blur();
});

/**
 * What the machine's screen shows. The lettering on it is the 3D texture and
 * nothing else, from far away to the front view and while the list is used:
 * no second copy takes over on arrival, so there is nothing to see change.
 * The real list lies over the glass unseen, for the pointer, the keyboard and
 * screen readers, and the texture is drawn from its numbers and its state.
 */
function syncScreen() {
  if (!scene) return;
  // While a can is out the screen says what is happening.
  if (session?.three && session.origin.kind === 'machine') return scene.setScreenLayout('status');
  // The same board on a phone, as small as its machine is: the list that is
  // picked from is under the machine there, so nothing on the glass scrolls.
  if (html.classList.contains('stacked')) return scene.setScreenLayout('list', 0);
  const { pitch } = listMetrics(scene.screenRect(), projects.length, scene.pixelRatio);
  // A can that is only announced does not light when pointed at: there is nothing to take.
  scene.setScreenLayout('list', Math.round(order.scrollTop / pitch), atMachine && !projects[pointed]?.soon ? pointed : -1);
}

window.addEventListener('scroll', () => applyScroll(), { passive: true });
window.addEventListener('resize', onResize);

function onResize() {
  const length = walkLength();
  // A window that grows at the end of the page is scrolled back by the browser
  // before this runs, because the page was still its old height.
  const pinned = window.scrollY >= html.scrollHeight - window.innerHeight - 1;
  scene?.resize();
  const changed = measureWalk();
  layoutTrack();
  if (view === 'collection') {
    if (changed) scrollMemory.vending = (scrollMemory.vending / length) * walkLength();
  } else if (!reducedMotion() && (changed || (pinned && approach() < along))) {
    // The same place along the walk as before the window changed, whatever
    // its length now is. Only scrolling moves the camera.
    window.scrollTo(0, track.offsetTop + along * walkLength());
  }
  applyScroll(true);
  placeOverlays();
  // What lies over the held can follows it to where it now is.
  if (scene && session?.three) {
    if (session.stage === 'hand') detail.placePull(scene.hand.canRect());
    else if (session.stage === 'open') {
      const label = scene.hand.labelRect(true);
      if (label) detail.placeProblem(label);
    }
  }
}

/** Lines the HTML up with the machine as it stands in the front view. */
function placeOverlays() {
  if (!scene) return;
  const stacked = scene.layout.stacked;
  html.classList.toggle('stacked', stacked);
  html.classList.toggle('side', scene.layout.side);
  const machine = scene.machineRect();
  html.style.setProperty('--machine-left', `${Math.round(machine.left)}px`);
  html.style.setProperty('--machine-right', `${Math.round(machine.left + machine.width)}px`);
  html.style.setProperty('--machine-bottom', `${Math.round(machine.top + machine.height)}px`);
  order.place(stacked ? null : scene.screenRect(), stacked ? null : scene.screenQuad(), scene.pixelRatio);
  // Beside the machine the words go down with the picture (`Stop.drop`, src/three/camera.ts), and a
  // can's words start where the tagline's first line does.
  html.style.setProperty('--drop', `${Math.round(scene.layout.drop)}px`);
  html.style.setProperty('--words-top', `${hud.tagline.offsetTop}px`);
  syncScreen();
}

/** Walks the rest of the way, for a click made before arriving. */
function walkUp() {
  if (!atMachine) window.scrollTo({ top: walkEnd(), behavior: reducedMotion() ? 'auto' : 'smooth' });
}

// ---------------------------------------------------------------- choosing and vending

const readout = {
  root: $('readout'),
  empty: $('readout-empty'),
  body: $('readout-body'),
  code: $('readout-code'),
  title: $('readout-title'),
  question: $('readout-question'),
  hint: $('readout-hint'),
};

/**
 * The can the pointer is on, by its row on the screen or on the shelf itself,
 * or -1. Pointing chooses nothing: the readout shows that can for as long as
 * it is pointed at, its row and the can light a little, and the chosen can
 * stays the chosen one.
 */
let pointed = -1;
let pointFrame = 0;
let revertTimer = 0;
/** Where the pointer was when the keyboard took over. Until it moves from there it points at nothing. */
let parked: { x: number; y: number } | null = null;

function point(index: number, x: number, y: number) {
  if (parked) {
    // The list scrolling under a pointer that is not moving is not pointing.
    if (parked.x === x && parked.y === y) return;
    parked = null;
  }
  pointer.x = x;
  pointer.y = y;
  if (session || aboutOpen) index = -1;
  if (index === pointed) return;
  pointed = index;
  // Once a frame: crossing from one row to the next is one change, not a
  // change to nothing and then another.
  pointFrame ||= requestAnimationFrame(() => showPointed(true));
}
const pointer = { x: -1, y: -1 };

function showPointed(linger: boolean) {
  cancelAnimationFrame(pointFrame);
  pointFrame = 0;
  window.clearTimeout(revertTimer);
  scene?.setPointed(projects[pointed]?.soon ? -1 : pointed);
  syncScreen();
  // Between two cans on the shelf the pointer is on neither for a moment. The
  // readout waits that moment out before it goes back to the chosen can.
  if (pointed < 0 && linger) revertTimer = window.setTimeout(fillReadout, 140);
  else fillReadout();
}

/** Ends pointing at once: the keyboard or a can on its way out has the readout. */
function unpoint() {
  parked = { ...pointer };
  if (pointed < 0 && !pointFrame) return;
  pointed = -1;
  showPointed(false);
}

/** The readout shows the can pointed at, or else the chosen one, or else the invitation to pick. */
function fillReadout() {
  window.clearTimeout(revertTimer);
  const index = pointed >= 0 ? pointed : selected;
  const p = projects[index];
  readout.empty.hidden = !!p;
  readout.body.hidden = !p;
  if (!p) return;
  // Announced only: its code, its name, and that it is coming. No question, and nothing to do.
  readout.root.classList.toggle('is-soon', p.soon);
  if (p.soon) {
    readout.root.classList.remove('is-vending');
    readout.code.textContent = p.code;
    readout.title.textContent = p.title;
    readout.question.textContent = t.collection.soon;
    readout.hint.textContent = '';
    return;
  }
  // Under the question, the one thing to do next, or what the machine is doing.
  readout.root.classList.toggle('is-vending', !!session);
  const chosen = index === selected && pointed < 0;
  // No Enter key on a touch screen: there the line names only what a finger can press.
  const hint = touch() ? (chosen ? t.order.chosenHintTouch : t.order.pointHintTouch) : chosen ? t.order.chosenHint : t.order.pointHint;
  readout.hint.textContent = session ? t.order.vending : hint;
  readout.code.textContent = `${p.code} · ${p.category}`;
  readout.title.textContent = p.title;
  readout.question.textContent = p.question;
}

function select(index: number) {
  // Only a can that can be taken is ever the chosen one: from one that is only
  // announced the choice goes to the nearest that is not.
  const to = open(clamp(index, 0, projects.length - 1), 0);
  if (to === null) return;
  selected = to;
  order.index = selected;
  scene?.setCurrent(selected);
  fillReadout();
}

function step(delta: number) {
  scene?.press(delta < 0 ? 'prev' : 'next');
  // Past a can that is only announced, to the next that can be taken; at either end it stays.
  select(selected < 0 ? 0 : (open(selected, delta) ?? selected));
}

function vend() {
  // One can at a time: while one is on its way nothing else is taken, and nothing waits its turn.
  if (session || opening) return;
  // What goes out is the chosen can, and the readout says so before it does.
  unpoint();
  scene?.press('vend');
  if (selected < 0) return select(0);
  openProject(projects[selected], { kind: 'machine', index: selected });
}

/** A click on a row or on a can: that one comes out, with nothing to confirm. */
function take(index: number) {
  if (session || opening || projects[index]?.soon) return;
  select(index);
  vend();
}

const order = new OrderPanel(projects, { select, step, vend, take });
order.onChange = syncScreen;
order.onPoint = point;
// The keyboard acts on the chosen can, so the readout goes back to it first.
window.addEventListener(
  'keydown',
  (e) => {
    if (['ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight', 'Home', 'End', 'Enter', ' ', 'Tab'].includes(e.key)) unpoint();
  },
  true,
);

// ---------------------------------------------------------------- 3D events

function onPick(pick: Pick) {
  if (session) return;
  if (aboutOpen) return closeAbout();
  if (pick.kind === 'about') {
    location.hash = '#about';
  } else if (pick.kind === 'screen') {
    walkUp();
  } else if (pick.kind === 'can') {
    // A can that is only announced is looked at, not taken.
    if (projects[pick.index]?.soon) return;
    // At the machine a click on a can takes it. From further off it chooses the can and walks up.
    if (atMachine) take(pick.index);
    else {
      select(pick.index);
      walkUp();
    }
  } else if (pick.name === 'vend') vend();
  else step(pick.name === 'prev' ? -1 : 1);
}

/** A click beside the machine closes the panel, if it is open. */
function onMiss() {
  if (!session && aboutOpen) closeAbout();
}

// ---------------------------------------------------------------- about and contact
// With the machine on show these two sections are a panel beside the sign,
// opened from the sign or the top bar. Everywhere else they are ordinary
// sections at the end of the page.

const aboutPanel = document.createElement('div');
aboutPanel.className = 'about-panel';
aboutPanel.id = 'about-panel';
aboutPanel.tabIndex = -1;
$('about').before(aboutPanel);
aboutPanel.append($('about'), $('contact'));
const aboutClose = document.createElement('button');
aboutClose.type = 'button';
aboutClose.className = 'about-close';
aboutClose.textContent = t.about.close;
aboutClose.addEventListener('click', () => closeAbout());
aboutPanel.append(aboutClose);

let aboutOpen = false;
let aboutReturn: HTMLElement | null = null;

function openAbout(anchor: string) {
  if (!aboutOpen) {
    aboutOpen = true;
    unpoint();
    aboutReturn = document.activeElement as HTMLElement | null;
    // `about-seen` lets the panel fade when it is shut (src/styles/base.css). It goes with the mode (`setView`).
    html.classList.add('about-open', 'about-seen');
    aboutPanel.setAttribute('role', 'dialog');
    aboutPanel.setAttribute('aria-label', t.about.heading);
  }
  markPanelLinks(anchor);
  document.getElementById(anchor)?.scrollIntoView({ block: 'nearest' });
  aboutPanel.focus({ preventScroll: true });
}

/** The top bar link whose section the panel is showing is the one that is on. */
function markPanelLinks(anchor: string | null) {
  for (const link of document.querySelectorAll<HTMLAnchorElement>('.links a')) {
    if (link.hash === `#${anchor}`) link.setAttribute('aria-current', 'true');
    else link.removeAttribute('aria-current');
  }
}

/** Called by the route handler once the address is no longer #about or #contact. */
function hideAbout() {
  if (!aboutOpen) return;
  aboutOpen = false;
  markPanelLinks(null);
  html.classList.remove('about-open');
  aboutPanel.removeAttribute('role');
  aboutPanel.removeAttribute('aria-label');
  aboutReturn?.focus?.({ preventScroll: true });
  aboutReturn = null;
  applyScroll();
}

function closeAbout() {
  leave(routeOf(view));
}

// With the panel open, About and Contact only move within it. The address
// follows without a new history entry, so Back still closes the panel in one step.
for (const link of document.querySelectorAll<HTMLAnchorElement>('.links a')) {
  link.addEventListener('click', (e) => {
    if (!aboutOpen || e.metaKey || e.ctrlKey || e.shiftKey) return;
    e.preventDefault();
    if (location.hash !== link.hash) rewrite(link.hash);
    openAbout(link.hash.slice(1));
  });
}

window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && aboutOpen && !session) closeAbout();
});

// ---------------------------------------------------------------- modes

const modeLinks = [...document.querySelectorAll<HTMLAnchorElement>('.modes a')];

// A mode that cannot be shown stays in the bar, says why, and does nothing when activated.
for (const link of modeLinks) {
  link.addEventListener('click', (e) => {
    if (link.getAttribute('aria-disabled') === 'true') e.preventDefault();
  });
}

function markModes() {
  for (const link of modeLinks) {
    const mode = link.dataset.mode as View;
    if (mode === view) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
    const blocked = !webgl && mode !== 'collection';
    if (blocked) link.setAttribute('aria-disabled', 'true');
    else link.removeAttribute('aria-disabled');
    link.title = blocked ? t.modes.needsWebgl : '';
  }
}

function setView(next: View, initial = false) {
  if (!webgl) next = 'collection';
  const previous = view;
  if (!initial) scrollMemory[previous] = window.scrollY;
  view = next;
  viewSet = true;
  // A change of mode is a cut for the About panel too: nothing of it fades across the change.
  html.classList.remove('about-seen');
  for (const mode of ['vending', 'collection']) html.classList.toggle(`mode-${mode}`, mode === next);
  markModes();

  if (next === 'collection') {
    setAtMachine(false);
    if (!session) scene?.setRunning(false);
    scene?.setView('collection');
    window.scrollTo(0, scrollMemory.collection);
    return;
  }

  layoutTrack();
  scene?.setView(next);
  // Back where the visitor left the walk. A change of mode is a cut, not a camera move.
  window.scrollTo(0, scrollMemory.vending);
  scene?.setCurrent(selected);
  applyScroll(true);
  placeOverlays();
  void ensureMachine().then((s) => s?.setRunning(view !== 'collection' || !!session));
}

/** Stands the visitor in front of the machine. */
function goToFront(instant: boolean) {
  if (reducedMotion()) return;
  window.scrollTo({ top: walkEnd(), behavior: instant ? 'auto' : 'smooth' });
  if (instant) applyScroll(true);
}

// ---------------------------------------------------------------- project detail

// taking: the can is on its way. hand: held, label rolled. rolling: label in
// motion. open: label unrolled, the problem stated on it. sheet: the project.
type Stage = 'taking' | 'hand' | 'rolling' | 'open' | 'sheet' | 'closing';

interface Session {
  project: Project;
  origin: Origin | { kind: 'card'; element: HTMLElement };
  stage: Stage;
  /** True when the 3D can is part of this session. */
  three: boolean;
}

let session: Session | null = null;
/** Where the click that asked for a project was made. It is that project's alone. */
let pendingOrigin: { project: Project; origin: Session['origin'] } | null = null;
/** True from a click that opens a project until that project's session has begun. */
let opening = false;
let openingTimer = 0;
/** Lets go of the dimmed page a moment after a card's can has gone (see `hideProject`). */
let fromCardTimer = 0;
/** Transitions run one after another, so a fast Back never overlaps an opening. */
let queue: Promise<void> = Promise.resolve();
const enqueue = (job: () => Promise<void> | void) => {
  queue = queue.then(job).catch((error) => console.error(error));
  return queue;
};

/** Which roll back to closed is under way, counted from 1; 0 when none is. */
let rollingBack = 0;
let rolls = 0;
/** How far out, in CSS pixels of pull, the label was when a drag took hold of it. */
let caught = 0;

const detail = new DetailView({
  close: requestClose,
  // A click beside a can in the hand or a page puts it away. While the can is still on its way a
  // click does nothing: one click takes a can now, and a second one out of habit must not send it back.
  // Nor while the label is rolling off or back by itself: a hand still busy with it must not shut the page.
  aside: () => {
    if (session?.stage !== 'taking' && session?.stage !== 'rolling') requestClose();
  },
  prev: () => stepProject(-1),
  next: () => stepProject(1),
  unroll: () => void enqueue(unroll),
  enter: () => void enqueue(enterProject),
  dragStart() {
    if (!session || !scene) return false;
    if (session.stage === 'hand') {
      caught = 0;
      return true;
    }
    // Let go short of half way, the label is rolling back: a hand that reaches for it again has it
    // where it is, and goes on from there. The step that was waiting for it to roll up ends here.
    if (session.stage !== 'rolling' || !rollingBack) return false;
    rollingBack = 0;
    session.stage = 'hand';
    caught = scene.hand.hold();
    scene.invalidate();
    return 'caught';
  },
  drag(dx) {
    if (session?.stage !== 'hand' || !scene) return;
    detail.setPullProgress(scene.hand.pull(caught + dx));
    scene.invalidate();
  },
  dragEnd() {
    void enqueue(async () => {
      if (session?.stage !== 'hand' || !scene) return;
      // Past half way it finishes on its own; short of that it rolls back.
      if (scene.hand.progress >= 0.5) return unroll();
      session.stage = 'rolling';
      const mine = (rollingBack = ++rolls);
      await scene.hand.roll(false);
      // Caught on its way back (`dragStart`): it is in the hand again, and not this step's any more.
      if (rollingBack !== mine) return;
      rollingBack = 0;
      if (session?.stage !== 'rolling') return;
      session.stage = 'hand';
      detail.setPullProgress(0);
    });
  },
});

function cardImage(element: HTMLElement) {
  return element.querySelector<HTMLElement>('.card-figure img');
}

function rectOf(element: HTMLElement): Rect {
  const r = (cardImage(element) ?? element).getBoundingClientRect();
  return { left: r.left, top: r.top, width: r.width, height: r.height };
}

function resolveOrigin(origin: Session['origin']): Origin {
  if (origin.kind === 'card' && 'element' in origin) return { kind: 'card', rect: rectOf(origin.element) };
  return origin as Origin;
}

function neighbours(project: Project) {
  const i = projects.indexOf(project);
  // The pages before and after, passing over a project that has none yet.
  return { prev: projects[open(i, -1) ?? -1] ?? null, next: projects[open(i, 1) ?? -1] ?? null };
}

// The tab is named after the project while its page is open, so a history
// entry or a shared tab says which one it is, and after the site otherwise.
const siteTitle = document.title;

function nameTab(project: Project | null) {
  document.title = project ? `${project.title} — ${t.site.name}` : siteTitle;
}

/** The click that asked for a project is over: it opened, or the address went elsewhere first. */
function forgetClick() {
  pendingOrigin = null;
  opening = false;
  window.clearTimeout(openingTimer);
}

/** Navigates to a project. The route handler does the opening. */
function openProject(project: Project, origin: Session['origin']) {
  if (session || opening) return;
  // From here until the project is open no other is taken: a second click in that moment is dropped.
  opening = true;
  // One timer: the wait of an earlier click must not end this one's early.
  window.clearTimeout(openingTimer);
  openingTimer = window.setTimeout(() => (opening = false), 1500);
  pendingOrigin = { project, origin };
  location.hash = `#/project/${project.slug}`;
}

function requestClose() {
  leave(routeOf(view));
}

/**
 * Opens a project, when its turn in the queue comes. By then, and again after
 * each wait on the way, the address may have moved on (Back, another project):
 * a project the address no longer asks for is not opened.
 */
async function showProject(project: Project) {
  const wanted = () => {
    const slug = parse(location.hash).slug;
    return slug !== undefined && bySlug(slug) === project;
  };
  const dropped = () => {
    if (pendingOrigin?.project === project) {
      pendingOrigin = null;
      opening = false;
    }
  };
  if (!wanted()) return dropped();
  if (session) {
    // Open already. A click for it that came meanwhile has nothing left to do,
    // and must not be taken for a later opening of the same project.
    if (session.project === project) return dropped();
    if (session.stage === 'sheet') return swapProject(project);
    // Another address while a can is in hand (Back, Forward, a typed address):
    // this one is put away first, and the other opens as an address does.
    await hideProject();
    if (!wanted()) return dropped();
  }
  // A click animates from where it was made. An address opened directly goes
  // straight to the project.
  const origin = pendingOrigin?.project === project ? pendingOrigin.origin : { kind: 'none' as const };
  if (pendingOrigin?.project === project) pendingOrigin = null;
  // The 3D can joins in only when there is something to animate from.
  const s = origin.kind !== 'none' && !reducedMotion() ? await ensureScene() : null;
  // Back while the scene's script was on its way: nothing opens.
  if (!wanted()) {
    if (!pendingOrigin) opening = false;
    return;
  }
  const three = !!s && (origin.kind === 'card' || !!s.machine);
  const mine: Session = (session = { project, origin, stage: 'taking', three });
  opening = false;
  unpoint();
  fillReadout();
  syncScreen();
  const { prev, next } = neighbours(project);
  detail.fill(project, prev, next, t.detail.link);
  nameTab(project);
  detail.open();

  if (!three || !s) {
    mine.stage = 'sheet';
    detail.say(fill(t.detail.status.sheet, { title: project.title }));
    await detail.showSheet(null);
    return;
  }

  s.interactive = false;
  s.setRunning(true);
  detail.say(fill(t.detail.status.vending, { title: project.title }));
  let reveal: (() => void) | undefined;
  if (origin.kind === 'card' && 'element' in origin) {
    // The picture on the card hands over to the 3D can: the canvas appears,
    // without a fade, only once the can has been drawn where the picture is.
    const picture = cardImage(origin.element);
    // The page stays where it is and dims behind the can.
    window.clearTimeout(fromCardTimer);
    html.classList.add('from-card');
    s.setOverlay(true);
    reveal = () =>
      void s.nextFrame().then(() => {
        // That frame may come late, or never while the canvas is at rest: only
        // the can still on its way or in the hand is shown. Closed, abandoned
        // or made a plain sheet meanwhile, the page stays as that left it.
        if (session !== mine || !mine.three || (mine.stage !== 'taking' && mine.stage !== 'hand')) return;
        html.classList.add('inspecting', 'dimmed');
        picture?.style.setProperty('visibility', 'hidden');
      });
  } else {
    // Out of the machine: what is coming stays written beside it until it is in the hand.
    html.classList.add('inspecting', 'taking');
  }
  let taken: boolean;
  try {
    taken = await s.hand.take(project, resolveOrigin(origin), reveal);
  } catch (error) {
    // The can could not be fetched. The project itself needs none of it.
    console.error(error);
    html.classList.remove('taking');
    return flatten(mine);
  }
  html.classList.remove('taking');
  // Closed on the way: the hand has put everything back, and closing follows in the queue.
  if (!taken || session !== mine) return;
  html.classList.add('inspecting');
  mine.stage = 'hand';
  detail.setPullProgress(0);
  detail.setPull(true, s.hand.canRect());
  detail.say(fill(touch() ? t.detail.status.readyTouch : t.detail.status.ready, { title: project.title }));
}

/**
 * Carries on without the 3D can: puts away everything that was set up for it
 * and shows the project as a plain sheet, which can be read and closed like
 * any other. Nothing is remembered, so the next project tries the can again.
 */
async function flatten(s: Session) {
  const shown = s.stage === 'sheet';
  if (s.origin.kind === 'card' && 'element' in s.origin) cardImage(s.origin.element)?.style.removeProperty('visibility');
  window.clearTimeout(fromCardTimer);
  html.classList.remove('inspecting', 'dimmed', 'from-card', 'taking');
  detail.setPull(false);
  detail.hideProblem();
  if (scene) {
    scene.hand.finish();
    scene.hand.blackout(false);
    scene.setOverlay(false);
    scene.interactive = true;
    scene.invalidate();
  }
  s.three = false;
  s.stage = 'sheet';
  // The machine's screen goes back from "vending" to the list.
  syncScreen();
  if (view === 'collection') scene?.setRunning(false);
  else scene?.setCurrent(selected);
  detail.say(fill(t.detail.status.sheet, { title: s.project.title }));
  if (!shown) await detail.showSheet(null);
}

/** How much of the label's unrolling is still to come when its back starts across: the end of one movement is the start of the next. */
const HANDOFF = 0.15;

async function unroll() {
  if (!session || !scene || (session.stage !== 'hand' && session.stage !== 'rolling')) return;
  session.stage = 'rolling';
  detail.setPullProgress(1);
  // The label's last stretch is slow, the spring coming to rest: the paper starts across while it does.
  await scene.hand.roll(true, HANDOFF);
  // Step one: the label turns over and its back states the problem. The can
  // and what is behind it stay in view.
  detail.showProblem(scene.hand.labelRect(true));
  session.stage = 'open';
  detail.say(fill(touch() ? t.detail.status.openTouch : t.detail.status.open, { title: session.project.title }));
}

/** Step two: from the unrolled label into the project. */
async function enterProject() {
  if (session?.stage !== 'open') return;
  session.stage = 'rolling';
  // The page grows out of the label and comes to rest narrower than the can
  // and its label on a wide window. They fade away behind it as it lands.
  let gone: Promise<void> | undefined;
  await detail.showSheet(detail.problemRect() ?? scene?.hand.labelRect() ?? null, () => {
    if (session?.three) gone = scene?.hand.recede();
  });
  await gone;
  session.stage = 'sheet';
  detail.say(fill(t.detail.status.sheet, { title: session.project.title }));
}

async function hideProject() {
  const s = session;
  if (!s || s.stage === 'closing') return;
  const wasSheet = s.stage === 'sheet';
  s.stage = 'closing';
  detail.setPull(false);
  if (s.three && scene) {
    // The can does not travel back: it fades where it is, with the sheet, and
    // the page or the machine behind it brightens again.
    html.classList.remove('dimmed');
    if (s.origin.kind === 'card' && 'element' in s.origin) cardImage(s.origin.element)?.style.removeProperty('visibility');
    detail.hideProblem(0.24);
    await Promise.all([wasSheet ? detail.hideSheet(null) : null, scene.hand.vanish()]);
    html.classList.remove('inspecting');
    // Cancelled if another card's can is shown before it runs (see `showProject`).
    window.clearTimeout(fromCardTimer);
    fromCardTimer = window.setTimeout(() => html.classList.remove('from-card'), 60);
    scene.setOverlay(false);
    scene.hand.blackout(false);
    scene.interactive = true;
    scene.invalidate();
  } else {
    await detail.hideSheet(null);
  }
  detail.close();
  session = null;
  nameTab(null);
  fillReadout();
  syncScreen();
  if (view === 'collection') scene?.setRunning(false);
  else {
    // The can is back on its shelf, still the chosen one.
    scene?.setCurrent(selected);
    applyScroll();
  }
}

/** Previous or next project without leaving the sheet. */
function stepProject(delta: number) {
  if (session?.stage !== 'sheet') return;
  const target = projects[open(projects.indexOf(session.project), delta) ?? -1];
  if (!target) return;
  // Replaces the entry, so Back still closes the sheet in one step.
  rewrite(`#/project/${target.slug}`);
  void enqueue(() => swapProject(target));
}

async function swapProject(project: Project) {
  const s = session;
  if (!s || s.stage !== 'sheet') return;
  const { prev, next } = neighbours(project);
  // Move the origin along, so closing returns the right can to the right place.
  if (s.three && scene) {
    if (s.origin.kind === 'machine') {
      const index = projects.indexOf(project);
      s.origin = { kind: 'machine', index };
      select(index);
      syncScreen();
    } else if (s.origin.kind === 'card' && 'element' in s.origin) {
      cardImage(s.origin.element)?.style.removeProperty('visibility');
      const element = document.getElementById(`can-${project.slug}`);
      if (element && !element.hidden) {
        element.scrollIntoView({ block: 'center' });
        cardImage(element)?.style.setProperty('visibility', 'hidden');
        s.origin = { kind: 'card', element };
      } else s.origin = { kind: 'none' };
    }
    await scene.hand.swap(project);
    scene.invalidate();
  }
  s.project = project;
  detail.fill(project, prev, next, t.detail.link);
  nameTab(project);
  // The next project is read from its label down, not from where the last one was left.
  detail.toTop();
  detail.say(fill(t.detail.status.sheet, { title: project.title }));
}

// ---------------------------------------------------------------- route handling

function onRoute(initial = false) {
  if (!initial) trackHash();
  const route = parse(location.hash);
  // The first route that shows something sets the mode. That is not always
  // the first call: an address of a project that is not here is replaced, and
  // the mode is set by the route that follows.
  const first = !viewSet;
  if (route.slug !== undefined) {
    const project = bySlug(route.slug);
    if (!project) {
      // No such project here, or not one that is shown. The visitor is told so
      // in a line that names neither the address nor any project, and is
      // left with the ones there are. On arrival the line waits a moment: a
      // screen reader only reads a status that changes after the page is up.
      window.setTimeout(() => announce(t.detail.missing), first ? 600 : 0);
      return leave(routeOf(view));
    }
    // A project that is only announced has no page. Its old address leads home, with nothing said.
    if (project.soon) {
      replacing = true;
      return location.replace(webgl ? '#/' : '#/collection');
    }
    hideAbout();
    if (first) {
      setView(webgl && !reducedMotion() ? 'vending' : 'collection', true);
      // Opened from a shared address: start at the machine, with this can chosen.
      if (view === 'vending') {
        select(projects.indexOf(project));
        goToFront(true);
      }
    }
    // A can on its way to the hand is not waited for when the address has
    // gone to another project: it is put back at once, and the other opens.
    // Its project is closed here and now, in the queue, not left to the other
    // one's opening: that opening does nothing if the address has moved on
    // again by its turn, even straight back to this project, and the dialog
    // would stay open with nothing in it.
    if (session?.stage === 'taking' && session.project !== project) {
      scene?.hand.abort();
      void enqueue(hideProject);
    }
    void enqueue(() => showProject(project));
    return;
  }
  // A can on its way is not waited for.
  if (session?.stage === 'taking') scene?.hand.abort();
  if (session) void enqueue(hideProject);
  // Back from a project that was clicked and has not opened yet (the scene's
  // script may still be on its way): that click is over, and the next one counts.
  else forgetClick();
  if (route.anchor !== undefined) {
    if (first) {
      setView(webgl ? 'vending' : 'collection', true);
      if (view === 'vending') goToFront(true);
    }
    const inPanel = view !== 'collection' && (route.anchor === 'about' || route.anchor === 'contact');
    if (inPanel) openAbout(route.anchor);
    else document.getElementById(route.anchor)?.scrollIntoView();
    return;
  }
  hideAbout();
  const next = route.view ?? 'vending';
  if (!webgl && next !== 'collection') {
    replacing = true;
    return location.replace('#/collection');
  }
  if (first || next !== view) setView(next, first);
  if (route.skip) {
    // Arrived by the skip link: the collection is shown, and focus goes to it.
    rewrite('#/collection');
    const target = $('collection');
    target.tabIndex = -1;
    target.focus();
  }
  if (route.front && view === 'vending') goToFront(first);
}

setupCollection({
  open(project, element) {
    const animate = webgl && !reducedMotion() && cardImage(element)?.matches('.card:not(.card--flat) img');
    openProject(project, animate ? { kind: 'card', element } : { kind: 'none' });
  },
  warm() {
    // First interest in a can: fetch the 3D parts before the click lands.
    if (webgl && !reducedMotion()) void ensureScene().then((s) => s?.hand.preload()).catch(() => {});
  },
});

window.addEventListener('hashchange', () => onRoute());
onReducedMotionChange(() => {
  html.classList.toggle('reduced', reducedMotion());
  layoutTrack();
  applyScroll();
});
touchQuery.addEventListener('change', () => {
  html.classList.toggle('touch', touch());
  onResize();
  fillReadout();
});
history.scrollRestoration = 'manual';
markModes();
onRoute(true);

if (import.meta.env.DEV) {
  // Handles for manual checks in the console. Not part of a production build.
  (window as any).__app = { session: () => session, view: () => view, selected: () => selected, trail: () => trail };
}
