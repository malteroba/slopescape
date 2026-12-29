import {
    type IconDefinition,
    faArrowDown,
    faArrowUp,
    faList,
    faLocationDot,
    faMagnifyingGlass,
    faSliders,
} from '@fortawesome/free-solid-svg-icons';
import type { DomSkiAreaDetails } from '@/adapters/in/ui/dom-ski-area-details';
import { DomSkiAreaFilters, countText } from '@/adapters/in/ui/dom-ski-area-filters';
import type { DomSkiAreaMapPanel } from '@/adapters/in/ui/dom-ski-area-map-panel';
import { SKI_AREA_PARAM } from '@/adapters/in/url/url-region-selector';
import { betaTag } from '@/adapters/out/dom/beta-tag';
import { APP_TITLE } from '@/adapters/out/dom/dom-ski-area-view';
import { elevationBar } from '@/adapters/out/dom/elevation-bar';
import { animateFavourite, favouriteButton, setFavourite } from '@/adapters/out/dom/favourite-button';
import { createIcon } from '@/adapters/out/dom/icons';
import { runLengthBar } from '@/adapters/out/dom/run-length-bar';
import { snowflakes } from '@/adapters/out/dom/snowflakes';
import type { SkiAreaListView } from '@/application/ports/ski-area-list-view';
import type { FavouriteSkiAreas } from '@/application/services/favourite-ski-areas';
import { type UnitSystem, formatElevation, formatElevationRange, formatLength } from '@/domain/shared/units';
import { skiAreaLocation } from '@/domain/ski-areas/ski-area';
import { skiAreaFigures } from '@/domain/ski-areas/ski-area-figures';
import {
    DEFAULT_SORT,
    DEFAULT_TAB,
    LIST_TABS,
    type ListSort,
    type ListTab,
    NO_FILTER,
    SORT_KEYS,
    type SkiAreaFilter,
    type SkiAreaListEntry,
    type SkiAreaListQuery,
    type SkiAreaOverview,
    type SortKey,
    criteriaCount,
    defaultDirection,
    filterEntries,
    sameQuery,
    sortEntries,
    toListEntry,
} from '@/domain/ski-areas/ski-area-list';
import { snowflakesOf } from '@/domain/ski-areas/snow-reliability';
import type { RunColors } from '@/domain/style/rendering-style';

/** Class on `<body>` while the list shows: hides the 3D view with its search and controls. */
export const LIST_CLASS = 'listing';
export const LIST_TITLE = `Browse ski areas – ${APP_TITLE}`;

/** Instead of the usual hint, as there is no other filter to remove. */
const NO_FAVOURITES =
    'No favourites yet. Switch off “Only favourites” and mark a ski area with its star. You then find it here, in the menu and in the search.';

/** Rows added at once; thousands of them would make every change slow. */
const PAGE_SIZE = 50;
/** Typing and dragging change the filters many times a second; browsers limit how often the URL may change. */
const SAVE_DELAY_MS = 300;

/** The other sort keys are only in the select on phones. */
const COLUMNS = ['name', 'runs', 'elevation', 'snow'] as const satisfies readonly SortKey[];
type Column = (typeof COLUMNS)[number];
const COLUMN_TITLES: Readonly<Record<Column, string>> = {
    name: 'Ski area',
    runs: 'Runs',
    snow: 'Snow reliability',
    elevation: 'Elevation',
};
const SORT_TITLES: Readonly<Record<SortKey, readonly [ascending: string, descending: string]>> = {
    name: ['Name A–Z', 'Name Z–A'],
    runs: ['Shortest runs', 'Longest runs'],
    snow: ['Least snow', 'Most snow'],
    lifts: ['Fewest lifts', 'Most lifts'],
    elevation: ['Lowest', 'Highest'],
    vertical: ['Smallest drop', 'Biggest drop'],
};

const TABS: Readonly<Record<ListTab, { label: string; icon: IconDefinition }>> = {
    list: { label: 'List', icon: faList },
    map: { label: 'Map', icon: faLocationDot },
};

