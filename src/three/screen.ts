import { CanvasTexture, LinearFilter, LinearMipmapLinearFilter, SRGBColorSpace } from 'three';
import type { Project } from '../content';
import { t } from '../content';
import { PANEL, panelRows } from '../order';
import { CAP, TAIL, TALL_CAP, fit, hasTall, measure, set, setTall } from './dot-font';

/**
 * What the machine's display shows, drawn from project data on every change.
 *
 * The display is a dot-matrix panel: `PANEL.cols` by `PANEL.rows` dots, each
 * either dark or lit in one colour. This draws which dots are lit, one texel
 * to a dot, and nothing else. How a dot looks (its round shape, the dark
 * seam between two, the glow, the glass in front) is the material's work:
 * see screen-glass.ts.
 *
 * The source model shipped a baked PROJECT INDEX texture. Drawing it here keeps
 * unpublished project names out of the build and lets the screen react.
 */

export interface ScreenState {
  /** `list` is the index. `status` shows a can on its way out. */
  layout: 'list' | 'status';
  current: number;
  /** The row under the pointer, or -1. */
  hover: number;
  /** How far the list is scrolled, in dots. */
  scroll: number;
  on: boolean;
}

type Colour = readonly [number, number, number];
/** A lit dot, and the steps under it a panel like this can show. sRGB. */
const INK: Colour = [143, 227, 242];
/** The codes and the heading: a step under the names. */
const CODE: Colour = [84, 160, 180];
/** Rules, and marks that are there but not the point. */
const DIM: Colour = [40, 92, 110];
/** A row the pointer is on: every dot of it glows a little, and its lettering is at full strength. */
const BAND: Colour = [22, 58, 72];
const FULL: Colour = [208, 248, 255];
/** What the machine is doing, while a can is on its way. */
const HOT: Colour = [255, 138, 76];
/** A row that cannot be chosen: its code, its name and the word at its right end, all a step down. */
const OFF: Colour = [52, 112, 132];
const DARK: Colour = [0, 0, 0];

const { cols: COLS, rows: ROWS } = PANEL;

export class ScreenUI {
  readonly texture: CanvasTexture;
  private canvas = document.createElement('canvas');
  private ctx: CanvasRenderingContext2D;
  private image: ImageData;
  private last = '';
  /** Rows the lettering may not leave: the list is cut off at its top and bottom. */
  private clip = { top: 0, bottom: ROWS };

  constructor(private projects: Project[]) {
    this.canvas.width = COLS;
    this.canvas.height = ROWS;
    this.ctx = this.canvas.getContext('2d')!;
    this.image = this.ctx.createImageData(COLS, ROWS);
    this.texture = new CanvasTexture(this.canvas);
    this.texture.colorSpace = SRGBColorSpace;
    this.texture.flipY = false;
    // Smaller copies are kept, and used by themselves once the dots are too
    // small to tell apart: from far off, and on a phone, the lettering then
    // thins out into rows of light, as a real panel's does.
    this.texture.minFilter = LinearMipmapLinearFilter;
    this.texture.magFilter = LinearFilter;
    this.texture.anisotropy = 8;
  }

  /** Redraws when the state differs from the last draw. Returns true if it drew. */
  draw(state: ScreenState) {
    const key = JSON.stringify(state);
    if (key === this.last) return false;
    this.last = key;
    const data = this.image.data;
    for (let i = 0; i < data.length; i += 4) {
      data[i] = data[i + 1] = data[i + 2] = 0;
      data[i + 3] = 255;
    }
    this.clip = { top: 0, bottom: ROWS };
    if (state.on && state.layout === 'list') this.list(state);
    else if (state.on) this.status(state);
    this.ctx.putImageData(this.image, 0, 0);
    this.texture.needsUpdate = true;
    return true;
  }

  /** Lights one dot. */
  private dot(x: number, y: number, colour: Colour) {
    if (x < 0 || x >= COLS || y < this.clip.top || y >= this.clip.bottom) return;
    const i = (y * COLS + x) * 4;
    const data = this.image.data;
    data[i] = colour[0];
    data[i + 1] = colour[1];
    data[i + 2] = colour[2];
  }

