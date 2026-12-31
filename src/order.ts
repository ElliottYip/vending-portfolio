import { fill, t, type Project } from './content';
import type { Rect } from './detail';

interface OrderHandlers {
  select(index: number): void;
  step(delta: number): void;
  vend(): void;
  /** Chooses a project and vends it, in one go. */
  take(index: number): void;
}

/**
 * The machine's display is a field of dots behind the glass, and everything
 * on it is set in whole dots. These are its measures: how many dots, how much
 * of the glass round the field is plain black, and where the heading and the
 * rows go. The 3D screen draws from them and the real list is laid out by
 * them, so a row on the page is the row that is lit.
 */
export const PANEL = {
  cols: 120,
  rows: 234,
  /** The black border of the glass round the field, as a share of the glass's width and of its height. */
  edgeX: 0.022,
  /** The most of the glass's width the field takes when its dots are sized to the pixels. */
  fill: 0.965,
  edgeY: 0.01152,
  /** Dark dots above the heading and under the list, and left and right of the lettering. */
  pad: 6,
  inset: 7,
  /** From the top margin to the first row: the heading, its rule and the gap under it. The rule is `rule` dots down. */
  head: 16,
  rule: 11,
  /** A row is this many dots at most, and never fewer than a line with its tails and one dark dot. */
  rowMost: 15,
  rowLeast: 10,
};

/** Rows for `count` cans: how many dots each takes, and how many dots the list has to show them in. */
export function panelRows(count: number) {
  const room = PANEL.rows - PANEL.pad * 2 - PANEL.head;
  // Every can on the glass at once where the rows can stay apart; the list
  // only scrolls when there are more cans than that.
  const row = Math.max(PANEL.rowLeast, Math.min(PANEL.rowMost, Math.floor(room / Math.max(count, 1))));
  return { row, room, top: PANEL.pad + PANEL.head };
}

/**
 * How many device pixels a dot is across, for a glass `width` device pixels
 * wide in the resting view. A grid of dots near the size of a pixel only
 * draws cleanly where it repeats exactly on the pixels: any other size drifts
 * against them and shows as broad waves. So from two pixels up the dots take
 * the largest size on this ladder that fits the glass, and the panel is that
 * much narrower inside its black border. Under two pixels the seams are not
 * drawn at all and the panel simply fills the glass.
 */
const LADDER = [2, 2.2, 2.4, 2.5, 2.6, 2.8, 3, 3.2, 3.4, 3.5, 3.6, 3.8, 4, 4.5, 5, 6, 7, 8];
export function dotPitch(width: number) {
  const most = (width * PANEL.fill) / PANEL.cols;
  if (most < LADDER[0]) return (width * (1 - 2 * PANEL.edgeX)) / PANEL.cols;
  if (most >= LADDER[LADDER.length - 1]) return most;
  let pitch = LADDER[0];
  for (const step of LADDER) if (step <= most) pitch = step;
  return pitch;
}

/**
 * The same measures in CSS pixels, for a glass of the given size on the page
 * drawn at `ratio` device pixels to one: what the real list over the glass is
 * laid out by. `pitch` is the height of one dot.
 */
export function listMetrics(rect: { width: number; height: number }, count: number, ratio: number) {
  const pitch = dotPitch(rect.width * ratio) / ratio;
  return {
    pad: (rect.height - PANEL.rows * pitch) / 2 + PANEL.pad * pitch,
    inset: (rect.width - PANEL.cols * pitch) / 2 + PANEL.inset * pitch,
    head: PANEL.head * pitch,
    rule: PANEL.rule * pitch,
    row: panelRows(count).row * pitch,
    // The real lettering is not seen over the glass; it only has to fit its row.
    type: 9 * pitch,
    pitch,
  };
}

/**
 * The machine's screen as real elements. In the front view the camera is
 * square on to the machine, so a list laid over the 3D screen lines up with it
 * row for row. On wide windows it is never seen: the lettering is the screen's
 * own texture, and this list is what is pointed at, clicked, scrolled, driven
 * from the keyboard and read by a screen reader. On narrow windows the same list sits
 * under the machine instead, visible and larger.
 */
export class OrderPanel {
  private screen = document.getElementById('order-screen')!;
  private list = document.getElementById('order-list')!;
  private options: HTMLElement[] = [];
  private _index = -1;
  /** The row under the pointer, or -1. */
  hover = -1;
  /** Called when the scroll position changes. */
  onChange: (() => void) | null = null;
  /** Called when the pointer comes onto a row, with where the pointer is, and with -1 when it leaves. */
  onPoint: ((index: number, x: number, y: number) => void) | null = null;
  /** Set while a mouse drag is scrolling the list, so its release is not a click. */
  private dragged = false;

