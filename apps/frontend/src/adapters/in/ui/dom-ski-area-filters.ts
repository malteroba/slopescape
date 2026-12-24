import { faCheck, faXmark } from '@fortawesome/free-solid-svg-icons';
import { DomRangeSlider } from '@/adapters/in/ui/dom-range-slider';
import { pullToClose } from '@/adapters/in/ui/pull-to-close';
import { createIcon } from '@/adapters/out/dom/icons';
import type { UnitSystem } from '@/domain/shared/units';
import { skiAreaPlaces } from '@/domain/ski-areas/ski-area';
import {
    LIST_FIGURES,
    type ListFigure,
    type ListPreset,
    NO_FILTER,
    type PlaceOption,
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
    regionName,
    regionOptions,
    togglePreset,
    withCountry,
    withRange,
    withSlopes,
    withoutCountry,
} from '@/domain/ski-areas/ski-area-list';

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
    readonly element: HTMLDialogElement;
    private readonly presets: HTMLElement;
    private readonly countrySelect: HTMLSelectElement;
    private readonly regionSelect: HTMLSelectElement;
    private readonly places: HTMLElement;
    private readonly sliders = new Map<ListFigure, DomRangeSlider>();
    private readonly slopeButtons: HTMLButtonElement[];
    private readonly applyButton: HTMLButtonElement;
    private filter: SkiAreaFilter = NO_FILTER;
    private permanent = false;

    constructor(
        private readonly doc: Document,
        private readonly onChange: (filter: SkiAreaFilter) => void
    ) {
        this.element = doc.createElement('dialog');
        this.element.id = 'ski-area-filters';
        this.element.className = 'modal-dialog filter-sheet';
        this.element.setAttribute('aria-label', 'Filters');
        // a click on the backdrop reaches the dialog itself
        this.element.addEventListener('click', (event) => {
            if (event.target === this.element) this.close();
        });
        // modal dialogs do this on their own
        this.element.addEventListener('keydown', (event) => {
            if (event.key === 'Escape' && this.isOverMap) this.close();
        });

        const header = doc.createElement('header');
        const title = doc.createElement('h2');
        title.textContent = 'Filters';
        const close = this.createButton('icon-button filter-sheet-close', '', () => this.close());
        close.setAttribute('aria-label', 'Close filters');
        close.append(createIcon(doc, faXmark));
        header.append(
            title,
            this.createButton('text-button filter-sheet-reset', 'Reset', () => this.reset()),
            close
        );
        pullToClose(this.element, header, () => this.close());

        this.presets = doc.createElement('div');
        this.presets.className = 'filter-presets';

        this.countrySelect = this.createPlaceSelect('Add country', (code) => this.onChange(withCountry(this.filter, code)));
        this.regionSelect = this.createPlaceSelect('Add region', (key) =>
            this.onChange({ ...this.filter, regions: [...this.filter.regions, key] })
        );
        this.places = doc.createElement('div');
        this.places.className = 'filter-places';
        const placeFields = this.createFieldset('Country and region', this.countrySelect, this.regionSelect, this.places);

        for (const figure of LIST_FIGURES) {
            const report = (range: Parameters<typeof withRange>[2]): void => this.onChange(withRange(this.filter, figure, range));
            this.sliders.set(figure, new DomRangeSlider(doc, FIGURE_LABELS[figure], report));
        }

        this.slopeButtons = SLOPE_CHOICES.map(({ label, value }) =>
            this.createButton('', label, () => this.onChange(withSlopes(this.filter, value)))
        );
        const slopes = doc.createElement('div');
        slopes.className = 'connected-buttons';
        slopes.append(...this.slopeButtons);

        const body = doc.createElement('div');
        body.className = 'filter-sheet-body';
        body.append(
            this.createFieldset('Suggestions', this.presets),
            placeFields,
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
        if (this.element.open) this.element.close();
        this.permanent = permanent;
        this.element.classList.remove('over-map');
        this.element.classList.toggle('permanent', permanent);
        // not `show()`, which would move the focus into the filters
        this.element.toggleAttribute('open', permanent);
    }

    open(): void {
        if (this.permanent || this.element.open) return;
        this.element.classList.remove('over-map');
        this.element.showModal();
    }

    /** Opens the filters over the map, which stays usable and shows the results at once; closes them if they are open. */
    toggleOverMap(): void {
        if (this.permanent) return;
        if (this.element.open) this.close();
        else {
            this.element.classList.add('over-map');
            this.element.show();
        }
    }

    get isOverMap(): boolean {
        return this.element.open && this.element.classList.contains('over-map');
    }

    close(): void {
        if (!this.permanent && this.element.open) this.element.close();
    }

    update({ entries, filter, units, resultCount }: SkiAreaFiltersState): void {
        this.filter = filter;
        this.updatePresets(filter, units);
        const countries = countryOptions(entries, filter);
        fillPlaceSelect(this.countrySelect, 'Add country…', countries, filter.countries);
        this.regionSelect.hidden = filter.countries.length === 0;
        fillPlaceSelect(this.regionSelect, 'Add region…', regionOptions(entries, filter), filter.regions);
        const countryNames = new Map(
            entries.flatMap(({ area }) => skiAreaPlaces(area).map(({ countryCode, country }) => [countryCode, country]))
        );
        this.places.replaceChildren(
            ...filter.countries.map((code) =>
                this.createPlaceChip(countryNames.get(code) ?? code, () => withoutCountry(this.filter, code))
            ),
            ...filter.regions.map((key) =>
                this.createPlaceChip(regionName(key), () => ({
                    ...this.filter,
                    regions: this.filter.regions.filter((region) => region !== key),
                }))
            )
        );
        for (const [figure, slider] of this.sliders) {
            const steps = figureSteps(figure, units);
            const range = filter.ranges[figure];
            const counts = histogram(filterEntries(entries, filter, figure), figure, steps);
            slider.update({ range, steps, counts, text: formatRange(figure, range, units) });
        }
        this.slopeButtons.forEach((button, i) => button.setAttribute('aria-pressed', String(SLOPE_CHOICES[i]!.value === filter.slopes)));
        this.applyButton.textContent = `Show ${resultCount.toLocaleString('en-GB')} ski ${resultCount === 1 ? 'area' : 'areas'}`;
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

    private createPlaceSelect(label: string, onSelect: (value: string) => void): HTMLSelectElement {
        const select = this.doc.createElement('select');
        select.setAttribute('aria-label', label);
        select.addEventListener('change', () => {
            if (select.value !== '') onSelect(select.value);
        });
        return select;
    }

    private createPlaceChip(name: string, without: () => SkiAreaFilter): HTMLButtonElement {
        const chip = this.createButton('input-chip', name, () => {
            this.onChange(without());
            // the chip is gone, and the focus with it
            this.countrySelect.focus();
        });
        chip.setAttribute('aria-label', `Remove ${name}`);
        chip.append(createIcon(this.doc, faXmark));
        return chip;
    }
}

function fillPlaceSelect(select: HTMLSelectElement, prompt: string, options: readonly PlaceOption[], chosen: readonly string[]): void {
    const createOption = (value: string, text: string): HTMLOptionElement => {
        const option = select.ownerDocument.createElement('option');
        Object.assign(option, { value, textContent: text });
        return option;
    };
    select.replaceChildren(
        createOption('', prompt),
        ...options
            .filter(({ value }) => !chosen.includes(value))
            .map(({ value, name, count }) => createOption(value, `${name} (${count.toLocaleString('en-GB')})`))
    );
    select.value = '';
}
