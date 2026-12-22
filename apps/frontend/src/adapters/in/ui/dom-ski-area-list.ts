import { faArrowDown, faArrowUp, faCheck, faMagnifyingGlass, faSliders } from '@fortawesome/free-solid-svg-icons';
import { DomSkiAreaFilters } from '@/adapters/in/ui/dom-ski-area-filters';
import { SKI_AREA_PARAM } from '@/adapters/in/url/url-region-selector';
import { APP_TITLE } from '@/adapters/out/dom/dom-ski-area-view';
import { createIcon } from '@/adapters/out/dom/icons';
import { runLengthBar } from '@/adapters/out/dom/run-length-bar';
import type { SkiAreaListView } from '@/application/ports/ski-area-list-view';
import type { RunColors } from '@/domain/rendering-style';
import { skiAreaLocation } from '@/domain/ski-area';
import { skiAreaFigures } from '@/domain/ski-area-figures';
import {
    DEFAULT_SORT,
    type ListPreset,
    type ListSort,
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
    isPresetActive,
    listPresets,
    sameQuery,
    sortEntries,
    toListEntry,
    togglePreset,
} from '@/domain/ski-area-list';
import { type UnitSystem, formatElevation, formatLength } from '@/domain/units';

/** Class on `<body>` while the list shows: hides the 3D view with its search and controls. */
export const LIST_CLASS = 'listing';
export const LIST_TITLE = `Browse ski areas – ${APP_TITLE}`;

/** Rows added at once; thousands of them would make every change slow. */
const PAGE_SIZE = 50;
/** Typing and dragging change the filters many times a second; browsers limit how often the URL may change. */
const SAVE_DELAY_MS = 300;
/** Upper end of the elevation bars. */
const ELEVATION_SCALE_M = 4000;

const COLUMN_TITLES: Readonly<Record<SortKey, string>> = {
    name: 'Ski area',
    runs: 'Runs',
    lifts: 'Lifts',
    elevation: 'Elevation',
    vertical: 'Vertical drop',
};
const SORT_TITLES: Readonly<Record<SortKey, readonly [ascending: string, descending: string]>> = {
    name: ['Name A–Z', 'Name Z–A'],
    runs: ['Shortest runs', 'Longest runs'],
    lifts: ['Fewest lifts', 'Most lifts'],
    elevation: ['Lowest', 'Highest'],
    vertical: ['Smallest drop', 'Biggest drop'],
};

export interface DomSkiAreaListOptions {
    colors: RunColors;
    units: UnitSystem;
    /** Wide screens, where the filters are part of the page (same query as in `styles/`). */
    wideLayout: Pick<MediaQueryList, 'matches' | 'addEventListener'>;
    onSelect: (area: SkiAreaOverview) => void;
    /** The user has changed filters or sorting. */
    onQueryChange: (query: SkiAreaListQuery) => void;
}

/**
 * The page listing the ski areas (FR-SEARCH-015): a text field, presets, the filters (`DomSkiAreaFilters`) and a table
 * with sortable columns, which CSS turns into cards on phones, sorted by a select there. Filters and sorts in the browser.
 */
export class DomSkiAreaList implements SkiAreaListView {
    private readonly doc: Document;
    private readonly searchField: HTMLInputElement;
    private readonly presets: HTMLElement;
    private readonly filterButtonLabel: HTMLElement;
    private readonly sortSelect: HTMLSelectElement;
    private readonly results: HTMLElement;
    private readonly headers = new Map<SortKey, HTMLTableCellElement>();
    private readonly rows: HTMLTableSectionElement;
    private readonly summary: HTMLElement;
    private readonly moreButton: HTMLButtonElement;
    private readonly filters: DomSkiAreaFilters;
    private entries: readonly SkiAreaListEntry[] | undefined;
    private shown: readonly SkiAreaListEntry[] = [];
    private query: SkiAreaListQuery = { filter: NO_FILTER, sort: DEFAULT_SORT };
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
        const search = create('label', 'list-search');
        this.searchField = doc.createElement('input');
        Object.assign(this.searchField, { type: 'search', placeholder: 'Name or region', autocomplete: 'off' });
        this.searchField.setAttribute('aria-label', 'Filter by name or region');
        this.searchField.addEventListener('input', () => this.changeFilter({ ...this.query.filter, text: this.searchField.value }));
        search.append(createIcon(doc, faMagnifyingGlass), this.searchField);
        header.append(title, search);

