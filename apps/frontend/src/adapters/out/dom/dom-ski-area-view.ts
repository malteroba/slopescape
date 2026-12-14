import { faCircleInfo, faMountain, faRulerHorizontal, faUpDown, faXmark } from '@fortawesome/free-solid-svg-icons';
import type { SkiAreaView } from '@/application/ports/ski-area-view';
import type { RunColors } from '@/domain/rendering-style';
import { type SkiArea, type SkiAreaStatistics, skiAreaLocation } from '@/domain/ski-area';
import { formatKm, isCompleteStatistics, skiAreaFigures } from '@/domain/ski-area-figures';
import { createIcon } from './icons';

export const EXCERPT_HINT = 'Large ski area – only an excerpt around the lifts is shown.';
export const APP_TITLE = 'SlopeScape';

export interface DomSkiAreaViewElements {
    /** The search field: shows the ski area only where the card is not open beside it (`nameInField`). */
    searchBox: { showSkiArea(area: SkiArea | undefined): void };
    /** Card with name, location, excerpt hint and key figures (FR-SEARCH-013). */
    card: HTMLElement;
    /** Opens the card on phones, where it starts closed. */
    infoButton: HTMLButtonElement;
    page: { title: string };
    colors: RunColors;
    /** True on phones: the card starts closed, the info button opens it. */
    compact: () => boolean;
}

/**
 * Shows the ski area: its name as tab title (FR-SEARCH-010) and a card below the search field with name, location,
 * the excerpt hint (FR-SEARCH-005), the run lengths by difficulty, their sum and the elevation range (FR-SEARCH-013).
 * On wide screens the card opens with every ski area and its × closes it until the next one; on phones it starts
 * closed and the info button beside the search field opens it.
 */
export class DomSkiAreaView implements SkiAreaView {
    private area: SkiArea | undefined;

    constructor(private readonly elements: DomSkiAreaViewElements) {
        const { card, infoButton } = elements;
        card.hidden = true;
        infoButton.hidden = true;
        infoButton.replaceChildren(createIcon(infoButton.ownerDocument, faCircleInfo));
        infoButton.addEventListener('click', () => {
            card.hidden = !card.hidden;
            infoButton.setAttribute('aria-expanded', String(!card.hidden));
        });
    }

    showSkiArea(area: SkiArea | undefined): void {
        const { searchBox, card, infoButton, page, compact } = this.elements;
        this.area = area;
        page.title = area ? `${area.name} – ${APP_TITLE}` : APP_TITLE;
        searchBox.showSkiArea(area);
        infoButton.hidden = area === undefined;
        card.hidden = area === undefined || compact();
        infoButton.setAttribute('aria-expanded', String(!card.hidden));
        if (area) this.render(area, undefined);
        else card.replaceChildren();
    }

    showComputedStatistics(statistics: SkiAreaStatistics): void {
        if (this.area) this.render(this.area, statistics);
    }

    private render(area: SkiArea, computed: SkiAreaStatistics | undefined): void {
        const { card, infoButton, colors } = this.elements;
        const doc = card.ownerDocument;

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
            infoButton.setAttribute('aria-expanded', 'false');
        });
        const header = doc.createElement('header');
        header.append(heading, close);
        const parts: HTMLElement[] = [header];

        if (area.isExcerpt) {
            const hint = doc.createElement('p');
            hint.className = 'ski-area-excerpt';
            hint.setAttribute('role', 'note');
            hint.textContent = EXCERPT_HINT;
            parts.push(hint);
        }

        const figures = skiAreaFigures(area.statistics, colors, computed);
        const list = doc.createElement('dl');
        const add = (term: Node, value: string): void => {
            const dt = doc.createElement('dt');
            const dd = doc.createElement('dd');
            dt.append(term);
            dd.textContent = value;
            list.append(dt, dd);
        };
        const labelled = (icon: Element, label: string): DocumentFragment => {
            const fragment = doc.createDocumentFragment();
            const text = doc.createElement('span');
            text.textContent = label;
            fragment.append(icon, text);
            return fragment;
        };
        for (const run of figures.runLengths) {
            const dot = doc.createElement('span');
            dot.className = 'run-length-dot';
            dot.style.background = `#${run.color.toString(16).padStart(6, '0')}`;
            add(labelled(dot, run.label), formatKm(run.lengthKm));
        }
        if (figures.totalRunKm !== undefined)
            add(labelled(createIcon(doc, faRulerHorizontal), 'Runs in total'), formatKm(figures.totalRunKm));
        const { minElevationM: min, maxElevationM: max } = figures;
        if (min !== undefined && max !== undefined) {
            add(labelled(createIcon(doc, faMountain), 'Elevation'), `${formatMetres(min)} – ${formatMetres(max)}`);
            add(labelled(createIcon(doc, faUpDown), 'Vertical'), formatMetres(max - min));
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
        card.replaceChildren(...parts);
    }
}

const formatMetres = (metres: number): string => `${Math.round(metres).toLocaleString('en-GB')} m`;
