import { faSnowflake } from '@fortawesome/free-solid-svg-icons';
import { betaLabel } from '@/adapters/out/dom/beta-tag';
import { createIcon } from '@/adapters/out/dom/icons';
import { MAX_SNOWFLAKES } from '@/domain/ski-areas/snow-reliability';

/** Chooses the least snow reliability: a snowflake sets it, the chosen one removes it again. Says that ski areas without a rating are left out then. */
export class DomSnowflakePicker {
    readonly element: HTMLFieldSetElement;
    private readonly output: HTMLOutputElement;
    private readonly buttons: HTMLButtonElement[];
    private readonly note: HTMLElement;
    private chosen: number | undefined;

    constructor(doc: Document, onChange: (snowflakes: number | undefined) => void) {
        this.element = doc.createElement('fieldset');
        const legend = doc.createElement('legend');
        this.output = doc.createElement('output');
        legend.append(betaLabel(doc, 'Snow reliability'), this.output);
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
        this.note = doc.createElement('p');
        this.note.className = 'snowflake-note';
        this.note.textContent = 'Hides ski areas without data.';
        this.element.append(legend, row, this.note);
    }

    update(chosen: number | undefined): void {
        this.chosen = chosen;
        this.note.hidden = chosen === undefined;
        this.output.textContent =
            chosen === undefined
                ? 'Any'
                : chosen === MAX_SNOWFLAKES
                  ? `${chosen} snowflakes`
                  : `${chosen}+ ${chosen === 1 ? 'snowflake' : 'snowflakes'}`;
        this.buttons.forEach((button, i) => {
            button.classList.toggle('chosen', chosen !== undefined && i < chosen);
            button.setAttribute('aria-pressed', String(chosen === i + 1));
        });
    }
}