  constructor(
    projects: Project[],
    readonly on: OrderHandlers,
  ) {
    document.getElementById('order-count')!.textContent = String(projects.length);
    projects.forEach((p, i) => {
      const option = document.createElement('div');
      option.id = `order-option-${i}`;
      option.className = 'order-option';
      option.setAttribute('role', 'option');
      option.setAttribute('aria-selected', 'false');
      const code = document.createElement('span');
      code.className = 'order-code';
      code.textContent = p.code;
      const title = document.createElement('span');
      title.className = 'order-title';
      // The inner span is what slides when the name is longer than the glass.
      const name = document.createElement('span');
      name.textContent = p.title;
      title.append(name);
      option.append(code, title);
      if (p.soon) {
        // Announced only: the row stays, dimmed and marked, and cannot be chosen.
        option.classList.add('is-soon');
        option.setAttribute('aria-disabled', 'true');
        option.setAttribute('aria-label', fill(t.order.soonName, { code: p.code, title: p.title }));
        const mark = document.createElement('span');
        mark.className = 'order-soon';
        mark.textContent = t.order.soon;
        option.append(mark);
      }
      // On every move, not only on the way in: after the keyboard has taken
      // the readout, a pointer already on a row takes it back by moving.
      const over = (e: PointerEvent) => {
        if (e.pointerType === 'touch') return;
        this.hover = i;
        this.onPoint?.(i, e.clientX, e.clientY);
      };
      option.addEventListener('pointerenter', over);
      option.addEventListener('pointermove', over);
      option.addEventListener('pointerleave', (e) => {
        if (this.hover !== i) return;
        this.hover = -1;
        this.onPoint?.(-1, e.clientX, e.clientY);
      });
      // A click takes the can: there is nothing to confirm. Not at the end of a drag of the list.
      option.addEventListener('click', () => !this.dragged && on.take(i));
      this.list.append(option);
      this.options.push(option);
    });
    this.list.addEventListener('keydown', (e) => this.onKey(e));
    this.list.addEventListener('scroll', () => this.onChange?.(), { passive: true });
    this.setupDrag();
    // At either end of the list the wheel carries on to the page. Passive: the
    // browser's own scrolling is never blocked or replaced.
    this.list.addEventListener(
      'wheel',
      (e) => {
        const { scrollTop, scrollHeight, clientHeight } = this.list;
        const atTop = scrollTop <= 0 && e.deltaY < 0;
        const atEnd = scrollTop + clientHeight >= scrollHeight - 1 && e.deltaY > 0;
        if (atTop || atEnd) window.scrollBy(0, e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY);
      },
      { passive: true },
    );
    this.setupTouch();
  }

  /**
   * The same for a finger. The list does not hand its scrolling on by itself
   * (that is what keeps it from bouncing at its ends), so at the top of the
   * list a pull downwards moves the page instead, back out from the machine,
   * and carries on a little after a quick one. Passive: nothing of the
   * browser's own scrolling is blocked.
   */
  private setupTouch() {
    let last: { y: number; t: number } | null = null;
    let speed = 0;
    let carried = false;
    this.list.addEventListener(
      'touchstart',
      (e) => {
        last = e.touches.length === 1 ? { y: e.touches[0].clientY, t: e.timeStamp } : null;
        speed = 0;
        carried = false;
      },
      { passive: true },
    );
    this.list.addEventListener(
      'touchmove',
      (e) => {
        if (!last || e.touches.length !== 1) return;
        const y = e.touches[0].clientY;
        // How far the content should move up: positive for a finger going up.
        const dy = last.y - y;
        const dt = Math.max(1, e.timeStamp - last.t);
        last = { y, t: e.timeStamp };
        const { scrollTop, scrollHeight, clientHeight } = this.list;
        const atTop = scrollTop <= 0 && dy < 0;
        const atEnd = scrollTop + clientHeight >= scrollHeight - 1 && dy > 0;
        if (!atTop && !atEnd) {
          carried = false;
          return;
        }
        carried = true;
        speed = 0.7 * speed + 0.3 * (dy / dt);
        window.scrollBy(0, dy);
      },
      { passive: true },
    );
    const end = () => {
      // A flick goes on for a moment, as the page's own scrolling would.
      if (carried && Math.abs(speed) > 0.3) window.scrollBy({ top: speed * 320, behavior: 'smooth' });
      last = null;
      carried = false;
    };
    this.list.addEventListener('touchend', end, { passive: true });
    this.list.addEventListener('touchcancel', () => ((last = null), (carried = false)), { passive: true });
  }

  /** The list scrolls with the wheel and with touch on its own. This adds dragging with a mouse. */
  private setupDrag() {
    let start: { y: number; top: number } | null = null;
    this.list.addEventListener('pointerdown', (e) => {
      if (e.pointerType !== 'mouse' || e.button !== 0) return;
      start = { y: e.clientY, top: this.list.scrollTop };
      this.dragged = false;
    });
    window.addEventListener('pointermove', (e) => {
      if (!start) return;
      const dy = e.clientY - start.y;
      if (Math.abs(dy) > 5) this.dragged = true;
      if (this.dragged) this.list.scrollTop = start.top - dy;
    });
    const release = () => {
      start = null;
      // Cleared after the click that follows this release has been ignored.
      window.setTimeout(() => (this.dragged = false));
    };
    window.addEventListener('pointerup', release);
    // A drag the system took away (a menu, another window) is over too.
    window.addEventListener('pointercancel', release);
  }

