/**
 * What on the site can be selected, and what cannot.
 *
 * The site is driven by drags: a label is dragged off its can, the list on
 * the machine is dragged, a page is scrolled by its content. A browser takes
 * any drag that starts on something it could select as the start of a text
 * selection, and one that starts on blank paper, a picture or a heading runs
 * from there to wherever the pointer ends: the whole page went blue, as if
 * everything had been selected, and the nearer the top the drag ended the
 * more of it.
 *
 * So nothing is selectable but running text that someone may want to copy:
 * a project's page, About and Contact (`PROSE`, and the same list in
 * base.css). A drag along that text selects it as anywhere else. A drag that
 * starts anywhere else selects nothing, and clears what was selected before.
 * No picture can be dragged out of the page, and a long press on a touch
 * screen does not offer to save one or to select the words on a label.
 */
export const PROSE = '.sheet-question, .sheet-title, .sheet-description, .sheet-facts, .sheet-link, .about-body, .contact-list';

const element = (target: EventTarget | null) => (target instanceof Element ? target : target instanceof Node ? target.parentElement : null);
/** Anything typed into is left to the browser as well. The site has none yet; one added later must not be caught by this. */
const TYPED = 'input, textarea, [contenteditable]';
const inProse = (target: EventTarget | null) => !!element(target)?.closest(`${PROSE}, ${TYPED}`);

export function guardSelection() {
  // The style sheet says the same (`user-select`). This is for a browser that starts a selection all the same.
  document.addEventListener('selectstart', (e) => {
    if (!inProse(e.target)) e.preventDefault();
  });
  // A gesture that starts off the text drops whatever was selected. Only the
  // main button starts one: the right button opens the menu that has Copy in
  // it, wherever on the page it is pressed, and the selection is what it copies.
  document.addEventListener(
    'pointerdown',
    (e) => {
      if (e.button !== 0) return;
      if (!inProse(e.target)) document.getSelection()?.removeAllRanges();
    },
    true,
  );
  // Nothing is dragged out of the page: not a picture, not a link's address.
  document.addEventListener('dragstart', (e) => e.preventDefault());
  // A long press on a touch screen: no menu to save a picture or copy a label. A mouse keeps its menu.
  document.addEventListener('contextmenu', (e) => {
    const touch = (e as PointerEvent).pointerType === 'touch' || (e as PointerEvent).pointerType === 'pen';
    if (touch && !inProse(e.target) && !element(e.target)?.closest('a[href]')) e.preventDefault();
  });
}
