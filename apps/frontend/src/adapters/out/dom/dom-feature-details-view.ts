import type { FeatureDetailsView } from '@/application/ports/feature-details-view';
import type { FeatureInfo } from '@/domain/feature-info';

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
        const swatch = doc.createElement('span');
        swatch.className = `feature-swatch feature-swatch-${info.kind}`;
        swatch.style.background = `#${info.color.toString(16).padStart(6, '0')}`;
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
            const term = doc.createElement('dt');
            term.textContent = fact.label;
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
