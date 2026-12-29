import { describe, expect, it } from 'vitest';
import { type PointForecast, forecastElevations, toForecastDays } from '@/domain/weather-forecast';

describe('forecastElevations (FR-WEATHER-001)', () => {
    it('are the highest and the lowest point', () => {
        expect(forecastElevations({ runLengthKm: {}, minElevationM: 689, maxElevationM: 2021 })).toEqual([2021, 689]);
    });

    it('is only one for a small hill, none if unknown', () => {
        expect(forecastElevations({ runLengthKm: {}, minElevationM: 600, maxElevationM: 700 })).toEqual([700]);
        expect(forecastElevations({ runLengthKm: {} })).toEqual([]);
        expect(forecastElevations(undefined)).toEqual([]);
    });
});

describe('toForecastDays', () => {
    const point = (snowfallCm: number, hours: PointForecast['hours'] = [], rainMm = 0): PointForecast => ({
        elevationM: 0,
        days: [
            { date: '2026-12-24', snowfallCm, rainMm },
            { date: '2026-12-25', snowfallCm: 0, rainMm: 0 },
        ],
        hours,
    });

    it('joins the snow and the rain of the elevations', () => {
        expect(toForecastDays([point(6), point(1, [], 4)])).toEqual([
            { date: '2026-12-24', snowfallCm: [6, 1], rainMm: [0, 4] },
            { date: '2026-12-25', snowfallCm: [0, 0], rainMm: [0, 0] },
        ]);
    });

    it('averages clouds and freezing level of the day, not of the night', () => {
        const [first, second] = toForecastDays([
            point(0, [
                { time: '2026-12-24T07:00', cloudCoverPercent: 0, freezingLevelM: 0 },
                { time: '2026-12-24T08:00', cloudCoverPercent: 100, freezingLevelM: 1000 },
                { time: '2026-12-24T16:00', cloudCoverPercent: 50 },
                { time: '2026-12-24T17:00', cloudCoverPercent: 0, freezingLevelM: 0 },
                { time: '2026-12-25T12:00', cloudCoverPercent: 10 },
            ]),
        ]);
        expect(first).toMatchObject({ cloudCoverPercent: 75, freezingLevelM: 1000 });
        expect(second).toEqual({ date: '2026-12-25', snowfallCm: [0], rainMm: [0], cloudCoverPercent: 10 });
    });

    it('is empty without a forecast', () => {
        expect(toForecastDays([])).toEqual([]);
    });
});
