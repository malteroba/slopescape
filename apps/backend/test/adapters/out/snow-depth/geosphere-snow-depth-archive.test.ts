import { describe, expect, it } from 'vitest';
import { GeoSphereSnowDepthArchive } from '@/adapters/out/snow-depth/geosphere-snow-depth-archive';
import { BoundingBox } from '@/domain/bounding-box';
import type { SnowMeasurement } from '@/domain/snow-depth';
import { fakeJsonApi } from '~/fakes/fake-json-api';

const TAWES = 'https://dataset.api.hub.geosphere.at/v1/station/current/tawes-v1-10min/metadata';
const ARCHIVE = 'https://dataset.api.hub.geosphere.at/v1/station/historical/klima-v2-1d';
const AREA = BoundingBox.create(10, 47, 11, 48);

const tawes = { id: '11311', name: 'ST.ANTON/ARLBERG', lat: 47.13, lon: 10.27, altitude: 1304, is_active: true };
const station = (id: number, extra: object = {}): object => ({
    id,
    type: 'COMBINED',
    group_id: null,
    name: 'Sankt Anton',
    lat: 47.1301,
    lon: 10.2701,
    altitude: 1304,
    valid_to: '2100-12-31T00:00:00+00:00',
    ...extra,
});
const feature = (id: number, manual: (number | null)[], sensor: (number | null)[]): object => ({
    properties: { station: id, parameters: { sh_manu: { data: manual }, sh: { data: sensor } } },
});

async function read(
    stations: object[],
    features: object[],
    from = '2026-08-01',
    now = '2026-12-24T12:00:00Z'
): Promise<{ parts: SnowMeasurement[][]; urls: string[] }> {
    const { urls, options } = fakeJsonApi({
        [TAWES]: { stations: [tawes] },
        [`${ARCHIVE}/metadata`]: { stations },
        [`${ARCHIVE}?`]: { timestamps: ['2026-12-23T00:00+00:00', '2026-12-24T00:00+00:00'], features },
    });
    const archive = new GeoSphereSnowDepthArchive(options, () => Date.parse(now));
    const parts: SnowMeasurement[][] = [];
    for await (const part of archive.read(AREA, new Date(from))) parts.push(part);
    return { parts, urls };
}

describe('GeoSphereSnowDepthArchive (ADR-0055)', () => {
    it('gives the days of a station under the id of its current values', async () => {
        const { parts } = await read([station(5)], [feature(5, [12, null], [10, 15])]);
        const expected = {
            stationId: '11311',
            station: 'St.Anton/Arlberg',
            location: { lon: 10.27, lat: 47.13 },
            elevationM: 1304,
            provider: { name: 'GeoSphere Austria', url: 'https://data.hub.geosphere.at/' },
        };
        expect(parts).toEqual([
            [
                { ...expected, depthCm: 10, measuredAt: new Date('2026-12-23T06:00:00Z') },
                { ...expected, depthCm: 15, measuredAt: new Date('2026-12-24T06:00:00Z') },
            ],
        ]);
    });

    it('takes the observer before the sensor in past winters, in the current one only the sensor', async () => {
        const { parts } = await read([station(5)], [feature(5, [230, 235], [120, null])], '2025-08-01');
        expect(parts.map((part) => part.map(({ depthCm }) => depthCm))).toEqual([[230, 235], [120]]);
    });

    it('stays with the sensor in a winter collected by the server once it is a past one', async () => {
        const { parts } = await read([station(5)], [feature(5, [230, 235], [120, null])], '2026-08-01', '2027-08-01T12:00:00Z');
        expect(parts[0]!.map(({ depthCm }) => depthCm)).toEqual([120]);
    });

    it('takes the observer in the current winter where the sensor hardly measures', async () => {
        const { parts } = await read([station(5)], [feature(5, [230, 235], [null, null])]);
        expect(parts[0]!.map(({ depthCm }) => depthCm)).toEqual([230, 235]);
    });

    it('gives the id of a current station only to the nearest of two', async () => {
        const { parts } = await read(
            [station(5, { lat: 47.131 }), station(6)],
            [feature(5, [3, null], [null, null]), feature(6, [4, null], [null, null])]
        );
        expect(parts[0]!.map(({ stationId, depthCm }) => [stationId, depthCm])).toEqual([
            ['klima-5', 3],
            ['11311', 4],
        ]);
    });

    it('keeps stations without current values under an id of their own', async () => {
        const { parts } = await read(
            [station(7, { name: 'Galtür', lat: 47.2 }), station(8, { altitude: 1400 })],
            [feature(7, [3, null], [null, null]), feature(8, [4, null], [null, null])]
        );
        expect(parts[0]!.map(({ stationId, station: name, elevationM }) => [stationId, name, elevationM])).toEqual([
            ['klima-7', 'Galtür', 1304],
            ['klima-8', 'Sankt Anton', 1400],
        ]);
    });

    it('takes -1 as no snow and leaves out days without a value', async () => {
        const { parts } = await read([station(5)], [feature(5, [-1, null], [null, null])]);
        expect(parts[0]!.map(({ depthCm }) => depthCm)).toEqual([0]);
    });

    it('asks for a year at a time, up to today', async () => {
        const { urls } = await read([station(5)], [], '2025-08-01');
        const days = urls.slice(2).map((url) => [new URL(url).searchParams.get('start'), new URL(url).searchParams.get('end')]);
        expect(days).toEqual([
            ['2025-08-01', '2026-07-31'],
            ['2026-08-01', '2026-12-24'],
        ]);
    });

    it('leaves out parts of combined stations, closed ones and those elsewhere', async () => {
        const { parts, urls } = await read(
            [station(1, { group_id: 5 }), station(2, { valid_to: '2020-01-01T00:00:00+00:00' }), station(3, { lon: 16 })],
            []
        );
        expect(parts).toEqual([]);
        expect(urls).toHaveLength(2);
    });
});
