import './tube-text.css';
import chars from './assets/chars.json';

/**
 * Neon tube lettering.
 *
 * One element per letter: the glass edge, the bright core, the dark section
 * and the bloom are drawn in CSS from per-letter custom properties. `signal`
 * is the current through the tubes, 0 to about 100, sampled along the width of
 * the caption, so letters catch and die one after another.
 *
 * The font is set in capitals: A to Z with the common accents, digits and a
 * little punctuation (the same set as scripts/make-outlines.mjs).
 */

export type Tone = 'cyan' | 'blue' | 'red' | 'amber';
export type Signal = readonly number[];

// Hot spots and glass transmission are each tube's own, whatever the current.
// [gain, hot spot x %, hot spot y %, dark section %]
const circuits = [
  [0.99, 24, 79, 63],
  [0.76, 68, 24, 32],
  [0.91, 43, 65, 38],
  [0.7, 78, 69, 48],
  [0.96, 38, 29, 68],
  [0.82, 71, 35, 59],
  [0.68, 23, 40, 38],
  [0.94, 64, 78, 28],
];

// Offsets from the default advance for pairs that would otherwise gape.
const pairSpacing: Record<string, string> = {};

/** The characters there are tubes for: the list scripts/make-outlines.mjs writes. */
const SUPPORTED = new Set<string>(chars);

/** True when every character of `text` exists in the tube font. */
export const tubeCanSet = (text: string) => [...text.toUpperCase()].every((c) => SUPPORTED.has(c));

export interface TubeTextOptions {
  tone?: Tone;
  /** Decorative copies (a second colour layer, a reflection) are hidden from assistive technology. */
  decorative?: boolean;
  /** What a screen reader announces. Defaults to the text as given, not upper-cased. */
  label?: string;
}

export class TubeText {
  readonly element = document.createElement('span');
  /** Upper-cased text as set in tubes. */
  readonly caption: string;
  private letters: { element: HTMLElement; progress: number; drive: number }[] = [];

  constructor(text: string, options: TubeTextOptions = {}) {
    const caption = (this.caption = text.toUpperCase());
    const root = this.element;
    root.className = 'tube-text';
    root.dataset.tone = options.tone ?? 'cyan';
    if (options.decorative) root.setAttribute('aria-hidden', 'true');
    else {
      // One image with one name: read as a sentence, never letter by letter.
      root.setAttribute('role', 'img');
      root.setAttribute('aria-label', options.label ?? text);
    }

    for (const word of caption.matchAll(/\S+/g)) {
      const wordElement = document.createElement('span');
      wordElement.className = 'tube-word';
      wordElement.setAttribute('aria-hidden', 'true');
      Array.from(word[0]).forEach((glyph, index) => {
        const code = glyph.charCodeAt(0);
        const pair = word[0].slice(Math.max(0, index - 1), index + 1);
        const position = word.index + index;
        const progress = position / Math.max(1, caption.length - 1);
        const circuit = (code + position * 3 + index * 2) % circuits.length;
        const [gain, hotX, hotY, shadow] = circuits[circuit];

        const letter = document.createElement('span');
        letter.className = 'tube-letter';
        const style = letter.style;
        if (index > 0 && pairSpacing[pair]) style.setProperty('--pair-spacing', pairSpacing[pair]);
        style.setProperty('--gain', String(gain));
        style.setProperty('--drive', '1');
        style.setProperty('--hot-x', `${hotX}%`);
        style.setProperty('--hot-y', `${hotY}%`);
        style.setProperty('--shadow-position', `${shadow}%`);
        style.setProperty('--bend', `${49 + circuit * 17}deg`);

        const ink = document.createElement('span');
        ink.className = 'tube-ink';
        ink.dataset.glyph = glyph;
        ink.textContent = glyph;
        letter.append(ink);
        wordElement.append(letter);
        this.letters.push({ element: letter, progress, drive: 1 });
      });
      root.append(wordElement);
    }
  }

  set tone(tone: Tone) {
    this.element.dataset.tone = tone;
  }

  /**
   * Sets the current through each letter. `null` means steady and fully on.
   * Returns the mean drive, 0 to 1, for anything that follows the light.
   */
  setSignal(signal: Signal | null | undefined) {
    let sum = 0;
    for (const letter of this.letters) {
      const drive = signal?.length ? signal[Math.round(letter.progress * (signal.length - 1))] / 100 : signal ? 0 : 1;
      sum += Math.min(1, drive);
      if (drive === letter.drive) continue;
      letter.drive = drive;
      letter.element.style.setProperty('--drive', String(drive));
    }
    return this.letters.length ? sum / this.letters.length : 0;
  }

  /** Mean drive, 0 to 1, of the letters in each of `count` equal stretches of the caption. */
  levels(count: number) {
    const sums = new Array<number>(count).fill(0);
    const sizes = new Array<number>(count).fill(0);
    for (const letter of this.letters) {
      const part = Math.min(count - 1, Math.floor(letter.progress * count));
      sums[part] += Math.min(1, letter.drive);
      sizes[part]++;
    }
    return sums.map((sum, i) => (sizes[i] ? sum / sizes[i] : 0));
  }
}
