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
    const HEIGHTS = [700, 900, 1100, 1300, 1500, 1700, 1900, 2100];
    /** Half of the days at 1400 m, hardly any at 500 m and nearly all at 2300 m. */
    const usual = (elevationM: number): number => 1 / (1 + Math.exp((1400 - elevationM) / 250));
    const station = (elevationM: number, share = usual(elevationM), lat = 47.1): StationWinters => ({
        location: { lon: 10, lat },
        elevationM,
        snowDaysByMonth: [share, share, share, share],
    });
    const STATIONS = HEIGHTS.map((elevationM) => station(elevationM));
    const estimate = (elevationM: number, stations: readonly StationWinters[]): number =>
        estimateSnowReliability(PLACE, elevationM, stations)!.snowDays;

    it.each([1000, 1400, 1800])('follows the increase of the snow with the elevation, at %i m', (elevationM) => {
        const found = estimateSnowReliability(PLACE, elevationM, STATIONS)!;
        expect(found.elevationM).toBe(elevationM);
        expect(found.snowDaysByMonth).toHaveLength(4);
        expect(Math.abs(found.snowDays - usual(elevationM))).toBeLessThan(0.03);
    });

    it('is corrected by a station nearby that differs, but not fully', () => {
        const snowDays = estimate(1400, [...STATIONS, station(1400, 0.9, 47)]);
        expect(snowDays).toBeGreaterThan(0.55);
        expect(snowDays).toBeLessThan(0.9);
    });

    it('counts stations next to each other hardly more than one', () => {
        const once = estimate(1400, [...STATIONS, station(1400, 0.9, 47.3)]);
        const often = estimate(1400, [...STATIONS, ...Array.from({ length: 5 }, () => station(1400, 0.9, 47.3))]);
        expect(often - once).toBeLessThan(0.15);
    });

    it('weights the months by their days', () => {
        const flat = HEIGHTS.map(() => ({ ...station(1400), snowDaysByMonth: [0, 0, 1, 0] }));
        const { snowDays, snowDaysByMonth } = estimateSnowReliability(PLACE, 1400, flat)!;
        expect(snowDaysByMonth[2]).toBeGreaterThan(0.9);
        const [december, january, february, march] = snowDaysByMonth as [number, number, number, number];
        expect(snowDays).toBeCloseTo((31 * december + 31 * january + 28.25 * february + 31 * march) / 121.25, 6);
    });

    it('increases above the highest station without jumping to all of the days', () => {
        // as around Killington: with a parabola 95 % at 770 m
        const valley = [6, 16, 15, 54, 13, 47, 4, 13, 47].map((percent, i) =>
            station([189, 354, 183, 483, 171, 518, 105, 235, 360][i]!, percent / 100, 47.1 + i / 40)
        );
        expect(estimate(770, valley)).toBeGreaterThan(0.54);
        expect(estimate(770, valley)).toBeLessThan(0.85);
    });

    it('stays between none and all of the days', () => {
        const all = HEIGHTS.map((elevationM) => station(elevationM, 1));
        const none = HEIGHTS.map((elevationM) => station(elevationM, 0));
        expect(estimate(2300, all)).toBeLessThanOrEqual(1);
        expect(estimate(2300, all)).toBeGreaterThan(0.95);
        expect(estimate(500, none)).toBeGreaterThanOrEqual(0);
        expect(estimate(500, none)).toBeLessThan(0.05);
    });

    it('works with stations at one place and height', () => {
        const same = HEIGHTS.map(() => station(1400, 0.5));
        expect(estimate(1400, same)).toBeCloseTo(0.5, 3);
    });

    it('leaves out the farthest of many stations', () => {
        const far = Array.from({ length: 80 }, () => station(1400, 1, 47.7));
        const near = Array.from({ length: 60 }, (_, i) => station(1400, 0.5, 47 + i / 1000));
        expect(estimate(1400, [...far, ...near])).toBeCloseTo(0.5, 3);
    });

    it.each([
        ['too few stations', 1400, STATIONS.slice(0, 4)],
        ['all far below the runs', 2900, STATIONS.slice(0, 5)],
        ['none in the surroundings', 1400, HEIGHTS.map((elevationM) => station(elevationM, 0.5, 47.8))],
    ])('is unknown with %s (FR-SNOW-003)', (_name, elevationM, stations) => {
        expect(estimateSnowReliability(PLACE, elevationM, stations)).toBeUndefined();
    });
});
