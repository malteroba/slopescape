import { describe, expect, it } from 'vitest';
import { PROBLEM_CONTENT_TYPE, TERRAIN_CONTENT_TYPE, type TerrainMetadata, encodeTerrain } from '@slopescape/contracts';
import type { FetchFn } from '@/adapters/out/http/http-support';
import { HttpTerrainRepository } from '@/adapters/out/http/http-terrain-repository';

const bbox = { minLon: 9.835, minLat: 47.255, maxLon: 9.935, maxLat: 47.36 };

const header: TerrainMetadata = {
    bbox,
    width: 2,
    height: 1,
    sampleLocation: 'cell-center',
    minElevation: 1200,
    maxElevation: 1300,
    verticalDatum: 'EGM2008',
    noDataFill: 'zero',
    source: 'copernicus-glo30',
    attribution: 'Copernicus',
};

describe('HttpTerrainRepository', () => {
    it('requests the terrain endpoint and decodes the binary response', async () => {
        const urls: string[] = [];
        const fetchFn: FetchFn = async (url) => {
            urls.push(url);
            return new Response(encodeTerrain(header, new Float32Array([1200, 1300])), {
                headers: { 'content-type': TERRAIN_CONTENT_TYPE },
            });
        };

        const terrain = await new HttpTerrainRepository('http://api.test', fetchFn).load(bbox, 128);

        expect(urls).toEqual(['http://api.test/api/v1/terrain?bbox=9.835%2C47.255%2C9.935%2C47.36&format=2&maxSize=128']);
        expect(Array.from(terrain.grid.values)).toEqual([1200, 1300]);
        expect(terrain.attribution).toBe('Copernicus');
    });

    it('turns problem responses into errors', async () => {
        const fetchFn: FetchFn = async () =>
            new Response(JSON.stringify({ type: 'x', title: 'Region too large', status: 422, detail: 'too big' }), {
                status: 422,
                headers: { 'content-type': PROBLEM_CONTENT_TYPE },
            });

        await expect(new HttpTerrainRepository('', fetchFn).load(bbox)).rejects.toThrow('too big');
    });
});
