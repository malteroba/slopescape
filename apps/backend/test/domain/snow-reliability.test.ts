import { describe, expect, it } from 'vitest';
import { type MonthlySnowDays, type StationWinters, averageWinters, estimateSnowReliability } from '@/domain/snow-reliability';

/** The same share of snow days in all months of the winters that began in these years. */
const winters = (years: readonly number[], share: number, measuredDays = 30): MonthlySnowDays[] =>
    years.flatMap((year) =>
        [`${year}-12`, `${year + 1}-01`, `${year + 1}-02`, `${year + 1}-03`].map((month) => ({
            month,
            measuredDays,
            snowDays: measuredDays * share,
        }))
    );

describe('averageWinters', () => {
    it('is the mean of the complete winters among the last ten', () => {
        const months = [
            ...winters([2016, 2017, 2018], 1),
            ...winters([2019, 2020, 2021], 0.5),
            // too old, still running, incomplete
            ...winters([2015, 2026], 0),
            ...winters([2022], 0, 20),
            ...winters([2023], 0).slice(1),
        ];
        expect(averageWinters(months, 2026)).toEqual([0.75, 0.75, 0.75, 0.75]);
    });

    it('needs six complete winters', () => {
        expect(averageWinters(winters([2016, 2017, 2018, 2019, 2020], 1), 2026)).toBeUndefined();
    });
});

describe('estimateSnowReliability (FR-SNOW-001)', () => {
    const PLACE = { lon: 10, lat: 47 };
    /** Snow on none of the days at 500 m and on all at 2500 m. */
    const onLine = (elevationM: number): number => (elevationM - 500) / 2000;
    const station = (elevationM: number, share = onLine(elevationM), lat = 47.1): StationWinters => ({
        location: { lon: 10, lat },
        elevationM,
        snowDaysByMonth: [share, share, share, share],
    });
    const LINE = [700, 900, 1100, 1300, 1500, 1700, 1900, 2100].map((elevationM) => station(elevationM));

    it('follows the increase of the snow with the elevation', () => {
        const estimate = estimateSnowReliability(PLACE, 1400, LINE)!;
        expect(estimate.elevationM).toBe(1400);
        expect(estimate.snowDays).toBeCloseTo(0.45, 3);
        expect(estimate.snowDaysByMonth).toHaveLength(4);
    });

    it('is corrected by a station nearby that differs, but not fully', () => {
        const snowy = [...LINE, station(1400, 0.9, 47)];
        const { snowDays } = estimateSnowReliability(PLACE, 1400, snowy)!;
        expect(snowDays).toBeGreaterThan(0.5);
        expect(snowDays).toBeLessThan(0.9);
    });

    it('weights the months by their days', () => {
        const stations = LINE.map((one) => ({ ...one, snowDaysByMonth: [0, 0, 1, 0] }));
        expect(estimateSnowReliability(PLACE, 1400, stations)!.snowDays).toBeCloseTo(28.25 / 121.25, 3);
    });

    it('stays between none and all of the days, also above the highest station', () => {
        expect(estimateSnowReliability(PLACE, 2300, [...LINE, station(2300, 1)])!.snowDays).toBeLessThanOrEqual(1);
        expect(estimateSnowReliability(PLACE, 500, LINE)!.snowDays).toBeCloseTo(0, 3);
    });

    it('works with stations at one height', () => {
        const flat = Array.from({ length: 8 }, () => station(1400, 0.5));
        expect(estimateSnowReliability(PLACE, 1400, flat)!.snowDays).toBeCloseTo(0.5, 3);
    });

    it.each([
        ['too few stations', 1400, LINE.slice(0, 7)],
        ['none at a similar height', 2400, LINE],
        ['none nearby', 1400, LINE.map((one) => ({ ...one, location: { lon: 10, lat: 47.5 } }))],
    ])('is unknown with %s (FR-SNOW-003)', (_name, elevationM, stations) => {
        expect(estimateSnowReliability(PLACE, elevationM, stations)).toBeUndefined();
    });
});
