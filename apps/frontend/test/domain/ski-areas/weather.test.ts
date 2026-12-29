import { describe, expect, it } from 'vitest';
import { type ForecastDay, describeTimes, skyOf, totalSnowfallCm } from '@/domain/ski-areas/weather';

const day = (snowfallCm: number[], cloudCoverPercent?: number, rainMm = [0, 0]): ForecastDay => ({
    date: '2026-12-24',
    snowfallCm,
    rainMm,
    ...(cloudCoverPercent !== undefined && { cloudCoverPercent }),
});

describe('skyOf (FR-WEATHER-001)', () => {
    it.each([
        [day([0, 0], 10), 'sunny'],
        [day([0, 0], 50), 'partly cloudy'],
        [day([0, 0], 90), 'cloudy'],
        [day([0.4, 0], 90), 'cloudy'],
        [day([3, 0], 50), 'snow'],
        [day([0, 0], 100, [34, 29]), 'rain'],
        [day([0.6, 0], 90, [0, 1]), 'rain'],
        [day([0, 0], 90, [0.9, 0.9]), 'cloudy'],
        [day([5, 0], 100, [0, 12]), 'rain and snow'],
        [day([0, 0]), undefined],
    ])('%o is %s', (forecast, sky) => {
        expect(skyOf(forecast)).toBe(sky);
    });
});

describe('totalSnowfallCm', () => {
    it('adds up the highest elevation', () => {
        const forecast = {
            elevationsM: [2000, 700],
            days: [day([6, 1]), day([18, 6])],
            updatedAt: new Date(),
            provider: { name: '', url: '' },
        };
        expect(totalSnowfallCm(forecast)).toBe(24);
    });
});

describe('describeTimes', () => {
    const now = new Date(2026, 11, 24, 15, 0);

    it('joins times of a day and tells other days apart', () => {
        const noon = new Date(2026, 11, 24, 12, 0);
        expect(describeTimes([noon, noon], now)).toBe('today, 12:00');
        expect(describeTimes([noon, new Date(2026, 11, 24, 6, 0)], now)).toBe('today, 12:00 and 06:00');
        expect(describeTimes([new Date(2026, 11, 23, 18, 0), noon], now)).toBe('yesterday, 18:00 and today, 12:00');
        expect(describeTimes([new Date(2026, 11, 22, 18, 0)], now)).toBe('22 Dec, 18:00');
    });
});
