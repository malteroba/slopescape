import { describe, expect, it } from 'vitest';
import { PROBLEM_CONTENT_TYPE, type SkiFeatureCollectionDto } from '@slopescape/contracts';
import { HttpSkiFeatureRepository } from '@/adapters/out/http/http-ski-feature-repository';
import type { FetchFn } from '@/adapters/out/http/http-support';

const collection: SkiFeatureCollectionDto = {
    type: 'FeatureCollection',
    attribution: '© OpenSkiMap.org contributors',
    features: [
        {
            type: 'Feature',
            geometry: {
                type: 'LineString',
                coordinates: [
                    [9.8, 47.2],
                    [9.81, 47.21],
                ],
            },
            properties: { kind: 'lift', name: 'Uga', liftType: 'chair_lift' },
        },
        {
            type: 'Feature',
            geometry: {
                type: 'MultiLineString',
                coordinates: [
                    [
                        [9.8, 47.2],
                        [9.82, 47.22],
                    ],
                    [
                        [9.83, 47.23],
                        [9.84, 47.24],
                    ],
                ],
            },
            properties: { kind: 'run', uses: ['downhill'], difficulty: 'easy', isArea: false },
        },
    ],
};

describe('HttpSkiFeatureRepository', () => {
    it('requests the features of the ski area and maps them to domain features', async () => {
        const urls: string[] = [];
        const fetchFn: FetchFn = async (url) => {
            urls.push(url);
            return Response.json(collection);
        };

        const result = await new HttpSkiFeatureRepository('http://api.test', fetchFn).load('osm-relation/1');

        expect(urls).toEqual(['http://api.test/api/v1/ski-areas/osm-relation%2F1/features']);
        expect(result.attribution).toBe('© OpenSkiMap.org contributors');
        expect(result.features).toEqual([
            {
                kind: 'lift',
                name: 'Uga',
                liftType: 'chair_lift',
                lines: [
                    [
                        { lon: 9.8, lat: 47.2 },
                        { lon: 9.81, lat: 47.21 },
                    ],
                ],
            },
            {
                kind: 'run',
                uses: ['downhill'],
                difficulty: 'easy',
                isArea: false,
                lines: [
                    [
                        { lon: 9.8, lat: 47.2 },
                        { lon: 9.82, lat: 47.22 },
                    ],
                    [
                        { lon: 9.83, lat: 47.23 },
                        { lon: 9.84, lat: 47.24 },
                    ],
                ],
            },
        ]);
    });

    it('turns problem responses into errors', async () => {
        const fetchFn: FetchFn = async () =>
            new Response(JSON.stringify({ type: 'x', title: 'Ski area not found', status: 404 }), {
                status: 404,
                headers: { 'content-type': PROBLEM_CONTENT_TYPE },
            });

        await expect(new HttpSkiFeatureRepository('', fetchFn).load('x')).rejects.toThrow('Ski area not found');
    });

    it('shares the request for the same ski area and retries after a failure', async () => {
        let calls = 0;
        const fetchFn: FetchFn = async () => {
            calls++;
            if (calls === 1) return new Response('', { status: 500 });
            return Response.json(collection);
        };
        const repository = new HttpSkiFeatureRepository('', fetchFn);

        await expect(repository.load('a')).rejects.toThrow();
        await Promise.all([repository.load('a'), repository.load('a')]);
        await repository.load('b');

        expect(calls).toBe(3);
    });
});
