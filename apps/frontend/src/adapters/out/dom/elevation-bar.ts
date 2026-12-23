/** Upper end of the scale. */
const SCALE_M = 4000;

/**
 * An elevation range on a scale from sea level to 4000 m, the same everywhere, so ski areas can be compared (styles in
 * `ski-area-card.css`); decorative, the elevations are given as text.
 */
export function elevationBar(doc: Document, minM: number, maxM: number): HTMLElement {
    const share = (elevation: number): number => Math.min(1, Math.max(0, elevation / SCALE_M)) * 100;
    const bar = doc.createElement('div');
    bar.className = 'elevation-bar';
    bar.setAttribute('aria-hidden', 'true');
    const range = doc.createElement('span');
    range.style.left = `${share(minM)}%`;
    range.style.right = `${100 - share(maxM)}%`;
    bar.append(range);
    return bar;
}
