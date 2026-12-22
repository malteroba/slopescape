// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { DomRangeSlider } from '@/adapters/in/ui/dom-range-slider';
import type { FigureRange } from '@/domain/ski-area-list';

const STEPS = [0, 10, 50, 100];

function setup(range?: FigureRange): { slider: DomRangeSlider; low: HTMLInputElement; high: HTMLInputElement; reported: FigureRange[] } {
    const reported: FigureRange[] = [];
    const slider = new DomRangeSlider(document, 'Lifts', (changed) => reported.push(changed));
    slider.update({ range, steps: STEPS, counts: [1, 4, 2, 0], text: 'text' });
    const [low, high] = Array.from(slider.element.querySelectorAll('input'));
    return { slider, low: low!, high: high!, reported };
}

const drag = (input: HTMLInputElement, value: number): void => {
    input.value = String(value);
    input.dispatchEvent(new Event('input'));
};

describe('DomRangeSlider', () => {
    it('shows an open range from end to end, a set one at its steps', () => {
        const open = setup();
        expect([open.low.value, open.high.value]).toEqual(['0', '4']);

        const { slider, low, high } = setup({ min: 10, max: 100 });
        expect([low.value, high.value]).toEqual(['1', '3']);
        expect(low.getAttribute('aria-valuetext')).toBe('text');
        const inRange = Array.from(slider.element.querySelectorAll('.range-slider-bars span')).map((bar) => bar.className === 'in-range');
        expect(inRange).toEqual([false, true, true, false]);
    });

    it('takes the nearest step for a value of a link made with other units', () => {
        const { low, high } = setup({ min: 48, max: 49 });
        expect([low.value, high.value]).toEqual(['2', '3']);
    });

    it('reports values, and nothing for an end at its stop', () => {
        const { low, high, reported } = setup();
        drag(low, 1);
        drag(high, 2);
        drag(low, 0);
        expect(reported).toEqual([{ min: 10 }, { min: 10, max: 50 }, { max: 50 }]);
    });

    it('keeps the handles one step apart', () => {
        const { low, high, reported } = setup({ min: 10, max: 50 });
        drag(low, 4);
        drag(high, 0);
        expect(reported).toEqual([
            { min: 10, max: 50 },
            { min: 10, max: 50 },
        ]);
    });
});
