import { faClockRotateLeft, faLocationDot } from '@fortawesome/free-solid-svg-icons';
import { createIcon } from '@/adapters/out/dom/icons';
import type { ListRecentSkiAreasUseCase } from '@/application/usecases/list-recent-ski-areas-use-case';
import type { SearchSkiAreasUseCase } from '@/application/usecases/search-ski-areas-use-case';
import { type SkiArea, skiAreaLabel, skiAreaLocation } from '@/domain/ski-area';

/** At most this many recent ski areas are listed. */
const MAX_RECENT_SHOWN = 5;

export interface SkiAreaSearchBoxOptions {
    /** Delay between the last keystroke and the request. */
    debounceMs?: number;
    /** Ski areas offered while there is nothing to search for yet (FR-SEARCH-011). */
    recent?: Pick<ListRecentSkiAreasUseCase, 'execute'>;
    /**
     * Whether the field shows the name of the shown ski area (default yes). Wide screens leave it empty: the ski-area
     * card below names it (FR-SEARCH-013).
     */
    nameInField?: () => boolean;
}

/**
 * Search field with a suggestion list (ARIA combobox, FR-SEARCH-001): debounced requests, stale requests are
 * aborted, keyboard navigation with arrows/Enter/Escape. Reports the chosen ski area to `onSelect`. Until a search
 * text is long enough, it lists the recently shown ski areas except the shown one (FR-SEARCH-011).
 */
export class DomSkiAreaSearchBox {
    private readonly input: HTMLInputElement;
    private readonly list: HTMLUListElement;
    private readonly message: HTMLDivElement;
    private items: SkiArea[] = [];
    private activeIndex = -1;
    private timer: ReturnType<typeof setTimeout> | undefined;
    private pending: AbortController | undefined;
    /** Label of the ski area shown; the field shows it again when left without choosing another one. */
    private shownText = '';
    /** ID of the ski area shown; left out of the recent ski areas. */
    private shownId: string | undefined;

    constructor(
        private readonly root: HTMLElement,
        private readonly search: Pick<SearchSkiAreasUseCase, 'execute'>,
        private readonly onSelect: (area: SkiArea) => void,
        private readonly options: SkiAreaSearchBoxOptions = {}
    ) {
        const doc = root.ownerDocument;
        this.input = doc.createElement('input');
        this.list = doc.createElement('ul');
        this.message = doc.createElement('div');
    }

    start(): void {
        const listId = `${this.root.id || 'search'}-listbox`;
        Object.assign(this.input, { type: 'search', placeholder: 'Search ski area…', autocomplete: 'off', spellcheck: false });
        this.input.setAttribute('role', 'combobox');
        this.input.setAttribute('aria-label', 'Search ski area');
        this.input.setAttribute('aria-autocomplete', 'list');
        this.input.setAttribute('aria-controls', listId);
        this.input.setAttribute('aria-expanded', 'false');
        this.list.id = listId;
        this.list.setAttribute('role', 'listbox');
        this.list.setAttribute('aria-label', 'Ski areas');
        this.list.hidden = true;
        this.message.className = 'search-message';
        this.message.setAttribute('role', 'status');
        this.message.hidden = true;
        // no magnifier: the menu button sits at the field's left end (FR-MENU-001)
        this.root.replaceChildren(this.input, this.list, this.message);

        this.input.addEventListener('input', () => this.onInput());
        this.input.addEventListener('keydown', (event) => this.onKeyDown(event));
        this.input.addEventListener('blur', () => this.leave());
        // a click into the field starts a new search, offering the recent ski areas
        this.input.addEventListener('focus', () => {
            this.showText('', false);
            this.showRecent();
        });
        // Keep the focus in the input while clicking a suggestion.
        this.list.addEventListener('mousedown', (event) => event.preventDefault());
        this.list.addEventListener('click', (event) => {
            const option = (event.target as Element | null)?.closest<HTMLElement>('[role="option"]');
            const index = Number(option?.dataset['index']);
            if (Number.isInteger(index)) this.select(index);
        });
    }

    /** Shows the label of the shown ski area (e.g. opened via deep link), empty without one. */
    showSkiArea(area: SkiArea | undefined): void {
        this.shownId = area?.id;
        this.showText(area ? this.fieldText(area) : '');
    }

    private fieldText(area: SkiArea): string {
        return (this.options.nameInField?.() ?? true) ? skiAreaLabel(area) : '';
    }

    /** Shows a text in the field without searching. */
    showText(text: string, keep = true): void {
        clearTimeout(this.timer);
        this.pending?.abort();
        this.input.value = text;
        if (keep) this.shownText = text;
        this.showItems([]);
        this.showMessage(undefined);
    }

