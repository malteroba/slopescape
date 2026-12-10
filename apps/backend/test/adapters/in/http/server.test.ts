import { describe, expect, it } from 'vitest';
import { PROBLEM_CONTENT_TYPE, TERRAIN_CONTENT_TYPE, decodeTerrain } from '@skimap/contracts';
import { buildServer } from '@/adapters/in/http/server';
import { DAMUELS_MELLAU, StaticRegionCatalog } from '@/adapters/out/static/static-region-catalog';
import { GetAttributionsUseCase } from '@/application/usecases/get-attributions-use-case';
import { GetRegionsUseCase } from '@/application/usecases/get-regions-use-case';
import { GetTerrainUseCase } from '@/application/usecases/get-terrain-use-case';
import { RegionLimits } from '@/domain/region-limits';
import { FakeElevationTileSource } from '~/fakes/fake-elevation-tile-source';

const createApp = (): ReturnType<typeof buildServer> => {
    const elevation = new FakeElevationTileSource();
    return buildServer({
        getTerrain: new GetTerrainUseCase(elevation, new RegionLimits()),
        getRegions: new GetRegionsUseCase(new StaticRegionCatalog([DAMUELS_MELLAU])),
        getAttributions: new GetAttributionsUseCase([elevation]),
    });
};

describe('GET /api/v1/terrain', () => {
    it('returns the binary terrain format', async () => {
        const response = await createApp().inject({ url: '/api/v1/terrain?bbox=9.835,47.255,9.935,47.36&maxSize=16' });

        expect(response.statusCode).toBe(200);
        expect(response.headers['content-type']).toBe(TERRAIN_CONTENT_TYPE);
        const { header, values } = decodeTerrain(new Uint8Array(response.rawPayload).buffer);
        expect(header.height).toBe(16);
        expect(values).toHaveLength(header.width * header.height);
        expect(header.minElevation).toBeGreaterThan(1800);
    });

    it.each([
        ['missing bbox', '/api/v1/terrain', 400, 'invalid-bbox'],
        ['malformed bbox', '/api/v1/terrain?bbox=1,2,3', 400, 'invalid-bbox'],
        ['inverted bbox', '/api/v1/terrain?bbox=10,47,9,48', 400, 'invalid-bbox'],
        ['maxSize out of range', '/api/v1/terrain?bbox=9.835,47.255,9.935,47.36&maxSize=5000', 400, 'invalid-bbox'],
        ['region too large', '/api/v1/terrain?bbox=9.1,47.1,9.9,47.9', 422, 'region-too-large'],
    ])('maps %s to problem+json', async (_name, url, status, suffix) => {
        const response = await createApp().inject({ url });

        expect(response.statusCode).toBe(status);
        expect(response.headers['content-type']).toContain(PROBLEM_CONTENT_TYPE);
        expect(response.json()).toMatchObject({ status, type: expect.stringMatching(new RegExp(`/${suffix}$`)) });
    });
});

describe('GET /api/v1/health', () => {
    it('reports ok', async () => {
        const response = await createApp().inject({ url: '/api/v1/health' });

        expect(response.json()).toEqual({ status: 'ok' });
    });
});

describe('GET /api/v1/regions', () => {
    it('lists the predefined regions', async () => {
        const response = await createApp().inject({ url: '/api/v1/regions' });

        expect(response.statusCode).toBe(200);
        expect(response.json()).toEqual([
            { id: 'damuels-mellau', name: 'Damüls-Mellau', bbox: { minLon: 9.835, minLat: 47.255, maxLon: 9.935, maxLat: 47.36 } },
        ]);
    });
});

describe('GET /api/v1/attributions', () => {
    it('lists the attributions of all sources', async () => {
        const response = await createApp().inject({ url: '/api/v1/attributions' });

        expect(response.statusCode).toBe(200);
        expect(response.json()).toEqual(['fake data']);
    });
});
