import { describe, expect, it } from 'vitest';
import type { FetchFn } from '@/adapters/out/http/retrying-fetch';
import { OpenSkiDataGeoJsonSource } from '@/adapters/out/openskidata/open-ski-data-geojson-source';
import { FakeBlobCache } from '~/fakes/fake-blob-cache';
import { FakeLogger } from '~/fakes/fake-logger';

const skiAreaLine = (id: string, extra: object = {}): string =>
    JSON.stringify({
        type: 'Feature',
        properties: {
            id,
            name: 'Damüls',
            status: 'operating',
            activities: ['downhill'],
            places: [{ iso3166_1Alpha2: 'AT', localized: { en: { country: 'Austria', region: 'Vorarlberg', locality: null } } }],
            sources: [{ type: 'openstreetmap', id: 'relation/6940815' }],
            viewportHint: { center: [9.88, 47.28], bearing: null, rotatedWidthMeters: 0, rotatedHeightMeters: 0 },
            ...extra,
        },
        geometry: { type: 'Point', coordinates: [9.88, 47.28] },
    });

const liftLine = (skiAreaId: string, extra: object = {}): string =>
    JSON.stringify({
        type: 'Feature',
        properties: {
            status: 'operating',
            name: 'Uga',
            ref: null,
            liftType: 'chair_lift',
            skiAreas: [{ properties: { id: skiAreaId } }],
            ...extra,
        },
        geometry: {
            type: 'LineString',
            coordinates: [
                [9.87, 47.27, 1500],
                [9.89, 47.29, 1900],
            ],
        },
    });

const runLine = (geometry: object, properties: object = {}): string =>
    JSON.stringify({
        type: 'Feature',
        properties: { status: 'operating', uses: ['downhill'], difficulty: 'easy', ref: '3', skiAreas: [], ...properties },
        geometry,
    });

const featureCollection = (lines: string[]): string => ['{"type": "FeatureCollection", "features":[', lines.join('\n,\n'), ']}'].join('\n');

interface FakeUpstream {
    fetchFn: FetchFn;
    requests: string[];
}

const fakeUpstream = (files: Record<string, string>, formatVersion = '16.0.0', finishedAt = '2026-01-01T00:00:00Z'): FakeUpstream => {
    const requests: string[] = [];
    const fetchFn: FetchFn = async (url) => {
        requests.push(url);
        if (url.endsWith('/metadata.json')) return Promise.resolve(Response.json({ formatVersion, run: { finishedAt } }));
        const file = /geojson\/(\w+)\.geojson$/.exec(url)?.[1];
        const body = file && files[file];
        return Promise.resolve(body === undefined ? new Response('', { status: 404 }) : new Response(body));
    };
    return { fetchFn, requests };
};

const collect = async <T>(iterable: AsyncIterable<T>): Promise<T[]> => {
    const items: T[] = [];
    for await (const item of iterable) items.push(item);
    return items;
};

const retry = { attempts: 1 };

