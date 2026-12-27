import { faClockRotateLeft, faLocationDot, faStar } from '@fortawesome/free-solid-svg-icons';
import { favouritesPlaceholder } from '@/adapters/out/dom/favourite-button';
import { createIcon } from '@/adapters/out/dom/icons';
import { PIN_ICONS } from '@/adapters/out/dom/pin-icons';
import type { FavouriteSkiAreas } from '@/application/services/favourite-ski-areas';
import type { ListRecentSkiAreasUseCase } from '@/application/usecases/list-recent-ski-areas-use-case';
import type { SearchMapUseCase } from '@/application/usecases/search-map-use-case';
import type { SearchSkiAreasUseCase } from '@/application/usecases/search-ski-areas-use-case';
import type { MapSearchEntry } from '@/domain/map-search/map-search';
import { type FavouriteSkiArea, searchFavourites } from '@/domain/ski-areas/favourites';
import { type SkiArea, skiAreaLocation } from '@/domain/ski-areas/ski-area';

/** At most this many recent ski areas are listed. */
const MAX_RECENT_SHOWN = 5;
/** At most this many favourites above the results in the region, so they do not push those down. */
const MAX_FAVOURITES_FOUND = 3;
/** Ski areas are searched from this many characters on; what the map shows from the first, e.g. run 5. */
const MIN_AREA_QUERY_LENGTH = 2;

/** A row of the suggestions: something in the shown region, or a ski area. */
type Suggestion = { kind: 'place'; entry: MapSearchEntry } | { kind: 'area'; area: FavouriteSkiArea; icon: AreaIcon };

/** Favourites have a star, recently viewed ski areas a clock, the others a pin. */
type AreaIcon = keyof typeof AREA_ICONS;
const AREA_ICONS = { favourite: faStar, recent: faClockRotateLeft, place: faLocationDot };

/** Rows below a caption, which is not selectable. */
interface SuggestionGroup {
    heading?: string;
    items: Suggestion[];
}

export interface SkiAreaSearchBoxOptions {
    /** Delay between the last keystroke and the request. */
    debounceMs?: number;
    /** Ski areas offered while there is nothing to search for yet (FR-SEARCH-011). */
    recent?: Pick<ListRecentSkiAreasUseCase, 'execute'>;
    /** Offered below the recent ski areas, and found above everything else (FR-FAV-004). */
    favourites?: Pick<FavouriteSkiAreas, 'list' | 'has' | 'isEmpty' | 'onChange'>;
    /** Search in the shown region, its results above the ski areas (FR-SEARCH-021/022). */
    map?: { search: Pick<SearchMapUseCase, 'execute'>; onSelect: (entry: MapSearchEntry) => void };
}

/**
 * Search field with a suggestion list (ARIA combobox, FR-SEARCH-001): debounced requests, stale requests are
 * aborted, keyboard navigation with arrows/Enter/Escape. Reports the chosen ski area to `onSelect`. Until a search
 * text is long enough, it lists the recently shown ski areas and the favourites except the shown one (FR-SEARCH-011, FR-FAV-004). While a region is
 * shown, its runs, lifts, peaks and places are found too, above the ski areas (FR-SEARCH-021/022).
 */
export class DomSkiAreaSearchBox {
    private readonly input: HTMLInputElement;
    private readonly list: HTMLUListElement;
    private readonly message: HTMLDivElement;
    private items: Suggestion[] = [];
    /** Results of the last searches, in the region and for ski areas. */
    private places: MapSearchEntry[] = [];
    private areas: SkiArea[] = [];
    /** Why there are no ski areas, once their search has ended. */
    private areasHint: string | undefined;
    private activeIndex = -1;
    private timer: ReturnType<typeof setTimeout> | undefined;
    private pending: AbortController | undefined;
    /** ID of the ski area shown; left out of the recent ski areas. */
    private shownId: string | undefined;
    private shownName: string | undefined;

    constructor(
        private readonly root: HTMLElement,
        private readonly search: Pick<SearchSkiAreasUseCase, 'execute'>,
        private readonly onSelect: (area: FavouriteSkiArea) => void,
        private readonly options: SkiAreaSearchBoxOptions = {}
    ) {
        const doc = root.ownerDocument;
        this.input = doc.createElement('input');
        this.list = doc.createElement('ul');
        this.message = doc.createElement('div');
    }

