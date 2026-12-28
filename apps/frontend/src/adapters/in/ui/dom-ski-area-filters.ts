import { faCheck, faStar, faXmark } from '@fortawesome/free-solid-svg-icons';
import { DomRangeSlider } from '@/adapters/in/ui/dom-range-slider';
import { createIcon } from '@/adapters/out/dom/icons';
import type { UnitSystem } from '@/domain/shared/units';
import { skiAreaPlaces } from '@/domain/ski-areas/ski-area';
import {
    type CountryOption,
    LIST_FIGURES,
    type ListFigure,
    type ListPreset,
    NO_FILTER,
    type SkiAreaFilter,
    type SkiAreaListEntry,
    type SlopeCharacter,
    countryOptions,
    figureSteps,
    filterEntries,
    formatRange,
    histogram,
    isPresetActive,
    listPresets,
    togglePreset,
    withCountry,
    withFavourites,
    withRange,
    withSlopes,
    withSnowflakes,
    withoutCountry,
} from '@/domain/ski-areas/ski-area-list';
import { DomSnowflakePicker } from './dom-snowflake-picker';
import { ModalDialog } from './modal-dialog';

const FIGURE_LABELS: Readonly<Record<ListFigure, string>> = {
    runs: 'Run length',
    lifts: 'Lifts',
    elevation: 'Highest point',
    vertical: 'Vertical drop',
};

const SLOPE_CHOICES: readonly { label: string; value: SlopeCharacter | undefined }[] = [
    { label: 'All', value: undefined },
    { label: 'Mostly easy', value: 'easy' },
    { label: 'Challenging', value: 'challenging' },
];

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
    private readonly presets: HTMLElement;
    private readonly countrySelect: HTMLSelectElement;
    private readonly countries: HTMLElement;
    private readonly sliders = new Map<ListFigure, DomRangeSlider>();
    private readonly snowflakes: DomSnowflakePicker;
    private readonly slopeButtons: HTMLButtonElement[];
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

        this.presets = doc.createElement('div');
        this.presets.className = 'filter-presets';

        this.countrySelect = this.createCountrySelect();
        this.countries = doc.createElement('div');
        this.countries.className = 'filter-countries';

        for (const figure of LIST_FIGURES) {
            const report = (range: Parameters<typeof withRange>[2]): void => this.onChange(withRange(this.filter, figure, range));
            this.sliders.set(figure, new DomRangeSlider(doc, FIGURE_LABELS[figure], report));
        }

        this.snowflakes = new DomSnowflakePicker(doc, (count) => this.onChange(withSnowflakes(this.filter, count)));

        this.slopeButtons = SLOPE_CHOICES.map(({ label, value }) =>
            this.createButton('', label, () => this.onChange(withSlopes(this.filter, value)))
        );
        const slopes = doc.createElement('div');
        slopes.className = 'connected-buttons';
        slopes.append(...this.slopeButtons);

        const body = doc.createElement('div');
        body.className = 'filter-sheet-body';
        body.append(
            favourites,
            this.createFieldset('Suggestions', this.presets),
            this.createFieldset('Country', this.countrySelect, this.countries),
            this.snowflakes.element,
            ...[...this.sliders.values()].map((slider) => slider.element),
            this.createFieldset('Slopes', slopes)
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
        this.updatePresets(filter, units);
        this.snowflakes.update(filter.snowflakes);
        fillCountrySelect(this.countrySelect, countryOptions(entries, filter), filter.countries);
        const names = new Map(entries.flatMap(({ area }) => skiAreaPlaces(area).map(({ countryCode, country }) => [countryCode, country])));
        this.countries.replaceChildren(...filter.countries.map((code) => this.createCountryChip(code, names.get(code) ?? code)));
        for (const [figure, slider] of this.sliders) {
            const steps = figureSteps(figure, units);
            const range = filter.ranges[figure];
            const counts = histogram(filterEntries(entries, filter, figure), figure, steps);
            slider.update({ range, steps, counts, text: formatRange(figure, range, units) });
        }
        this.slopeButtons.forEach((button, i) => button.setAttribute('aria-pressed', String(SLOPE_CHOICES[i]!.value === filter.slopes)));
        this.applyButton.textContent = `Show ${countText(resultCount)}`;
    }

    private updatePresets(filter: SkiAreaFilter, units: UnitSystem): void {
        const presets = listPresets(units);
        // kept while the labels stay, so the focus stays too
        if (this.presets.textContent !== presets.map(({ label }) => label).join('')) {
            this.presets.replaceChildren(...presets.map((preset) => this.createPresetChip(preset)));
        }
        presets.forEach((preset, i) => this.presets.children[i]!.setAttribute('aria-pressed', String(isPresetActive(filter, preset))));
    }

    private createPresetChip(preset: ListPreset): HTMLButtonElement {
        const chip = this.createButton('filter-chip', preset.label, () => this.onChange(togglePreset(this.filter, preset)));
        chip.prepend(createIcon(this.doc, faCheck));
        return chip;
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

    private createFieldset(label: string, ...content: HTMLElement[]): HTMLFieldSetElement {
        const fieldset = this.doc.createElement('fieldset');
        const legend = this.doc.createElement('legend');
        legend.textContent = label;
        fieldset.append(legend, ...content);
        return fieldset;
    }

    private createCountrySelect(): HTMLSelectElement {
        const select = this.doc.createElement('select');
        select.setAttribute('aria-label', 'Add country');
        select.addEventListener('change', () => {
            if (select.value !== '') this.onChange(withCountry(this.filter, select.value));
        });
        return select;
    }

    private createCountryChip(code: string, name: string): HTMLButtonElement {
        const chip = this.createButton('input-chip', name, () => {
            this.onChange(withoutCountry(this.filter, code));
            // the chip is gone, and the focus with it
            this.countrySelect.focus();
        });
        chip.setAttribute('aria-label', `Remove ${name}`);
        chip.append(createIcon(this.doc, faXmark));
        return chip;
    }
}

export const countText = (count: number): string => `${count.toLocaleString('en-GB')} ski ${count === 1 ? 'area' : 'areas'}`;

function fillCountrySelect(select: HTMLSelectElement, options: readonly CountryOption[], chosen: readonly string[]): void {
    const createOption = (value: string, text: string): HTMLOptionElement => {
        const option = select.ownerDocument.createElement('option');
        Object.assign(option, { value, textContent: text });
        return option;
    };
    select.replaceChildren(
        createOption('', 'Add country…'),
        ...options
            .filter(({ value }) => !chosen.includes(value))
            .map(({ value, name, count }) => createOption(value, `${name} (${count.toLocaleString('en-GB')})`))
    );
    select.value = '';
}