export interface DomSkiAreaListOptions {
    colors: RunColors;
    units: UnitSystem;
    /** Wide screens, where the details have a column of their own, which is never empty (same query as in `styles/`). */
    wideLayout: Pick<MediaQueryList, 'matches' | 'addEventListener'>;
    /** Extra-wide screens, where the filters can stay open in a column of their own (same query as in `styles/`). */
    extraWideLayout: Pick<MediaQueryList, 'matches' | 'addEventListener'>;
    /** Phones, where the list opens a ski area without its details (same query as in `styles/`). */
    phoneLayout: Pick<MediaQueryList, 'matches' | 'addEventListener'>;
    /** The results on a map (FR-SEARCH-017). */
    map: DomSkiAreaMapPanel;
    /** The details of the chosen ski area, beside or over list and map. */
    details: DomSkiAreaDetails;
    /** Marked in the list and on the map, and to filter by (FR-FAV-002/003). */
    favourites: Pick<FavouriteSkiAreas, 'has' | 'toggle' | 'onChange'>;
    onOpen: (area: SkiAreaOverview) => void;
    /** The user has changed tab, filters or sorting. */
    onQueryChange: (query: SkiAreaListQuery) => void;
}

/**
 * The page listing the ski areas (FR-SEARCH-015): a text field, the filters (`DomSkiAreaFilters`) and two tabs with the
 * results: a map (`DomSkiAreaMapPanel`) and a table with sortable columns, which CSS turns into cards on phones, sorted by a
 * select there. Both share the chosen ski area and its details (`DomSkiAreaDetails`). Filters and sorts in the browser.
 */
export class DomSkiAreaList implements SkiAreaListView {
    private readonly doc: Document;
    private readonly searchField: HTMLInputElement;
    private readonly tabs = new Map<ListTab, HTMLButtonElement>();
    private readonly count: HTMLElement;
    /** The same number above the cards on phones, where it scrolls away with them. */
    private readonly caption: HTMLElement;
    private readonly filterButton: HTMLButtonElement;
    private readonly filterBadge: HTMLElement;
    private readonly sortSelect: HTMLSelectElement;
    private readonly results: HTMLElement;
    private readonly headers = new Map<SortKey, HTMLTableCellElement>();
    private readonly rows: HTMLTableSectionElement;
    private readonly summary: HTMLElement;
    private readonly moreButton: HTMLButtonElement;
    private readonly filters: DomSkiAreaFilters;
    private entries: readonly SkiAreaListEntry[] | undefined;
    private shown: readonly SkiAreaListEntry[] = [];
    private query: SkiAreaListQuery = { tab: DEFAULT_TAB, filter: NO_FILTER, sort: DEFAULT_SORT };
    private selected: SkiAreaOverview | undefined;
    /** Chosen by the page, not by the user: it follows the first result. */
    private isPreselected = true;
    private units: UnitSystem;
    private limit = PAGE_SIZE;
    private error: string | undefined;
    private scrollTop = 0;
    private pendingSave: ReturnType<typeof setTimeout> | undefined;