    start(): void {
        const listId = `${this.root.id || 'search'}-listbox`;
        Object.assign(this.input, { type: 'search', autocomplete: 'off', spellcheck: false });
        this.input.setAttribute('role', 'combobox');
        this.input.setAttribute('aria-autocomplete', 'list');
        this.input.setAttribute('aria-controls', listId);
        this.input.setAttribute('aria-expanded', 'false');
        this.list.id = listId;
        this.list.setAttribute('role', 'listbox');
        this.list.setAttribute('aria-label', 'Suggestions');
        this.labelInput();
        this.list.hidden = true;
        this.message.className = 'search-message';
        this.message.setAttribute('role', 'status');
        this.message.hidden = true;
        this.root.replaceChildren(this.input, this.list, this.message);

        this.input.addEventListener('input', () => this.onInput());
        this.input.addEventListener('keydown', (event) => this.onKeyDown(event));
        this.input.addEventListener('blur', () => this.clear());
        // a click into the field starts a new search, offering the recent ski areas
        this.input.addEventListener('focus', () => {
            this.clear();
            this.showRecent();
            // gets the search in the region ready while the user types
            this.searchPlaces();
        });
        // Keep the focus in the input while clicking a suggestion.
        this.list.addEventListener('mousedown', (event) => event.preventDefault());
        this.list.addEventListener('click', (event) => {
            const option = (event.target as Element | null)?.closest<HTMLElement>('[role="option"]');
            const index = Number(option?.dataset['index']);
            if (Number.isInteger(index)) this.select(index);
        });
    }

    /** Remembers the shown ski area (e.g. opened via deep link); the field stays empty, as the card names it (FR-SEARCH-013). */
    showSkiArea(area: SkiArea | undefined): void {
        this.shownId = area?.id;
        this.shownName = area?.name;
        this.labelInput();
        this.clear();
    }

    /** Tells what can be searched. */
    private labelInput(): void {
        const shown = this.options.map && this.shownName !== undefined;
        this.input.placeholder = shown ? 'Search runs, lifts, places…' : 'Search ski area…';
        this.input.setAttribute('aria-label', shown ? 'Search runs, lifts, places and ski areas' : 'Search ski area');
    }

    /** Empties the field and drops the search. */
    private clear(): void {
        clearTimeout(this.timer);
        this.pending?.abort();
        this.input.value = '';
        this.dropResults();
        this.showGroups([]);
        this.showMessage(undefined);
    }

    private onInput(): void {
        clearTimeout(this.timer);
        this.pending?.abort();
        // another text, another choice
        this.setActive(-1);
        const query = this.input.value;
        this.searchPlaces();
        if (query.trim().length < MIN_AREA_QUERY_LENGTH) {
            this.areas = [];
            this.areasHint = undefined;
            this.showResults();
            return;
        }
        // the last ski areas stay until the new ones are there; without other results, the list waits for them
        if (this.places.length > 0 || this.foundFavourites().length > 0) this.showResults();
        this.timer = setTimeout(() => void this.runSearch(query), this.options.debounceMs ?? 150);
    }

    /** Searches the shown region; again when more of it can be found. */
    private searchPlaces(): void {
        const search = (): MapSearchEntry[] =>
            this.options.map?.search.execute(this.input.value, () => {
                if (this.input.value.trim() === '') return;
                this.places = search();
                this.showResults();
            }) ?? [];
        this.places = search();
    }

    private async runSearch(query: string): Promise<void> {
        const controller = new AbortController();
        this.pending = controller;
        try {
            const areas = await this.search.execute(query, controller.signal);
            if (controller.signal.aborted) return;
            this.areas = areas;
            this.areasHint = areas.length > 0 ? undefined : this.shownName !== undefined ? 'Nothing found' : 'No ski areas found';
        } catch (error) {
            if (controller.signal.aborted) return;
            this.areas = [];
            this.areasHint = error instanceof Error ? error.message : String(error);
        }
        this.showResults();
    }

    private dropResults(): void {
        this.places = [];
        this.areas = [];
        this.areasHint = undefined;
    }

    /** What was found in the region above the ski areas (FR-SEARCH-022); the recent ones while there is nothing to search for. */
    private showResults(): void {
        const { places } = this;
        if (places.length === 0 && this.input.value.trim().length < MIN_AREA_QUERY_LENGTH) {
            this.showRecent();
            this.showMessage(undefined);
            return;
        }
        const favourites = this.foundFavourites();
        const areas = this.areas.filter(({ id }) => !favourites.some((favourite) => favourite.id === id));
        const found = favourites.length + places.length > 0;
        this.showGroups([
            { heading: 'Favourites', items: this.areaItems(favourites) },
            {
                heading: this.shownName !== undefined ? `In ${this.shownName}` : 'On the map',
                items: places.map((entry) => ({ kind: 'place', entry })),
            },
            { ...(found && { heading: 'Ski areas' }), items: this.areaItems(areas) },
        ]);
        this.showMessage(found || areas.length > 0 ? undefined : this.areasHint);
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
        const item = this.items[index];
        if (!item) return;
        clearTimeout(this.timer);
        this.pending?.abort();
        this.input.value = '';
        this.dropResults();
        if (item.kind === 'area') this.shownId = item.area.id;
        this.showGroups([]);
        this.showMessage(undefined);
        // a following click into the field starts a new search again; on phones the keyboard closes
        this.input.blur();
        if (item.kind === 'area') this.onSelect(item.area);
        else this.options.map?.onSelect(item.entry);
    }

    /** The recently shown ski areas except the shown one, also listed in the menu (FR-SEARCH-011, FR-MENU-004). */
    recentSkiAreas(): SkiArea[] {
        const recent = this.options.recent?.execute() ?? [];
        return recent.filter((area) => area.id !== this.shownId).slice(0, MAX_RECENT_SHOWN);
    }

