import { faXmark } from '@fortawesome/free-solid-svg-icons';
import type { SkiAreaView } from '@/application/ports/ski-area-view';
import type { RunColors } from '@/domain/rendering-style';
import type { SkiArea } from '@/domain/ski-area';
import type { ComputedSkiAreaStatistics } from '@/domain/ski-area-figures';
import { DEFAULT_UNITS, type UnitSystem } from '@/domain/units';
import { cardBody } from './card-body';
import { IN_PEEK } from './dom-bottom-sheet';
import type { LoadingKind } from './dom-loading-progress';
import { createIcon } from './icons';
import { renderSkiAreaCard } from './ski-area-card';

export const APP_TITLE = 'SlopeScape';

/** The card's heading while a load has no ski area to show yet (FR-SEARCH-018). */
const LOADING_HEADING: Record<LoadingKind, [title: string, subtitle: string]> = {
    'ski-area': ['Ski area', 'Looking it up…'],
    'region': ['Region', 'Selected map section'],
};

export interface DomSkiAreaViewElements {
    /** The search field. */
    searchBox: { showSkiArea(area: SkiArea | undefined): void };
    /** Card with name, location, excerpt hint and key figures (FR-SEARCH-013). */
    card: HTMLElement;
    page: { title: string };
    colors: RunColors;
}

/**
 * Shows the ski area: its name as tab title (FR-SEARCH-010) and a card below the search field (`renderSkiAreaCard`,
 * FR-SEARCH-013). The card opens with every ski area and its × closes it until the next one. On phones it is the content
 * of the bottom sheet (`DomBottomSheet`), whose peek state shows its header.
 * While a ski area or region loads (FR-SEARCH-018), the card shows its progress (`showLoading`) instead of the run
 * lengths, the elevation and the website, also in the peek state; until the ski area is known, its heading says so.
 */
export class DomSkiAreaView implements SkiAreaView {
    private area: SkiArea | undefined;
    private computed: ComputedSkiAreaStatistics | undefined;
    private loading: { kind: LoadingKind; progress: HTMLElement } | undefined;
    /** The × closed the card; the next ski area or load opens it again. */
    private closed = false;

    constructor(
        private readonly elements: DomSkiAreaViewElements,
        private units: UnitSystem = DEFAULT_UNITS
    ) {
        elements.card.hidden = true;
    }

    showSkiArea(area: SkiArea | undefined): void {
        const { searchBox, page } = this.elements;
        this.area = area;
        this.computed = undefined;
        page.title = area ? `${area.name} – ${APP_TITLE}` : APP_TITLE;
        searchBox.showSkiArea(area);
        if (area) this.closed = false;
        this.update();
    }

    /** Shows the progress of a load in the card (`DomLoadingProgress.element`), `undefined` once it has ended. */
    showLoading(loading: { kind: LoadingKind; progress: HTMLElement } | undefined): void {
        if (loading && !this.loading) this.closed = false;
        this.loading = loading;
        this.update();
    }

    showComputedStatistics(statistics: ComputedSkiAreaStatistics): void {
        this.computed = statistics;
        if (this.area) this.update();
    }

    setUnits(units: UnitSystem): void {
        this.units = units;
        if (this.area) this.update();
    }

    private update(): void {
        const { card } = this.elements;
        const { area, loading } = this;
        card.hidden = this.closed || (area === undefined && loading === undefined);
        card.classList.toggle('ski-area-loading', loading !== undefined);
        card.setAttribute('aria-busy', String(loading !== undefined));
        if (area) this.render(area);
        else if (loading) this.renderPlaceholder(loading.kind);
        else card.replaceChildren();
        // the progress of a load replaces the details below the header
        if (loading) {
            loading.progress.setAttribute(IN_PEEK, '');
            card.querySelector('.card-body')?.replaceWith(cardBody(card.ownerDocument, loading.progress));
        }
    }

    private close(): void {
        this.closed = true;
        this.update();
    }

    private render(area: SkiArea): void {
        const { card, colors } = this.elements;
        renderSkiAreaCard(card, area, { colors, units: this.units, computed: this.computed, onClose: () => this.close() });
    }

    /** Only a heading, while a load has no ski area to show yet. */
    private renderPlaceholder(kind: LoadingKind): void {
        const { card } = this.elements;
        const doc = card.ownerDocument;
        const [title, subtitle] = LOADING_HEADING[kind];
        const name = doc.createElement('h2');
        name.textContent = title;
        const location = doc.createElement('div');
        location.className = 'card-subtitle';
        location.textContent = subtitle;
        const heading = doc.createElement('div');
        heading.className = 'card-heading';
        heading.append(name, location);
        const close = doc.createElement('button');
        close.type = 'button';
        close.className = 'card-close';
        close.setAttribute('aria-label', 'Close');
        close.append(createIcon(doc, faXmark));
        close.addEventListener('click', () => this.close());
        const header = doc.createElement('header');
        header.append(heading, close);
        card.replaceChildren(header, cardBody(doc));
    }
}
