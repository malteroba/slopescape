import { describe, expect, it } from 'vitest';
import type { SnowSeasonDto, SnowSeasonResponseDto } from '@slopescape/contracts';
import { HttpSnowSeasonRepository } from '@/adapters/out/http/http-snow-season-repository';

const SEASON: SnowSeasonDto = {
    startsOn: '2026-11-01',
    usual: { medianCm: [10, 20], lowCm: [0, 5], highCm: [30, 40], firstWinter: '2016/17', lastWinter: '2025/26' },
    currentCm: [12, null, 0],
    station: 'Obertauern',
    elevationM: 1772,
    distanceKm: 0.7,
    provider: { name: 'GeoSphere Austria', url: 'https://data.hub.geosphere.at/' },
};

describe('HttpSnowSeasonRepository (FR-SNOW-004)', () => {
    it('reads the season of a ski area, with days without a value', async () => {
        const urls: string[] = [];
        const repository = new HttpSnowSeasonRepository('http://api', async (url) => {
            urls.push(url);
            return Response.json({ season: SEASON } satisfies SnowSeasonResponseDto);
        });

        expect(await repository.snowSeason('a/b')).toEqual({
            ...SEASON,
            usual: {
                depths: [
                    { medianCm: 10, lowCm: 0, highCm: 30 },
                    { medianCm: 20, lowCm: 5, highCm: 40 },
                ],
                firstWinter: '2016/17',
                lastWinter: '2025/26',
            },
            currentCm: [12, undefined, 0],
        });
        expect(urls).toEqual(['http://api/api/v1/ski-areas/a%2Fb/snow-season']);
    });

    it('reads a season without past winters', async () => {
        const alone = { ...SEASON, usual: undefined };
        const season = await new HttpSnowSeasonRepository('', async () =>
            Response.json({ season: alone } satisfies SnowSeasonResponseDto)
        ).snowSeason('a');
        expect(season).toEqual({ ...alone, currentCm: [12, undefined, 0] });
    });

    it('has none without a suitable station', async () => {
        expect(await new HttpSnowSeasonRepository('', async () => Response.json({})).snowSeason('a')).toBeUndefined();
    });

    it('fails on an error response', async () => {
        const repository = new HttpSnowSeasonRepository('', async () => new Response('', { status: 503 }));
        await expect(repository.snowSeason('a')).rejects.toThrow('Snow season request failed with HTTP 503');
    });
});
