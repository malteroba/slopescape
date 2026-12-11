import { describe, expect, it } from 'vitest';
import type { FetchFn } from '@/adapters/out/http/retrying-fetch';
import { OverpassElementSource, overpassQuery } from '@/adapters/out/overpass/overpass-element-source';
import { BoundingBox } from '@/domain/bounding-box';
import { LayerUnavailableError } from '@/domain/errors';

const BBOX = BoundingBox.create(9.8, 47.2, 9.9, 47.3);
const SELECTORS = [
    { types: ['way', 'relation'] as const, key: 'building' },
    { types: ['node'] as const, key: 'aerialway', value: 'station' },
];

const setup = (respond: () => Promise<Response>): { source: OverpassElementSource; requests: { url: string; init?: RequestInit }[] } => {
    const requests: { url: string; init?: RequestInit }[] = [];
    const fetchFn: FetchFn = async (url, init) => {
        requests.push({ url, init });
        return respond();
    };
    const source = new OverpassElementSource({
        url: 'https://overpass.test/api/interpreter',
        userAgent: 'test-agent',
        fetchFn,
        sleep: () => Promise.resolve(),
    });
    return { source, requests };
};

describe('overpassQuery', () => {
    it('selects every type of every selector in the box with geometry', () => {
        expect(overpassQuery(BBOX, SELECTORS, 30)).toBe(
            '[out:json][timeout:30];(way["building"](47.2,9.8,47.3,9.9);relation["building"](47.2,9.8,47.3,9.9);' +
                'node["aerialway"="station"](47.2,9.8,47.3,9.9););out geom;'
        );
    });
});

describe('OverpassElementSource', () => {
    it('maps nodes, ways and relations', async () => {
        const { source, requests } = setup(async () =>
            Response.json({
                elements: [
                    { type: 'node', id: 1, lat: 47.25, lon: 9.85, tags: { aerialway: 'station' } },
                    { type: 'way', id: 2, geometry: [{ lat: 47.2, lon: 9.8 }, null, { lat: 47.21, lon: 9.81 }], tags: { building: 'yes' } },
                    { type: 'relation', id: 3, members: [{ role: 'outer', geometry: [{ lat: 47.22, lon: 9.82 }] }] },
                    { type: 'area', id: 4 },
                ],
            })
        );

        const elements = await source.fetch(BBOX, SELECTORS);

        expect(elements).toEqual([
            { type: 'node', id: 1, tags: { aerialway: 'station' }, position: [9.85, 47.25] },
            {
                type: 'way',
                id: 2,
                tags: { building: 'yes' },
                geometry: [
                    [9.8, 47.2],
                    [9.81, 47.21],
                ],
            },
            { type: 'relation', id: 3, tags: {}, members: [{ role: 'outer', geometry: [[9.82, 47.22]] }] },
        ]);
        expect(requests[0]?.url).toContain('https://overpass.test/api/interpreter?data=');
        expect(new Headers(requests[0]?.init?.headers).get('User-Agent')).toBe('test-agent');
    });

    it('retries when the server is busy', async () => {
        let calls = 0;
        const { source } = setup(async () => (++calls === 1 ? new Response(null, { status: 429 }) : Response.json({ elements: [] })));

        expect(await source.fetch(BBOX, SELECTORS)).toEqual([]);
        expect(calls).toBe(2);
    });

    it.each([
        ['an error status', async () => new Response('bad', { status: 400 })],
        ['a runtime error remark', async () => Response.json({ elements: [], remark: 'runtime error: Query timed out' })],
        ['an unexpected body', async () => Response.json({ foo: 1 })],
        ['a network error', async () => Promise.reject(new TypeError('fetch failed'))],
    ])('throws LayerUnavailableError on %s', async (_, respond) => {
        const { source } = setup(respond);

        await expect(source.fetch(BBOX, SELECTORS)).rejects.toBeInstanceOf(LayerUnavailableError);
    });
});
