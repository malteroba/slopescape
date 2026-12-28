import { describe, expect, it } from 'vitest';
import { currentSeason, daysOfSeason, differenceOf, firstSeasonDay, hasCurrentDepths, seasonYear, usualSeason } from '@/domain/snow-season';
import { depthsOfWinters } from '~/fakes/fake-snow-history';

const NOW = new Date('2026-12-28T12:00:00Z');

describe('usualSeason (FR-SNOW-004)', () => {
    it('gives the usual depth with its range', () => {
        // 0, 10, … 90 cm
        const depths = depthsOfWinters([2016, 2017, 2018, 2019, 2020, 2021, 2022, 2023, 2024, 2025], (year) => (year - 2016) * 10);
        const usual = usualSeason(depths, NOW)!;
        expect(usual).toMatchObject({ firstWinter: 2016, lastWinter: 2025 });
        expect(usual.depths).toHaveLength(181);
        expect(usual.depths[90]!.medianCm).toBe(45);
        expect(usual.depths[90]!.lowCm).toBeCloseTo(20, -1);
        expect(usual.depths[90]!.highCm).toBeCloseTo(70, -1);
    });

    it('needs six winters in every part of the season', () => {
        const years = [2016, 2017, 2018, 2019, 2020, 2021];
        const depths = depthsOfWinters(years, () => 10);
        expect(usualSeason(depths, NOW)).toBeDefined();
        for (const day of [...depths.keys()]) if (day.startsWith('2022-04')) depths.delete(day);
        expect(usualSeason(depths, NOW)).toBeUndefined();
        const five = depthsOfWinters(years.slice(1), () => 10);
        expect(usualSeason(five, NOW)).toBeUndefined();
    });
});

describe('currentSeason (FR-SNOW-004)', () => {
    it('gives the current season until today', () => {
        const season = currentSeason(
            new Map([
                ['2026-11-01', 5],
                ['2026-12-28', 50],
            ]),
            NOW
        );
        expect(season.startsOn).toBe('2026-11-01');
        expect(season.currentCm).toHaveLength(58);
        expect(daysOfSeason(NOW)).toBe(58);
        expect([season.currentCm[0], season.currentCm[1], season.currentCm[57]]).toEqual([5, undefined, 50]);
        expect(hasCurrentDepths(season)).toBe(true);
        // a station that has stopped measuring
        expect(hasCurrentDepths({ ...season, currentCm: season.currentCm.slice(0, -1) })).toBe(false);
    });

    it('keeps the last season until November', () => {
        expect(seasonYear(new Date('2026-10-31T12:00:00Z'))).toBe(2025);
        expect(seasonYear(new Date('2026-11-01T12:00:00Z'))).toBe(2026);
        expect(firstSeasonDay(NOW)).toBe('2016-11-01');
        const summer = new Date('2026-07-01T12:00:00Z');
        const season = currentSeason(new Map(), summer);
        expect(season.currentCm).toHaveLength(181);
        expect(daysOfSeason(summer)).toBe(181);
        expect(hasCurrentDepths(season)).toBe(false);
    });
});

describe('differenceOf (FR-SNOW-004)', () => {
    const days = (count: number, depth: number, month = '2026-12'): Map<string, number> =>
        new Map(Array.from({ length: count }, (_, i) => [`${month}-${String(i + 1).padStart(2, '0')}`, depth]));

    it('is the share by which the depths differ', () => {
        expect(differenceOf(days(20, 80), days(20, 120))).toBeCloseTo(0.4);
        // a few centimetres are no large difference
        expect(differenceOf(days(20, 0), days(20, 4))).toBeCloseTo(0.2);
    });

    it('needs twenty common days with snow', () => {
        expect(differenceOf(days(19, 80), days(31, 80))).toBeUndefined();
        expect(differenceOf(days(31, 0), days(31, 0))).toBeUndefined();
        expect(differenceOf(days(31, 80), days(31, 80, '2025-12'))).toBeUndefined();
    });
});