describe('OpenSkiDataGeoJsonSource', () => {
    it('reads the build version and parses ski areas line by line', async () => {
        const { fetchFn } = fakeUpstream({ ski_areas: featureCollection([skiAreaLine('a'), skiAreaLine('b')]) });
        const source = new OpenSkiDataGeoJsonSource(new FakeBlobCache(), { fetchFn, retry, log: new FakeLogger() });

        const build = await source.latestBuild();
        const areas = await collect(source.skiAreas(build));

        expect(build.version).toBe('2026-01-01T00:00:00Z');
        expect(areas).toHaveLength(2);
        expect(areas[0]).toEqual({
            upstreamId: 'a',
            name: 'Damüls',
            status: 'operating',
            activities: ['downhill'],
            places: [{ countryCode: 'AT', countryName: 'Austria', region: 'Vorarlberg' }],
            sources: [{ type: 'openstreetmap', id: 'relation/6940815' }],
            geometryExtent: { minLon: 9.88, minLat: 47.28, maxLon: 9.88, maxLat: 47.28 },
        });
    });

    it('keeps the run convention', async () => {
        const { fetchFn } = fakeUpstream({
            ski_areas: featureCollection([skiAreaLine('a', { runConvention: 'japan' }), skiAreaLine('b', { runConvention: null })]),
        });
        const source = new OpenSkiDataGeoJsonSource(new FakeBlobCache(), { fetchFn, retry, log: new FakeLogger() });

        const areas = await collect(source.skiAreas(await source.latestBuild()));

        expect(areas.map((area) => area.runConvention)).toEqual(['japan', undefined]);
    });

    it('keeps the first valid website', async () => {
        const { fetchFn } = fakeUpstream({
            ski_areas: featureCollection([
                skiAreaLine('a', { websites: ['no website', 'damuels.at'] }),
                skiAreaLine('b', { websites: ['hhttps://broken.example/'] }),
            ]),
        });
        const source = new OpenSkiDataGeoJsonSource(new FakeBlobCache(), { fetchFn, retry, log: new FakeLogger() });

        const areas = await collect(source.skiAreas(await source.latestBuild()));

        expect(areas.map((area) => area.website)).toEqual(['https://damuels.at/', undefined]);
    });

    it('keeps a valid viewport hint', async () => {
        const hint = { center: [9.88, 47.28], bearing: 10, rotatedWidthMeters: 3000, rotatedHeightMeters: 2000 };
        const { fetchFn } = fakeUpstream({ ski_areas: featureCollection([skiAreaLine('a', { viewportHint: hint })]) });
        const source = new OpenSkiDataGeoJsonSource(new FakeBlobCache(), { fetchFn, retry, log: new FakeLogger() });

        const [area] = await collect(source.skiAreas(await source.latestBuild()));

        expect(area?.viewportHint).toEqual({ center: { lon: 9.88, lat: 47.28 }, bearingDeg: 10, widthM: 3000, heightM: 2000 });
    });

    it('keeps the downhill run lengths by difficulty and the elevation range of the statistics (FR-SEARCH-013)', async () => {
        const statistics = {
            minElevation: 1627.6,
            maxElevation: 2296.9,
            lifts: { byType: {} },
            runs: {
                byActivity: {
                    downhill: {
                        byDifficulty: { easy: { count: 153, lengthInKm: 40.4 }, other: { lengthInKm: 16.6 }, expert: { lengthInKm: 0 } },
                    },
                    nordic: { byDifficulty: { easy: { lengthInKm: 5 } } },
                },
            },
        };
        const { fetchFn } = fakeUpstream({
            ski_areas: featureCollection([
                skiAreaLine('a', { statistics }),
                skiAreaLine('b', { statistics: { runs: { byActivity: {} } } }),
                skiAreaLine('c', { statistics: { minElevation: 900, maxElevation: null } }),
            ]),
        });
        const source = new OpenSkiDataGeoJsonSource(new FakeBlobCache(), { fetchFn, retry, log: new FakeLogger() });

        const areas = await collect(source.skiAreas(await source.latestBuild()));

        expect(areas.map((area) => area.statistics)).toEqual([
            { runLengthKm: { easy: 40.4, other: 16.6 }, minElevationM: 1627.6, maxElevationM: 2296.9 },
            undefined,
            undefined,
        ]);
    });

    describe('with a slow download', () => {
        /** Sends the body in small chunks, `delayMs` apart, until the request is aborted. */
        const slowly =
            (fetchFn: FetchFn, delayMs: number): FetchFn =>
            async (url, init) => {
                const response = await fetchFn(url, init);
                if (url.endsWith('/metadata.json')) return response;
                const bytes = new Uint8Array(await response.arrayBuffer());
                const size = Math.ceil(bytes.length / 8);
                let offset = 0;
                const body = new ReadableStream<Uint8Array>({
                    async pull(controller): Promise<void> {
                        await new Promise((resolve) => setTimeout(resolve, delayMs));
                        if (init?.signal?.aborted) return controller.error(init.signal.reason);
                        controller.enqueue(bytes.slice(offset, (offset += size)));
                        if (offset >= bytes.length) controller.close();
                    },
                });
                return new Response(body);
            };
        const sourceWith = (delayMs: number, downloadTimeoutMs: number): OpenSkiDataGeoJsonSource => {
            const { fetchFn } = fakeUpstream({ lifts: featureCollection([liftLine('a')]) });
            return new OpenSkiDataGeoJsonSource(new FakeBlobCache(), {
                fetchFn: slowly(fetchFn, delayMs),
                retry,
                downloadTimeoutMs,
                log: new FakeLogger(),
            });
        };

        it('finishes as long as data arrives, even beyond the timeout', async () => {
            const source = sourceWith(60, 300);

            expect(await collect(source.lifts(await source.latestBuild()))).toHaveLength(1);
        });

        it('aborts when no data arrives any more', async () => {
            const source = sourceWith(400, 50);

            await expect(collect(source.lifts(await source.latestBuild()))).rejects.toThrow('no data received for 50 ms');
        });
    });

    it('parses lifts with their line and its elevations', async () => {
        const { fetchFn } = fakeUpstream({ lifts: featureCollection([liftLine('a')]) });
        const source = new OpenSkiDataGeoJsonSource(new FakeBlobCache(), { fetchFn, retry, log: new FakeLogger() });

        const lifts = await collect(source.lifts(await source.latestBuild()));

        expect(lifts).toEqual([
            {
                status: 'operating',
                skiAreaIds: ['a'],
                name: 'Uga',
                liftType: 'chair_lift',
                isArea: false,
                lines: [
                    [
                        { lon: 9.87, lat: 47.27, elevationM: 1500 },
                        { lon: 9.89, lat: 47.29, elevationM: 1900 },
                    ],
                ],
            },
        ]);
    });

    it('turns run geometries into lines and polygon rings into outlines', async () => {
        const square = [
            [0, 0],
            [1, 0],
            [1, 1],
            [0, 0],
        ];
        const { fetchFn } = fakeUpstream({
            runs: featureCollection([
                runLine({ type: 'MultiLineString', coordinates: [square.slice(0, 2), square.slice(2)] }),
                runLine({ type: 'MultiPolygon', coordinates: [[square], [square, square]] }),
                runLine({ type: 'Point', coordinates: [0, 0] }),
            ]),
        });
        const source = new OpenSkiDataGeoJsonSource(new FakeBlobCache(), { fetchFn, retry, log: new FakeLogger() });

        const [lines, polygons, point] = await collect(source.runs(await source.latestBuild()));

        expect(lines).toMatchObject({ uses: ['downhill'], difficulty: 'easy', ref: '3', isArea: false });
        expect(lines!.lines).toHaveLength(2);
        expect(polygons!.isArea).toBe(true);
        expect(polygons!.lines).toHaveLength(3);
        expect(polygons!.lines[0]).toHaveLength(4);
        expect(point!.lines).toEqual([]);
    });
    it('keeps the mapped details of lifts and runs (FR-FEAT-008)', async () => {
        const line = {
            type: 'LineString',
            coordinates: [
                [9.87, 47.27],
                [9.88, 47.28],
            ],
        };
        const { fetchFn } = fakeUpstream({
            lifts: featureCollection([
                liftLine('a', { capacity: 2400, occupancy: 6, duration: 270, heating: false, bubble: null, detachable: true }),
                liftLine('a', { capacity: null, occupancy: null, duration: null }),
            ]),
            runs: featureCollection([runLine(line, { grooming: 'classic', lit: true }), runLine(line, { grooming: null, lit: null })]),
        });
        const source = new OpenSkiDataGeoJsonSource(new FakeBlobCache(), { fetchFn, retry, log: new FakeLogger() });
        const build = await source.latestBuild();

        const lifts = await collect(source.lifts(build));
        const runs = await collect(source.runs(build));

        expect(lifts.map((lift) => lift.details)).toEqual([
            { capacity: 2400, occupancy: 6, durationS: 270, heating: false, detachable: true },
            undefined,
        ]);
        expect(runs.map((run) => run.details)).toEqual([{ grooming: 'classic', lit: true }, undefined]);
    });

    it('keeps the tunnel flag of lifts and runs only when true', async () => {
        const line = {
            type: 'LineString',
            coordinates: [
                [9.87, 47.27],
                [9.88, 47.28],
            ],
        };
        const { fetchFn } = fakeUpstream({
            lifts: featureCollection([liftLine('a', { tunnel: true }), liftLine('a', { tunnel: false }), liftLine('a', { tunnel: null })]),
            runs: featureCollection([runLine(line, { tunnel: true }), runLine(line, { tunnel: false }), runLine(line, { tunnel: null })]),
        });
        const source = new OpenSkiDataGeoJsonSource(new FakeBlobCache(), { fetchFn, retry, log: new FakeLogger() });

        const build = await source.latestBuild();
        const lifts = await collect(source.lifts(build));
        const runs = await collect(source.runs(build));

        expect(lifts.map((lift) => lift.tunnel)).toEqual([true, undefined, undefined]);
        expect(runs.map((run) => run.tunnel)).toEqual([true, undefined, undefined]);
    });

    it('downloads each file only once per build', async () => {
        const cache = new FakeBlobCache();
        const files = { ski_areas: featureCollection([skiAreaLine('a')]) };
        const first = fakeUpstream(files);
        const source = new OpenSkiDataGeoJsonSource(cache, { fetchFn: first.fetchFn, retry, log: new FakeLogger() });
        const build = await source.latestBuild();
        await collect(source.skiAreas(build));

        const second = fakeUpstream(files);
        const restarted = new OpenSkiDataGeoJsonSource(cache, { fetchFn: second.fetchFn, retry, log: new FakeLogger() });
        await collect(restarted.skiAreas(build));
        await collect(restarted.skiAreas({ version: 'next' }));

        expect(first.requests.filter((url) => url.includes('geojson'))).toHaveLength(1);
        expect(second.requests.filter((url) => url.includes('geojson'))).toHaveLength(1);
        expect(await (await cache.get('openskidata/ski_areas.version'))?.text()).toBe('next');
    });

    it('rejects an unsupported format version', async () => {
        const { fetchFn } = fakeUpstream({}, '17.0.0');

        await expect(
            new OpenSkiDataGeoJsonSource(new FakeBlobCache(), { fetchFn, retry, log: new FakeLogger() }).latestBuild()
        ).rejects.toThrow('Unsupported');
    });

    it('rejects a file with too many invalid features', async () => {
        const invalid = JSON.stringify({ type: 'Feature', properties: { name: 'no id' } });
        const { fetchFn } = fakeUpstream({ ski_areas: featureCollection([skiAreaLine('a'), invalid]) });
        const source = new OpenSkiDataGeoJsonSource(new FakeBlobCache(), { fetchFn, retry, log: new FakeLogger() });

        await expect(collect(source.skiAreas(await source.latestBuild()))).rejects.toThrow('1 of 2 features are invalid');
    });

    it('rejects a failed download', async () => {
        const { fetchFn } = fakeUpstream({});
        const source = new OpenSkiDataGeoJsonSource(new FakeBlobCache(), { fetchFn, retry, log: new FakeLogger() });

        await expect(collect(source.runs(await source.latestBuild()))).rejects.toThrow('HTTP 404');
    });
});