    /** The favourites except the shown one and those among the recent ski areas, also listed in the menu (FR-FAV-004/005). */
    favouriteSkiAreas(): FavouriteSkiArea[] {
        const listed = new Set([this.shownId, ...this.recentSkiAreas().map(({ id }) => id)]);
        return (this.options.favourites?.list() ?? []).filter(({ id }) => !listed.has(id));
    }

    private showRecent(): void {
        const recent = this.areaItems(this.recentSkiAreas(), 'recent');
        this.showGroups([
            { heading: 'Recently viewed', items: recent },
            { heading: 'Favourites', items: this.areaItems(this.favouriteSkiAreas()) },
        ]);
        // not on its own, as the list would open just for it
        if (recent.length > 0 && this.options.favourites?.isEmpty) this.list.append(this.placeholderElement());
    }

    /** The favourites matching the text, except the shown one. */
    private foundFavourites(): FavouriteSkiArea[] {
        const { value } = this.input;
        if (value.trim().length < MIN_AREA_QUERY_LENGTH) return [];
        const others = (this.options.favourites?.list() ?? []).filter(({ id }) => id !== this.shownId);
        return searchFavourites(value, others, MAX_FAVOURITES_FOUND);
    }

    /** Favourites have their star in every group. */
    private areaItems(areas: readonly FavouriteSkiArea[], icon: AreaIcon = 'place'): Suggestion[] {
        return areas.map((area) => ({ kind: 'area', area, icon: this.options.favourites?.has(area.id) ? 'favourite' : icon }));
    }

    private showGroups(groups: readonly SuggestionGroup[]): void {
        const active = this.items[this.activeIndex];
        this.items = groups.flatMap(({ items }) => items);
        this.activeIndex = -1;
        this.input.removeAttribute('aria-activedescendant');
        let index = 0;
        this.list.replaceChildren(
            ...groups.flatMap(({ heading, items }) => [
                ...(heading !== undefined && items.length > 0 ? [this.captionElement(heading)] : []),
                ...items.map((item) => this.optionElement(item, index++)),
            ])
        );
        if (this.items.length === 0) {
            this.close();
            return;
        }
        this.open();
        // results that come later do not take the choice of the keyboard away
        const same = active ? this.items.findIndex((item) => isSameSuggestion(item, active)) : -1;
        if (same >= 0) this.setActive(same);
    }

    private captionElement(heading: string): HTMLElement {
        const caption = this.root.ownerDocument.createElement('li');
        caption.className = 'search-heading';
        caption.setAttribute('role', 'presentation');
        caption.textContent = heading;
        return caption;
    }

    /** Explains the favourites as long as there are none (FR-FAV-006). */
    private placeholderElement(): HTMLElement {
        const item = this.captionElement('Favourites');
        item.append(favouritesPlaceholder(this.root.ownerDocument, 'menu'));
        return item;
    }

    private optionElement(item: Suggestion, index: number): HTMLElement {
        const doc = this.root.ownerDocument;
        const option = doc.createElement('li');
        option.id = `${this.list.id}-${index}`;
        option.dataset['index'] = String(index);
        option.setAttribute('role', 'option');
        option.setAttribute('aria-selected', 'false');
        const name = doc.createElement('span');
        name.className = 'name';
        name.textContent = item.kind === 'area' ? item.area.name : item.entry.title;
        const detail = doc.createElement('span');
        detail.className = 'location';
        detail.textContent = item.kind === 'area' ? skiAreaLocation(item.area) : item.entry.subtitle;
        const icon =
            item.kind === 'area' ? createIcon(doc, AREA_ICONS[item.icon], `option-icon ${item.icon}`) : pinElement(doc, item.entry);
        option.append(icon, name, ...(detail.textContent !== '' ? [detail] : []));
        return option;
    }

    private showMessage(text: string | undefined): void {
        this.message.textContent = text ?? '';
        this.message.hidden = text === undefined;
    }

    private setActive(index: number): void {
        this.list.querySelector('[aria-selected="true"]')?.setAttribute('aria-selected', 'false');
        this.input.removeAttribute('aria-activedescendant');
        this.activeIndex = index;
        const option = this.list.querySelector(`[data-index="${index}"]`);
        if (!option) return;
        option.setAttribute('aria-selected', 'true');
        option.scrollIntoView?.({ block: 'nearest' });
        this.input.setAttribute('aria-activedescendant', option.id);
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

const isSameSuggestion = (a: Suggestion, b: Suggestion): boolean =>
    a.kind === 'place' ? b.kind === 'place' && a.entry === b.entry : b.kind === 'area' && a.area.id === b.area.id;

/** The icon of a result in the region: the pin it has on the map. */
function pinElement(doc: Document, { icon, color }: MapSearchEntry): HTMLElement {
    const pin = doc.createElement('span');
    pin.className = `option-pin pin-${icon}`;
    if (color !== undefined) pin.style.background = `#${color.toString(16).padStart(6, '0')}`;
    pin.append(createIcon(doc, PIN_ICONS[icon]));
    return pin;
}
