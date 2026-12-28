import { faXmark } from '@fortawesome/free-solid-svg-icons';
import { createIcon } from '@/adapters/out/dom/icons';
import {
    LIST_FIGURES,
    type SkiAreaFilter,
    formatRange,
    withFavourites,
    withRange,
    withSlopes,
    withSnowflakes,
    withoutCountry,
    withoutCriteria,
} from '@/domain/ski-areas/ski-area-list';
import { FIGURE_LABELS, SLOPE_CHOICES, type SkiAreaFiltersState, countryNames } from './dom-ski-area-filters';
import { snowflakesText } from './dom-snowflake-picker';

/** A criterion that is set, and the filter without it. */
interface ActiveFilter {
    label: string;
    without: SkiAreaFilter;
}

/** The active filters as chips above list and map (FR-SEARCH-024); a press on one removes it. */
export class DomActiveFilters {
    readonly element: HTMLElement;
    private shown = '';

    constructor(
        private readonly doc: Document,
        private readonly onChange: (filter: SkiAreaFilter) => void
    ) {
        this.element = Object.assign(doc.createElement('div'), { className: 'list-active-filters', hidden: true });
        this.element.setAttribute('role', 'group');
        this.element.setAttribute('aria-label', 'Active filters');
    }

    update(state: Pick<SkiAreaFiltersState, 'entries' | 'filter' | 'units'>): void {
        const active = activeFilters(state);
        this.element.hidden = active.length === 0;
        // kept while nothing changes, so the focus stays; the text has its own field but belongs to the filter
        const shown = JSON.stringify(active);
        if (shown === this.shown) return;
        this.shown = shown;
        this.element.replaceChildren(...active.map((filter) => this.createChip(filter)));
        if (active.length < 2) return;
        const clear = this.createButton('text-button', 'Clear all', withoutCriteria(state.filter));
        this.element.append(clear);
    }

    private createChip({ label, without }: ActiveFilter): HTMLButtonElement {
        const chip = this.createButton('input-chip', label, without);
        chip.setAttribute('aria-label', `Remove filter ${label}`);
        chip.append(createIcon(this.doc, faXmark));
        return chip;
    }

    private createButton(className: string, text: string, filter: SkiAreaFilter): HTMLButtonElement {
        const button = this.doc.createElement('button');
        Object.assign(button, { type: 'button', className, textContent: text });
        button.addEventListener('click', () => {
            const index = [...this.element.children].indexOf(button);
            this.onChange(filter);
            // the chip is gone, and the focus with it
            const { children } = this.element;
            (children[Math.min(index, children.length - 1)] as HTMLElement | undefined)?.focus();
        });
        return button;
    }
}

/** In the order of the filter sheet. */
function activeFilters({ entries, filter, units }: Pick<SkiAreaFiltersState, 'entries' | 'filter' | 'units'>): ActiveFilter[] {
    const names = countryNames(filter.countries.length > 0 ? entries : []);
    const slopes = SLOPE_CHOICES.find(({ value }) => value !== undefined && value === filter.slopes);
    return [
        ...(filter.favourites ? [{ label: 'Only favourites', without: withFavourites(filter, false) }] : []),
        ...filter.countries.map((code) => ({ label: names.get(code) ?? code, without: withoutCountry(filter, code) })),
        ...(filter.snowflakes ? [{ label: snowflakesText(filter.snowflakes), without: withSnowflakes(filter, undefined) }] : []),
        ...LIST_FIGURES.filter((figure) => filter.ranges[figure]).map((figure) => ({
            label: `${FIGURE_LABELS[figure]}: ${formatRange(figure, filter.ranges[figure], units)}`,
            without: withRange(filter, figure, {}),
        })),
        ...(slopes ? [{ label: slopes.label, without: withSlopes(filter, undefined) }] : []),
    ];
}