  private fill(x0: number, y0: number, x1: number, y1: number, colour: Colour) {
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) this.dot(x, y, colour);
  }

  /** Sets a line with the tops of its capitals at `y`. Returns its width in dots. */
  private text(s: string, x: number, y: number, colour: Colour, gap = 1) {
    return set(s, x, y, (px, py) => this.dot(px, py, colour), gap);
  }

  /** The heading every board has: the word at the left, the number of cans at the right, a rule under both. */
  private head() {
    const left = PANEL.inset;
    const right = COLS - PANEL.inset;
    const count = String(this.projects.length);
    this.text(String(t.order.screenHead).toUpperCase(), left, PANEL.pad + 1, CODE, 2);
    this.text(count, right - measure(count), PANEL.pad + 1, CODE);
    this.fill(left, PANEL.pad + PANEL.rule, right, PANEL.pad + PANEL.rule + 1, DIM);
  }

  /**
   * The index, as a machine's panel sets it: a heading with the number of
   * cans at its right end, then a row for each can, its code and its name.
   * The chosen row is reversed, every dot of its band lit and the lettering
   * dark; the row under the pointer glows. The rows are where `listMetrics`
   * puts the real list's, so a row here is where the pointer finds it.
   */
  private list(state: ScreenState) {
    const left = PANEL.inset;
    const right = COLS - PANEL.inset;
    this.head();
    const { row, room, top } = panelRows(this.projects.length);
    this.clip = { top, bottom: top + room };
    const codes = Math.max(...this.projects.map((p) => measure(p.code)), 0);
    const nameLeft = left + codes + 4;
    // Where the capitals start in a row, and the band behind a chosen row: the lettering, its tails, and a dot or two round them.
    const rise = Math.floor((row - CAP) / 2);
    const around = Math.min(3, rise - 1);
    this.projects.forEach((p, i) => {
      const y = top + i * row - state.scroll;
      if (y + row <= top || y >= top + room) return;
      if (p.soon) {
        // Announced only: the row is there, dimmed, with the word at its right end. It is never the chosen row and does not light.
        const word = String(t.order.soon).toUpperCase();
        const at = right - measure(word);
        this.text(p.code, left, y + rise, OFF);
        this.text(fit(p.title, at - 4 - nameLeft), nameLeft, y + rise, OFF);
        this.text(word, at, y + rise, OFF);
        return;
      }
      const on = i === state.current;
      const over = !on && i === state.hover;
      if (on || over) this.fill(left - 3, y + rise - around, right + 3, Math.min(y + row, y + rise + CAP + Math.max(around, TAIL + 1)), on ? INK : BAND);
      this.text(p.code, left, y + rise, on ? DARK : over ? FULL : CODE);
      this.text(fit(p.title, right - nameLeft), nameLeft, y + rise, on ? DARK : over ? FULL : INK);
    });
    this.clip = { top: 0, bottom: ROWS };

    // More cans than rows: a mark at the right edge shows where in the list the glass is.
    const all = this.projects.length * row;
    if (all > room) {
      const x = COLS - 4;
      for (let y = top; y < top + room; y += 2) this.dot(x, y, DIM);
      const from = top + Math.round((state.scroll / all) * room);
      this.fill(x, from, x + 1, from + Math.round((room / all) * room), CODE);
    }
  }

  /**
   * While a can is on its way: a status page, set as the index is. The same
   * heading, then the can (its code a step taller than the rest, its name
   * under it), a rule, what the machine is doing, and a mark for every can
   * with this one lit. Everything is in the list's own lettering, one dot to
   * a stroke, and it is set from the top down with the rest of the glass dark.
   */
  private status(state: ScreenState) {
    const p = this.projects[state.current];
    if (!p) return;
    const left = PANEL.inset;
    const right = COLS - PANEL.inset;
    const wide = right - left;
    const line = CAP + TAIL + 3;
    this.head();
    let y = PANEL.pad + PANEL.head + 3;
    if (hasTall(p.code)) {
      setTall(p.code, left, y, (px, py) => this.dot(px, py, INK));
      y += TALL_CAP + 6;
    } else {
      this.text(p.code, left, y, INK, 2);
      y += CAP + 6;
    }
    // The name on one line where it fits, as in the index; a longer one goes on at the next word.
    const lines: string[] = [];
    for (const word of p.title.split(/\s+/)) {
      const joined = lines.length ? `${lines[lines.length - 1]} ${word}` : word;
      if (lines.length && measure(joined) <= wide) lines[lines.length - 1] = joined;
      else lines.push(word);
    }
    for (const text of lines.slice(0, 3)) {
      this.text(fit(text, wide), left, y, INK);
      y += line;
    }
    y += 1;
    this.fill(left, y, right, y + 1, DIM);
    y += 7;
    this.text('▸', left, y, HOT);
    this.text(String(t.order.vending).toUpperCase(), left + 6, y, HOT, 2);
    y += line;
    this.text(fit(String(t.order.pickup), wide), left, y, CODE);
    y += line + 3;
    // One mark per can. The one on its way is lit.
    const n = this.projects.length;
    const step = Math.max(2, Math.floor(wide / Math.max(n, 1)));
    for (let i = 0; i < n; i++) this.fill(left + i * step, y, left + i * step + step - 1, y + 2, i === state.current ? INK : DIM);
  }

  dispose() {
    this.texture.dispose();
  }
}
