import { describe, expect, it } from 'vitest';
import { type MapLayerDto, PROBLEM_CONTENT_TYPE } from '@slopescape/contracts';
import { HttpBuildingRepository } from '@/adapters/out/http/http-building-repository';
import type { FetchFn } from '@/adapters/out/http/http-support';

const bbox = { minLon: 9.8, minLat: 47.2, maxLon: 9.9, maxLat: 47.3 };

const layer: MapLayerDto<'buildings'> = {
    layer: 'buildings',
    attribution: '© OpenStreetMap contributors',
    features: [
        {
            id: 'way/1',
            category: 'hut',
            name: 'Uga Alp',
            levels: 2,
            shape: {
                type: 'footprint',
                ring: [
                    [9.81, 47.21],
                    [9.82, 47.21],
                    [9.82, 47.22],
                    [9.81, 47.21],
                ],
            },
        },
        { id: 'node/2', category: 'lift-station', shape: { type: 'point', position: [9.85, 47.25], bearingDeg: 45 } },
        { id: 'node/3', category: 'other', height: 6, shape: { type: 'point', position: [9.86, 47.26] } },
    ],
};

describe('HttpBuildingRepository', () => {
    it('requests the buildings in the bounding box and maps them to domain buildings', async () => {
        const urls: string[] = [];
        const fetchFn: FetchFn = async (url) => {
            urls.push(url);
            return Response.json(layer);
        };

        const result = await new HttpBuildingRepository('http://api.test', fetchFn).load(bbox);

        expect(urls).toEqual(['http://api.test/api/v1/layers/buildings?bbox=9.8,47.2,9.9,47.3']);
        expect(result).toEqual({
            attribution: '© OpenStreetMap contributors',
            buildings: [
                {
                    id: 'way/1',
                    category: 'hut',
                    name: 'Uga Alp',
                    levels: 2,
                    shape: {
                        type: 'footprint',
                        ring: [
                            { lon: 9.81, lat: 47.21 },
                            { lon: 9.82, lat: 47.21 },
                            { lon: 9.82, lat: 47.22 },
                            { lon: 9.81, lat: 47.21 },
                        ],
                    },
                },
                { id: 'node/2', category: 'lift-station', shape: { type: 'point', position: { lon: 9.85, lat: 47.25 }, bearingDeg: 45 } },
                { id: 'node/3', category: 'other', height: 6, shape: { type: 'point', position: { lon: 9.86, lat: 47.26 } } },
            ],
        });
    });

    it('turns problem responses into errors', async () => {
        const fetchFn: FetchFn = async () =>
            new Response(JSON.stringify({ type: 'x', title: 'Map layer unavailable', status: 502 }), {
                status: 502,
                headers: { 'content-type': PROBLEM_CONTENT_TYPE },
            });

        await expect(new HttpBuildingRepository('', fetchFn).load(bbox)).rejects.toThrow('Map layer unavailable');
    });

    it('shares the request for the same region between callers', async () => {
        let calls = 0;
        const fetchFn: FetchFn = async () => {
            calls++;
            return Response.json(layer);
        };
        const repository = new HttpBuildingRepository('', fetchFn);

        await Promise.all([repository.load(bbox), repository.load({ ...bbox })]);
        await repository.load({ ...bbox, maxLat: 47.4 });

        expect(calls).toBe(2);
    });
});
