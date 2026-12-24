import { describe, expect, it } from 'vitest';
import { OpenMeteoForecastSource } from '@/adapters/out/openmeteo/open-meteo-forecast-source';
import { fakeJsonApi } from '~/fakes/fake-json-api';

const answer = (elevation: number, snow: number): object => ({
    latitude: 47.3,
    longitude: 9.88,
    elevation,
    timezone: 'Europe/Vienna',
    daily: { time: ['2026-12-24', '2026-12-25'], snowfall_sum: [snow, null] },
    hourly: { time: ['2026-12-24T00:00', '2026-12-24T01:00'], cloud_cover: [100, null], freezing_level_height: [1790, null] },
});

describe('OpenMeteoForecastSource (FR-WEATHER-001)', () => {
    it('asks for the place at each elevation in one request', async () => {
        const { urls, options } = fakeJsonApi({ 'https://api.example/v1/forecast': [answer(2021, 2.31), answer(689, 0)] });
        const source = new OpenMeteoForecastSource({ ...options, baseUrl: 'https://api.example/' });

        const points = await source.read({ lon: 9.88, lat: 47.3 }, [2021.1, 689.3]);

        expect(Object.fromEntries(new URL(urls[0]!).searchParams)).toEqual({
            latitude: '47.3000,47.3000',
            longitude: '9.8800,9.8800',
            elevation: '2021,689',
            daily: 'snowfall_sum',
            hourly: 'cloud_cover,freezing_level_height',
            timezone: 'auto',
            forecast_days: '7',
        });
        expect(points.map(({ elevationM }) => elevationM)).toEqual([2021.1, 689.3]);
        expect(points[0]!.days).toEqual([
            { date: '2026-12-24', snowfallCm: 2.31 },
            { date: '2026-12-25', snowfallCm: 0 },
        ]);
        expect(points[0]!.hours).toEqual([
            { time: '2026-12-24T00:00', cloudCoverPercent: 100, freezingLevelM: 1790 },
            { time: '2026-12-24T01:00' },
        ]);
    });

    it('takes the elevation of the ground if none is known', async () => {
        const { urls, options } = fakeJsonApi({ 'https://api.example/v1/forecast': answer(1432, 0) });
        const points = await new OpenMeteoForecastSource({ ...options, baseUrl: 'https://api.example' }).read({ lon: 9.88, lat: 47.3 }, []);

        expect(new URL(urls[0]!).searchParams.has('elevation')).toBe(false);
        expect(points.map(({ elevationM }) => elevationM)).toEqual([1432]);
    });

    it('fails on an error status', async () => {
        const limit = new Response('{"error":true}', { status: 429 });
        const { options } = fakeJsonApi({ 'https://api.example/v1/forecast': limit });
        const source = new OpenMeteoForecastSource({ ...options, baseUrl: 'https://api.example' });
        await expect(source.read({ lon: 9.88, lat: 47.3 }, [])).rejects.toThrow('open-meteo answered HTTP 429');
    });
});