        const tools = create('div', 'list-tools');
        this.presets = create('div', 'list-presets');
        this.presets.setAttribute('role', 'group');
        this.presets.setAttribute('aria-label', 'Suggested filters');
        const filterButton = create('button', 'tonal-button list-filter-button');
        filterButton.type = 'button';
        filterButton.setAttribute('aria-haspopup', 'dialog');
        this.filterButtonLabel = doc.createElement('span');
        filterButton.append(createIcon(doc, faSliders), this.filterButtonLabel);
        this.sortSelect = create('select', 'list-sort');
        this.sortSelect.setAttribute('aria-label', 'Sort by');
        this.sortSelect.addEventListener('change', () => {
            const [key, direction] = this.sortSelect.value.split(' ');
            this.change({ ...this.query, sort: { key: key as SortKey, descending: direction === 'descending' } });
        });
        tools.append(this.presets, filterButton, this.sortSelect);

        this.results = create('div', 'list-results');
        const table = doc.createElement('table');
        const headRow = doc.createElement('tr');
        for (const key of SORT_KEYS) headRow.append(this.createHeader(key));
        this.rows = doc.createElement('tbody');
        const head = doc.createElement('thead');
        head.append(headRow);
        table.append(head, this.rows);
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

        this.filters = new DomSkiAreaFilters(doc, (filter) => this.changeFilter(filter));
        filterButton.addEventListener('click', () => this.filters.open());
        const { wideLayout } = options;
        this.filters.setPermanent(wideLayout.matches);
        wideLayout.addEventListener('change', () => this.filters.setPermanent(wideLayout.matches));

