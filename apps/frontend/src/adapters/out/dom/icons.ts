import type { IconDefinition } from '@fortawesome/free-solid-svg-icons';

const SVG_NS = 'http://www.w3.org/2000/svg';

/**
 * An inline SVG of a Font Awesome icon (ADR-0029) or one from Temaki (`temaki-icons.ts`), coloured by `currentColor` and sized by the CSS class `icon`
 * (`styles/base.css`). Decorative: hidden from assistive technology.
 */
export function createIcon(doc: Document, definition: Pick<IconDefinition, 'icon'>, className?: string): SVGSVGElement {
    const [width, height, , , pathData] = definition.icon;
    const svg = doc.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('class', className !== undefined ? `icon ${className}` : 'icon');
    svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
    svg.setAttribute('aria-hidden', 'true');
    for (const d of Array.isArray(pathData) ? pathData : [pathData]) {
        const path = doc.createElementNS(SVG_NS, 'path');
        path.setAttribute('d', d);
        svg.appendChild(path);
    }
    return svg;
}
