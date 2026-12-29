import { type IconDefinition, faCableCar, faMountain, faRoute } from '@fortawesome/free-solid-svg-icons';
import { websiteName } from '@/domain/map-features/restaurants';
import { type UnitSystem, formatGroupedElevationRange, formatLength } from '@/domain/shared/units';
import { type SkiArea, skiAreaLocation } from '@/domain/ski-areas/ski-area';
import {
    type ComputedSkiAreaStatistics,
    type RunLengthFigure,
    type SkiAreaFigures,
    isCompleteStatistics,
    skiAreaFigures,
} from '@/domain/ski-areas/ski-area-figures';
import type { RunColors } from '@/domain/style/rendering-style';
import { cardBody } from './card-body';
import { cardCloseButton } from './card-close';
import { SHOWN_IN_PEEK } from './dom-bottom-sheet';
import { createIcon } from './icons';
import { mountainRidge } from './mountain-ridge';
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
    /** The star that makes it a favourite (`DomFavouriteStar`), in the header (FR-FAV-002). */
    favourite?: HTMLElement;
    /** Adds a × to the header; without it the card cannot be closed. */
    onClose?: () => void;
    /** A link to more, the first part of the body; the peek of the bottom sheet shows it too. */
    action?: HTMLElement;
    /** Snow depth and forecast (`DomWeatherPanel`), below the runs. */
    weather?: HTMLElement;
    /** Snow reliability (`DomSnowReliabilityPanel`), below everything else: today comes before the average of many winters. */
    snow?: HTMLElement;
}

/** A figure of the header; its icon stands for the label. */
interface HeaderFigure {
    icon: IconDefinition;
    label: string;
    value: string;
}

/**
 * Fills a card with a ski area (FR-SEARCH-013), the same next to the 3D model and on the map of ski areas: its coloured
 * header with a pale mountain ridge has the name, the location with the website and the key figures (length of all runs,
 * lifts, elevation range), its body the excerpt hint (FR-SEARCH-005) and sections with a heading each: the run lengths by
 * difficulty, the weather (FR-WEATHER-003) and the snow reliability (FR-SNOW-001).
 */
export function renderSkiAreaCard(card: HTMLElement, area: SkiAreaCardContent, options: SkiAreaCardOptions): void {
    const { colors, units, computed, favourite, onClose, action, snow, weather } = options;
    const doc = card.ownerDocument;
    const figures = skiAreaFigures(area.statistics, colors, computed, area.runConvention);

    const title = doc.createElement('h2');
    title.textContent = area.name;
    // cut off when too long for one line
    title.title = area.name;
    const location = doc.createElement('div');
    location.className = 'card-subtitle';
    location.textContent = skiAreaLocation(area);
    if (area.website !== undefined) location.append(' · ', externalLink(doc, websiteName(area.website), area.website));
    const heading = doc.createElement('div');
    heading.className = 'card-heading';
    heading.append(title, location);
    const header = doc.createElement('header');
    header.append(mountainRidge(doc), heading);
    if (favourite) header.append(favourite);
    if (onClose) header.append(cardCloseButton(doc, onClose));
    const keyFigures = keyFiguresOf(area, figures, units);
    if (keyFigures.length > 0) header.append(headerFigures(doc, keyFigures));
    const parts: HTMLElement[] = [];
    if (action) {
        const section = doc.createElement('section');
        section.className = 'card-action';
        section.setAttribute(SHOWN_IN_PEEK, '');
        section.append(action);
        parts.push(section);
    }

    if (area.isExcerpt) {
        const hint = doc.createElement('p');
        hint.className = 'ski-area-excerpt';
        hint.setAttribute('role', 'note');
        hint.textContent = EXCERPT_HINT;
        parts.push(hint);
    }
    if (figures.runLengths.length > 0) parts.push(runSection(doc, figures.runLengths, units));
    const isEmpty = keyFigures.length === 0 && figures.runLengths.length === 0;
    if (isEmpty && (isCompleteStatistics(area.statistics) || computed !== undefined)) {
        // until computed figures arrive, an empty card is still waiting for them
        const empty = doc.createElement('p');
        empty.className = 'ski-area-empty';
        empty.textContent = 'No figures available.';
        parts.push(empty);
    }
    if (weather) parts.push(weather);
    if (snow) parts.push(snow);
    card.replaceChildren(header, cardBody(doc, ...parts));
}

function runSection(doc: Document, runLengths: readonly RunLengthFigure[], units: UnitSystem): HTMLElement {
    const section = doc.createElement('section');
    section.className = 'card-section';
    const heading = doc.createElement('h3');
    heading.textContent = 'Runs';
    section.append(heading, runLengthBar(doc, runLengths), runLengthList(doc, runLengths, units));
    return section;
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

/** The length of all runs, the lifts and the elevation range, as far as known. */
function keyFiguresOf(area: SkiAreaCardContent, figures: SkiAreaFigures, units: UnitSystem): HeaderFigure[] {
    const { totalRunKm, minElevationM: min, maxElevationM: max } = figures;
    return [
        ...(totalRunKm !== undefined ? [{ icon: faRoute, label: 'Runs', value: formatLength(totalRunKm * 1000, units) }] : []),
        ...(area.liftCount ? [{ icon: faCableCar, label: 'Lifts', value: area.liftCount.toLocaleString('en-GB') }] : []),
        ...(min !== undefined && max !== undefined
            ? [{ icon: faMountain, label: 'Elevation', value: formatGroupedElevationRange(min, max, units) }]
            : []),
    ];
}

/** The figures in one line, each with an icon that is named for screen readers and by its tooltip. */
function headerFigures(doc: Document, figures: readonly HeaderFigure[]): HTMLElement {
    const list = doc.createElement('ul');
    list.className = 'key-figures';
    for (const { icon, label, value } of figures) {
        const item = doc.createElement('li');
        item.title = label;
        const symbol = textSpan(doc, 'key-figure-icon', '');
        symbol.setAttribute('role', 'img');
        symbol.setAttribute('aria-label', label);
        symbol.append(createIcon(doc, icon));
        item.append(symbol, textSpan(doc, 'key-figure-value', value));
        list.append(item);
    }
    return list;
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
