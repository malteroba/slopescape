const SVG_NS = 'http://www.w3.org/2000/svg';

/** Two ridges, the farther one first, in a box of 390 × 100; higher at the right, away from the name. */
const RIDGES = [
    'M0 88 60 76 96 81 150 60 178 67 232 38 252 48 296 14 322 36 340 28 390 56V100H0Z',
    'M0 96 90 86 140 90 206 68 236 76 286 52 316 66 352 46 390 64V100H0Z',
];

/** A pale mountain ridge behind the header of the ski-area card, over its whole size (`styles/ski-area-card.css`); decorative. */
export function mountainRidge(doc: Document): SVGSVGElement {
    const svg = doc.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('class', 'mountain-ridge');
    svg.setAttribute('viewBox', '0 0 390 100');
    svg.setAttribute('preserveAspectRatio', 'none');
    svg.setAttribute('aria-hidden', 'true');
    for (const d of RIDGES) {
        const path = doc.createElementNS(SVG_NS, 'path');
        path.setAttribute('d', d);
        svg.append(path);
    }
    return svg;
}
