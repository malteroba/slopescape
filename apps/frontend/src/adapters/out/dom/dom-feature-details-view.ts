import { faXmark } from '@fortawesome/free-solid-svg-icons';
import type { FeatureDetailsView } from '@/application/ports/feature-details-view';
import type { FeatureInfo } from '@/domain/feature-info';
import { FACT_ICONS } from './fact-icons';
import { createIcon } from './icons';
import { PIN_ICONS } from './pin-icons';

/**
 * The details of the selected lift, run or restaurant as a card: below the search field on wide screens, in the bottom sheet on
 * phones (`DomBottomSheet`). The close button and Escape call `onClose`.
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
        // one round badge per colour, e.g. a run that turns from blue to red; the first (on top) carries the feature's pin icon
        const swatch = doc.createElement('span');
        swatch.className = info.colors.length > 1 ? 'feature-swatches several' : 'feature-swatches';
        swatch.style.setProperty('--n', String(info.colors.length));
        info.colors.forEach((color, i) => {
            const dot = doc.createElement('span');
            dot.className = `feature-swatch feature-swatch-${info.kind}`;
            dot.style.setProperty('--i', String(i));
            dot.style.background = `#${color.toString(16).padStart(6, '0')}`;
            if (i === 0) dot.append(createIcon(doc, PIN_ICONS[info.icon]));
            swatch.appendChild(dot);
        });
        const heading = doc.createElement('div');
        heading.className = 'card-heading';
        const title = doc.createElement('h2');
        title.textContent = info.title;
        const category = doc.createElement('div');
        category.className = 'card-subtitle';
        category.textContent = info.category;
        heading.append(title, category);
        const close = doc.createElement('button');
        close.type = 'button';
        close.className = 'card-close';
        close.setAttribute('aria-label', 'Close');
        close.append(createIcon(doc, faXmark));
        close.addEventListener('click', () => this.onClose());
        header.append(swatch, heading, close);

        const facts = doc.createElement('dl');
        for (const fact of info.facts) {
            // icon in front of the label
            const term = doc.createElement('dt');
            const label = doc.createElement('span');
            label.textContent = fact.label;
            term.append(createIcon(doc, FACT_ICONS[fact.icon]), label);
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
