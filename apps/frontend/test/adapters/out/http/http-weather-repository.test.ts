import { describe, expect, it } from 'vitest';
import type { FetchFn } from '@/adapters/out/http/http-support';
import { HttpWeatherRepository } from '@/adapters/out/http/http-weather-repository';

const provider = { name: 'SLF', url: 'https://www.slf.ch/' };

describe('HttpWeatherRepository (FR-WEATHER-001/002)', () => {
    it('reads forecast and snow depth of a ski area', async () => {
        const urls: string[] = [];
        const fetchFn: FetchFn = async (url) => {
            urls.push(url);
            const at = '2026-12-24T12:00:00.000Z';
            return url.endsWith('/forecast')
                ? Response.json({
                      elevationsM: [2000],
                      days: [{ date: '2026-12-24', snowfallCm: [3], rainMm: [0] }],
                      updatedAt: at,
                      provider,
                  })
                : Response.json({
                      measurements: [{ station: 'A', elevationM: 1800, distanceKm: 2, depthCm: 85, measuredAt: at, provider }],
                  });
        };
        const repository = new HttpWeatherRepository('http://api', fetchFn);

        expect(await repository.forecast('a/b')).toEqual({
            elevationsM: [2000],
            days: [{ date: '2026-12-24', snowfallCm: [3], rainMm: [0] }],
            updatedAt: new Date('2026-12-24T12:00:00Z'),
            provider,
        });
        expect((await repository.snowDepth('a'))[0]).toMatchObject({ station: 'A', measuredAt: new Date('2026-12-24T12:00:00Z') });
        expect(urls).toEqual(['http://api/api/v1/ski-areas/a%2Fb/forecast', 'http://api/api/v1/ski-areas/a/snow-depth']);
    });

    it('fails on an error response', async () => {
        const fetchFn: FetchFn = async () => new Response('', { status: 502 });
        await expect(new HttpWeatherRepository('', fetchFn).forecast('a')).rejects.toThrow('Weather forecast request failed with HTTP 502');
    });
});
