import { faChevronDown, faXmark } from '@fortawesome/free-solid-svg-icons';
import { createIcon } from '@/adapters/out/dom/icons';
import { skiAreaPlaces } from '@/domain/ski-areas/ski-area';
import {
    type CountryOption,
    type SkiAreaFilter,
    type SkiAreaListEntry,
    countryOptions,
    searchCountries,
    withCountry,
    withoutCountry,
} from '@/domain/ski-areas/ski-area-list';

const LIST_ID = 'country-listbox';

/**
 * Password managers take the field for a part of an address and put their icon into it, whatever `autocomplete` says. Each has an
 * attribute of its own against that: 1Password, Bitwarden, LastPass, Dashlane.
 */
const NO_PASSWORD_MANAGER = { 'data-1p-ignore': '', 'data-bwignore': '', 'data-lpignore': 'true', 'data-form-type': 'other' };

/**
 * The countries to filter by (FR-SEARCH-015): a text field with a list of the countries that match the typed text (ARIA
 * combobox), each with its number of ski areas, and below it a chip for every chosen one, which removes it.
 */
export class DomCountryPicker {
    readonly element: HTMLFieldSetElement;
    private readonly input: HTMLInputElement;
    private readonly list: HTMLUListElement;
    private readonly message: HTMLElement;
    private readonly chips: HTMLElement;
    private entries: readonly SkiAreaListEntry[] = [];
    private filter: SkiAreaFilter | undefined;
    /** The countries in the list. */
    private shown: readonly CountryOption[] = [];
    private activeIndex = -1;
    private isOpen = false;

    constructor(
        private readonly doc: Document,
        private readonly onChange: (filter: SkiAreaFilter) => void
    ) {
        this.element = doc.createElement('fieldset');
        const legend = doc.createElement('legend');
        legend.textContent = 'Country';

        this.input = doc.createElement('input');
        Object.assign(this.input, { type: 'text', autocomplete: 'off', spellcheck: false });
        // tells the styles whether the field is empty; the label stands in its place
        this.input.placeholder = ' ';
        for (const [name, value] of Object.entries(NO_PASSWORD_MANAGER)) this.input.setAttribute(name, value);
        this.input.setAttribute('role', 'combobox');
        this.input.setAttribute('aria-autocomplete', 'list');
        this.input.setAttribute('aria-controls', LIST_ID);
        this.list = doc.createElement('ul');
        this.list.id = LIST_ID;
        this.list.setAttribute('role', 'listbox');
        this.list.setAttribute('aria-label', 'Countries');
        this.message = doc.createElement('p');
        this.message.setAttribute('role', 'status');
        const label = doc.createElement('label');
        const labelText = doc.createElement('span');
        labelText.textContent = 'Add country';
        label.append(this.input, labelText, createIcon(doc, faChevronDown));
        const field = doc.createElement('div');
        field.className = 'country-field';
        field.append(label, this.list, this.message);

        this.chips = doc.createElement('div');
        this.chips.className = 'filter-countries';
        this.element.append(legend, field, this.chips);

        // not on focus, which also comes back here when a chip is removed
        this.input.addEventListener('click', () => (this.isOpen && this.input.value === '' ? this.close() : this.open()));
        this.input.addEventListener('input', () => this.open());
        this.input.addEventListener('keydown', (event) => this.onKeyDown(event));
        this.input.addEventListener('blur', () => {
            this.input.value = '';
            this.close();
        });
        // keeps the focus in the field while a country is clicked or the list scrolled
        this.list.addEventListener('mousedown', (event) => event.preventDefault());
        this.list.addEventListener('click', (event) => {
            const option = (event.target as Element | null)?.closest('[role="option"]');
            if (option) this.choose([...this.list.children].indexOf(option));
        });
        this.close();
    }

    update(entries: readonly SkiAreaListEntry[], filter: SkiAreaFilter): void {
        this.entries = entries;
        this.filter = filter;
        const names = new Map(entries.flatMap(({ area }) => skiAreaPlaces(area).map(({ countryCode, country }) => [countryCode, country])));
        this.chips.replaceChildren(...filter.countries.map((code) => this.createChip(code, names.get(code) ?? code)));
        if (this.isOpen) this.renderList();
    }

