import { faGlobe, faMountain, faXmark } from '@fortawesome/free-solid-svg-icons';
import type { SkiAreaView } from '@/application/ports/ski-area-view';
import type { KeyFigure } from '@/domain/feature-info';
import type { RunColors } from '@/domain/rendering-style';
import { websiteName } from '@/domain/restaurants';
import { type SkiArea, skiAreaLocation } from '@/domain/ski-area';
import {
    type ComputedSkiAreaStatistics,
    type RunLengthFigure,
    type SkiAreaFigures,
    isCompleteStatistics,
    skiAreaFigures,
} from '@/domain/ski-area-figures';
import { DEFAULT_UNITS, type UnitSystem, formatElevation, formatLength } from '@/domain/units';
import { cardBody } from './card-body';
import { IN_PEEK } from './dom-bottom-sheet';
import type { LoadingKind } from './dom-loading-progress';
import { elevationBar } from './elevation-bar';
import { createIcon } from './icons';
import { keyFigureList } from './key-figures';
import { cssColor, runLengthBar } from './run-length-bar';

export const EXCERPT_HINT = 'Large ski area – only an excerpt around the lifts is shown.';
export const APP_TITLE = 'SlopeScape';

/** The card's heading while a load has no ski area to show yet (FR-SEARCH-015). */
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
 * Shows the ski area: its name as tab title (FR-SEARCH-010) and a card below the search field (FR-SEARCH-013). Its
 * coloured header has the name, the location and the key figures (length of all runs, lifts, vertical), its body the
 * excerpt hint (FR-SEARCH-005), the run lengths by difficulty, the elevation range, also on a scale, and the website.
 * The card opens with every ski area and its × closes it until the next one. On phones it is the content of the
 * bottom sheet (`DomBottomSheet`), whose peek state shows its header.
 * While a ski area or region loads (FR-SEARCH-015), the card shows its progress (`showLoading`) instead of the run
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
        if (area || loading) this.render(area, this.computed);
        else card.replaceChildren();
    }

    private header(title: string, subtitle: string): HTMLElement {
        const { card } = this.elements;
        const doc = card.ownerDocument;
        const heading = doc.createElement('div');
        heading.className = 'card-heading';
        const name = doc.createElement('h2');
        name.textContent = title;
        const location = doc.createElement('div');
        location.className = 'card-subtitle';
        location.textContent = subtitle;
        heading.append(name, location);
        const close = doc.createElement('button');
        close.type = 'button';
        close.className = 'card-close';
        close.setAttribute('aria-label', 'Close');
        close.append(createIcon(doc, faXmark));
        close.addEventListener('click', () => {
            this.closed = true;
            this.update();
        });
        const header = doc.createElement('header');
        header.append(heading, close);
        return header;
    }

    /** The ski area, or only the heading of a load that has none yet; the progress of a load replaces the details. */
    private render(area: SkiArea | undefined, computed: ComputedSkiAreaStatistics | undefined): void {
        const { card, colors } = this.elements;
        const { units, loading } = this;
        const doc = card.ownerDocument;
        if (!area || loading) {
            const header = area ? this.header(area.name, skiAreaLocation(area)) : this.header(...LOADING_HEADING[loading!.kind]);
            const keyFigures = area ? keyFiguresOf(area, skiAreaFigures(area.statistics, colors, computed, area.runConvention), units) : [];
            if (keyFigures.length > 0) header.append(keyFigureList(doc, keyFigures));
            const progress = loading!.progress;
            progress.setAttribute(IN_PEEK, '');
            card.replaceChildren(header, cardBody(doc, progress));
            return;
        }
        const figures = skiAreaFigures(area.statistics, colors, computed, area.runConvention);
        const header = this.header(area.name, skiAreaLocation(area));
        const keyFigures = keyFiguresOf(area, figures, units);
        if (keyFigures.length > 0) header.append(keyFigureList(doc, keyFigures));
        const parts: HTMLElement[] = [];

        if (area.isExcerpt) {
            const hint = doc.createElement('p');
            hint.className = 'ski-area-excerpt';
            hint.setAttribute('role', 'note');
            hint.textContent = EXCERPT_HINT;
            parts.push(hint);
        }
        if (figures.runLengths.length > 0) parts.push(runLengthBar(doc, figures.runLengths), runLengthList(doc, figures.runLengths, units));

        const list = doc.createElement('dl');
        const add = (term: Node, value: string, href?: string): void => {
            const dt = doc.createElement('dt');
            const dd = doc.createElement('dd');
            dt.append(term);
            if (href === undefined) dd.textContent = value;
            else dd.append(externalLink(doc, value, href));
            dd.title = value;
            list.append(dt, dd);
        };
        const labelled = (icon: Element, label: string): DocumentFragment => {
            const fragment = doc.createDocumentFragment();
            const text = doc.createElement('span');
            text.className = 'fact-label';
            text.textContent = label;
            text.title = label;
            fragment.append(icon, text);
            return fragment;
        };
        const { minElevationM: min, maxElevationM: max } = figures;
        if (min !== undefined && max !== undefined) {
            add(labelled(createIcon(doc, faMountain), 'Elevation'), `${groupedElevation(min, units)} – ${groupedElevation(max, units)}`);
            const scale = doc.createElement('dd');
            scale.className = 'elevation-scale';
            scale.append(elevationBar(doc, min, max));
            list.append(scale);
        }
        if (area.website !== undefined) {
            add(labelled(createIcon(doc, faGlobe), 'Website'), websiteName(area.website), area.website);
        }
        if (list.children.length > 0) parts.push(list);
        const isEmpty = keyFigures.length === 0 && figures.runLengths.length === 0 && list.children.length === 0;
        if (isEmpty && (isCompleteStatistics(area.statistics) || computed !== undefined)) {
            // until computed figures arrive, an empty card is still waiting for them
            const empty = doc.createElement('p');
            empty.className = 'ski-area-empty';
            empty.textContent = 'No figures available.';
            parts.push(empty);
        }
        card.replaceChildren(header, cardBody(doc, ...parts));
    }
}

