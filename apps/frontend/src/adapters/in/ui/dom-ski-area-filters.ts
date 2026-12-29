import { faStar, faXmark } from '@fortawesome/free-solid-svg-icons';
import { DomRangeSlider } from '@/adapters/in/ui/dom-range-slider';
import { createIcon } from '@/adapters/out/dom/icons';
import type { UnitSystem } from '@/domain/shared/units';
import {
    LIST_FIGURES,
    type ListFigure,
    NO_FILTER,
    type SkiAreaFilter,
    type SkiAreaListEntry,
    figureSteps,
    filterEntries,
    formatRange,
    histogram,
    withFavourites,
    withRange,
    withSnowflakes,
} from '@/domain/ski-areas/ski-area-list';
import { DomCountryPicker } from './dom-country-picker';
import { DomSnowflakePicker } from './dom-snowflake-picker';
import { ModalDialog } from './modal-dialog';

const FIGURE_LABELS: Readonly<Record<ListFigure, string>> = {
    runs: 'Run length',
    lifts: 'Lifts',
    elevation: 'Highest point',
    vertical: 'Vertical drop',
};

export interface SkiAreaFiltersState {
    entries: readonly SkiAreaListEntry[];
    filter: SkiAreaFilter;
    units: UnitSystem;
    /** Number of ski areas passing the filter. */
    resultCount: number;
}

/**
 * The filters of the ski-area list (FR-SEARCH-015): a modal side sheet from the right, on extra-wide screens a column of the
 * page that stays open beside the results. Every change is reported at once; the owner answers with `update`.
 */
export class DomSkiAreaFilters {
    private readonly dialog: ModalDialog;
    private readonly favourites: HTMLInputElement;
    private readonly countries: DomCountryPicker;
    private readonly sliders = new Map<ListFigure, DomRangeSlider>();
    private readonly snowflakes: DomSnowflakePicker;
    private readonly applyButton: HTMLButtonElement;
    private filter: SkiAreaFilter = NO_FILTER;

    constructor(
        private readonly doc: Document,
        /** The button that opens the filters, and closes them where they are a column. */
        private readonly toggle: HTMLButtonElement,
        /** Extra-wide screens, where the filters are a column (same query as in `styles/`). */
        private readonly columnLayout: Pick<MediaQueryList, 'matches' | 'addEventListener'>,
        private readonly onChange: (filter: SkiAreaFilter) => void
    ) {
        this.dialog = new ModalDialog(doc, { id: 'ski-area-filters', className: 'dialog-side-sheet filter-sheet', label: 'Filters' });

        const header = doc.createElement('header');
        const title = doc.createElement('h2');
        title.textContent = 'Filters';
        const close = this.createButton('icon-button', '', () => this.close());
        close.setAttribute('aria-label', 'Close filters');
        close.append(createIcon(doc, faXmark));
        header.append(title, close);

        this.favourites = doc.createElement('input');
        Object.assign(this.favourites, { type: 'checkbox', className: 'switch' });
        this.favourites.setAttribute('role', 'switch');
        this.favourites.addEventListener('change', () => this.onChange(withFavourites(this.filter, this.favourites.checked)));
        const favourites = doc.createElement('label');
        favourites.className = 'filter-favourites';
        favourites.append(createIcon(doc, faStar), 'Only favourites', this.favourites);

        this.countries = new DomCountryPicker(doc, (changed) => this.onChange(changed));

        for (const figure of LIST_FIGURES) {
            const report = (range: Parameters<typeof withRange>[2]): void => this.onChange(withRange(this.filter, figure, range));
            this.sliders.set(figure, new DomRangeSlider(doc, FIGURE_LABELS[figure], report));
        }

        this.snowflakes = new DomSnowflakePicker(doc, (count) => this.onChange(withSnowflakes(this.filter, count)));

        const body = doc.createElement('div');
        body.className = 'filter-sheet-body';
        body.append(
            favourites,
            this.countries.element,
            this.snowflakes.element,
            ...[...this.sliders.values()].map((slider) => slider.element)
        );

        const actions = doc.createElement('footer');
        this.applyButton = this.createButton('filled-button', '', () => this.close());
        actions.append(
            this.createButton('text-button', 'Reset', () => this.reset()),
            this.applyButton
        );
        this.element.append(header, body, actions);

        toggle.setAttribute('aria-controls', this.element.id);
        toggle.addEventListener('click', () => (this.element.open ? this.close() : this.open()));
        this.element.addEventListener('close', () => this.updateToggle());
        columnLayout.addEventListener('change', () => this.changeLayout());
        this.updateToggle();
    }

    /** Closes the side sheet; a column stays. */
    closeSheet(): void {
        if (!this.columnLayout.matches) this.close();
    }

    private open(): void {
        if (this.columnLayout.matches) this.dialog.openInPage();
        else this.dialog.open();
        this.updateToggle();
    }

    private close(): void {
        if (this.element.open) this.dialog.close();
    }

    /** An open side sheet becomes a column; a column closes, as a side sheet would cover the page unasked. */
    private changeLayout(): void {
        const { open } = this.element;
        this.close();
        if (open && this.columnLayout.matches) this.dialog.openInPage();
        this.updateToggle();
    }

    private updateToggle(): void {
        const { toggle } = this;
        if (this.columnLayout.matches) {
            toggle.removeAttribute('aria-haspopup');
            toggle.setAttribute('aria-expanded', String(this.element.open));
        } else {
            toggle.setAttribute('aria-haspopup', 'dialog');
            toggle.removeAttribute('aria-expanded');
        }
    }

    get element(): HTMLDialogElement {
        return this.dialog.element;
    }

    update({ entries, filter, units, resultCount }: SkiAreaFiltersState): void {
        this.filter = filter;
        this.favourites.checked = filter.favourites === true;
        this.snowflakes.update(filter.snowflakes);
        this.countries.update(entries, filter);
        for (const [figure, slider] of this.sliders) {
            const steps = figureSteps(figure, units);
            const range = filter.ranges[figure];
            const counts = histogram(filterEntries(entries, filter, figure), figure, steps);
            slider.update({ range, steps, counts, text: formatRange(figure, range, units) });
        }
        this.applyButton.textContent = `Show ${countText(resultCount)}`;
    }

    /** The text has its own field outside the panel and stays. */
    private reset(): void {
        this.onChange({ ...NO_FILTER, text: this.filter.text });
    }

    private createButton(className: string, text: string, onClick: () => void): HTMLButtonElement {
        const button = this.doc.createElement('button');
        Object.assign(button, { type: 'button', className, textContent: text });
        button.addEventListener('click', onClick);
        return button;
    }
}

export const countText = (count: number): string => `${count.toLocaleString('en-GB')} ski ${count === 1 ? 'area' : 'areas'}`;
