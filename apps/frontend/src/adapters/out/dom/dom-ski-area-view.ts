import { faGlobe, faMountain, faXmark } from '@fortawesome/free-solid-svg-icons';
import type { SkiAreaView } from '@/application/ports/ski-area-view';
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
import { createIcon } from './icons';

export const EXCERPT_HINT = 'Large ski area – only an excerpt around the lifts is shown.';
export const APP_TITLE = 'SlopeScape';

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
 * excerpt hint (FR-SEARCH-005), the run lengths by difficulty, the elevation range and the website.
 * The card opens with every ski area and its × closes it until the next one. On phones it is the content of the
 * bottom sheet (`DomBottomSheet`), whose peek state shows its header.
 */
export class DomSkiAreaView implements SkiAreaView {
    private area: SkiArea | undefined;
    private computed: ComputedSkiAreaStatistics | undefined;

    constructor(
        private readonly elements: DomSkiAreaViewElements,
        private units: UnitSystem = DEFAULT_UNITS
    ) {
        elements.card.hidden = true;
    }

    showSkiArea(area: SkiArea | undefined): void {
        const { searchBox, card, page } = this.elements;
        this.area = area;
        this.computed = undefined;
        page.title = area ? `${area.name} – ${APP_TITLE}` : APP_TITLE;
        searchBox.showSkiArea(area);
        card.hidden = area === undefined;
        if (area) this.render(area, undefined);
        else card.replaceChildren();
    }

    showComputedStatistics(statistics: ComputedSkiAreaStatistics): void {
        this.computed = statistics;
        if (this.area) this.render(this.area, statistics);
    }

    setUnits(units: UnitSystem): void {
        this.units = units;
        if (this.area) this.render(this.area, this.computed);
    }

    private render(area: SkiArea, computed: ComputedSkiAreaStatistics | undefined): void {
        const { card, colors } = this.elements;
        const { units } = this;
        const doc = card.ownerDocument;
        const figures = skiAreaFigures(area.statistics, colors, computed);

        const title = doc.createElement('h2');
        title.textContent = area.name;
        const location = doc.createElement('div');
        location.className = 'card-subtitle';
        location.textContent = skiAreaLocation(area);
        const heading = doc.createElement('div');
        heading.className = 'card-heading';
        heading.append(title, location);
        const close = doc.createElement('button');
        close.type = 'button';
        close.className = 'card-close';
        close.setAttribute('aria-label', 'Close');
        close.append(createIcon(doc, faXmark));
        close.addEventListener('click', () => {
            card.hidden = true;
        });
        const header = doc.createElement('header');
        header.append(heading, close);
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

interface KeyFigure {
    label: string;
    value: string;
}

/** The length of all runs, the lifts and the vertical, as far as known. */
function keyFiguresOf(area: SkiArea, figures: SkiAreaFigures, units: UnitSystem): KeyFigure[] {
    const { totalRunKm, minElevationM: min, maxElevationM: max } = figures;
    return [
        ...(totalRunKm !== undefined ? [{ label: 'Runs', value: formatLength(totalRunKm * 1000, units) }] : []),
        ...(area.liftCount ? [{ label: 'Lifts', value: area.liftCount.toLocaleString('en-GB') }] : []),
        ...(min !== undefined && max !== undefined ? [{ label: 'Vertical', value: groupedElevation(max - min, units) }] : []),
    ];
}

function keyFigureList(doc: Document, figures: readonly KeyFigure[]): HTMLElement {
    const list = doc.createElement('ul');
    list.className = 'key-figures';
    for (const { label, value } of figures) {
        const item = doc.createElement('li');
        item.append(textSpan(doc, 'key-figure-value', value), ' ', textSpan(doc, 'key-figure-label', label));
        list.append(item);
    }
    return list;
}

/** The share of each difficulty as one bar; the list below has the same figures as text. */
function runLengthBar(doc: Document, runs: readonly RunLengthFigure[]): HTMLElement {
    const bar = doc.createElement('div');
    bar.className = 'run-length-bar';
    bar.setAttribute('aria-hidden', 'true');
    for (const run of runs) {
        const part = doc.createElement('span');
        part.style.flexGrow = String(run.lengthKm);
        part.style.background = cssColor(run.color);
        bar.append(part);
    }
    return bar;
}

function runLengthList(doc: Document, runs: readonly RunLengthFigure[], units: UnitSystem): HTMLElement {
    const list = doc.createElement('ul');
    list.className = 'run-lengths';
    // two columns, filled from top to bottom
    list.style.setProperty('--rows', String(Math.ceil(runs.length / 2)));
    for (const run of runs) {
        const item = doc.createElement('li');
        const dot = textSpan(doc, 'run-length-dot', '');
        dot.style.background = cssColor(run.color);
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

const cssColor = (color: number): string => `#${color.toString(16).padStart(6, '0')}`;
