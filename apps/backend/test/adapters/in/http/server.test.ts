import { describe, expect, it } from 'vitest';
import { PROBLEM_CONTENT_TYPE, TERRAIN_CONTENT_TYPE, decodeTerrain } from '@skimap/contracts';
import { buildServer } from '@/adapters/in/http/server';
import { TerrainService } from '@/application/services/terrain-service';
import { RegionLimits } from '@/domain/region-limits';
import { FakeElevationTileSource } from '~/fakes/fake-elevation-tile-source';

const createApp = (): ReturnType<typeof buildServer> =>
    buildServer({ getTerrain: new TerrainService(new FakeElevationTileSource(), new RegionLimits()) });

describe('GET /api/v1/terrain', () => {
    it('returns the binary terrain format', async () => {
        const response = await createApp().inject({ url: '/api/v1/terrain?bbox=9.835,47.255,9.935,47.36&maxSize=16' });

        expect(response.statusCode).toBe(200);
        expect(response.headers['content-type']).toBe(TERRAIN_CONTENT_TYPE);
        const { header, values } = decodeTerrain(new Uint8Array(response.rawPayload).buffer);
        expect(header.height).toBe(16);
        expect(values).toHaveLength(header.width * header.height);
        expect(header.minElevation).toBe(1000);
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
