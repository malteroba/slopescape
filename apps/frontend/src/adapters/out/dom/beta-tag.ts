/** What the tag says about a feature still in beta: the snow reliability (FR-SNOW-005). */
export const BETA_NOTE =
    'Beta: we are still adding snow data, so ratings may change. Coverage is still very incomplete: many ski areas have no rating yet.';

/** Space to the edges of the window. */
const MARGIN_PX = 8;

let noteCount = 0;

/**
 * The tag "Beta" with its explanation as a tooltip (`styles/beta-tag.css`): shown by pointing at it, by the keyboard focus and by a tap, as
 * there is no pointer on phones. The tooltip is a popover, so neither a scrolling panel nor a dialog cuts it off; the browser closes it with
 * Escape or a tap elsewhere.
 */
export function betaTag(doc: Document): HTMLElement {
    const note = doc.createElement('span');
    note.className = 'beta-note';
    note.id = `beta-note-${++noteCount}`;
    note.setAttribute('role', 'tooltip');
    note.setAttribute('popover', 'auto');
    note.textContent = BETA_NOTE;

    const tag = doc.createElement('button');
    tag.type = 'button';
    tag.className = 'beta-tag';
    tag.textContent = 'Beta';
    tag.setAttribute('aria-describedby', note.id);

    const hide = (): void => {
        doc.removeEventListener('scroll', hide, true);
        if (note.matches(':popover-open')) note.hidePopover();
    };
    const show = (): void => {
        if (note.matches(':popover-open')) return;
        note.showPopover();
        place(note, tag);
        // it would stay where it is while the tag moves away
        doc.addEventListener('scroll', hide, true);
    };
    const element = doc.createElement('span');
    element.className = 'beta';
    element.append(tag, note);
    // on the element around both, so the pointer can move onto the tooltip
    element.addEventListener('pointerenter', ({ pointerType }) => {
        if (pointerType === 'mouse') show();
    });
    // a finger leaves at the end of the tap that shows it
    element.addEventListener('pointerleave', ({ pointerType }) => {
        if (pointerType === 'mouse') hide();
    });
    tag.addEventListener('focus', show);
    tag.addEventListener('blur', hide);
    // the tap that closes an open popover is one on the tag too
    tag.addEventListener('click', show);
    return element;
}

/** A name followed by the tag, e.g. in a heading. */
export function betaLabel(doc: Document, text: string): HTMLElement {
    const element = doc.createElement('span');
    element.className = 'beta-label';
    element.append(text, betaTag(doc));
    return element;
}

/** Below the tag, or above it without room there, and always inside the window. */
function place(note: HTMLElement, tag: HTMLElement): void {
    const { clientWidth, clientHeight } = note.ownerDocument.documentElement;
    const { left, top, bottom } = tag.getBoundingClientRect();
    const { offsetWidth: width, offsetHeight: height } = note;
    note.style.left = `${Math.max(MARGIN_PX, Math.min(left, clientWidth - width - MARGIN_PX))}px`;
    note.style.top = `${bottom + height + MARGIN_PX <= clientHeight ? bottom : Math.max(MARGIN_PX, top - height)}px`;
}
