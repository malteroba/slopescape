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

    describe('air temperatures (FR-TEX-008)', () => {
        const hour = (time: string, readings: [number, number, number][], freezingLevelM?: number): PointForecast['hours'][number] => ({
            time: `2026-12-24T${time}`,
            temperatures: new Map(readings.map(([level, elevationM, celsius]) => [level, { elevationM, celsius }])),
            ...(freezingLevelM !== undefined && { freezingLevelM }),
        });
        const temperatures = (...hours: PointForecast['hours']): unknown => toForecastDays([point(0, hours)])[0]!.temperatures;

        it('are the means of the day by pressure level, the lowest first', () => {
            expect(
                temperatures(
                    hour('07:00', [[850, 9000, 99]]),
                    hour('09:00', [
                        [700, 3000, -10],
                        [850, 1400, 2],
                    ]),
                    hour('15:00', [
                        [700, 3100, -8],
                        [850, 1500, 4],
                    ])
                )
            ).toEqual([
                { elevationM: 1450, celsius: 3 },
                { elevationM: 3050, celsius: -9 },
            ]);
        });

        it('are 0 °C at the freezing level, which replaces a level close to it', () => {
            const levels: [number, number, number][] = [
                [925, 800, 6],
                [850, 1500, 1],
                [700, 3000, -9],
            ];
            expect(temperatures(hour('12:00', levels, 1700))).toEqual([
                { elevationM: 800, celsius: 6 },
                { elevationM: 1700, celsius: 0 },
                { elevationM: 3000, celsius: -9 },
            ]);
        });

        it('ignore a freezing level that contradicts them, as in frost at all heights', () => {
            const levels: [number, number, number][] = [
                [925, 800, -8],
                [850, 1500, -12],
            ];
            expect(temperatures(hour('12:00', levels, 700))).toEqual([
                { elevationM: 800, celsius: -8 },
                { elevationM: 1500, celsius: -12 },
            ]);
        });

        it('are missing with fewer than two heights', () => {
            expect(temperatures(hour('12:00', [[850, 1500, 1]]))).toBeUndefined();
        });
    });

    it('is empty without a forecast', () => {
        expect(toForecastDays([])).toEqual([]);
    });
});
