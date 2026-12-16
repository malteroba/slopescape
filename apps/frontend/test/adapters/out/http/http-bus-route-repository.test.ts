import { describe, expect, it } from 'vitest';
import { type MapLayerDto, PROBLEM_CONTENT_TYPE } from '@slopescape/contracts';
import { HttpBusRouteRepository } from '@/adapters/out/http/http-bus-route-repository';
import type { FetchFn } from '@/adapters/out/http/http-support';

const bbox = { minLon: 9.8, minLat: 47.2, maxLon: 9.9, maxLat: 47.3 };

const layer: MapLayerDto<'bus-routes'> = {
    layer: 'bus-routes',
    attribution: '© OpenStreetMap contributors',
    features: [
        {
            id: 'relation/1',
            ref: '40',
            to: 'Damüls',
            stops: [{ id: 'node/2', position: [9.85, 47.25] }],
            lines: [
                [
                    [9.85, 47.25],
                    [9.86, 47.26],
                ],
            ],
        },
    ],
};

describe('HttpBusRouteRepository (FR-FEAT-020)', () => {
    it('requests the bus-routes layer and maps its coordinates', async () => {
        const urls: string[] = [];
        const fetchFn: FetchFn = async (url) => {
            urls.push(url);
            return Response.json(layer);
        };

        const result = await new HttpBusRouteRepository('http://api.test', fetchFn).load(bbox);

        expect(urls).toEqual(['http://api.test/api/v1/layers/bus-routes?bbox=9.8,47.2,9.9,47.3']);
        expect(result).toEqual({
            attribution: '© OpenStreetMap contributors',
            routes: [
                {
                    id: 'relation/1',
                    ref: '40',
                    to: 'Damüls',
                    stops: [{ id: 'node/2', position: { lon: 9.85, lat: 47.25 } }],
                    lines: [
                        [
                            { lon: 9.85, lat: 47.25 },
                            { lon: 9.86, lat: 47.26 },
                        ],
                    ],
                },
            ],
        });
    });

    it('turns problem responses into errors', async () => {
        const fetchFn: FetchFn = async () =>
            new Response(JSON.stringify({ type: 'x', title: 'Map layer unavailable', status: 502, detail: 'down' }), {
                status: 502,
                headers: { 'content-type': PROBLEM_CONTENT_TYPE },
            });

        await expect(new HttpBusRouteRepository('http://api.test', fetchFn).load(bbox)).rejects.toThrow();
    });
});
