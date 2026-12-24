import type { WelcomeContent, WelcomeView } from '@/application/ports/welcome-view';
import { type SkiArea, skiAreaLocation } from '@/domain/ski-areas/ski-area';

/** Class on `<body>` while the start screen shows: enlarges the search and hides the layer button. */
export const WELCOME_CLASS = 'welcome';

/**
 * The start screen in the page (`#welcome`): logo, introduction and data sources (FR-ATTR-001) from `index.html`, and
 * the popular ski areas as tiles in its `.welcome-tiles`; a tile reports its ski area to `onSelect`, the button
 * `.welcome-browse` opens the list of all ski areas (`onBrowse`, FR-SEARCH-015).
 */
export class DomWelcomeView implements WelcomeView {
    private readonly tiles: HTMLElement;

    constructor(
        private readonly element: HTMLElement,
        private readonly onSelect: (area: SkiArea) => void,
        onBrowse?: () => void
    ) {
        const tiles = element.querySelector<HTMLElement>('.welcome-tiles');
        if (!tiles) throw new Error('Missing .welcome-tiles in #welcome');
        this.tiles = tiles;
        if (onBrowse) element.querySelector('.welcome-browse')?.addEventListener('click', onBrowse);
    }

    show(content: WelcomeContent): void {
        this.tiles.replaceChildren(...this.list(content.popular));
        this.toggle(true);
    }

    hide(): void {
        this.toggle(false);
    }

    private list(areas: SkiArea[]): HTMLElement[] {
        if (areas.length === 0) return [];
        const doc = this.element.ownerDocument;
        const list = doc.createElement('ul');
        list.className = 'welcome-list';
        for (const area of areas) {
            const item = doc.createElement('li');
            const button = doc.createElement('button');
            button.type = 'button';
            const name = doc.createElement('span');
            name.className = 'name';
            name.textContent = area.name;
            const location = doc.createElement('span');
            location.className = 'location';
            location.textContent = skiAreaLocation(area);
            button.append(name, location);
            button.addEventListener('click', () => this.onSelect(area));
            item.appendChild(button);
            list.appendChild(item);
        }
        return [list];
    }

    private toggle(shown: boolean): void {
        this.element.hidden = !shown;
        this.element.ownerDocument.body.classList.toggle(WELCOME_CLASS, shown);
    }
}
