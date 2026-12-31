import { bySlug, fill, projects, t, type Project } from './content';
import { reducedMotion } from './motion';
import { setupSign } from './collection-sign';
import { keepTrying } from './pictures';

interface CollectionHandlers {
  open(project: Project, card: HTMLElement): void;
  /** The visitor showed interest in a can, before any click. */
  warm(): void;
}

interface Filter {
  label: string;
  neon?: string;
  test(card: HTMLElement): boolean;
}

/**
 * The collection is static HTML written at build time (config/content-plugin.ts).
 * This adds what needs script: filtering, the turning can, and handing a
 * clicked card to the shared can animation. Cards are never re-rendered; the
 * can animation holds on to their elements.
 */
export function setupCollection(on: CollectionHandlers) {
  const list = document.getElementById('cards')!;
  const cards = [...list.querySelectorAll<HTMLElement>('.card')];
  const aisles = [...list.querySelectorAll<HTMLElement>('.aisle')];

  // Without script, a title link lands on the card's own text, which carries
  // the link's fragment as its id. With script the page routes that fragment
  // itself, and a matching id would make the browser drop keyboard focus on
  // every open, so the ids go.
  for (const more of list.querySelectorAll('.card-more[id]')) more.removeAttribute('id');

  // A can whose picture did not arrive keeps its place and is asked for again.
  for (const img of list.querySelectorAll<HTMLImageElement>('.card-figure img')) keepTrying(img);

  list.addEventListener('click', (e) => {
    const target = e.target as HTMLElement;
    const link = target.closest<HTMLAnchorElement>('.card-title a');
    if (!link || e.metaKey || e.ctrlKey || e.shiftKey) return;
    const card = link.closest<HTMLElement>('.card')!;
    const project = bySlug(link.hash.replace('#/project/', ''));
    if (!project) return;
    e.preventDefault();
    on.open(project, card);
  });
  let warmed = false;
  const warm = () => {
    if (warmed) return;
    warmed = true;
    on.warm();
  };
  list.addEventListener('pointerenter', warm, { capture: true, passive: true });
  list.addEventListener('focusin', warm);
  list.addEventListener('touchstart', warm, { passive: true });

  setupTurn(list);
  setupFilters(cards, aisles);
  setupSign();
}

/**
 * The can turns once when a card is pointed at or focused. The frames are one
 * extra picture per can, fetched the first time that card draws attention, so
 * a visitor who only scrolls never downloads them. Touch screens, reduced
 * motion and data saving skip it: the still picture is the whole experience.
 */
function setupTurn(list: HTMLElement) {
  const saveData = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData;
  if (saveData || !window.matchMedia('(hover: hover)').matches) return;

  const failures = new WeakMap<HTMLElement, number>();
  const prepare = (e: Event) => {
    if (reducedMotion()) return;
    const card = (e.target as HTMLElement).closest?.<HTMLElement>('.card');
    const strip = card?.querySelector<HTMLElement>('.card-turn[data-turn]');
    // A can that is only announced does not turn: it is not to be opened.
    if (!card || !strip || card.classList.contains('card--soon')) return;
    const url = strip.dataset.turn!;
    // Claimed at once, so a second event on the same card does not fetch again.
    delete strip.dataset.turn;
    const tries = (failures.get(strip) ?? 0) + 1;
    const image = new Image();
    image.src = url;
    image
      .decode()
      .then(() => {
        strip.style.backgroundImage = `url("${url}")`;
        // The style sheet starts the turn from this class, if the card still has attention.
        card.classList.add('card--turns');
      })
      .catch(() => {
        // It did not arrive (offline, perhaps). The next look at this card asks again, a few times at most.
        failures.set(strip, tries);
        if (tries < 3) strip.dataset.turn = url;
      });
  };
  list.addEventListener('pointerover', prepare, { passive: true });
  list.addEventListener('focusin', prepare);
}

/**
 * Filters. Categories in the source data are one per project, so they do not
 * group anything. Groups come from the `group` field in content/projects.json,
 * named in content/site.json. Without groups the machine's shelves are offered.
 */
function setupFilters(cards: HTMLElement[], aisles: HTMLElement[]) {
  const filters: Filter[] = [{ label: t.collection.all, test: () => true }];
  const groups: Record<string, { label: string; neon: string }> = t.collection.groups ?? {};
  const keys = Object.keys(groups).filter((key) => projects.some((p) => p.group === key));
  if (keys.length > 1) {
    for (const key of keys) filters.push({ label: groups[key].label, neon: groups[key].neon, test: (c) => c.dataset.group === key });
  } else {
    const rows = [...new Set(projects.map((p) => p.code[0]))];
    if (rows.length > 1) {
      for (const row of rows) filters.push({ label: fill(t.collection.shelf, { row }), test: (c) => c.dataset.row === row });
    }
  }
  const open = projects.filter((p) => p.link).length;
  if (open > 0 && open < projects.length) filters.push({ label: t.collection.open, test: (c) => 'open' in c.dataset });
  if (filters.length < 2) return;

  const bar = document.getElementById('filters')!;
  const count = document.getElementById('filter-count')!;
  const buttons = filters.map((filter, i) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'chip';
    button.textContent = filter.label;
    if (filter.neon) button.dataset.neon = filter.neon;
    button.setAttribute('aria-pressed', String(i === 0));
    button.addEventListener('click', () => apply(i));
    bar.append(button);
    return button;
  });
  bar.hidden = false;

  function apply(index: number) {
    let shown = 0;
    buttons.forEach((b, i) => b.setAttribute('aria-pressed', String(i === index)));
    for (const card of cards) {
      const visible = filters[index].test(card);
      // `hidden` on the card itself: the can animation reads it.
      card.hidden = !visible;
      if (visible) shown++;
    }
    for (const aisle of aisles) {
      const visible = [...aisle.querySelectorAll<HTMLElement>('.card')].filter((c) => !c.hidden);
      aisle.hidden = visible.length === 0;
      // The layout depends on how many cans stand on a shelf and which is first.
      aisle.dataset.count = String(visible.length);
      for (const card of aisle.querySelectorAll('.card--lead, .card--last')) card.classList.remove('card--lead', 'card--last');
      // The first can that has a question to show beside it: not one that is only announced.
      visible.find((c) => !c.classList.contains('card--soon'))?.classList.add('card--lead');
      visible.at(-1)?.classList.add('card--last');
      const label = aisle.querySelector('.aisle-count');
      if (label) label.textContent = visible.length === 1 ? t.collection.canOne : fill(t.collection.canMany, { n: visible.length });
    }
    count.textContent = index === 0 ? '' : shown ? fill(t.collection.count, { n: shown, total: cards.length }) : t.collection.empty;
  }
}