    constructor(
        private readonly element: HTMLElement,
        private readonly options: DomSkiAreaListOptions
    ) {
        this.units = options.units;
        const doc = (this.doc = element.ownerDocument);
        const create = <K extends keyof HTMLElementTagNameMap>(tag: K, className: string): HTMLElementTagNameMap[K] =>
            Object.assign(doc.createElement(tag), { className });

        const header = create('header', 'list-header');
        const title = doc.createElement('h1');
        title.textContent = 'Browse ski areas';
        const search = create('div', 'list-search');
        // a click on the magnifier or the number leads to the text field too
        const searchLabel = doc.createElement('label');
        this.searchField = doc.createElement('input');
        Object.assign(this.searchField, { type: 'search', placeholder: 'Name or region', autocomplete: 'off' });
        this.searchField.setAttribute('aria-label', 'Filter by name or region');
        this.searchField.addEventListener('input', () => this.changeFilter({ ...this.query.filter, text: this.searchField.value }));
        this.count = create('span', 'list-count');
        searchLabel.append(createIcon(doc, faMagnifyingGlass), this.searchField, this.count);
        this.filterButton = create('button', 'text-button list-filter-button');
        this.filterButton.type = 'button';
        const filterText = doc.createElement('span');
        filterText.textContent = 'Filters';
        this.filterBadge = create('span', 'list-filter-badge');
        this.filterButton.append(createIcon(doc, faSliders), filterText, this.filterBadge);
        search.append(searchLabel, this.filterButton);
        header.append(title, search);

        const tools = create('div', 'list-tools');
        this.sortSelect = create('select', 'list-sort');
        this.sortSelect.setAttribute('aria-label', 'Sort by');
        this.sortSelect.addEventListener('change', () => {
            const [key, direction] = this.sortSelect.value.split(' ');
            this.change({ ...this.query, sort: { key: key as SortKey, descending: direction === 'descending' } });
        });
        tools.append(this.createTabs(), this.sortSelect);

        this.results = create('div', 'list-results');
        const table = doc.createElement('table');
        const headRow = doc.createElement('tr');
        for (const key of COLUMNS) headRow.append(this.createHeader(key));
        const favouriteHeader = create('th', 'list-favourite');
        favouriteHeader.scope = 'col';
        favouriteHeader.setAttribute('aria-label', 'Favourite');
        headRow.append(favouriteHeader);
        this.rows = doc.createElement('tbody');
        const head = doc.createElement('thead');
        head.append(headRow);
        this.caption = doc.createElement('caption');
        table.append(this.caption, head, this.rows);
        const footer = doc.createElement('footer');
        this.moreButton = create('button', 'tonal-button');
        Object.assign(this.moreButton, { type: 'button', textContent: 'Show more' });
        this.moreButton.addEventListener('click', () => {
            this.limit += PAGE_SIZE;
            this.renderRows();
        });
        this.summary = doc.createElement('p');
        this.summary.setAttribute('role', 'status');
        const sources = create('p', 'list-sources');
        sources.textContent = 'Data: © OpenStreetMap contributors, OpenSkiMap.org / OpenSkiData, Skimap.org';
        footer.append(this.moreButton, this.summary, sources);
        this.results.append(table, footer);

        this.filters = new DomSkiAreaFilters(doc, this.filterButton, options.extraWideLayout, (filter) => this.changeFilter(filter));
        const { wideLayout, map, details } = options;
        map.onChoose = (id) => {
            const area = this.shown.find((entry) => entry.area.id === id)?.area;
            // beside the map there is always a ski area
            if (area || !wideLayout.matches) this.choose(area);
        };
        details.onClose = () => this.closeDetails();
        wideLayout.addEventListener('change', () => this.updateSelection());

        options.favourites.onChange(() => this.updateFavourites());

        this.asTabPanel(this.results, 'list');
        this.asTabPanel(map.element, 'map');
        element.replaceChildren(header, tools, details.element, this.results, map.element, details.sheetElement, this.filters.element);
    }

    show(query: SkiAreaListQuery): void {
        const { details } = this.options;
        this.doc.title = LIST_TITLE;
        this.element.hidden = false;
        this.doc.body.classList.add(LIST_CLASS);
        // back from a ski area: the list is where it was left
        const unchanged = sameQuery(query, this.query);
        if (!unchanged) this.limit = PAGE_SIZE;
        this.query = query;
        this.searchField.value = query.filter.text;
        this.renderTabs();
        this.render();
        this.updateSelection();
        details.render();
        if (!unchanged) this.scrollTop = 0;
        this.results.scrollTop = this.scrollTop;
    }

    showAreas(areas: readonly SkiAreaOverview[]): void {
        this.entries = areas.map((area) => toListEntry(area, this.options.favourites.has(area.id)));
        this.error = undefined;
        this.render();
        this.updateSelection();
    }

    showError(message: string): void {
        this.error = message;
        this.renderResults();
    }

    hide(): void {
        // the URL belongs to another page by now
        clearTimeout(this.pendingSave);
        this.pendingSave = undefined;
        if (this.element.hidden) return;
        if (this.query.tab === 'list') this.scrollTop = this.results.scrollTop;
        this.filters.closeSheet();
        this.options.map.hide();
        this.options.details.hide();
        this.element.hidden = true;
        this.doc.body.classList.remove(LIST_CLASS);
    }

