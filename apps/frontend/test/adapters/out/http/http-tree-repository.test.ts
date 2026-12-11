import { describe, expect, it } from 'vitest';
import { type MapLayerDto, PROBLEM_CONTENT_TYPE } from '@slopescape/contracts';
import type { FetchFn } from '@/adapters/out/http/http-support';
import { HttpTreeRepository } from '@/adapters/out/http/http-tree-repository';

const bbox = { minLon: 9.8, minLat: 47.2, maxLon: 9.9, maxLat: 47.3 };

const layer: MapLayerDto<'trees'> = {
    layer: 'trees',
    attribution: '© OpenStreetMap contributors',
    features: [
        { id: 'node/1', type: 'tree', position: [9.81, 47.21], leafType: 'broadleaved', height: 14 },
        {
            id: 'way/2',
            type: 'row',
            line: [
                [9.82, 47.22],
                [9.83, 47.22],
            ],
        },
    ],
};

describe('HttpTreeRepository', () => {
    it('requests the trees in the bounding box and maps them to domain trees', async () => {
        const urls: string[] = [];
        const fetchFn: FetchFn = async (url) => {
            urls.push(url);
            return Response.json(layer);
        };

        const result = await new HttpTreeRepository('http://api.test', fetchFn).load(bbox);

        expect(urls).toEqual(['http://api.test/api/v1/layers/trees?bbox=9.8,47.2,9.9,47.3']);
        expect(result).toEqual({
            attribution: '© OpenStreetMap contributors',
            trees: [
                { id: 'node/1', type: 'tree', position: { lon: 9.81, lat: 47.21 }, leafType: 'broadleaved', height: 14 },
                {
                    id: 'way/2',
                    type: 'row',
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

        await expect(new HttpTreeRepository('', fetchFn).load(bbox)).rejects.toThrow('Map layer unavailable');
    });
});
