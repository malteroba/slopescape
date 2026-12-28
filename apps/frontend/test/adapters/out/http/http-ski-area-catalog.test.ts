import { describe, expect, it } from 'vitest';
import { PROBLEM_CONTENT_TYPE, type SkiAreaListItemDto, type SkiAreaSearchResultDto } from '@slopescape/contracts';
import { HttpSkiAreaCatalog } from '@/adapters/out/http/http-ski-area-catalog';
import type { FetchFn } from '@/adapters/out/http/http-support';

const result: SkiAreaSearchResultDto = {
    catalogVersion: 'v1',
    items: [
        {
            id: 'osm-relation-6940815',
            name: 'Damüls',
            countryCode: 'AT',
            country: 'Austria',
            region: 'Vorarlberg',
            otherPlaces: [{ countryCode: 'DE', country: 'Germany', region: 'Bavaria' }],
            activities: ['downhill'],
            runConvention: 'europe',
            bbox: { minLon: 9.8, minLat: 47.2, maxLon: 9.9, maxLat: 47.3 },
            isExcerpt: false,
            liftCount: 31,
            statistics: { runLengthKm: { easy: 12.5, other: 1 }, minElevationM: 1430, maxElevationM: 2050 },
            website: 'https://www.damuels.travel/',
        },
    ],
};

const problem = (status: number, detail: string): Response =>
    new Response(JSON.stringify({ type: 'x', title: 'Error', status, detail }), {
        status,
        headers: { 'content-type': PROBLEM_CONTENT_TYPE },
    });

describe('HttpSkiAreaCatalog', () => {
    it('queries the search endpoint and maps the items', async () => {
        const requests: { url: string; signal: AbortSignal | null | undefined }[] = [];
        const fetchFn: FetchFn = async (url, init) => {
            requests.push({ url, signal: init?.signal });
            return Response.json(result);
        };
        const signal = new AbortController().signal;

        const areas = await new HttpSkiAreaCatalog('http://api.test', fetchFn).search('damüls', 10, signal);

        expect(requests).toEqual([{ url: 'http://api.test/api/v1/ski-areas?q=dam%C3%BCls&limit=10', signal }]);
        expect(areas).toEqual([{ ...result.items[0] }]);
    });

    it('explains a catalog that is not ready yet', async () => {
        const catalog = new HttpSkiAreaCatalog('', async () => problem(503, 'Catalog not ready'));

        await expect(catalog.search('damüls', 10)).rejects.toThrow('not ready yet');
    });

    it('turns other problems into errors', async () => {
        const catalog = new HttpSkiAreaCatalog('', async () => problem(400, 'q too short'));

        await expect(catalog.search('d', 10)).rejects.toThrow('q too short');
    });

    it('lists the ski areas (FR-SEARCH-015)', async () => {
        const urls: string[] = [];
        const item = { id: 'osm-way-1', name: 'Lift', countryCode: 'AT', country: 'Austria', liftCount: 1, website: 'https://a.at/' };
        const dto: SkiAreaListItemDto = {
            ...item,
            location: [11.5, 47.2],
            snowReliability: { snowDaysPercent: 73, monthsPercent: [50, 80, 90, 72], elevationM: 1500 },
        };
        const catalog = new HttpSkiAreaCatalog('', async (url) => {
            urls.push(url);
            return Response.json({ items: [dto], catalogVersion: 'v1' });
        });

        await expect(catalog.list()).resolves.toEqual([
            { ...item, location: { lon: 11.5, lat: 47.2 }, snowReliability: { snowDaysPercent: 73 } },
        ]);
        expect(urls).toEqual(['/api/v1/ski-areas/list']);
        await expect(new HttpSkiAreaCatalog('', async () => problem(503, 'x')).list()).rejects.toThrow('not ready yet');
        await expect(new HttpSkiAreaCatalog('', async () => problem(500, 'broken')).list()).rejects.toThrow('broken');
    });

    it('fetches a single ski area by id', async () => {
        const urls: string[] = [];
        const catalog = new HttpSkiAreaCatalog('http://api.test', async (url) => {
            urls.push(url);
            return Response.json(result.items[0]);
        });

        await expect(catalog.get('osm-relation-6940815')).resolves.toEqual(result.items[0]);
        expect(urls).toEqual(['http://api.test/api/v1/ski-areas/osm-relation-6940815']);
    });

    it('reports unknown and not yet available ski areas', async () => {
        await expect(new HttpSkiAreaCatalog('', async () => problem(404, 'nope')).get('x/y')).rejects.toThrow('Ski area "x/y" not found.');
        await expect(new HttpSkiAreaCatalog('', async () => problem(503, 'Catalog not ready')).get('x')).rejects.toThrow('not ready yet');
    });
});
