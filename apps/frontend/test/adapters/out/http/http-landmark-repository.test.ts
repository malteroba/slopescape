import { describe, expect, it } from 'vitest';
import { type MapLayerDto, PROBLEM_CONTENT_TYPE } from '@slopescape/contracts';
import { HttpLandmarkRepository } from '@/adapters/out/http/http-landmark-repository';
import type { FetchFn } from '@/adapters/out/http/http-support';

const bbox = { minLon: 9.8, minLat: 47.2, maxLon: 9.9, maxLat: 47.3 };

const peaks: MapLayerDto<'peaks'> = {
    layer: 'peaks',
    attribution: '© OpenStreetMap contributors',
    features: [
        { id: 'node/1', kind: 'peak', position: [9.85, 47.25], name: 'Valluga', elevationM: 2809 },
        { id: 'node/2', kind: 'saddle', position: [9.86, 47.26] },
    ],
};
const places: MapLayerDto<'places'> = {
    layer: 'places',
    attribution: '© OpenStreetMap contributors',
    features: [{ id: 'node/3', kind: 'village', name: 'Lech', position: [9.82, 47.22] }],
};

describe('HttpLandmarkRepository', () => {
    it('requests the peaks and places layers and maps them to landmarks', async () => {
        const urls: string[] = [];
        const fetchFn: FetchFn = async (url) => {
            urls.push(url);
            return Response.json(url.includes('/layers/places') ? places : peaks);
        };

        const result = await new HttpLandmarkRepository('http://api.test', fetchFn).load(bbox);

        expect(urls).toEqual([
            'http://api.test/api/v1/layers/peaks?bbox=9.8,47.2,9.9,47.3',
            'http://api.test/api/v1/layers/places?bbox=9.8,47.2,9.9,47.3',
        ]);
        expect(result).toEqual({
            attribution: '© OpenStreetMap contributors',
            peaks: [
                { id: 'node/1', kind: 'peak', position: { lon: 9.85, lat: 47.25 }, name: 'Valluga', elevationM: 2809 },
                { id: 'node/2', kind: 'saddle', position: { lon: 9.86, lat: 47.26 } },
            ],
            places: [{ id: 'node/3', kind: 'village', name: 'Lech', position: { lon: 9.82, lat: 47.22 } }],
        });
    });

    it('turns problem responses into errors', async () => {
        const fetchFn: FetchFn = async () =>
            new Response(JSON.stringify({ type: 'x', title: 'Map layer unavailable', status: 502 }), {
                status: 502,
                headers: { 'content-type': PROBLEM_CONTENT_TYPE },
            });

        await expect(new HttpLandmarkRepository('http://api.test', fetchFn).load(bbox)).rejects.toThrow('Map layer unavailable');
    });
});
