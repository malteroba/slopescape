import { describe, expect, it } from 'vitest';
import type { MapLayerDto } from '@slopescape/contracts';
import { HttpDamRepository } from '@/adapters/out/http/http-dam-repository';

const layer: MapLayerDto<'dams'> = {
    layer: 'dams',
    attribution: '© OpenStreetMap contributors (ODbL)',
    features: [
        {
            id: 'way/1',
            ring: [
                [12.717, 47.197],
                [12.721, 47.197],
                [12.721, 47.198],
            ],
        },
    ],
};

describe('HttpDamRepository (FR-FEAT-025)', () => {
    it('requests the dams in the bounding box and maps them to domain dams', async () => {
        const urls: string[] = [];
        const repository = new HttpDamRepository('http://api.test', async (input) => {
            urls.push(String(input));
            return Response.json(layer);
        });

        const result = await repository.load({ minLon: 12.7, minLat: 47.1, maxLon: 12.8, maxLat: 47.2 });

        expect(urls).toEqual(['http://api.test/api/v1/layers/dams?bbox=12.7,47.1,12.8,47.2']);
        expect(result).toEqual({
            attribution: '© OpenStreetMap contributors (ODbL)',
            dams: [
                {
                    id: 'way/1',
                    ring: [
                        { lon: 12.717, lat: 47.197 },
                        { lon: 12.721, lat: 47.197 },
                        { lon: 12.721, lat: 47.198 },
                    ],
                },
            ],
        });
    });
});
