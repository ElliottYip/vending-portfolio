import { fill as fillText, t, type Project } from './content';
import { reducedMotion } from './motion';
import { keepTrying } from './pictures';

/**
 * Running text whose last line is never a word or two left over: its closing
 * words, enough of them to make about sixteen letters, are kept on one line
 * together. The words themselves are as written.
 */
function setProse(el: HTMLElement, text: string) {
  const words = text.trim().split(/\s+/);
  let keep = Math.min(2, words.length);
  while (keep < Math.min(4, words.length - 1) && words.slice(-keep).join(' ').length < 16) keep++;
  if (words.length <= keep) return void (el.textContent = text);
  const tail = document.createElement('span');
  tail.className = 'keep-together';
  tail.textContent = words.slice(-keep).join(' ');
  el.replaceChildren(`${words.slice(0, -keep).join(' ')} `, tail);
}

export interface Rect {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface DetailHandlers {
  close(): void;
  /** A click on the empty part of the dialog, beside whatever it shows. */
  aside(): void;
  prev(): void;
  next(): void;
  /** The label was clicked, or the button was activated. */
  unroll(): void;
  /** The unrolled label was pressed: go on to the project. */
  enter(): void;
  /** False: no drag now. 'caught': the label was on its way back by itself and is held where it was. */
  dragStart(): boolean | 'caught';
  /** `dx` is the horizontal drag distance in CSS pixels, never negative. */
  drag(dx: number): void;
  dragEnd(): void;
}

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

/** How far a pressed pointer may wander, in pixels, and still be a click and not a drag. */
const DRAG = 6;

/**
 * The project dialog: first a drag surface while the can is in hand, then the
 * sheet that the unrolled label turns into. All text here is real HTML.
 */
export class DetailView {
  private dialog = $<HTMLDialogElement>('detail');
  private pullLayer = $('pull');
  private pullButton = $<HTMLButtonElement>('pull-button');
  private sheet = $('sheet');
  private problem = $<HTMLButtonElement>('problem');
  private problemFold = $('problem-fold');
  private label = $<HTMLImageElement>('sheet-label');
  private status = $('detail-status');
  private canRect: Rect | null = null;
  private returnFocus: HTMLElement | null = null;
  /** Opened by `open` and not yet put away by `close`, whatever the browser did to the dialog meanwhile. */
  private shown = false;
  /** When a pointer last let go of the button under the can. The click that follows it is not a second request. */
  private pressedAt = -1e9;
  /** The paper coming across the label (`showProblem`), while it does and after. */
  private across: Animation | null = null;

