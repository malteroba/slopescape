import { faSnowflake } from '@fortawesome/free-solid-svg-icons';
import { createIcon } from '@/adapters/out/dom/icons';
import { MAX_SNOWFLAKES } from '@/domain/ski-areas/snow-reliability';

/** Chooses the least snow reliability: a snowflake sets it, the chosen one removes it again. */
export class DomSnowflakePicker {
    readonly element: HTMLFieldSetElement;
    private readonly output: HTMLOutputElement;
    private readonly buttons: HTMLButtonElement[];
    private chosen: number | undefined;

    constructor(doc: Document, onChange: (snowflakes: number | undefined) => void) {
        this.element = doc.createElement('fieldset');
        const legend = doc.createElement('legend');
        this.output = doc.createElement('output');
        legend.append('Snow reliability', this.output);
        this.buttons = Array.from({ length: MAX_SNOWFLAKES }, (_, i) => {
            const count = i + 1;
            const button = doc.createElement('button');
            button.type = 'button';
            button.setAttribute('aria-label', count === 1 ? 'At least 1 snowflake' : `At least ${count} snowflakes`);
            button.append(createIcon(doc, faSnowflake));
            button.addEventListener('click', () => onChange(this.chosen === count ? undefined : count));
            return button;
        });
        const row = doc.createElement('div');
        row.className = 'snowflake-picker';
        row.append(...this.buttons);
        this.element.append(legend, row);
    }

    update(chosen: number | undefined): void {
        this.chosen = chosen;
        this.output.textContent = chosen === undefined ? 'Any' : snowflakesText(chosen);
        this.buttons.forEach((button, i) => {
            button.classList.toggle('chosen', chosen !== undefined && i < chosen);
            button.setAttribute('aria-pressed', String(chosen === i + 1));
        });
    }
}

/** The least number of snowflakes, e.g. `3+ snowflakes`. */
export const snowflakesText = (least: number): string =>
    least === MAX_SNOWFLAKES ? `${least} snowflakes` : `${least}+ ${least === 1 ? 'snowflake' : 'snowflakes'}`;
