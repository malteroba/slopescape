import { faCheck, faStar, faXmark } from '@fortawesome/free-solid-svg-icons';
import { DomRangeSlider } from '@/adapters/in/ui/dom-range-slider';
import { pullToClose } from '@/adapters/in/ui/pull-to-close';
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
 * The filters of the ski-area list (FR-SEARCH-015): one `<dialog>` that CSS places as a bottom sheet on phones, a side
 * sheet on tablets (both modal), a sheet over the map that leaves it usable (`toggleOverMap`) and a permanent side sheet on
 * wide screens (`setPermanent`). Every change is reported at
 * once; the owner answers with `update`.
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
    /** The number of results; only shown while the filters are part of the page. */
    private readonly count: HTMLElement;
    private readonly applyButton: HTMLButtonElement;
    private filter: SkiAreaFilter = NO_FILTER;
    private permanent = false;

    constructor(
        private readonly doc: Document,
        private readonly onChange: (filter: SkiAreaFilter) => void
    ) {
        this.dialog = new ModalDialog(doc, { id: 'ski-area-filters', className: 'filter-sheet', label: 'Filters' });

        const header = doc.createElement('header');
        const title = doc.createElement('h2');
        title.textContent = 'Filters';
        this.count = doc.createElement('span');
        this.count.className = 'filter-sheet-count';
        const close = this.createButton('icon-button filter-sheet-close', '', () => this.close());
        close.setAttribute('aria-label', 'Close filters');
        close.append(createIcon(doc, faXmark));
        header.append(
            title,
            this.count,
            this.createButton('text-button filter-sheet-reset', 'Reset', () => this.reset()),
            close
        );
        pullToClose(this.element, header, () => this.close());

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
    }

    /** Wide screens show the filters all the time, as part of the page; others open them with `open`. */
    setPermanent(permanent: boolean): void {
        if (this.element.open) this.dialog.close();
        this.permanent = permanent;
        this.element.classList.remove('over-map');
        this.element.classList.toggle('permanent', permanent);
        // not `show()`, which would move the focus into the filters
        this.element.toggleAttribute('open', permanent);
    }

    open(): void {
        if (this.permanent || this.element.open) return;
        this.element.classList.remove('over-map');
        this.dialog.open();
    }

    /** Opens the filters over the map, which stays usable and shows the results at once; closes them if they are open. */
    toggleOverMap(): void {
        if (this.permanent) return;
        if (this.element.open) this.close();
        else {
            this.element.classList.add('over-map');
            this.dialog.openBeside();
        }
    }

    get element(): HTMLDialogElement {
        return this.dialog.element;
    }

    get isOverMap(): boolean {
        return this.dialog.isBeside;
    }

    close(): void {
        if (!this.permanent && this.element.open) this.dialog.close();
    }

    update({ entries, filter, units, resultCount }: SkiAreaFiltersState): void {
        this.filter = filter;
        this.favourites.checked = filter.favourites === true;
        this.updatePresets(filter, units);
        this.snowflakes.update(filter.snowflakes);
        fillCountrySelect(this.countrySelect, countryOptions(entries, filter), filter.countries);
        const countryNames = new Map(
            entries.flatMap(({ area }) => skiAreaPlaces(area).map(({ countryCode, country }) => [countryCode, country]))
        );
        this.countries.replaceChildren(...filter.countries.map((code) => this.createCountryChip(code, countryNames.get(code) ?? code)));
        for (const [figure, slider] of this.sliders) {
            const steps = figureSteps(figure, units);
            const range = filter.ranges[figure];
            const counts = histogram(filterEntries(entries, filter, figure), figure, steps);
            slider.update({ range, steps, counts, text: formatRange(figure, range, units) });
        }
        this.slopeButtons.forEach((button, i) => button.setAttribute('aria-pressed', String(SLOPE_CHOICES[i]!.value === filter.slopes)));
        const results = countText(resultCount);
        // nothing to count while the ski areas load
        this.count.textContent = entries.length > 0 ? results : '';
        this.applyButton.textContent = `Show ${results}`;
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