  constructor(private on: DetailHandlers) {
    $('detail-close').addEventListener('click', () => on.close());
    $('sheet-prev').addEventListener('click', () => on.prev());
    $('sheet-next').addEventListener('click', () => on.next());
    // The keyboard, and anything else that clicks without a pointer. A press
    // with a pointer is followed from pointerdown (`bindDrag`), because it may turn into a drag.
    this.pullButton.addEventListener('click', () => {
      if (performance.now() - this.pressedAt > 700) on.unroll();
    });
    this.problem.addEventListener('click', () => on.enter());
    // A click on the empty part of the dialog closes it, like the Close button.
    // A click, and nothing else: pressed on the empty part, not moved, let go
    // there. The browser also sends the dialog a click when a press that began
    // on something inside it (the can, the label, text being selected) is let
    // go over the empty part, and that is the end of a drag, not a request.
    let pressed: { x: number; y: number; id: number } | null = null;
    this.dialog.addEventListener(
      'pointerdown',
      (e) => {
        pressed = e.target === this.dialog && e.button === 0 ? { x: e.clientX, y: e.clientY, id: e.pointerId } : null;
      },
      true,
    );
    this.dialog.addEventListener(
      'pointermove',
      (e) => {
        if (pressed && e.pointerId === pressed.id && Math.hypot(e.clientX - pressed.x, e.clientY - pressed.y) > DRAG) pressed = null;
      },
      true,
    );
    this.dialog.addEventListener('pointercancel', () => (pressed = null), true);
    this.dialog.addEventListener('click', (e) => {
      const was = pressed;
      pressed = null;
      if (e.target !== this.dialog || !was) return;
      if (Math.hypot(e.clientX - was.x, e.clientY - was.y) > DRAG) return;
      // The paper is still coming across. Where it has not reached yet a press goes through it to
      // the dialog, and the hand that has just let go of the label is still there: a second tug or
      // a click out of habit in that half second is at the label, not beside it.
      if (this.across?.playState === 'running') return;
      on.aside();
    });
    // Escape asks to close; the page decides how. It is taken at the key
    // itself: the dialog's own `cancel` cannot always be stopped (Chrome sends
    // one that is not cancelable when nothing on the page has been clicked or
    // typed since it loaded, and again after one has just been stopped), and
    // the browser then shuts the dialog by itself, with no fade and nothing
    // tidied. Listening on the document also covers the moment when focus has
    // dropped out of the dialog, as when the focused Next button is disabled.
    document.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape' || !this.shown || e.defaultPrevented) return;
      e.preventDefault();
      on.close();
    });
    // The platform back gesture, and any close request the key handler did not see.
    this.dialog.addEventListener('cancel', (e) => {
      e.preventDefault();
      on.close();
    });
    // Closed by the browser all the same: finish the job, so the page is never left locked.
    // The event comes a moment after the closing. By then the dialog may have
    // been opened again for another project, which is not to be closed.
    this.dialog.addEventListener('close', () => {
      if (this.shown && !this.dialog.open) on.close();
    });
    // Should focus be on the dialog itself while the can is held, Enter still does what the status line says.
    this.dialog.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && e.target === this.dialog && !this.pullLayer.hidden) {
        e.preventDefault();
        on.unroll();
      }
    });
    this.dialog.addEventListener('keydown', (e) => {
      if (this.sheet.hidden || e.altKey || e.metaKey || e.ctrlKey) return;
      if (e.key === 'ArrowLeft') on.prev();
      if (e.key === 'ArrowRight') on.next();
    });
    this.bindDrag();
    // A label that did not arrive leaves its place empty, in the paper's colour, and is asked for again.
    keepTrying(this.label);
  }

  open() {
    if (this.shown) return;
    this.shown = true;
    this.returnFocus = document.activeElement as HTMLElement | null;
    this.sheet.hidden = true;
    this.pullLayer.hidden = true;
    this.problem.hidden = true;
    this.dialog.showModal();
    document.documentElement.classList.add('locked');
  }

  close() {
    // Not `dialog.open`: the browser may already have closed it (see `cancel` above).
    if (!this.shown) return;
    this.shown = false;
    if (this.dialog.open) this.dialog.close();
    document.documentElement.classList.remove('locked');
    this.sheet.hidden = true;
    this.pullLayer.hidden = true;
    this.problem.hidden = true;
    // The paper's turn ends with it: the next thing shown is not held up by this one's last moments.
    this.across?.cancel();
    this.across = null;
    this.returnFocus?.focus({ preventScroll: true });
    this.returnFocus = null;
  }

  say(text: string) {
    this.status.textContent = text;
  }

  fill(project: Project, prev: Project | null, next: Project | null, linkLabel: string) {
    $('sheet-code').textContent = project.code;
    $('sheet-category').textContent = project.category;
    $('sheet-question').textContent = project.question;
    $('sheet-title').textContent = project.title;
    setProse($('sheet-description'), project.description);
    $('problem-code').textContent = `${project.code} · ${project.title}`;
    $('problem-question').textContent = project.question;
    setProse($('problem-text'), project.problem);
    const stage = $('sheet-stage');
    stage.hidden = !project.stage;
    stage.textContent = project.stage ?? '';

    // The label's ingredients as text: the picture is small on a phone, and silent to a screen reader.
    const facts = project.facts ?? {};
    const rows: [string, string[]][] = [
      [t.label.goesIn, facts.goesIn ? [facts.goesIn] : []],
      [t.label.comesOut, facts.comesOut ?? []],
      [t.label.madeWith, facts.madeWith ? [facts.madeWith] : []],
      [t.label.status, facts.status ? [facts.status] : []],
    ];
    const list = $('sheet-facts-list');
    list.replaceChildren();
    for (const [name, values] of rows) {
      if (!values.length) continue;
      const group = document.createElement('div');
      const term = document.createElement('dt');
      term.textContent = name;
      group.append(term);
      for (const value of values) {
        const item = document.createElement('dd');
        item.textContent = value;
        group.append(item);
      }
      list.append(group);
    }
    $('sheet-facts').hidden = !list.childElementCount;

    // The QR code on the label can be pressed: the link lies over it.
    const qr = $('sheet-qr');
    qr.hidden = !project.qr;
    if (project.qr) {
      for (const [key, value] of [['left', project.qr.x], ['top', project.qr.y], ['width', project.qr.width], ['height', project.qr.height]] as const) {
        qr.style.setProperty(key, `${(value * 100).toFixed(3)}%`);
      }
    }

    const siteRow = $('sheet-site-row');
    const site = $<HTMLAnchorElement>('sheet-site');
    siteRow.hidden = !project.site;
    if (project.site) {
      const host = new URL(project.site).host;
      site.href = project.site;
      $('sheet-site-text').textContent = fillText(t.detail.site, { host });
      site.setAttribute('aria-label', fillText(t.detail.siteName, { title: project.title, host }));
    } else {
      site.removeAttribute('href');
      site.removeAttribute('aria-label');
    }

    const row = $('sheet-link-row');
    const link = $<HTMLAnchorElement>('sheet-link');
    row.hidden = !project.link;
    if (project.link) {
      link.href = project.link;
      link.firstChild!.textContent = `${linkLabel} `;
    } else link.removeAttribute('href');
    // Not the last project's label, and not its empty place, while this one is on its way.
    if (this.label.getAttribute('src') !== (project.flat ?? '')) this.label.classList.remove('is-missing');
    this.label.src = project.flat ?? '';
    // A button that is about to go may be the one in use. Focus then moves to
    // the other one, or to Close, and does not fall back to the page.
    let stranded = false;
    const set = (button: string, name: string, other: Project | null) => {
      const el = $<HTMLButtonElement>(button);
      if (!other && document.activeElement === el) stranded = true;
      el.hidden = !other;
      $(name).textContent = other ? `${other.code} ${other.title}` : '';
    };
    set('sheet-prev', 'sheet-prev-name', prev);
    set('sheet-next', 'sheet-next-name', next);
    if (stranded) $(next ? 'sheet-next' : prev ? 'sheet-prev' : 'detail-close').focus({ preventScroll: true });
  }

  /** Back to the top of the page, where the label is: another project has taken its place. */
  toTop() {
    this.dialog.scrollTop = 0;
  }

  /** Shows or hides the drag surface. `can` is where the can is on screen. */
  setPull(visible: boolean, can: Rect | null = null) {
    this.pullLayer.hidden = !visible;
    this.canRect = can;
    if (visible && can) {
      this.placePull(can);
      this.pullButton.focus({ preventScroll: true });
    }
  }

  /** Moves the button under the can, where the can is now. Also after the window changed size. */
  placePull(can: Rect) {
    this.canRect = can;
    this.pullButton.style.left = `${can.left + can.width / 2}px`;
    this.pullButton.style.top = `${Math.min(window.innerHeight - 76, can.top + can.height + 22)}px`;
  }

  /**
   * Step one. The unrolled label turns over: its back is plain paper with the
   * question and what the project solves. The paper is the label, edge for
   * edge (`label` is where the 3D label is on the page); when the words need
   * more room than that, the whole label is taller. It comes across from the
   * free edge as the unrolling ends, one movement after the other.
   */
  showProblem(label: Rect | null) {
    const card = this.problem;
    this.pullLayer.hidden = true;
    card.hidden = false;
    card.getAnimations().forEach((a) => a.cancel());
    if (label) this.placeProblem(label);
    card.focus({ preventScroll: true });
    if (reducedMotion()) return;
    // Turned over from the free edge back towards the can. The shade is the
    // fold travelling with it.
    // It sets off at speed, taking over from the label, which is still moving as it starts, and
    // slows to a stop.
    const timing = { duration: 460, easing: 'cubic-bezier(0.22, 0.6, 0.2, 1)' };
    this.across = card.animate([{ clipPath: 'inset(0 0 0 100%)' }, { clipPath: 'inset(0 0 0 0)' }], timing);
    this.problemFold.animate(
      [
        { transform: 'translateX(0)', opacity: 1 },
        { transform: `translateX(${-card.offsetWidth}px)`, opacity: 1, offset: 0.92 },
        { transform: `translateX(${-card.offsetWidth}px)`, opacity: 0 },
      ],
      timing,
    );
  }

  /** Lays the paper over the label, where the label is now. Also after the window changed size. */
  placeProblem(label: Rect) {
    const card = this.problem;
    if (card.hidden) return;
    card.style.left = `${label.left}px`;
    card.style.width = `${label.width}px`;
    card.style.minHeight = `${label.height}px`;
    card.style.top = `${label.top}px`;
    // Small labels get smaller type before they get taller.
    card.style.setProperty('--label', `${label.width}px`);
    // Kept on the page if it has grown past the bottom.
    const over = card.getBoundingClientRect().bottom - (window.innerHeight - 12);
    if (over > 0) card.style.top = `${Math.max(12, label.top - over)}px`;
  }

  /** Takes the paper away, at once or with the can as it fades. */
  hideProblem(seconds = 0) {
    const card = this.problem;
    if (card.hidden) return;
    if (!seconds || reducedMotion()) {
      card.hidden = true;
      return;
    }
    void card
      .animate([{ opacity: 1 }, { opacity: 0 }], { duration: seconds * 1000, easing: 'ease-in' })
      // Only when the fade ran to its end: one that was cut short means the
      // paper has been asked for again.
      .finished.then(
        () => (card.hidden = true),
        () => {},
      );
  }

  /** Where the problem card is, for the sheet to grow out of. */
  problemRect(): Rect | null {
    if (this.problem.hidden) return null;
    const r = this.problem.getBoundingClientRect();
    return { left: r.left, top: r.top, width: r.width, height: r.height };
  }

  /** Fades the hint once the label is moving. */
  setPullProgress(progress: number) {
    this.pullButton.style.opacity = String(Math.max(0, 1 - progress * 8));
  }

  private bindDrag() {
    const layer = this.pullLayer;
    let start: { x: number; y: number; id: number; button: boolean; caught: boolean } | null = null;
    let moved = false;
    layer.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      const held = this.on.dragStart();
      if (!held) return;
      // The button says "Drag the label", so a drag may begin on it as well as on the can.
      start = { x: e.clientX, y: e.clientY, id: e.pointerId, button: !!(e.target as HTMLElement).closest('button'), caught: held === 'caught' };
      moved = false;
      layer.setPointerCapture(e.pointerId);
      layer.classList.add('is-dragging');
    });
    // A press on the can would take focus off the button and leave it on the
    // dialog, where Enter does nothing. The can is not a control: focus stays.
    layer.addEventListener('mousedown', (e) => {
      if (!(e.target as HTMLElement).closest('button')) e.preventDefault();
    });
    layer.addEventListener('pointermove', (e) => {
      if (!start || e.pointerId !== start.id) return;
      const dx = e.clientX - start.x;
      if (Math.abs(dx) > DRAG) moved = true;
      if (moved) this.on.drag(Math.max(0, dx));
    });
    /** Whatever the pointer did, the keyboard carries on from the button. */
    const keepFocus = () => {
      if (!layer.hidden && document.activeElement !== this.pullButton) this.pullButton.focus({ preventScroll: true });
    };
    const end = (e: PointerEvent) => {
      if (!start || e.pointerId !== start.id) return;
      const at = start;
      start = null;
      layer.classList.remove('is-dragging');
      if (at.button) this.pressedAt = performance.now();
      keepFocus();
      if (moved) return this.on.dragEnd();
      // A press that did not move is a click: on the button or the can it unrolls the label.
      const c = this.canRect;
      const pad = 24;
      if (at.button || (c && at.x >= c.left - pad && at.x <= c.left + c.width + pad && at.y >= c.top - pad && at.y <= c.top + c.height + pad)) {
        this.on.unroll();
      } else this.on.close();
    };
    layer.addEventListener('pointerup', end);
    // Taken away by the system (a gesture, a notification). A drag is let go
    // of; a press that had not moved is nothing, and above all not a click.
    layer.addEventListener('pointercancel', (e) => {
      if (!start || e.pointerId !== start.id) return;
      const at = start;
      start = null;
      layer.classList.remove('is-dragging');
      keepFocus();
      // A label that was stopped on its way back goes on back: it is not left half open.
      if (moved || at.caught) this.on.dragEnd();
    });
  }

  /**
   * Shows the sheet. With `from`, the sheet starts scaled and clipped so that
   * its label picture sits exactly on the 3D label, then grows into place.
   * `covering` is called as it starts to, once the picture is there to show.
   */
  async showSheet(from: Rect | null, covering?: () => void) {
    const sheet = this.sheet;
    sheet.hidden = false;
    this.dialog.scrollTop = 0;
    this.pullLayer.hidden = true;
    this.problem.hidden = true;
    // Focus was on what has just been hidden. It goes into the page at once, not to the document behind the dialog.
    this.focusSheet();
    if (!this.label.complete) await this.label.decode().catch(() => {});
    covering?.();
    if (!reducedMotion()) await this.animateSheet(from, false);
    // Again only if focus has left the page meanwhile: a reader who has moved on to a link stays there.
    if (!this.dialog.contains(document.activeElement)) this.focusSheet();
  }

  async hideSheet(to: Rect | null) {
    if (this.sheet.hidden) return;
    if (!reducedMotion()) {
      this.dialog.scrollTop = 0;
      await this.animateSheet(to, true);
    }
    this.sheet.hidden = true;
  }

  private focusSheet() {
    $('detail-close').focus({ preventScroll: true });
  }

  private animateSheet(rect: Rect | null, reverse: boolean) {
    const sheet = this.sheet;
    sheet.getAnimations().forEach((a) => a.cancel());
    const timing: KeyframeAnimationOptions = {
      duration: rect ? 520 : 200,
      easing: 'cubic-bezier(0.22, 0.7, 0.2, 1)',
      direction: reverse ? 'reverse' : 'normal',
      fill: 'both',
    };
    let frames: Keyframe[];
    if (rect) {
      const s = sheet.getBoundingClientRect();
      const f = this.label.getBoundingClientRect();
      const scale = rect.width / f.width;
      const ox = f.left - s.left;
      const oy = f.top - s.top;
      sheet.style.transformOrigin = `${ox}px ${oy}px`;
      const inset = `inset(${oy}px ${s.right - f.right}px ${s.bottom - f.bottom}px ${ox}px)`;
      frames = [
        { transform: `translate(${rect.left - f.left}px, ${rect.top - f.top}px) scale(${scale})`, clipPath: inset },
        { transform: 'none', clipPath: 'inset(0px 0px 0px 0px)' },
      ];
    } else {
      frames = [
        { opacity: 0, transform: 'translateY(12px)' },
        { opacity: 1, transform: 'none' },
      ];
    }
    const animation = sheet.animate(frames, timing);
    // Never wait on the animation alone: if the browser stops ticking it
    // (seen after Escape in headless Chrome), closing must still complete.
    const timeout = new Promise<void>((resolve) => setTimeout(resolve, Number(timing.duration) + 200));
    return Promise.race([animation.finished, timeout]).then(
      () => {
        // Keep the end state of a reverse run until the sheet is hidden.
        if (!reverse) animation.cancel();
      },
      () => {},
    );
  }
}
