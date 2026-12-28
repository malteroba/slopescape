import { describe, expect, it } from 'vitest';
import { describeSnowDays, seasonDate, seasonMonths, snowRatingName, snowflakesOf } from '@/domain/ski-areas/snow-reliability';

describe('snowflakesOf (FR-SNOW-001)', () => {
    it.each([
        [0, 1, 'Very low'],
        [24, 1, 'Very low'],
        [25, 2, 'Low'],
        [50, 3, 'Medium'],
        [74, 3, 'Medium'],
        [75, 4, 'High'],
        [90, 5, 'Very high'],
        [100, 5, 'Very high'],
    ])('rates %i %% of the days with %i', (snowDaysPercent, count, name) => {
        expect(snowflakesOf({ snowDaysPercent })).toBe(count);
        expect(snowRatingName(count)).toBe(name);
    });
});

describe('describeSnowDays (FR-SNOW-002)', () => {
    it.each([
        [0, 'hardly any day'],
        [4, 'hardly any day'],
        [5, 'about 1 of 10 days'],
        [73, 'about 7 of 10 days'],
        [94, 'about 9 of 10 days'],
        [95, 'nearly all days'],
        [100, 'nearly all days'],
    ])('says %i %% in rounded words', (snowDaysPercent, words) => {
        expect(describeSnowDays({ snowDaysPercent })).toBe(words);
    });
});

describe('season', () => {
    it('counts the days from the first one', () => {
        expect(seasonDate('2026-11-01', 0)).toEqual(new Date('2026-11-01T00:00:00Z'));
        expect(seasonDate('2026-11-01', 61)).toEqual(new Date('2027-01-01T00:00:00Z'));
    });

    it('knows where its months start and end', () => {
        const months = seasonMonths('2026-11-01', 61);
        expect(months).toEqual([
            { month: new Date('2026-11-01T00:00:00Z'), start: 0, end: 30 / 61 },
            { month: new Date('2026-12-01T00:00:00Z'), start: 30 / 61, end: 1 },
        ]);
    });
});
