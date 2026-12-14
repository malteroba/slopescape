import type { FeatureDetailsView } from '@/application/ports/feature-details-view';
import type { FactIcon, FeatureInfo } from '@/domain/feature-info';
import { FACT_ICON_PATHS } from './fact-icons';

/**
 * The details of the selected lift or run as a card: below the search field on wide screens, in the middle of the
 * screen on phones (`style.css`). The close button and Escape call `onClose`.
 */
export class DomFeatureDetailsView implements FeatureDetailsView {
    constructor(
        private readonly element: HTMLElement,
        private readonly onClose: () => void
    ) {
        element.hidden = true;
        element.ownerDocument.addEventListener('keydown', (event) => {
            if (event.key === 'Escape' && !this.element.hidden) this.onClose();
        });
    }

    show(info: FeatureInfo): void {
        const doc = this.element.ownerDocument;
        const header = doc.createElement('header');
        // one dot per colour, e.g. a run that turns from blue to red
        const swatch = doc.createElement('span');
        swatch.className = info.colors.length > 1 ? 'feature-swatches several' : 'feature-swatches';
        swatch.style.setProperty('--n', String(info.colors.length));
        info.colors.forEach((color, i) => {
            const dot = doc.createElement('span');
            dot.className = `feature-swatch feature-swatch-${info.kind}`;
            dot.style.setProperty('--i', String(i));
            dot.style.background = `#${color.toString(16).padStart(6, '0')}`;
            swatch.appendChild(dot);
        });
        const heading = doc.createElement('div');
        heading.className = 'feature-heading';
        const title = doc.createElement('h2');
        title.textContent = info.title;
        const category = doc.createElement('div');
        category.className = 'feature-category';
        category.textContent = info.category;
        heading.append(title, category);
        const close = doc.createElement('button');
        close.type = 'button';
        close.className = 'feature-close';
        close.setAttribute('aria-label', 'Close');
        close.textContent = '×';
        close.addEventListener('click', () => this.onClose());
        header.append(swatch, heading, close);

        const facts = doc.createElement('dl');
        for (const fact of info.facts) {
            // icon in front of the label
            const term = doc.createElement('dt');
            const label = doc.createElement('span');
            label.textContent = fact.label;
            term.append(factIcon(doc, fact.icon), label);
            const value = doc.createElement('dd');
            value.textContent = fact.value;
            facts.append(term, value);
        }
        this.element.replaceChildren(header, ...(info.facts.length > 0 ? [facts] : []));
        this.element.hidden = false;
    }

    hide(): void {
        this.element.hidden = true;
        this.element.replaceChildren();
    }
}

const SVG_NS = 'http://www.w3.org/2000/svg';

function factIcon(doc: Document, icon: FactIcon): SVGSVGElement {
    const svg = doc.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    const path = doc.createElementNS(SVG_NS, 'path');
    path.setAttribute('d', FACT_ICON_PATHS[icon]);
    svg.appendChild(path);
    return svg;
}
