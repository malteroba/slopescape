// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { elevationProfileChart } from '@/adapters/out/dom/elevation-profile-chart';
import type { ElevationProfile } from '@/domain/feature-info/elevation-profile';

const profile: ElevationProfile = {
    points: [
        { distanceM: 0, elevationM: 2000 },
        { distanceM: 1000, elevationM: 1800 },
        { distanceM: 2000, elevationM: 1500 },
    ],
    units: 'metric',
};

const texts = (root: HTMLElement, selector: string): (string | null)[] => [...root.querySelectorAll(selector)].map((e) => e.textContent);

function setup(
    shown = profile,
    options?: Parameters<typeof elevationProfileChart>[2]
): { root: HTMLElement; plot: HTMLElement; reading: () => string | null } {
    const root = elevationProfileChart(document, shown, options);
    const plot = root.querySelector<HTMLElement>('.elevation-profile-plot')!;
    plot.getBoundingClientRect = () => new DOMRect(100, 0, 200, 80);
    return { root, plot, reading: () => root.querySelector('.elevation-profile-reading')!.textContent };
}

describe('elevationProfileChart (FR-FEAT-021)', () => {
    it('draws the line from top to bottom and labels both axes', () => {
        const { root } = setup();

        expect(root.querySelector('.elevation-profile-line')!.getAttribute('d')).toBe('M0.00,0.00 L50.00,40.00 L100.00,100.00');
        expect(texts(root, '.elevation-profile-height')).toEqual(['2000 m', '1500 m']);
        expect(texts(root, '.elevation-profile-distances > div')).toEqual(['0', '2.0 km']);
    });

    it('draws heights twice as large as lengths, whatever the run', () => {
        const ratioOf = (bottomM: number): string =>
            setup({
                points: [
                    { distanceM: 0, elevationM: 2000 },
                    { distanceM: 2000, elevationM: bottomM },
                ],
                units: 'metric',
            }).root.style.getPropertyValue('--ratio');

        // 2000 m long, 500 m down: 4 : 1 in nature, 2 : 1 drawn
        expect(ratioOf(1500)).toBe('2.000');
        expect(ratioOf(1000)).toBe('1.000');
    });

    it('keeps an almost flat run flat, with one height label', () => {
        const { root } = setup({
            points: [
                { distanceM: 0, elevationM: 1020 },
                { distanceM: 2000, elevationM: 1000 },
            ],
            units: 'metric',
        });

        expect(root.querySelector('.elevation-profile-line')!.getAttribute('d')).toBe('M0.00,90.00 L100.00,100.00');
        expect(texts(root, '.elevation-profile-height')).toEqual(['1020 m']);
    });

    it.each(['mouse', 'touch'])('reads height and gradient under the pointer and keeps the place marked (%s)', (pointerType) => {
        const read: number[] = [];
        const { root, plot, reading } = setup(profile, { onRead: (distanceM) => read.push(distanceM) });
        expect(root.classList.contains('reading')).toBe(false);

        plot.dispatchEvent(new PointerEvent('pointermove', { clientX: 250, pointerType }));
        plot.dispatchEvent(new PointerEvent('pointerleave', { pointerType }));
        plot.dispatchEvent(new FocusEvent('blur'));

        expect(reading()).toBe('1650 m · ↘ 31 %');
        expect(root.classList.contains('reading')).toBe(true);
        expect(read).toEqual([1500]);
    });

    it('marks the place of the flag at first, without reporting it as read', () => {
        const read: number[] = [];
        const { root, reading } = setup(profile, { distanceM: 1500, onRead: (distanceM) => read.push(distanceM) });

        expect(reading()).toBe('1650 m · ↘ 31 %');
        expect(root.classList.contains('reading')).toBe(true);
        expect(read).toEqual([]);
    });

    it('is read with the keyboard as a slider', () => {
        const { plot, reading } = setup();
        const press = (key: string): boolean => plot.dispatchEvent(new KeyboardEvent('keydown', { key, cancelable: true }));

        press('End');
        expect(reading()).toBe('1500 m · ↘ 31 %');
        expect(plot.getAttribute('aria-valuetext')).toBe('1500 m, 31 % downhill, at 2.0 km');
        press('ArrowLeft');
        expect(plot.getAttribute('aria-valuenow')).toBe('1960');
        // Escape still closes the panel
        expect(press('Escape')).toBe(true);
    });

    it('tells uphill parts from downhill ones', () => {
        const { plot, reading } = setup({
            points: [
                { distanceM: 0, elevationM: 1100 },
                { distanceM: 1000, elevationM: 1000 },
                { distanceM: 2000, elevationM: 1050 },
            ],
            units: 'metric',
        });

        plot.dispatchEvent(new PointerEvent('pointermove', { clientX: 250 }));

        expect(reading()).toBe('1025 m · ↗ 5 %');
        expect(plot.getAttribute('aria-valuetext')).toBe('1025 m, 5 % uphill, at 1.5 km');
    });
});
