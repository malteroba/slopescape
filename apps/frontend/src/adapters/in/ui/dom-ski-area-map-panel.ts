import { faCube } from '@fortawesome/free-solid-svg-icons';
import { SKI_AREA_PARAM } from '@/adapters/in/url/url-region-selector';
import { DomBottomSheet, START_IN_PEEK } from '@/adapters/out/dom/dom-bottom-sheet';
import type { SkiAreaSnow, SkiAreaStar, SkiAreaWeather } from '@/adapters/out/dom/dom-ski-area-view';
import { createIcon } from '@/adapters/out/dom/icons';
import { renderSkiAreaCard } from '@/adapters/out/dom/ski-area-card';
import type { UnitSystem } from '@/domain/shared/units';
import type { SkiAreaListEntry, SkiAreaListQuery, SkiAreaOverview } from '@/domain/ski-areas/ski-area-list';
import { shouldFitResults } from '@/domain/ski-areas/ski-area-map';
import type { RunColors } from '@/domain/style/rendering-style';

/** The map itself (`DomSkiAreaMap`), whose code is loaded on demand. */
export interface SkiAreaMap {
    /** True if one of the shown ski areas is in the visible part. */
    readonly anyVisible: boolean;
    showEntries(entries: readonly SkiAreaListEntry[]): void;
    /** Highlights a ski area. */
    select(id: string | undefined): void;
    fitEntries(): void;
    /** The search field and the tabs lie over the map down to `top`, details or filters over its right `right` pixels. */
    setCovered(covered: { top: number; left: number }): void;
    /** Moves the map, if necessary, so that neither its covered parts nor the bottom sheet hide the ski area. */
    reveal(id: string, coveredBottom: number): void;
    /** To be called when the map is shown again. */
    resize(): void;
}

export interface DomSkiAreaMapPanelOptions {
    colors: RunColors;
    units: UnitSystem;
    /** Phones and tablets, where the details are in a bottom sheet (same query as in `styles/`). */
    compactLayout: Pick<MediaQueryList, 'matches' | 'addEventListener'>;
    createMap: (container: HTMLElement, onSelect: (id: string | undefined) => void) => Promise<SkiAreaMap>;
    onOpen: (area: SkiAreaOverview) => void;
    snow?: SkiAreaSnow;
    weather: SkiAreaWeather;
    favourite: SkiAreaStar;
}

export const NO_MAP = 'The map could not be loaded.';

/**
 * The map tab of the ski-area list (FR-SEARCH-017): the map with the results and the details of the chosen one, in a
 * sheet as high as the map: beside it on wide screens, in the place of the filters, over its right part on others, and on
 * phones and tablets in a bottom sheet like the one of the 3D view (`DomBottomSheet`). Position, zoom and selection are
 * kept while the page shows something else.
 */
export class DomSkiAreaMapPanel {
    readonly element: HTMLElement;
    private readonly container: HTMLElement;
    private readonly status: HTMLElement;
    /** The part of the map below the search field and the tabs. */
    private readonly free: HTMLElement;
    private readonly card: HTMLElement;
    private readonly sheet: DomBottomSheet;
    private map: SkiAreaMap | undefined;
    private loading = false;
    private units: UnitSystem;
    private entries: readonly SkiAreaListEntry[] | undefined;
    private query: SkiAreaListQuery | undefined;
    /** The query the map was last placed for. */
    private placedFor: SkiAreaListQuery | undefined;
    private message = '';
    private selected: SkiAreaOverview | undefined;
    /** The right edge of filters lying over the map, if there are any (set by the owner of the filters). */
    filtersRight: () => number | undefined = () => undefined;
    /** Called when the user chooses a ski area on the map. */
    onChoose: () => void = () => undefined;

    constructor(
        private readonly doc: Document,
        private readonly options: DomSkiAreaMapPanelOptions
    ) {
        this.units = options.units;
        const create = (tag: string, className: string): HTMLElement => Object.assign(doc.createElement(tag), { className });
        this.element = create('div', 'list-map');
        this.element.hidden = true;
        this.container = create('div', 'map-canvas');
        this.container.setAttribute('aria-label', 'Map of ski areas');
        this.container.setAttribute('role', 'region');
        this.status = create('p', 'map-status');
        this.status.setAttribute('role', 'status');
        this.free = create('div', 'map-free');
        const cards = create('div', 'map-cards');
        this.card = create('section', 'card ski-area-card');
        this.card.hidden = true;
        this.card.setAttribute('aria-label', 'Ski area');
        this.card.setAttribute(START_IN_PEEK, '');
        cards.append(this.card);
        const sheet = create('div', 'bottom-sheet');
        const grabber = create('div', 'sheet-grabber');
        grabber.setAttribute('aria-hidden', 'true');
        sheet.append(grabber, create('div', 'sheet-body'));
        this.free.append(this.status, cards);
        this.element.append(this.container, this.free, sheet);

        this.sheet = new DomBottomSheet({ sheet, home: cards, detailsCard: this.card, root: this.element }, () => this.select(undefined));
        const { compactLayout } = options;
        this.sheet.setActive(compactLayout.matches);
        compactLayout.addEventListener('change', () => this.sheet.setActive(compactLayout.matches));
    }

