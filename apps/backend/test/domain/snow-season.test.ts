import { describe, expect, it } from 'vitest';
import { describeSeason, firstSeasonDay, hasCurrentDepths, seasonYear } from '@/domain/snow-season';
import { depthsOfWinters } from '~/fakes/fake-snow-history';

const NOW = new Date('2026-12-28T12:00:00Z');

describe('describeSeason (FR-SNOW-004)', () => {
    it('gives the usual depth with its range and the current season until today', () => {
        // 0, 10, … 90 cm
        const depths = depthsOfWinters([2016, 2017, 2018, 2019, 2020, 2021, 2022, 2023, 2024, 2025], (year) => (year - 2016) * 10);
        depths.set('2026-11-01', 5).set('2026-12-28', 50);

        const season = describeSeason(depths, NOW)!;

        expect(season).toMatchObject({ startsOn: '2026-11-01', firstWinter: 2016, lastWinter: 2025 });
        expect(season.usual).toHaveLength(181);
        expect(season.usual[90]!.medianCm).toBe(45);
        expect(season.usual[90]!.lowCm).toBeCloseTo(20, -1);
        expect(season.usual[90]!.highCm).toBeCloseTo(70, -1);
        expect(season.currentCm).toHaveLength(58);
        expect([season.currentCm[0], season.currentCm[1], season.currentCm[57]]).toEqual([5, undefined, 50]);
        expect(hasCurrentDepths(season)).toBe(true);
        // a station that has stopped measuring
        expect(hasCurrentDepths({ ...season, currentCm: season.currentCm.slice(0, -1) })).toBe(false);
    });

    it('needs six winters in every part of the season', () => {
        const years = [2016, 2017, 2018, 2019, 2020, 2021];
        const depths = depthsOfWinters(years, () => 10);
        expect(describeSeason(depths, NOW)).toBeDefined();
        for (const day of [...depths.keys()]) if (day.startsWith('2022-04')) depths.delete(day);
        expect(describeSeason(depths, NOW)).toBeUndefined();
        expect(
            describeSeason(
                depthsOfWinters(years.slice(1), () => 10),
                NOW
            )
        ).toBeUndefined();
    });

    it('keeps the last season until November', () => {
        expect(seasonYear(new Date('2026-10-31T12:00:00Z'))).toBe(2025);
        expect(seasonYear(new Date('2026-11-01T12:00:00Z'))).toBe(2026);
        expect(firstSeasonDay(NOW)).toBe('2016-11-01');
        const season = describeSeason(
            depthsOfWinters([2015, 2016, 2017, 2018, 2019, 2020], () => 10),
            new Date('2026-07-01T12:00:00Z')
        )!;
        expect(season.currentCm).toHaveLength(181);
        expect(hasCurrentDepths(season)).toBe(false);
    });
});
