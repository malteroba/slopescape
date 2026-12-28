// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { snowSeasonChart } from '@/adapters/out/dom/snow-season-chart';
import type { UnitSystem } from '@/domain/shared/units';
import type { SnowSeason } from '@/domain/ski-areas/snow-reliability';

const season = (currentCm: SnowSeason['currentCm']): SnowSeason => ({
    startsOn: '2026-11-01',
    usual: {
        depths: Array.from({ length: 101 }, (_, day) => ({ lowCm: day / 2, medianCm: day, highCm: day * 1.5 })),
        firstWinter: '2016/17',
        lastWinter: '2025/26',
    },
    currentCm,
    station: 'Obertauern',
    elevationM: 1772,
    distanceKm: 0.7,
    provider: { name: 'GeoSphere Austria', url: 'https://data.hub.geosphere.at/' },
});

interface Chart {
    element: HTMLElement;
    plot: HTMLElement;
    reading: () => string;
    /** The path of the current winter. */
    line: () => string;
}

const chart = (currentCm: SnowSeason['currentCm'], units: UnitSystem = 'metric'): Chart => {
    const element = snowSeasonChart(document, season(currentCm), units);
    const plot = element.querySelector<HTMLElement>('.snow-season-plot')!;
    plot.getBoundingClientRect = () => new DOMRect(100, 0, 200, 100);
    return {
        element,
        plot,
        reading: () => element.querySelector('.snow-season-reading')!.textContent,
        line: () => element.querySelector('.snow-season-current')!.getAttribute('d')!,
    };
};

describe('snowSeasonChart (FR-SNOW-004)', () => {
    it('reads the newest value first, also if today has none yet', () => {
        expect(chart([5, 12, undefined]).reading()).toBe('2 Nov: 12 cm, usually 1 cm');
    });

    it('reads what is usual where nothing was measured', () => {
        const { element, reading } = chart([]);
        expect(reading()).toBe('1 Nov: usually 0 cm');
        expect(element.querySelector('.snow-season-dot')!.classList.contains('usual')).toBe(true);
    });

    it('bridges single days, and longer gaps with a dashed line', () => {
        const { element, line } = chart([undefined, 1, undefined, undefined, 4, undefined, undefined, undefined, 8, undefined]);
        const parts = line()
            .split('M')
            .slice(1)
            .map((part) => part.split('L').length);
        // the first point twice, then the other one; a single day after the gap
        expect(parts).toEqual([3, 2]);
        const gaps = (of: HTMLElement): string => of.querySelector('.snow-season-gap')!.getAttribute('d')!;
        expect(gaps(element)).toMatch(/^M4\.00,\S+ L8\.00,\S+$/);
        expect([chart([]).line(), gaps(chart([]).element)]).toEqual(['', '']);
    });

    it('reads an estimate in a gap', () => {
        const { plot, reading } = chart([10, undefined, 20]);
        plot.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft' }));
        expect(reading()).toBe('2 Nov: about 15 cm, usually 1 cm');
    });

    it('shows this winter alone without past ones', () => {
        const alone = { ...season([5, 12]), usual: undefined };
        const element = snowSeasonChart(document, alone, 'metric');
        const reading = (): string => element.querySelector('.snow-season-reading')!.textContent;
        expect(reading()).toBe('2 Nov: 12 cm');
        expect(element.querySelector('.snow-season-usual, .snow-season-range')).toBeNull();
        expect(element.querySelector('.snow-season-legend')!.textContent).toBe('This winter');
        const plot = element.querySelector<HTMLElement>('.snow-season-plot')!;
        expect(plot.getAttribute('aria-valuemax')).toBe('180');
        plot.dispatchEvent(new KeyboardEvent('keydown', { key: 'End' }));
        expect(reading()).toBe('30 Apr: no value');
        expect(element.querySelector<HTMLElement>('.snow-season-dot')!.hidden).toBe(true);
    });

    it('reads the day pointed at and returns to the newest value', () => {
        const { element, plot, reading } = chart([5, 12]);
        plot.dispatchEvent(new PointerEvent('pointermove', { clientX: 200 }));
        expect(reading()).toBe('21 Dec: usually 50 cm');
        expect(element.classList.contains('reading')).toBe(true);

        plot.dispatchEvent(new PointerEvent('pointerleave', { pointerType: 'mouse' }));
        expect(reading()).toBe('2 Nov: 12 cm, usually 1 cm');
        expect(element.classList.contains('reading')).toBe(false);
    });

    it('is a slider for the keyboard and assistive technology', () => {
        const { plot, reading } = chart([5, 12]);
        const press = (key: string): boolean => plot.dispatchEvent(new KeyboardEvent('keydown', { key, cancelable: true }));
        expect(press('ArrowLeft')).toBe(false);
        expect(plot.getAttribute('aria-valuenow')).toBe('0');
        expect(plot.getAttribute('aria-valuetext')).toBe('1 Nov: 5 cm, usually 0 cm');
        press('End');
        press('ArrowRight');
        expect(reading()).toBe('9 Feb: usually 100 cm');
        expect(press('Tab')).toBe(true);
    });

    it('has round depths and names the months', () => {
        const texts = (element: HTMLElement, selector: string): string[] =>
            [...element.querySelectorAll(selector)].map(({ textContent }) => textContent);
        const { element } = chart([]);
        expect(texts(element, '.snow-season-depths div')).toEqual(['0', '50', '100', '150']);
        expect(texts(element, '.snow-season-months div')).toEqual(['Nov', 'Dec', 'Jan', 'Feb']);
        expect(texts(chart([], 'imperial').element, '.snow-season-depths div')).toEqual(['0', '20', '40', '60']);
    });
});
