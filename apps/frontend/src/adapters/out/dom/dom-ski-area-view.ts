import { faCableCar, faGlobe, faMountain, faRoute, faXmark } from '@fortawesome/free-solid-svg-icons';
import type { SkiAreaView } from '@/application/ports/ski-area-view';
import type { RunColors } from '@/domain/rendering-style';
import { websiteName } from '@/domain/restaurants';
import { type SkiArea, skiAreaLocation } from '@/domain/ski-area';
import { type ComputedSkiAreaStatistics, type SkiAreaFigures, isCompleteStatistics, skiAreaFigures } from '@/domain/ski-area-figures';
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
 * Shows the ski area: its name as tab title (FR-SEARCH-010) and a card below the search field with name, location,
 * the excerpt hint (FR-SEARCH-005), the run lengths by difficulty, their sum, the number of lifts, the elevation range
 * and the website (FR-SEARCH-013).
 * The card opens with every ski area and its × closes it until the next one. On phones it is the content of the
 * bottom sheet (`DomBottomSheet`), whose peek state shows its header with a short summary (`.card-summary`).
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
        // the key figures in one line, shown only in the bottom sheet (its peek shows the header)
        const summary = doc.createElement('div');
        summary.className = 'card-summary';
        summary.textContent = summaryOf(figures, units);
        const heading = doc.createElement('div');
        heading.className = 'card-heading';
        heading.append(title, location, ...(summary.textContent ? [summary] : []));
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
        const parts: HTMLElement[] = [];

        if (area.isExcerpt) {
            const hint = doc.createElement('p');
            hint.className = 'ski-area-excerpt';
            hint.setAttribute('role', 'note');
            hint.textContent = EXCERPT_HINT;
            parts.push(hint);
        }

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
        for (const run of figures.runLengths) {
            // the route icon with a small dot in the colour of the difficulty
            const icon = doc.createElement('span');
            icon.className = 'run-length-icon';
            const dot = doc.createElement('span');
            dot.className = 'run-length-dot';
            dot.style.background = `#${run.color.toString(16).padStart(6, '0')}`;
            icon.append(createIcon(doc, faRoute), dot);
            add(labelled(icon, run.label), formatLength(run.lengthKm * 1000, units));
        }
        if (figures.totalRunKm !== undefined) {
            add(labelled(createIcon(doc, faRoute), 'Runs in total'), formatLength(figures.totalRunKm * 1000, units));
        }
        if (area.liftCount) add(labelled(createIcon(doc, faCableCar), 'Lifts'), area.liftCount.toLocaleString('en-GB'));
        const { minElevationM: min, maxElevationM: max } = figures;
        if (min !== undefined && max !== undefined) {
            add(labelled(createIcon(doc, faMountain), 'Elevation'), `${groupedElevation(min, units)} – ${groupedElevation(max, units)}`);
        }
        if (area.website !== undefined) {
            add(labelled(createIcon(doc, faGlobe), 'Website'), websiteName(area.website), area.website);
        }
        if (list.children.length > 0) {
            parts.push(list);
        } else if (isCompleteStatistics(area.statistics) || computed !== undefined) {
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

/** `71.1 km runs · 669 m vertical`, as far as known. */
function summaryOf(figures: SkiAreaFigures, units: UnitSystem): string {
    const parts: string[] = [];
    if (figures.totalRunKm !== undefined) parts.push(`${formatLength(figures.totalRunKm * 1000, units)} runs`);
    if (figures.minElevationM !== undefined && figures.maxElevationM !== undefined) {
        parts.push(`${groupedElevation(figures.maxElevationM - figures.minElevationM, units)} vertical`);
    }
    return parts.join(' · ');
}
