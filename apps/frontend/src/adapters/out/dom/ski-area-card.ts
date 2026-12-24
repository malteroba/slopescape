import { faGlobe, faMountain, faXmark } from '@fortawesome/free-solid-svg-icons';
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
import { type UnitSystem, formatElevation, formatLength } from '@/domain/units';
import { cardBody } from './card-body';
import { elevationBar } from './elevation-bar';
import { createIcon } from './icons';
import { keyFigureList } from './key-figures';
import { cssColor, runLengthBar } from './run-length-bar';

export const EXCERPT_HINT = 'Large ski area – only an excerpt around the lifts is shown.';

/** What the card shows; the map of ski areas knows less than the 3D view. */
export type SkiAreaCardContent = Pick<
    SkiArea,
    'name' | 'countryCode' | 'country' | 'region' | 'locality' | 'otherPlaces' | 'runConvention' | 'liftCount' | 'statistics' | 'website'
> &
    Partial<Pick<SkiArea, 'isExcerpt'>>;

export interface SkiAreaCardOptions {
    colors: RunColors;
    units: UnitSystem;
    /** Figures computed from the lifts and runs, for those missing in the catalog. */
    computed?: ComputedSkiAreaStatistics;
    onClose: () => void;
    /** A button below the key figures. */
    action?: HTMLElement;
    /** Snow depth and forecast, below everything else (`DomWeatherPanel`). */
    weather?: HTMLElement;
    /** Elevation and runs as sections with a heading each, like the weather, and the website in the header (FR-SEARCH-017). */
    sections?: boolean;
}

/**
 * Fills a card with a ski area (FR-SEARCH-013): its coloured header has the name, the location and the key figures (length
 * of all runs, lifts, vertical), its body the excerpt hint (FR-SEARCH-005), the run lengths by difficulty, the elevation
 * range, also on a scale, the website and the weather (FR-WEATHER-003).
 */
export function renderSkiAreaCard(card: HTMLElement, area: SkiAreaCardContent, options: SkiAreaCardOptions): void {
    const { colors, units, computed, onClose, action, weather, sections = false } = options;
    const doc = card.ownerDocument;
    const figures = skiAreaFigures(area.statistics, colors, computed, area.runConvention);

    const title = doc.createElement('h2');
    title.textContent = area.name;
    const location = doc.createElement('div');
    location.className = 'card-subtitle';
    location.textContent = skiAreaLocation(area);
    if (sections && area.website !== undefined) location.append(' · ', externalLink(doc, websiteName(area.website), area.website));
    const heading = doc.createElement('div');
    heading.className = 'card-heading';
    heading.append(title, location);
    const close = doc.createElement('button');
    close.type = 'button';
    close.className = 'card-close';
    close.setAttribute('aria-label', 'Close');
    close.append(createIcon(doc, faXmark));
    close.addEventListener('click', onClose);
    const header = doc.createElement('header');
    header.append(heading, close);
    const keyFigures = keyFiguresOf(area, figures, units);
    if (keyFigures.length > 0) header.append(keyFigureList(doc, keyFigures));
    if (action) header.append(action);
    const parts: HTMLElement[] = [];

    if (area.isExcerpt) {
        const hint = doc.createElement('p');
        hint.className = 'ski-area-excerpt';
        hint.setAttribute('role', 'note');
        hint.textContent = EXCERPT_HINT;
        parts.push(hint);
    }
    if (sections) {
        parts.push(...figureSections(doc, figures, units));
        if (weather) parts.push(weather);
        card.replaceChildren(header, cardBody(doc, ...parts));
        return;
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
    if (weather) parts.push(weather);
    card.replaceChildren(header, cardBody(doc, ...parts));
}

/** The elevation range and the run lengths, as far as known. */
function figureSections(doc: Document, figures: SkiAreaFigures, units: UnitSystem): HTMLElement[] {
    const { minElevationM: min, maxElevationM: max, runLengths } = figures;
    const section = (title: string, value: string, ...content: HTMLElement[]): HTMLElement => {
        const element = doc.createElement('section');
        element.className = 'card-section';
        const heading = doc.createElement('h3');
        heading.append(title);
        if (value) heading.append(textSpan(doc, 'card-section-value', value));
        element.append(heading, ...content);
        return element;
    };
    return [
        ...(min !== undefined && max !== undefined
            ? [section('Elevation', `${groupedElevation(min, units)} – ${groupedElevation(max, units)}`, elevationBar(doc, min, max))]
            : []),
        ...(runLengths.length > 0 ? [section('Runs', '', runLengthBar(doc, runLengths), runLengthList(doc, runLengths, units))] : []),
    ];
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
function keyFiguresOf(area: SkiAreaCardContent, figures: SkiAreaFigures, units: UnitSystem): KeyFigure[] {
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
