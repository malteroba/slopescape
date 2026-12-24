import type { FigureRange } from '@/domain/ski-areas/ski-area-list';

export interface RangeSliderState {
    range: FigureRange | undefined;
    /** Offered values, ascending; the first one is "no lower limit", behind the last one is "no upper limit". */
    steps: readonly number[];
    /** Number of results from each step to the next one, shown as bars above the slider. */
    counts: readonly number[];
    /** The range as text, e.g. `10–50 km`. */
    text: string;
}

/** Movement of a finger that starts a drag instead of a tap. */
const TOUCH_SLOP_PX = 4;

/**
 * A slider with two handles below a histogram: two native range inputs over each other, so keyboard and screen readers
 * work as usual. The pointer can press or drag anywhere on the bars and the track: the nearer handle follows, so nobody has
 * to hit one. The handles move over the positions of the steps, not over the values, and keep one step apart.
 */
export class DomRangeSlider {
    readonly element: HTMLFieldSetElement;
    private readonly output: HTMLOutputElement;
    private readonly control: HTMLElement;
    private readonly bars: HTMLElement;
    private readonly track: HTMLElement;
    private readonly low: HTMLInputElement;
    private readonly high: HTMLInputElement;
    private steps: readonly number[] = [];
    /** Positions of the handles as last shown or reported. */
    private reported = '';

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
        for (const input of [this.low, this.high]) input.addEventListener('input', () => this.moveTo(input, Number(input.value)));
        this.track.append(this.low, this.high);
        this.control = doc.createElement('div');
        this.control.className = 'range-slider-control';
        this.control.append(this.bars, this.track);
        this.dragNearerHandle();
        this.element.append(legend, this.control);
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
        this.reported = `${low} ${high}`;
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

    /**
     * A mouse moves the handle when pressed. A finger does so when it moves sideways or is lifted: until then it could also be
     * about to scroll the filters, which the browser takes over (`touch-action: pan-y`, `pointercancel`).
     */
    private dragNearerHandle(): void {
        const { control } = this;
        let drag: { pointerId: number; startX: number; input: HTMLInputElement; moving: boolean } | undefined;
        control.addEventListener('pointerdown', (event) => {
            if (drag || event.button !== 0) return;
            const position = this.positionAt(event.clientX);
            const low = Number(this.low.value);
            const high = Number(this.high.value);
            const input = Math.abs(position - low) <= Math.abs(position - high) ? this.low : this.high;
            const moving = event.pointerType !== 'touch';
            drag = { pointerId: event.pointerId, startX: event.clientX, input, moving };
            control.setPointerCapture?.(event.pointerId);
            if (!moving) return;
            // keeps the focus on the handle for the arrow keys
            event.preventDefault();
            input.focus({ preventScroll: true });
            this.moveTo(input, Math.round(position));
        });
        control.addEventListener('pointermove', (event) => {
            if (event.pointerId !== drag?.pointerId) return;
            drag.moving ||= Math.abs(event.clientX - drag.startX) > TOUCH_SLOP_PX;
            if (drag.moving) this.moveTo(drag.input, Math.round(this.positionAt(event.clientX)));
        });
        control.addEventListener('pointerup', (event) => {
            if (event.pointerId !== drag?.pointerId) return;
            this.moveTo(drag.input, Math.round(this.positionAt(event.clientX)));
            drag = undefined;
        });
        control.addEventListener('pointercancel', (event) => {
            if (event.pointerId === drag?.pointerId) drag = undefined;
        });
    }

    /** Position on the scale of the steps, with fractions. */
    private positionAt(clientX: number): number {
        const { left, width } = this.bars.getBoundingClientRect();
        const share = width > 0 ? (clientX - left) / width : 0;
        return Math.min(1, Math.max(0, share)) * this.steps.length;
    }

    /** Moves a handle, at most next to the other one; reports only a change. */
    private moveTo(input: HTMLInputElement, position: number): void {
        const allowed =
            input === this.low ? Math.min(position, Number(this.high.value) - 1) : Math.max(position, Number(this.low.value) + 1);
        input.value = String(allowed);
        const range = `${this.low.value} ${this.high.value}`;
        if (range === this.reported) return;
        this.reported = range;
        this.report();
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
