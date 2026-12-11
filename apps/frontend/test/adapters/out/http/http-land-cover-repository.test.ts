import { describe, expect, it } from 'vitest';
import { type MapLayerDto, PROBLEM_CONTENT_TYPE } from '@slopescape/contracts';
import { HttpLandCoverRepository } from '@/adapters/out/http/http-land-cover-repository';
import type { FetchFn } from '@/adapters/out/http/http-support';

const bbox = { minLon: 9.8, minLat: 47.2, maxLon: 9.9, maxLat: 47.3 };

const layer: MapLayerDto<'landcover'> = {
    layer: 'landcover',
    attribution: '© OpenStreetMap contributors',
    features: [
        {
            id: 'way/1',
            type: 'area',
            kind: 'forest',
            rings: [
                [
                    [9.81, 47.21],
                    [9.82, 47.21],
                    [9.82, 47.22],
                ],
            ],
        },
        {
            id: 'way/2',
            type: 'line',
            kind: 'stream',
            line: [
                [9.83, 47.23],
                [9.84, 47.24],
            ],
        },
    ],
};

describe('HttpLandCoverRepository', () => {
    it('requests the land cover in the bounding box and maps it to domain features', async () => {
        const urls: string[] = [];
        const fetchFn: FetchFn = async (url) => {
            urls.push(url);
            return Response.json(layer);
        };

        const result = await new HttpLandCoverRepository('http://api.test', fetchFn).load(bbox);

        expect(urls).toEqual(['http://api.test/api/v1/layers/landcover?bbox=9.8,47.2,9.9,47.3']);
        expect(result).toEqual({
            attribution: '© OpenStreetMap contributors',
            features: [
                {
                    id: 'way/1',
                    type: 'area',
                    kind: 'forest',
                    rings: [
                        [
                            { lon: 9.81, lat: 47.21 },
                            { lon: 9.82, lat: 47.21 },
                            { lon: 9.82, lat: 47.22 },
                        ],
                    ],
                },
                {
                    id: 'way/2',
                    type: 'line',
                    kind: 'stream',
                    line: [
                        { lon: 9.83, lat: 47.23 },
                        { lon: 9.84, lat: 47.24 },
                    ],
                },
            ],
        });
    });

    it('reuses the result for the same region', async () => {
        let calls = 0;
        const fetchFn: FetchFn = async () => {
            calls++;
            return Response.json(layer);
        };
        const repository = new HttpLandCoverRepository('', fetchFn);

        await repository.load(bbox);
        await repository.load({ ...bbox });
        await repository.load({ ...bbox, maxLat: 47.4 });

        expect(calls).toBe(2);
    });

    it('turns problem responses into errors and retries afterwards', async () => {
        let calls = 0;
        const fetchFn: FetchFn = async () => {
            calls++;
            if (calls > 1) return Response.json(layer);
            return new Response(JSON.stringify({ type: 'x', title: 'Map layer unavailable', status: 502 }), {
                status: 502,
                headers: { 'content-type': PROBLEM_CONTENT_TYPE },
            });
        };
        const repository = new HttpLandCoverRepository('', fetchFn);

        await expect(repository.load(bbox)).rejects.toThrow('Map layer unavailable');
        await expect(repository.load(bbox)).resolves.toMatchObject({ features: expect.any(Array) });
        expect(calls).toBe(2);
    });
});
