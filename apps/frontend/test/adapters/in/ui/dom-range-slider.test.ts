// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { DomRangeSlider } from '@/adapters/in/ui/dom-range-slider';
import type { FigureRange } from '@/domain/ski-areas/ski-area-list';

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
        expect([low.value, high.value]).toEqual(['1', '2']);
        // nothing has changed
        expect(reported).toEqual([]);
    });

    describe('pointer anywhere on bars and track', () => {
        const press = (slider: DomRangeSlider, type: string, clientX: number, pointerType: string): void => {
            // 100 px per step
            slider.element.querySelector<HTMLElement>('.range-slider-bars')!.getBoundingClientRect = () => new DOMRect(0, 0, 400, 10);
            const event = new PointerEvent(type, { clientX, pointerId: 1, pointerType, button: 0 });
            slider.element.querySelector('.range-slider-control')!.dispatchEvent(event);
        };

        it('moves the nearer handle with the mouse as soon as it is pressed', () => {
            const { slider, reported } = setup();
            press(slider, 'pointerdown', 110, 'mouse');
            press(slider, 'pointermove', 190, 'mouse');
            press(slider, 'pointerup', 190, 'mouse');
            press(slider, 'pointerdown', 310, 'mouse');
            expect(reported).toEqual([{ min: 10 }, { min: 50 }, { min: 50, max: 100 }]);
        });

        it('moves it with a finger once that moves sideways or taps', () => {
            const { slider, reported } = setup();
            press(slider, 'pointerdown', 110, 'touch');
            press(slider, 'pointermove', 112, 'touch');
            expect(reported).toEqual([]);
            press(slider, 'pointerup', 112, 'touch');
            expect(reported).toEqual([{ min: 10 }]);

            press(slider, 'pointerdown', 290, 'touch');
            press(slider, 'pointermove', 210, 'touch');
            expect(reported.at(-1)).toEqual({ min: 10, max: 50 });
        });

        it('leaves the handles alone when the finger scrolls', () => {
            const { slider, reported } = setup();
            press(slider, 'pointerdown', 110, 'touch');
            press(slider, 'pointercancel', 110, 'touch');
            press(slider, 'pointermove', 300, 'touch');
            expect(reported).toEqual([]);
        });
    });
});