  get index() {
    return this._index;
  }

  set index(value: number) {
    this._index = value;
    this.options.forEach((o, i) => o.setAttribute('aria-selected', String(i === value)));
    const option = this.options[value];
    if (option) {
      this.list.setAttribute('aria-activedescendant', option.id);
      // Keeps the chosen row in view without moving the page.
      // Measured from the list itself: `offsetTop` counts from the screen,
      // heading included, and would leave rows hidden above when stepping up.
      const top = option.getBoundingClientRect().top - this.list.getBoundingClientRect().top - this.list.clientTop + this.list.scrollTop;
      const bottom = top + option.offsetHeight;
      if (top < this.list.scrollTop) this.list.scrollTop = top;
      else if (bottom > this.list.scrollTop + this.list.clientHeight) this.list.scrollTop = bottom - this.list.clientHeight;
    } else this.list.removeAttribute('aria-activedescendant');
  }

  /**
   * Lays the list over the 3D screen, with type sized in real pixels.
   * `null` leaves placement to the stylesheet (the stacked layout).
   */
  place(rect: Rect | null, quad: { x: number; y: number }[] | null = null, ratio = 1) {
    const style = this.screen.style;
    // Seen from above the glass is not quite a rectangle.
    // The list is laid out as a rectangle and then mapped onto the glass's four
    // corners, so each row is where the texture shows it and can be clicked.
    style.transformOrigin = '0 0';
    style.transform = rect && quad ? ontoQuad(rect.width, rect.height, quad, rect.left, rect.top) : '';
    if (!rect) {
      for (const key of ['left', 'top', 'width', 'height']) style.removeProperty(key);
      for (const key of ['--row', '--type', '--head', '--rule', '--pad', '--inset']) style.removeProperty(key);
      this.measure();
      return;
    }
    const m = listMetrics(rect, this.options.length, ratio);
    style.left = `${rect.left}px`;
    style.top = `${rect.top}px`;
    style.width = `${rect.width}px`;
    style.height = `${rect.height}px`;
    style.setProperty('--row', `${m.row}px`);
    style.setProperty('--type', `${m.type}px`);
    style.setProperty('--head', `${m.head}px`);
    style.setProperty('--rule', `${m.rule}px`);
    style.setProperty('--pad', `${m.pad}px`);
    style.setProperty('--inset', `${m.inset}px`);
    this.measure();
  }

  get scrollTop() {
    return this.list.scrollTop;
  }

  /**
   * Marks the names that do not fit and by how much, so the stylesheet can
   * slide them into view on hover and selection.
   */
  measure() {
    for (const option of this.options) {
      const title = option.querySelector<HTMLElement>('.order-title')!;
      const over = Math.ceil(title.firstElementChild!.getBoundingClientRect().width - title.clientWidth);
      option.classList.toggle('is-long', over > 0);
      option.style.setProperty('--over', `${Math.max(0, over)}px`);
      // A steady reading pace whatever the length.
      option.style.setProperty('--slide', `${Math.max(2.4, over / 14 + 2)}s`);
    }
  }

  private onKey(e: KeyboardEvent) {
    const last = this.options.length - 1;
    const actions: Record<string, () => void> = {
      ArrowDown: () => this.on.step(1),
      ArrowRight: () => this.on.step(1),
      ArrowUp: () => this.on.step(-1),
      ArrowLeft: () => this.on.step(-1),
      Home: () => this.on.select(0),
      End: () => this.on.select(last),
      Enter: () => this.on.vend(),
      ' ': () => this.on.vend(),
    };
    const action = actions[e.key];
    if (!action) return;
    e.preventDefault();
    action();
  }
}

/**
 * The CSS transform that takes a box of `w` by `h`,
 * whose top left is at (`left`, `top`), onto four points on the page (top
 * left, clockwise).
 */
function ontoQuad(w: number, h: number, quad: { x: number; y: number }[], left: number, top: number) {
  const [p0, p1, p2, p3] = quad.map((p) => ({ x: p.x - left, y: p.y - top }));
  // Unit square to quad (Heckbert), then scaled from the box.
  const dx1 = p1.x - p2.x;
  const dx2 = p3.x - p2.x;
  const dx3 = p0.x - p1.x + p2.x - p3.x;
  const dy1 = p1.y - p2.y;
  const dy2 = p3.y - p2.y;
  const dy3 = p0.y - p1.y + p2.y - p3.y;
  const det = dx1 * dy2 - dx2 * dy1;
  const g = (dx3 * dy2 - dx2 * dy3) / det;
  const k = (dx1 * dy3 - dx3 * dy1) / det;
  const a = p1.x - p0.x + g * p1.x;
  const b = p3.x - p0.x + k * p3.x;
  const d = p1.y - p0.y + g * p1.y;
  const e = p3.y - p0.y + k * p3.y;
  const m = [a / w, d / w, 0, g / w, b / h, e / h, 0, k / h, 0, 0, 1, 0, p0.x, p0.y, 0, 1];
  return `matrix3d(${m.map((v) => +v.toFixed(8)).join(',')})`;
}