    /** Shows the countries matching the text; the best match is chosen by Enter right away. */
    private open(): void {
        this.isOpen = true;
        this.input.setAttribute('aria-expanded', 'true');
        this.renderList();
        this.setActive(this.input.value.trim() !== '' && this.shown.length > 0 ? 0 : -1);
        // the filters scroll, so the list may be below their edge
        this.list.scrollIntoView?.({ block: 'nearest' });
    }

    private close(): void {
        this.isOpen = false;
        this.input.setAttribute('aria-expanded', 'false');
        this.setActive(-1);
        this.list.hidden = true;
        this.message.hidden = true;
        this.message.textContent = '';
    }

    private renderList(): void {
        const { entries, filter } = this;
        if (!filter) return;
        const active = this.shown[this.activeIndex]?.value;
        const others = countryOptions(entries, filter).filter(({ value }) => !filter.countries.includes(value));
        this.shown = searchCountries(others, this.input.value);
        this.list.replaceChildren(...this.shown.map((option, i) => this.createOption(option, i)));
        this.setActive(this.shown.findIndex(({ value }) => value === active));
        const isEmpty = this.shown.length === 0;
        this.list.hidden = isEmpty;
        // the ski areas may still load
        const isMissing = isEmpty && entries.length > 0;
        this.message.hidden = !isMissing;
        this.message.textContent = isMissing ? 'No country found' : '';
    }

    private onKeyDown(event: KeyboardEvent): void {
        switch (event.key) {
            case 'ArrowDown':
            case 'ArrowUp': {
                event.preventDefault();
                if (!this.isOpen) this.open();
                const { length } = this.shown;
                if (length === 0) return;
                const isDown = event.key === 'ArrowDown';
                if (this.activeIndex < 0) this.setActive(isDown ? 0 : length - 1);
                else this.setActive((this.activeIndex + (isDown ? 1 : -1) + length) % length);
                break;
            }
            case 'Enter':
                if (this.activeIndex < 0) return;
                event.preventDefault();
                this.choose(this.activeIndex);
                break;
            case 'Escape':
                // the next one closes the filters
                if (!this.isOpen && this.input.value === '') return;
                event.preventDefault();
                this.input.value = '';
                this.close();
                break;
        }
    }

    private choose(index: number): void {
        const option = this.shown[index];
        if (!option || !this.filter) return;
        this.input.value = '';
        this.close();
        this.onChange(withCountry(this.filter, option.value));
    }

    private setActive(index: number): void {
        this.list.querySelector('[aria-selected="true"]')?.setAttribute('aria-selected', 'false');
        this.activeIndex = index;
        const option = this.list.children[index];
        if (!option) {
            this.input.removeAttribute('aria-activedescendant');
            return;
        }
        option.setAttribute('aria-selected', 'true');
        option.scrollIntoView?.({ block: 'nearest' });
        this.input.setAttribute('aria-activedescendant', option.id);
    }

    private createOption({ name, count }: CountryOption, index: number): HTMLElement {
        const option = this.doc.createElement('li');
        option.id = `${LIST_ID}-${index}`;
        option.setAttribute('role', 'option');
        option.setAttribute('aria-selected', 'false');
        const [nameText, countText] = [name, count.toLocaleString('en-GB')].map((text) => {
            const span = this.doc.createElement('span');
            span.textContent = text;
            return span;
        });
        option.append(nameText!, ' ', countText!);
        return option;
    }

    private createChip(code: string, name: string): HTMLButtonElement {
        const chip = this.doc.createElement('button');
        Object.assign(chip, { type: 'button', className: 'input-chip', textContent: name });
        chip.setAttribute('aria-label', `Remove ${name}`);
        chip.append(createIcon(this.doc, faXmark));
        chip.addEventListener('click', () => {
            if (this.filter) this.onChange(withoutCountry(this.filter, code));
            // the chip is gone, and the focus with it
            this.input.focus();
        });
        return chip;
    }
}
