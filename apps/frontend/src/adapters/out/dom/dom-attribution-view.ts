import type { AttributionView } from '@/application/ports/attribution-view';
import type { Attributions } from '@/domain/legal/attributions';

/** Names whose licence or usage terms ask for a link. */
const LINKED_NAMES: Readonly<Record<string, string>> = {
    'OpenStreetMap contributors': 'https://www.openstreetmap.org/copyright',
    'Open-Meteo': 'https://open-meteo.com/',
    'CC BY 4.0': 'https://creativecommons.org/licenses/by/4.0/',
    'CC BY-SA 3.0': 'https://creativecommons.org/licenses/by-sa/3.0/',
};
const LINK = new RegExp(`(https://[^\\s,;)]+|${Object.keys(LINKED_NAMES).join('|')})`);

/**
 * Shows the attributions that belong on the map in the attribution bar and the others in a list of the About dialog, which
 * a button in the bar opens. URLs (without `https://`) and the linked names become links.
 */
export class DomAttributionView implements AttributionView {
    constructor(
        private readonly bar: HTMLElement,
        private readonly aboutList: HTMLElement,
        private readonly openAbout: () => void
    ) {}

    showAttributions({ onMap, about }: Attributions): void {
        const entries: (string | HTMLElement)[][] = onMap.map((text) => this.withLinks(text));
        if (about.length > 0) entries.push([this.aboutButton()]);
        this.bar.replaceChildren(...entries.flatMap((entry, i) => (i === 0 ? entry : [' · ', ...entry])));
        this.aboutList.replaceChildren(
            ...about.map((text) => {
                const item = this.aboutList.ownerDocument.createElement('li');
                item.append(...this.withLinks(text));
                return item;
            })
        );
    }

    private aboutButton(): HTMLButtonElement {
        const button = this.bar.ownerDocument.createElement('button');
        button.type = 'button';
        button.textContent = 'More data sources';
        button.addEventListener('click', this.openAbout);
        return button;
    }

    private withLinks(text: string): (string | HTMLAnchorElement)[] {
        // split with a capturing group: every odd part is a match
        return text.split(LINK).map((part, i) => (i % 2 === 1 ? this.link(part) : part));
    }

    private link(text: string): HTMLAnchorElement {
        const link = this.bar.ownerDocument.createElement('a');
        link.href = LINKED_NAMES[text] ?? text;
        link.textContent = text.replace(/^https:\/\//, '');
        link.target = '_blank';
        link.rel = 'noopener';
        return link;
    }
}
