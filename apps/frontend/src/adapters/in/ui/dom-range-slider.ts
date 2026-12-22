import type { FigureRange } from '@/domain/ski-area-list';

export interface RangeSliderState {
    range: FigureRange | undefined;
    /** Offered values, ascending; the first one is "no lower limit", behind the last one is "no upper limit". */
    steps: readonly number[];
    /** Number of results from each step to the next one, shown as bars above the slider. */
    counts: readonly number[];
    /** The range as text, e.g. `10–50 km`. */
    text: string;
}

/**
 * A slider with two handles below a histogram: two native range inputs over each other, so keyboard and screen readers
 * work as usual. The handles move over the positions of the steps, not over the values, and keep one step apart.
 */
export class DomRangeSlider {
    readonly element: HTMLFieldSetElement;
    private readonly output: HTMLOutputElement;
    private readonly bars: HTMLElement;
    private readonly track: HTMLElement;
    private readonly low: HTMLInputElement;
    private readonly high: HTMLInputElement;
    private steps: readonly number[] = [];

    constructor(
        private readonly doc: Document,
        label: string,
        private readonly onChange: (range: FigureRange) => void
    ) {
        this.element = doc.createElement('fieldset');
        this.element.className = 'range-slider';
        const legend = doc.createElement('legend');
        this.output = doc.createElement('output');
        legend.append(label, this.output);
        this.bars = doc.createElement('div');
        this.bars.className = 'range-slider-bars';
        this.bars.setAttribute('aria-hidden', 'true');
        this.track = doc.createElement('div');
        this.track.className = 'range-slider-track';
        this.low = this.createInput(`${label}, minimum`);
        this.high = this.createInput(`${label}, maximum`);
        this.low.addEventListener('input', () => {
            this.low.value = String(Math.min(Number(this.low.value), Number(this.high.value) - 1));
            this.report();
        });
        this.high.addEventListener('input', () => {
            this.high.value = String(Math.max(Number(this.high.value), Number(this.low.value) + 1));
            this.report();
        });
        this.track.append(this.low, this.high);
        this.element.append(legend, this.bars, this.track);
    }

    update({ range, steps, counts, text }: RangeSliderState): void {
        this.steps = steps;
        const last = steps.length;
        const low = range?.min === undefined ? 0 : Math.min(nearest(steps, range.min), last - 1);
        const high = range?.max === undefined ? last : Math.max(nearest(steps, range.max), low + 1);
        for (const input of [this.low, this.high]) {
            input.max = String(last);
            input.setAttribute('aria-valuetext', text);
        }
        this.low.value = String(low);
        this.high.value = String(high);
        this.track.style.setProperty('--low', String(low / last));
        this.track.style.setProperty('--high', String(high / last));
        this.output.textContent = text;

        const most = Math.max(1, ...counts);
        this.bars.replaceChildren(
            ...counts.map((count, i) => {
                const bar = this.doc.createElement('span');
                bar.style.height = `${(count / most) * 100}%`;
                bar.classList.toggle('in-range', i >= low && i < high);
                return bar;
            })
        );
    }

    private createInput(label: string): HTMLInputElement {
        const input = this.doc.createElement('input');
        Object.assign(input, { type: 'range', min: '0', step: '1' });
        input.setAttribute('aria-label', label);
        return input;
    }

    private report(): void {
        const low = Number(this.low.value);
        const high = Number(this.high.value);
        this.onChange({
            ...(low > 0 && { min: this.steps[low]! }),
            ...(high < this.steps.length && { max: this.steps[high]! }),
        });
    }
}

/** Index of the step closest to a value, e.g. of a link made with other units. */
function nearest(steps: readonly number[], value: number): number {
    return steps.reduce((best, step, i) => (Math.abs(step - value) < Math.abs(steps[best]! - value) ? i : best), 0);
}