/** A link in a new tab, so the map stays as it is. */
function externalLink(doc: Document, text: string, href: string): HTMLAnchorElement {
    const link = doc.createElement('a');
    link.className = 'fact-value-link';
    link.href = href;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.textContent = text;
    return link;
}

/** The card groups the thousands of metres too: `1,628 m`. */
const groupedElevation = (metres: number, units: UnitSystem): string =>
    units === 'metric' ? `${Math.round(metres).toLocaleString('en-GB')} m` : formatElevation(metres, units);

/** The length of all runs, the lifts and the vertical, as far as known. */
function keyFiguresOf(area: SkiArea, figures: SkiAreaFigures, units: UnitSystem): KeyFigure[] {
    const { totalRunKm, minElevationM: min, maxElevationM: max } = figures;
    return [
        ...(totalRunKm !== undefined ? [{ label: 'Runs', value: formatLength(totalRunKm * 1000, units) }] : []),
        ...(area.liftCount ? [{ label: 'Lifts', value: area.liftCount.toLocaleString('en-GB') }] : []),
        ...(min !== undefined && max !== undefined ? [{ label: 'Vertical', value: groupedElevation(max - min, units) }] : []),
    ];
}

function runLengthList(doc: Document, runs: readonly RunLengthFigure[], units: UnitSystem): HTMLElement {
    const list = doc.createElement('ul');
    list.className = 'run-lengths';
    // two columns, filled from top to bottom
    list.style.setProperty('--rows', String(Math.ceil(runs.length / 2)));
    for (const run of runs) {
        const item = doc.createElement('li');
        const dot = textSpan(doc, 'run-length-dot', '');
        dot.style.setProperty('--run-color', cssColor(run.color));
        const value = formatLength(run.lengthKm * 1000, units);
        item.append(dot, textSpan(doc, 'run-length-name', run.label), ' ', textSpan(doc, 'run-length-value', value));
        list.append(item);
    }
    return list;
}

function textSpan(doc: Document, className: string, text: string): HTMLSpanElement {
    const span = doc.createElement('span');
    span.className = className;
    span.textContent = text;
    return span;
}
