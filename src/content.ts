import data from 'virtual:content';

export interface Project {
  /** Shelf code, as printed on the label: A1. It follows the published list, so it can change. */
  code: string;
  /** The stable key, and the project's address. */
  slug: string;
  title: string;
  category: string;
  question: string;
  description: string;
  /** One or two sentences on what the project solves, shown on the unrolled label. */
  problem: string;
  /** The label's "ingredients", also set as text in the detail sheet. */
  facts: { goesIn?: string; comesOut?: string[]; madeWith?: string; status?: string } | null;
  /** Source code, when it is public. */
  link: string | null;
  /** Where the project itself is online. */
  site: string | null;
  /** A status to show beside the category, for a project that is not finished. */
  stage: string | null;
  /**
   * Announced, not open yet (`comingSoon` in content/projects.json). Its can is on the shelf and
   * in the collection, but it cannot be chosen, taken or opened, and it has no question,
   * description, ingredients or flat print in this build.
   */
  soon: boolean;
  /** Where the QR code is on the flat picture of the print, as shares of its width and height. None on a can that is only announced, and on a hand-drawn can that leaves the back panel out. */
  qr: { x: number; y: number; width: number; height: number } | null;
  group: string | null;
  /** The print's main colour, linear RGB: what the can shows until its artwork has loaded. */
  paper: [number, number, number];
  /** The colour of the can under the part of the print that comes off, linear RGB: the print's own ground. None: bare metal. */
  ground: [number, number, number] | null;
  /** The print all the way round the can, and a small copy for the shelf. */
  label: string;
  thumb: string;
  /** The part of the print that comes off, laid flat. None for a project that is only announced. */
  flat: string | null;
  image: string;
  imageIsRender: boolean;
  /** Strip of frames of the can turning, for the collection. */
  turn: string | null;
  pending: boolean;
}

export const projects: Project[] = data.projects;
export const t = data.strings;

export const bySlug = (slug: string) => projects.find((p) => p.slug === slug);

/**
 * The project `delta` places from `index` that can be taken, passing over any that is only
 * announced. `null` when there is none that way. With `delta` 0 it is `index` itself if that
 * one can be taken, or else the nearest after it, or else the nearest before.
 */
export function open(index: number, delta: number): number | null {
  if (delta === 0) return projects[index] && !projects[index].soon ? index : (open(index, 1) ?? open(index, -1));
  const way = Math.sign(delta);
  let left = Math.abs(delta);
  for (let i = index + way; i >= 0 && i < projects.length; i += way) if (!projects[i].soon && --left === 0) return i;
  return null;
}

/** Fills `{name}` placeholders in a UI string. */
export function fill(text: string, values: Record<string, string | number>) {
  return text.replace(/\{(\w+)\}/g, (_m, k: string) => String(values[k] ?? ''));
}
