import type { SkiAreaListEntry, SkiAreaListQuery } from '@/domain/ski-areas/ski-area-list';
import { shouldFitResults } from '@/domain/ski-areas/ski-area-map';
import type { DomSkiAreaDetails } from './dom-ski-area-details';

/** The map itself (`DomSkiAreaMap`), whose code is loaded on demand. */
export interface SkiAreaMap {
    /** True if one of the shown ski areas is in the visible part. */
    readonly anyVisible: boolean;
    showEntries(entries: readonly SkiAreaListEntry[]): void;
    /** Highlights a ski area. */
    select(id: string | undefined): void;
    fitEntries(): void;
    /**
     * Search field and tabs lie over the map down to `top`, below them float the active filters (`floating` pixels high); the
     * details lie over its left `left` pixels.
     */
    setCovered(covered: { top: number; floating: number; left: number }): void;
    /** Moves the map, if necessary, so that neither its covered parts nor the bottom sheet hide the ski area. */
    reveal(id: string, coveredBottom: number): void;
    /** To be called when the map is shown again. */
    resize(): void;
}

export interface DomSkiAreaMapPanelOptions {
    createMap: (container: HTMLElement, onSelect: (id: string | undefined) => void) => Promise<SkiAreaMap>;
    /** The details of the chosen ski area, which may lie over the map. */
    details: Pick<DomSkiAreaDetails, 'right' | 'coveredHeight'>;
}

export const NO_MAP = 'The map could not be loaded.';

/**
 * The map tab of the ski-area list (FR-SEARCH-017): the map with the results. Position and zoom are kept while the page
 * shows something else.
 */
export class DomSkiAreaMapPanel {
    readonly element: HTMLElement;
    private readonly container: HTMLElement;
    private readonly status: HTMLElement;
    /** The part of the map below what lies over its top. */
    private readonly free: HTMLElement;
    private map: SkiAreaMap | undefined;
    private loading = false;
    private entries: readonly SkiAreaListEntry[] | undefined;
    private query: SkiAreaListQuery | undefined;
    /** The query the map was last placed for. */
    private placedFor: SkiAreaListQuery | undefined;
    private message = '';
    private selectedId: string | undefined;
    /** The map has yet to move to the selected ski area. */
    private mustReveal = false;
    /** Height of what floats over the top of the map (set by the owner of the active filters). */
    floatingHeight: () => number = () => 0;
    /** Called when the user chooses a ski area on the map, or none (set by the owner of the selection). */
    onChoose: (id: string | undefined) => void = () => undefined;

    constructor(
        doc: Document,
        private readonly options: DomSkiAreaMapPanelOptions
    ) {
        const create = (tag: string, className: string): HTMLElement => Object.assign(doc.createElement(tag), { className });
        this.element = create('div', 'list-map');
        this.element.hidden = true;
        this.container = create('div', 'map-canvas');
        this.container.setAttribute('aria-label', 'Map of ski areas');
        this.container.setAttribute('role', 'region');
        this.status = create('p', 'map-status');
        this.status.setAttribute('role', 'status');
        this.free = create('div', 'map-free');
        this.free.append(this.status);
        this.element.append(this.container, this.free);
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
        } else void this.load();
    }

    hide(): void {
        this.element.hidden = true;
    }

    /** Highlights a ski area; `reveal` moves the map if it would not be seen, once the map shows. */
    select(id: string | undefined, reveal: boolean): void {
        this.selectedId = id;
        this.mustReveal = reveal && id !== undefined;
        this.map?.select(id);
        this.revealSoon();
    }

    private async load(): Promise<void> {
        this.renderStatus();
        if (this.loading) return;
        this.loading = true;
        try {
            this.map = await this.options.createMap(this.container, (id) => this.onChoose(id));
            this.map.select(this.selectedId);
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
        if (shouldFitResults(query, this.placedFor, map.anyVisible)) map.fitEntries();
        this.placedFor = query;
        this.revealSoon();
    }

    private measureCovered(): void {
        const map = this.container.getBoundingClientRect();
        this.map?.setCovered({
            top: this.free.getBoundingClientRect().top - map.top,
            floating: this.floatingHeight(),
            // on wide screens the details are beside the map, not over it
            left: Math.max(0, (this.options.details.right ?? 0) - map.left),
        });
    }

    private renderStatus(): void {
        const { entries, message } = this;
        const text = message || (!this.map || !entries ? 'Loading map…' : entries.length === 0 ? 'No ski area matches' : '');
        this.status.textContent = text;
        this.status.hidden = text === '';
    }

    private revealSoon(): void {
        // the bottom sheet takes the details after the current task
        if (this.mustReveal) setTimeout(() => this.reveal());
    }

    private reveal(): void {
        if (!this.mustReveal || !this.map || !this.entries || this.selectedId === undefined || this.element.hidden) return;
        this.mustReveal = false;
        this.measureCovered();
        this.map.reveal(this.selectedId, this.options.details.coveredHeight);
    }
}