        element.replaceChildren(header, tools, this.results, this.filters.element);
    }

    show(query: SkiAreaListQuery): void {
        this.doc.title = LIST_TITLE;
        this.element.hidden = false;
        this.doc.body.classList.add(LIST_CLASS);
        // back from a ski area: the list is where it was left
        const unchanged = sameQuery(query, this.query);
        if (!unchanged) this.limit = PAGE_SIZE;
        this.query = query;
        this.searchField.value = query.filter.text;
        this.render();
        this.results.scrollTop = unchanged ? this.scrollTop : 0;
    }

    showAreas(areas: readonly SkiAreaOverview[]): void {
        this.entries = areas.map(toListEntry);
        this.error = undefined;
        this.render();
    }

    showError(message: string): void {
        this.error = message;
        this.renderRows();
    }

    hide(): void {
        // the URL belongs to another page by now
        clearTimeout(this.pendingSave);
        this.pendingSave = undefined;
        if (this.element.hidden) return;
        this.scrollTop = this.results.scrollTop;
        this.filters.close();
        this.element.hidden = true;
        this.doc.body.classList.remove(LIST_CLASS);
    }

    setUnits(units: UnitSystem): void {
        this.units = units;
        this.render();
    }

    private changeFilter(filter: SkiAreaFilter): void {
        this.change({ ...this.query, filter });
    }

    private change(query: SkiAreaListQuery): void {
        this.query = query;
        this.limit = PAGE_SIZE;
        this.render();
        this.results.scrollTop = 0;
        clearTimeout(this.pendingSave);
        this.pendingSave = setTimeout(() => this.saveNow(), SAVE_DELAY_MS);
    }

    private saveNow(): void {
        if (this.pendingSave === undefined) return;
        clearTimeout(this.pendingSave);
        this.pendingSave = undefined;
        this.options.onQueryChange(this.query);
    }

    private select(area: SkiAreaOverview): void {
        // the page left behind keeps its filters in the history
        this.saveNow();
        this.options.onSelect(area);
    }

    private render(): void {
        const { filter, sort } = this.query;
        const entries = this.entries ?? [];
        this.shown = sortEntries(filterEntries(entries, filter), sort);
        this.renderPresets(filter);
        this.renderSort(sort);
        const criteria = criteriaCount(filter);
        this.filterButtonLabel.textContent = criteria > 0 ? `Filters (${criteria})` : 'Filters';
        this.filters.update({ entries, filter, units: this.units, resultCount: this.shown.length });
        this.renderRows();
    }

    private renderPresets(filter: SkiAreaFilter): void {
        const presets = listPresets(this.units);
        // kept while the labels stay, so the focus stays too
        if (this.presets.children.length !== presets.length || this.presets.textContent !== presets.map(({ label }) => label).join('')) {
            this.presets.replaceChildren(...presets.map((preset) => this.createPreset(preset)));
        }
        presets.forEach((preset, i) => this.presets.children[i]!.setAttribute('aria-pressed', String(isPresetActive(filter, preset))));
    }

    private createPreset(preset: ListPreset): HTMLButtonElement {
        const chip = this.doc.createElement('button');
        Object.assign(chip, { type: 'button', className: 'filter-chip' });
        chip.append(createIcon(this.doc, faCheck), preset.label);
        chip.addEventListener('click', () => this.changeFilter(togglePreset(this.query.filter, preset)));
        return chip;
    }

    private createHeader(key: SortKey): HTMLTableCellElement {
        const header = this.doc.createElement('th');
        header.scope = 'col';
        const button = this.doc.createElement('button');
        button.type = 'button';
        button.append(COLUMN_TITLES[key], createIcon(this.doc, faArrowUp, 'ascending'), createIcon(this.doc, faArrowDown, 'descending'));
        button.addEventListener('click', () => {
            const { sort } = this.query;
            this.change({ ...this.query, sort: sort.key === key ? { key, descending: !sort.descending } : defaultDirection(key) });
        });
        header.append(button);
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
        this.moreButton.hidden = shown.length <= limit;
        this.summary.textContent = this.summaryText();
    }

    private summaryText(): string {
        if (this.error !== undefined) return this.error;
        if (!this.entries) return 'Loading ski areas…';
        const total = this.shown.length;
        if (total === 0) return 'No ski area matches. Remove a filter to see more.';
        const count = (value: number): string => value.toLocaleString('en-GB');
        return total > this.limit
            ? `${count(this.limit)} of ${count(total)} ski areas`
            : `${count(total)} ski ${total === 1 ? 'area' : 'areas'}`;
    }

    private createRow({ area, figures }: SkiAreaListEntry): HTMLTableRowElement {
        const { doc, units } = this;
        const row = doc.createElement('tr');
        // the link is there for keyboards, screen readers and new tabs; a click anywhere on the row does the same
        const link = doc.createElement('a');
        link.href = `?${new URLSearchParams({ [SKI_AREA_PARAM]: area.id }).toString()}`;
        link.textContent = area.name;
        row.addEventListener('click', (event) => {
            if (event.ctrlKey || event.metaKey || event.shiftKey) return;
            event.preventDefault();
            this.select(area);
        });
        const location = doc.createElement('span');
        location.className = 'list-location';
        location.textContent = skiAreaLocation(area);

        const cell = (key: SortKey, value: string | undefined, ...content: Node[]): void => {
            const element = row.insertCell();
            element.className = `list-${key}`;
            element.dataset['label'] = COLUMN_TITLES[key];
            const text = doc.createElement('span');
            text.textContent = value ?? 'unknown';
            if (value === undefined) text.className = 'list-unknown';
            element.append(text, ...(value === undefined ? [] : content));
        };
        const name = row.insertCell();
        name.className = 'list-name';
        name.append(link, location);
        const {
            runLengths,
            minElevationM: min,
            maxElevationM: max,
        } = skiAreaFigures(area.statistics, this.options.colors, undefined, area.runConvention);
        const { runs, lifts, vertical } = figures;
        cell('runs', runs === undefined ? undefined : formatLength(runs * 1000, units), runLengthBar(doc, runLengths));
        cell('lifts', lifts?.toLocaleString('en-GB'));
        if (min !== undefined && max !== undefined) {
            cell('elevation', `${formatElevation(min, units)} – ${formatElevation(max, units)}`, this.elevationBar(min, max));
        } else cell('elevation', max === undefined ? undefined : formatElevation(max, units));
        cell('vertical', vertical === undefined ? undefined : formatElevation(vertical, units));
        return row;
    }

    /** The elevation range on a scale shared by all rows. */
    private elevationBar(min: number, max: number): HTMLElement {
        const share = (elevation: number): number => Math.min(1, Math.max(0, elevation / ELEVATION_SCALE_M)) * 100;
        const bar = this.doc.createElement('div');
        bar.className = 'elevation-bar';
        bar.setAttribute('aria-hidden', 'true');
        const range = this.doc.createElement('span');
        range.style.left = `${share(min)}%`;
        range.style.right = `${100 - share(max)}%`;
        bar.append(range);
        return bar;
    }
}

const directionName = ({ descending }: ListSort): 'ascending' | 'descending' => (descending ? 'descending' : 'ascending');
const sortValue = (sort: ListSort): string => `${sort.key} ${directionName(sort)}`;
