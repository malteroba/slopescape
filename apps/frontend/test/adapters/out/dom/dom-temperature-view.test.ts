// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from 'vitest';
import { DomTemperatureView } from '@/adapters/out/dom/dom-temperature-view';
import type { TemperatureLegend } from '@/application/ports/temperature-view';

const days = ['2027-01-04', '2027-01-05'].map((date, i) => ({
    date,
    snowfallCm: [],
    rainMm: [],
    temperatures: [
        { elevationM: 680 + i * 500, celsius: 6 },
        { elevationM: 2680 + i * 500, celsius: -6 },
    ],
}));
const ready = (chosen: number, units: 'metric' | 'imperial' = 'metric'): TemperatureLegend => ({
    state: 'ready',
    days,
    day: days[chosen]!,
    today: days[0]!.date,
    minElevationM: 684,
    maxElevationM: 2676,
    units,
});

describe('DomTemperatureView (FR-TEX-008)', () => {
    let element: HTMLElement;
    let view: DomTemperatureView;
    let events: string[];
    const buttons = (): HTMLButtonElement[] => [...element.querySelectorAll('button')];

    beforeEach(() => {
        element = document.createElement('div');
        element.hidden = true;
        document.body.replaceChildren(element);
        events = [];
        view = new DomTemperatureView(element, { onDay: (date) => events.push(date), onRetry: () => events.push('retry') });
    });

    it('shows the freezing level and the days', () => {
        view.show(ready(0));

        expect(element.hidden).toBe(false);
        expect(element.querySelector('strong')!.textContent).toBe('0 °C at 1,700 m');
        expect(buttons().map(({ textContent }) => textContent)).toEqual(['Today', 'Tue']);
        expect(buttons().map((button) => button.getAttribute('aria-pressed'))).toEqual(['true', 'false']);

        // pale blue at the top, orange at the bottom, another day has other colours
        const [today, tuesday] = buttons().map((button) => button.style.getPropertyValue('--colors'));
        expect(today).toMatch(/^linear-gradient\(to top, rgb\(/);
        expect(tuesday).not.toBe(today);

        view.hide();
        expect(element.hidden).toBe(true);
    });

    it('follows the units', () => {
        view.show(ready(0, 'imperial'));

        expect(element.querySelector('strong')!.textContent).toBe('32 °F at 5,500 ft');
        expect(element.querySelector('.temperature-labels')!.textContent).toBe('31832 °F46');
    });

    it('forwards a chosen day and keeps the focus on it', () => {
        view.show(ready(0));
        buttons()[1]!.focus();
        buttons()[1]!.click();
        view.show(ready(1));

        expect(events).toEqual(['2027-01-05']);
        expect(document.activeElement).toBe(buttons()[1]);
    });

    it('tells the temperature at the height of the slider once it is used, and keeps the height for other days', () => {
        view.show(ready(0));
        const slider = (): HTMLInputElement => element.querySelector('input')!;
        const reading = (): string => element.querySelector('.temperature-reading')!.textContent;
        const ends = [...element.querySelectorAll('.temperature-heights > span')].map(({ textContent }) => textContent);
        expect(ends).toEqual(['−6°', '6°']);
        const isChosen = (): boolean => element.querySelector('.temperature-bar')!.classList.contains('chosen');
        expect(isChosen()).toBe(false);

        slider().value = '2180';
        slider().dispatchEvent(new Event('input'));
        expect(isChosen()).toBe(true);
        expect(reading()).toBe('2,180 m−3 °C');
        expect(slider().getAttribute('aria-valuetext')).toBe('2,180 m, −3 °C');

        view.show(ready(1));
        expect(reading()).toBe('2,180 m0 °C');

        // another ski area
        view.show({ state: 'loading' });
        view.show(ready(0));
        expect(isChosen()).toBe(false);
    });

    it('follows a finger along the slider', () => {
        view.show(ready(0));
        const slider = element.querySelector('input')!;
        slider.getBoundingClientRect = () => new DOMRect(0, 100, 50, 200);
        slider.setPointerCapture = () => undefined;
        slider.hasPointerCapture = () => true;
        slider.dispatchEvent(new PointerEvent('pointerdown', { clientY: 200 }));
        expect(slider.value).toBe('1680');
        slider.dispatchEvent(new PointerEvent('pointermove', { clientY: 50 }));

        expect(element.querySelector('.temperature-reading')!.textContent).toBe('2,680 m−6 °C');
    });

    it('offers to try again after a failure', () => {
        view.show({ state: 'failed' });
        buttons()[0]!.click();

        expect(element.textContent).toContain('could not be loaded');
        expect(events).toEqual(['retry']);
    });
});
