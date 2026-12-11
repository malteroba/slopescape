import { describe, expect, it } from 'vitest';
import { type MapLayerDto, PROBLEM_CONTENT_TYPE } from '@slopescape/contracts';
import { HttpAvalancheBarrierRepository } from '@/adapters/out/http/http-avalanche-barrier-repository';
import type { FetchFn } from '@/adapters/out/http/http-support';

const bbox = { minLon: 9.8, minLat: 47.2, maxLon: 9.9, maxLat: 47.3 };

const layer: MapLayerDto<'avalanche-barriers'> = {
    layer: 'avalanche-barriers',
    attribution: '© OpenStreetMap contributors',
    features: [
        {
            id: 'way/2',
            line: [
                [9.82, 47.22],
                [9.83, 47.22],
            ],
        },
    ],
};

describe('HttpAvalancheBarrierRepository', () => {
    it('requests the avalanche barriers in the bounding box and maps them to domain barriers', async () => {
        const urls: string[] = [];
        const fetchFn: FetchFn = async (url) => {
            urls.push(url);
            return Response.json(layer);
        };

        const result = await new HttpAvalancheBarrierRepository('http://api.test', fetchFn).load(bbox);

        expect(urls).toEqual(['http://api.test/api/v1/layers/avalanche-barriers?bbox=9.8,47.2,9.9,47.3']);
        expect(result).toEqual({
            attribution: '© OpenStreetMap contributors',
            barriers: [
                {
                    id: 'way/2',
                    line: [
                        { lon: 9.82, lat: 47.22 },
                        { lon: 9.83, lat: 47.22 },
                    ],
                },
            ],
        });
    });

    it('turns problem responses into errors', async () => {
        const fetchFn: FetchFn = async () =>
            new Response(JSON.stringify({ type: 'x', title: 'Map layer unavailable', status: 502 }), {
                status: 502,
                headers: { 'content-type': PROBLEM_CONTENT_TYPE },
            });

        await expect(new HttpAvalancheBarrierRepository('', fetchFn).load(bbox)).rejects.toThrow('Map layer unavailable');
    });
});