    /** The stars of list and map, and the results if only favourites show; the focus stays at its row. */
    private updateFavourites(): void {
        const { favourites } = this.options;
        this.entries = this.entries?.map((entry) => {
            const isFavourite = favourites.has(entry.area.id);
            return isFavourite === entry.isFavourite ? entry : { ...entry, isFavourite };
        });
        // shown again, it is rendered anyway
        if (this.element.hidden) return;
        const stars = (): HTMLButtonElement[] => [...this.rows.querySelectorAll<HTMLButtonElement>('.favourite-button')];
        const focused = stars().findIndex((star) => star === this.doc.activeElement);
        const { scrollTop } = this.results;
        this.render();
        this.updateSelection();
        if (this.query.tab !== 'list') return;
        this.results.scrollTop = scrollTop;
        if (focused < 0) return;
        const left = stars();
        (left[Math.min(focused, left.length - 1)] ?? this.searchField).focus({ preventScroll: true });
    }

    setUnits(units: UnitSystem): void {
        this.units = units;
        this.options.details.setUnits(units);
        this.render();
    }

    private createTabs(): HTMLElement {
        const list = Object.assign(this.doc.createElement('div'), { className: 'list-tabs' });
        list.setAttribute('role', 'tablist');
        list.setAttribute('aria-label', 'Show ski areas as');
        for (const tab of LIST_TABS) {
            const { label, icon } = TABS[tab];
            const button = this.doc.createElement('button');
            Object.assign(button, { type: 'button', id: `list-tab-${tab}` });
            button.setAttribute('role', 'tab');
            button.setAttribute('aria-controls', `list-panel-${tab}`);
            button.append(createIcon(this.doc, icon), label);
            button.addEventListener('click', () => this.selectTab(tab));
            this.tabs.set(tab, button);
            list.append(button);
        }
        list.addEventListener('keydown', (event) => {
            // of the two tabs, both keys lead to the other one
            if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
            event.preventDefault();
            this.selectTab(this.query.tab === 'list' ? 'map' : 'list');
            this.tabs.get(this.query.tab)!.focus();
        });
        return list;
    }

    private asTabPanel(element: HTMLElement, tab: ListTab): void {
        element.id = `list-panel-${tab}`;
        element.setAttribute('role', 'tabpanel');
        element.setAttribute('aria-labelledby', `list-tab-${tab}`);
    }

    private selectTab(tab: ListTab): void {
        if (tab === this.query.tab) return;
        if (tab === 'map') this.scrollTop = this.results.scrollTop;
        this.filters.closeSheet();
        this.query = { ...this.query, tab };
        this.renderTabs();
        this.renderResults();
        // the bottom sheet only shows on the map
        this.options.details.render();
        if (tab === 'list') this.results.scrollTop = this.scrollTop;
        this.saveSoon();
    }

    private renderTabs(): void {
        for (const [tab, button] of this.tabs) {
            const isSelected = tab === this.query.tab;
            button.setAttribute('aria-selected', String(isSelected));
            button.tabIndex = isSelected ? 0 : -1;
        }
        this.element.dataset['tab'] = this.query.tab;
    }

    /** The tab that shows is updated; the other one follows when it is chosen. */
    private renderResults(): void {
        const { map } = this.options;
        const isMap = this.query.tab === 'map';
        this.results.hidden = isMap;
        this.count.textContent = this.entries && this.error === undefined ? countText(this.shown.length) : '';
        this.caption.textContent = this.count.textContent;
        if (isMap) map.show(this.entries && this.shown, this.query, this.error ?? (this.lacksFavourites ? NO_FAVOURITES : undefined));
        else {
            map.hide();
            this.renderRows();
        }
    }

    private changeFilter(filter: SkiAreaFilter): void {
        this.change({ ...this.query, filter });
    }

    private change(query: SkiAreaListQuery): void {
        this.query = query;
        this.limit = PAGE_SIZE;
        this.render();
        this.scrollTop = 0;
        this.results.scrollTop = 0;
        this.saveSoon();
    }

    private saveSoon(): void {
        clearTimeout(this.pendingSave);
        this.pendingSave = setTimeout(() => {
            this.saveNow();
            // not with every letter or step of a slider, as the details load the weather
            this.updateSelection();
        }, SAVE_DELAY_MS);
    }

