import { withTooltip } from './tooltip';

/** What the tag says about a feature still in beta: the snow reliability (FR-SNOW-005). */
export const BETA_NOTE =
    'Beta: we are still adding snow data, so ratings may change. Coverage is still very incomplete: many ski areas have no rating yet.';

/** The tag "Beta" with its explanation as a tooltip (`styles/beta-tag.css`). */
export function betaTag(doc: Document): HTMLElement {
    const tag = doc.createElement('button');
    tag.type = 'button';
    tag.className = 'beta-tag';
    tag.textContent = 'Beta';
    return withTooltip(tag, BETA_NOTE, { onTap: true });
}

/** A name followed by the tag, e.g. in a heading. */
export function betaLabel(doc: Document, text: string): HTMLElement {
    const element = doc.createElement('span');
    element.className = 'beta-label';
    element.append(text, betaTag(doc));
    return element;
}