    /**
     * Shows the panel with these results; `undefined` while they load. `message` replaces the usual hint, e.g. if they
     * could not be loaded.
     */
    show(entries: readonly SkiAreaListEntry[] | undefined, query: SkiAreaListQuery, message = ''): void {
        const wasHidden = this.element.hidden;
        this.element.hidden = false;
        this.entries = entries;
        this.query = query;
        this.message = message;
        if (this.map) {
            if (wasHidden) this.map.resize();
            this.update();
            // the sheet has no height while the panel is hidden
            if (wasHidden) this.renderCard();
        } else void this.load();
    }

    hide(): void {
        this.element.hidden = true;
    }

    /** For filters shown in their place. */
    closeDetails(): void {
        if (this.selected) this.select(undefined);
    }

    setUnits(units: UnitSystem): void {
        this.units = units;
        this.options.snow?.setUnits(units);
        this.options.weather.setUnits(units);
        this.renderCard();
    }

    private async load(): Promise<void> {
        this.renderStatus();
        if (this.loading) return;
        this.loading = true;
        try {
            this.map = await this.options.createMap(this.container, (id) => {
                // else they would hide the details
                if (id !== undefined) this.onChoose();
                this.select(id);
            });
            this.update();
        } catch (error) {
            console.error(error);
            this.status.textContent = NO_MAP;
        } finally {
            this.loading = false;
        }
    }

    private update(): void {
        const { map, entries, query } = this;
        this.renderStatus();
        if (!map || !entries || !query) return;
        this.measureCovered();
        map.showEntries(entries);
        if (this.selected && !entries.some(({ area }) => area.id === this.selected!.id)) this.select(undefined);
        if (shouldFitResults(query, this.placedFor, map.anyVisible)) map.fitEntries();
        this.placedFor = query;
    }

    private measureCovered(): void {
        const map = this.container.getBoundingClientRect();
        const cardRight = this.selected && !this.options.compactLayout.matches ? this.card.getBoundingClientRect().right : undefined;
        // on wide screens both are at the left of the map, not over it
        this.map?.setCovered({
            top: this.free.getBoundingClientRect().top - map.top,
            left: Math.max(0, (cardRight ?? 0) - map.left, (this.filtersRight() ?? 0) - map.left),
        });
    }

    private renderStatus(): void {
        const { entries, message } = this;
        const text = message || (!this.map || !entries ? 'Loading map…' : entries.length === 0 ? 'No ski area matches' : '');
        this.status.textContent = text;
        this.status.hidden = text === '';
    }

    private select(id: string | undefined): void {
        this.selected = this.entries?.find(({ area }) => area.id === id)?.area;
        this.map?.select(this.selected?.id);
        this.options.snow?.showSkiArea(this.selected);
        this.options.weather.showSkiArea(this.selected?.id);
        this.options.favourite.showSkiArea(this.selected);
        this.renderCard();
        // the sheet takes the card after the current task
        if (this.selected) setTimeout(() => this.reveal());
    }

    private reveal(): void {
        if (!this.selected || this.element.hidden) return;
        this.measureCovered();
        this.map?.reveal(this.selected.id, this.sheet.coveredHeight);
    }

    private renderCard(): void {
        const { selected, card, doc } = this;
        if (!selected) {
            card.hidden = true;
            card.replaceChildren();
            return;
        }
        const open = doc.createElement('a');
        open.className = 'filled-button map-open';
        open.href = `?${new URLSearchParams({ [SKI_AREA_PARAM]: selected.id }).toString()}`;
        open.append(createIcon(doc, faCube), 'Open in 3D');
        open.addEventListener('click', (event) => {
            if (event.ctrlKey || event.metaKey || event.shiftKey) return;
            event.preventDefault();
            this.options.onOpen(selected);
        });
        renderSkiAreaCard(card, selected, {
            colors: this.options.colors,
            units: this.units,
            onClose: () => this.select(undefined),
            action: open,
            snow: this.options.snow?.element,
            weather: this.options.weather.element,
            favourite: this.options.favourite.element,
        });
        card.hidden = false;
    }
}