    private saveNow(): void {
        if (this.pendingSave === undefined) return;
        clearTimeout(this.pendingSave);
        this.pendingSave = undefined;
        this.options.onQueryChange(this.query);
    }

    /** Opens the ski area in the 3D view. */
    open(area: SkiAreaOverview): void {
        // the page left behind keeps its filters in the history
        this.saveNow();
        this.options.onOpen(area);
    }

    /** Shows the details of a ski area, or closes them. */
    private choose(area: SkiAreaOverview | undefined, isPreselected = false): void {
        this.isPreselected = isPreselected;
        if (area !== this.selected) this.options.details.show(area);
        this.selected = area;
        // the map stays where it is for a choice of the page
        this.options.map.select(area?.id, !isPreselected);
        this.markSelected();
    }

    private closeDetails(): void {
        const row = this.rows.querySelector<HTMLElement>('.selected a');
        this.choose(undefined);
        // the × is gone, and the focus with it
        if (this.query.tab === 'list') row?.focus({ preventScroll: true });
    }

    /** Closes the details of a ski area that is no longer among the results; wide screens show the first one instead. */
    private updateSelection(): void {
        if (!this.entries) return;
        const { selected, shown } = this;
        if (selected && !this.isPreselected && shown.some(({ area }) => area.id === selected.id)) return;
        this.choose(this.options.wideLayout.matches ? shown[0]?.area : undefined, true);
    }

    private markSelected(): void {
        const id = this.selected?.id;
        for (const row of this.rows.querySelectorAll('tr')) {
            const isSelected = id !== undefined && row.dataset['id'] === id;
            row.classList.toggle('selected', isSelected);
            const link = row.querySelector('a')!;
            if (isSelected) link.setAttribute('aria-current', 'true');
            else link.removeAttribute('aria-current');
        }
    }

    private render(): void {
        const { filter, sort } = this.query;
        const entries = this.entries ?? [];
        this.shown = sortEntries(filterEntries(entries, filter), sort);
        this.renderSort(sort);
        const criteria = criteriaCount(filter);
        this.filterButton.setAttribute('aria-label', criteria > 0 ? `Filters (${criteria})` : 'Filters');
        this.filterBadge.textContent = criteria > 0 ? String(criteria) : '';
        this.filters.update({ entries, filter, units: this.units, resultCount: this.shown.length });
        this.renderResults();
    }

    private createHeader(key: Column): HTMLTableCellElement {
        const header = this.doc.createElement('th');
        header.scope = 'col';
        header.className = `list-${key}`;
        const button = this.doc.createElement('button');
        button.type = 'button';
        button.append(COLUMN_TITLES[key], createIcon(this.doc, faArrowUp, 'ascending'), createIcon(this.doc, faArrowDown, 'descending'));
        button.addEventListener('click', () => {
            const { sort } = this.query;
            this.change({ ...this.query, sort: sort.key === key ? { key, descending: !sort.descending } : defaultDirection(key) });
        });
        header.append(button);
        if (key === 'snow') header.append(betaTag(this.doc));
        this.headers.set(key, header);
        return header;
    }

    private renderSort(sort: ListSort): void {
        for (const [key, header] of this.headers) {
            if (key === sort.key) header.setAttribute('aria-sort', directionName(sort));
            else header.removeAttribute('aria-sort');
        }
        // the usual direction of each column, and the current one if it is another
        const usual = SORT_KEYS.map(defaultDirection);
        const isUsual = usual.some(({ key, descending }) => key === sort.key && descending === sort.descending);
        this.sortSelect.replaceChildren(
            ...[...usual, ...(isUsual ? [] : [sort])].map((option) => {
                const element = this.doc.createElement('option');
                element.value = sortValue(option);
                element.textContent = SORT_TITLES[option.key][option.descending ? 1 : 0];
                return element;
            })
        );
        this.sortSelect.value = sortValue(sort);
    }

    private renderRows(): void {
        const { shown, limit } = this;
        this.rows.replaceChildren(...shown.slice(0, limit).map((entry) => this.createRow(entry)));
        this.markSelected();
        this.moreButton.hidden = shown.length <= limit;
        this.summary.textContent = this.summaryText();
    }

