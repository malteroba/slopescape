import { describe, expect, it } from 'vitest';
import { type MapLayerDto, PROBLEM_CONTENT_TYPE } from '@slopescape/contracts';
import { HttpRoadRepository } from '@/adapters/out/http/http-road-repository';
import type { FetchFn } from '@/adapters/out/http/http-support';

const bbox = { minLon: 9.8, minLat: 47.2, maxLon: 9.9, maxLat: 47.3 };

const layer: MapLayerDto<'roads'> = {
    layer: 'roads',
    attribution: '© OpenStreetMap contributors',
    features: [
        {
            id: 'way/2',
            roadClass: 'secondary',
            line: [
                [9.82, 47.22],
                [9.83, 47.22],
            ],
        },
        { id: 'way/5', roadClass: 'primary', structure: 'tunnel', line: [[9.81, 47.21]] },
        { id: 'way/6', roadClass: 'primary', structure: 'gallery', line: [[9.82, 47.21]] },
        { id: 'way/7', roadClass: 'primary', structure: 'bridge', line: [[9.83, 47.21]] },
    ],
};

const paths: MapLayerDto<'paths'> = {
    layer: 'paths',
    attribution: '© OpenStreetMap contributors',
    features: [
        {
            id: 'way/3',
            pathClass: 'residential',
            line: [
                [9.84, 47.24],
                [9.85, 47.24],
            ],
        },
        {
            id: 'way/4',
            pathClass: 'track',
            line: [
                [9.86, 47.26],
                [9.87, 47.26],
            ],
        },
    ],
};

const fakeApi =
    (urls: string[]): FetchFn =>
    async (url) => {
        urls.push(url);
        return Response.json(url.includes('/layers/paths') ? paths : layer);
    };

describe('HttpRoadRepository', () => {
    it('requests the main roads and the minor roads of the paths layer, without tracks and paths, tunnels apart', async () => {
        const urls: string[] = [];

        const result = await new HttpRoadRepository('http://api.test', fakeApi(urls)).load(bbox);

        expect(urls).toEqual([
            'http://api.test/api/v1/layers/roads?bbox=9.8,47.2,9.9,47.3',
            'http://api.test/api/v1/layers/paths?bbox=9.8,47.2,9.9,47.3',
        ]);
        expect(result).toEqual({
            attribution: '© OpenStreetMap contributors',
            roads: [
                {
                    id: 'way/2',
                    roadClass: 'secondary',
                    line: [
                        { lon: 9.82, lat: 47.22 },
                        { lon: 9.83, lat: 47.22 },
                    ],
                },
                { id: 'way/6', roadClass: 'primary', gallery: true, line: [{ lon: 9.82, lat: 47.21 }] },
                { id: 'way/7', roadClass: 'primary', bridge: true, line: [{ lon: 9.83, lat: 47.21 }] },
                {
                    id: 'way/3',
                    roadClass: 'residential',
                    line: [
                        { lon: 9.84, lat: 47.24 },
                        { lon: 9.85, lat: 47.24 },
                    ],
                },
            ],
            tunnels: [{ id: 'way/5', roadClass: 'primary', line: [{ lon: 9.81, lat: 47.21 }] }],
        });
    });

    it('turns problem responses into errors', async () => {
        const fetchFn: FetchFn = async () =>
            new Response(JSON.stringify({ type: 'x', title: 'Map layer unavailable', status: 502 }), {
                status: 502,
                headers: { 'content-type': PROBLEM_CONTENT_TYPE },
            });

        await expect(new HttpRoadRepository('', fetchFn).load(bbox)).rejects.toThrow('Map layer unavailable');
    });
});