    private onInput(): void {
        clearTimeout(this.timer);
        this.pending?.abort();
        const query = this.input.value;
        if (query.trim().length < 2) {
            this.showRecent();
            this.showMessage(undefined);
            return;
        }
        this.timer = setTimeout(() => void this.runSearch(query), this.options.debounceMs ?? 150);
    }

    private async runSearch(query: string): Promise<void> {
        const controller = new AbortController();
        this.pending = controller;
        try {
            const items = await this.search.execute(query, controller.signal);
            if (controller.signal.aborted) return;
            this.showItems(items);
            this.showMessage(items.length === 0 ? 'No ski areas found' : undefined);
        } catch (error) {
            if (controller.signal.aborted) return;
            this.showItems([]);
            this.showMessage(error instanceof Error ? error.message : String(error));
        }
    }

    private onKeyDown(event: KeyboardEvent): void {
        switch (event.key) {
            case 'ArrowDown':
            case 'ArrowUp': {
                if (this.items.length === 0) return;
                event.preventDefault();
                this.open();
                const step = event.key === 'ArrowDown' ? 1 : -1;
                this.setActive((this.activeIndex + step + this.items.length) % this.items.length);
                break;
            }
            case 'Enter':
                if (!this.list.hidden && this.activeIndex >= 0) {
                    event.preventDefault();
                    this.select(this.activeIndex);
                }
                break;
            case 'Escape':
                event.preventDefault();
                if (!this.list.hidden || !this.message.hidden) {
                    this.close();
                } else {
                    this.input.value = '';
                    this.onInput();
                }
                break;
        }
    }

    private select(index: number): void {
        const area = this.items[index];
        if (!area) return;
        clearTimeout(this.timer);
        this.pending?.abort();
        this.input.value = this.fieldText(area);
        this.shownText = this.input.value;
        this.shownId = area.id;
        this.close();
        // a following click into the field starts a new search again; on phones the keyboard closes
        this.input.blur();
        this.onSelect(area);
    }

    /** The recently shown ski areas except the shown one, also listed in the menu (FR-SEARCH-011, FR-MENU-004). */
    recentSkiAreas(): SkiArea[] {
        const recent = this.options.recent?.execute() ?? [];
        return recent.filter((area) => area.id !== this.shownId).slice(0, MAX_RECENT_SHOWN);
    }

    private showRecent(): void {
        this.showItems(this.recentSkiAreas(), 'Recently viewed');
    }

    /** `heading`: a caption above the items, not selectable. */
    private showItems(items: SkiArea[], heading?: string): void {
        this.items = items;
        this.activeIndex = -1;
        this.input.removeAttribute('aria-activedescendant');
        const doc = this.root.ownerDocument;
        const caption = doc.createElement('li');
        caption.className = 'search-heading';
        caption.setAttribute('role', 'presentation');
        caption.textContent = heading ?? '';
        this.list.classList.toggle('recent', heading !== undefined);
        this.list.replaceChildren(
            ...(heading !== undefined && items.length > 0 ? [caption] : []),
            ...items.map((area, index) => {
                const option = doc.createElement('li');
                option.id = `${this.list.id}-${index}`;
                option.dataset['index'] = String(index);
                option.setAttribute('role', 'option');
                option.setAttribute('aria-selected', 'false');
                const name = doc.createElement('span');
                name.className = 'name';
                name.textContent = area.name;
                const location = doc.createElement('span');
                location.className = 'location';
                location.textContent = skiAreaLocation(area);
                // recently viewed ski areas get a clock instead of the pin
                option.append(createIcon(doc, heading !== undefined ? faClockRotateLeft : faLocationDot, 'option-icon'), name, location);
                return option;
            })
        );
        if (items.length > 0) this.open();
        else this.close();
    }

    private showMessage(text: string | undefined): void {
        this.message.textContent = text ?? '';
        this.message.hidden = text === undefined;
    }

    private setActive(index: number): void {
        this.list.querySelector('[aria-selected="true"]')?.setAttribute('aria-selected', 'false');
        this.activeIndex = index;
        const option = this.list.querySelector(`[data-index="${index}"]`);
        if (!option) return;
        option.setAttribute('aria-selected', 'true');
        option.scrollIntoView?.({ block: 'nearest' });
        this.input.setAttribute('aria-activedescendant', option.id);
    }

    /** Leaving the field drops the search and shows the current ski area again. */
    private leave(): void {
        this.showText(this.shownText);
        this.close();
    }

    private open(): void {
        this.list.hidden = false;
        this.input.setAttribute('aria-expanded', 'true');
    }

    private close(): void {
        this.list.hidden = true;
        this.message.hidden = true;
        this.input.setAttribute('aria-expanded', 'false');
    }
}