    /** Only favourites are asked for, but there are none, whatever the other filters are (FR-FAV-006). */
    private get lacksFavourites(): boolean {
        return this.query.filter.favourites === true && this.entries !== undefined && !this.entries.some(({ isFavourite }) => isFavourite);
    }

    private summaryText(): string {
        if (this.error !== undefined) return this.error;
        if (!this.entries) return 'Loading ski areas…';
        const total = this.shown.length;
        if (this.lacksFavourites) return NO_FAVOURITES;
        if (total === 0) return 'No ski area matches. Remove a filter to see more.';
        return total > this.limit ? `${this.limit} of ${countText(total)}` : countText(total);
    }

    private toggleFavourite(area: SkiAreaOverview): void {
        this.options.favourites.toggle(area);
        // the rows are new ones now (`updateFavourites`); with "Only favourites" the unmarked one is gone
        const row = [...this.rows.querySelectorAll('tr')].find(({ dataset }) => dataset['id'] === area.id);
        const star = row?.querySelector<HTMLButtonElement>('.favourite-button');
        if (star) animateFavourite(star);
    }

    private createRow({ area, figures, isFavourite }: SkiAreaListEntry): HTMLTableRowElement {
        const { doc, units } = this;
        const row = doc.createElement('tr');
        row.dataset['id'] = area.id;
        // the link is there for keyboards, screen readers and new tabs; a click anywhere on the row does the same
        const link = doc.createElement('a');
        link.href = `?${new URLSearchParams({ [SKI_AREA_PARAM]: area.id }).toString()}`;
        link.textContent = area.name;
        row.addEventListener('click', (event) => {
            if (event.ctrlKey || event.metaKey || event.shiftKey) return;
            event.preventDefault();
            // on phones the details would hide the list
            if (this.options.phoneLayout.matches) this.open(area);
            else this.choose(area);
        });
        const location = doc.createElement('span');
        location.className = 'list-location';
        location.textContent = skiAreaLocation(area);

        const cell = (key: Column, value: string | undefined, ...content: Node[]): HTMLElement => {
            const element = row.insertCell();
            element.className = `list-${key}`;
            // only the cards on phones show it, where the rating has little room
            element.dataset['label'] = key === 'snow' ? 'Snow' : COLUMN_TITLES[key];
            const text = doc.createElement('span');
            text.textContent = value ?? 'unknown';
            if (value === undefined) text.className = 'list-unknown';
            element.append(text, ...(value === undefined ? [] : content));
            return text;
        };
        const name = row.insertCell();
        name.className = 'list-name';
        name.append(link, location);
        const {
            runLengths,
            minElevationM: min,
            maxElevationM: max,
        } = skiAreaFigures(area.statistics, this.options.colors, undefined, area.runConvention);
        const { runs, lifts } = figures;
        const length = cell('runs', runs === undefined ? undefined : formatLength(runs * 1000, units), runLengthBar(doc, runLengths));
        if (lifts !== undefined) {
            const count = doc.createElement('span');
            count.className = 'list-lifts';
            count.dataset['label'] = 'Lifts';
            const unit = doc.createElement('span');
            unit.textContent = lifts === 1 ? ' lift' : ' lifts';
            count.append(lifts.toLocaleString('en-GB'), unit);
            length.after(count);
        }
        if (min !== undefined && max !== undefined) {
            cell('elevation', formatElevationRange(min, max, units), elevationBar(doc, min, max));
        } else cell('elevation', max === undefined ? undefined : formatElevation(max, units));
        const { snowReliability } = area;
        if (snowReliability) cell('snow', `${snowReliability.snowDaysPercent} %`, snowflakes(doc, snowflakesOf(snowReliability)));
        else cell('snow', 'No data', snowflakes(doc, undefined)).className = 'list-unknown';
        const star = favouriteButton(doc, () => this.toggleFavourite(area));
        setFavourite(star, area.name, isFavourite);
        const favourite = row.insertCell();
        favourite.className = 'list-favourite';
        favourite.append(star);
        return row;
    }
}

const directionName = ({ descending }: ListSort): 'ascending' | 'descending' => (descending ? 'descending' : 'ascending');
const sortValue = (sort: ListSort): string => `${sort.key} ${directionName(sort)}`;
