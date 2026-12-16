import { describe, expect, it } from 'vitest';
import { type MapLayerDto, PROBLEM_CONTENT_TYPE } from '@slopescape/contracts';
import { HttpPoiRepository } from '@/adapters/out/http/http-poi-repository';
import type { FetchFn } from '@/adapters/out/http/http-support';

const bbox = { minLon: 9.8, minLat: 47.2, maxLon: 9.9, maxLat: 47.3 };

const pois: MapLayerDto<'pois'> = {
    layer: 'pois',
    attribution: '© OpenStreetMap contributors',
    features: [
        { id: 'node/1', category: 'gastronomy', kind: 'restaurant', position: [9.85, 47.25], name: 'Uga Alp', cuisines: ['regional'] },
        {
            id: 'way/2',
            category: 'transport',
            kind: 'parking',
            position: [9.86, 47.26],
            parkingType: 'surface',
            capacity: 80,
            fee: false,
            operator: 'Hotel Post',
        },
    ],
};

describe('HttpPoiRepository', () => {
    it('requests the pois layer and maps it to points of interest', async () => {
        const urls: string[] = [];
        const fetchFn: FetchFn = async (url) => {
            urls.push(url);
            return Response.json(pois);
        };

        const result = await new HttpPoiRepository('http://api.test', fetchFn).load(bbox);

        expect(urls).toEqual(['http://api.test/api/v1/layers/pois?bbox=9.8,47.2,9.9,47.3']);
        expect(result).toEqual({
            attribution: '© OpenStreetMap contributors',
            pois: [
                {
                    id: 'node/1',
                    category: 'gastronomy',
                    kind: 'restaurant',
                    position: { lon: 9.85, lat: 47.25 },
                    name: 'Uga Alp',
                    cuisines: ['regional'],
                },
                {
                    id: 'way/2',
                    category: 'transport',
                    kind: 'parking',
                    position: { lon: 9.86, lat: 47.26 },
                    parkingType: 'surface',
                    capacity: 80,
                    fee: false,
                    operator: 'Hotel Post',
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

        await expect(new HttpPoiRepository('http://api.test', fetchFn).load(bbox)).rejects.toThrow();
    });
});
