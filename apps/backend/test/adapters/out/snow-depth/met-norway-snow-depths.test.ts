import { describe, expect, it } from 'vitest';
import { MetNorwaySnowDepthArchive } from '@/adapters/out/snow-depth/met-norway-snow-depth-archive';
import { MetNorwaySnowDepthSource } from '@/adapters/out/snow-depth/met-norway-snow-depth-source';
import { BoundingBox } from '@/domain/bounding-box';
import type { SnowMeasurement } from '@/domain/snow-depth';
import { fakeJsonApi } from '~/fakes/fake-json-api';

const API = 'https://frost.met.no';
const BOX = BoundingBox.create(8, 60, 11, 62);
const HEMSEDAL = { id: 'SN24960', name: 'HEMSEDAL II', geometry: { coordinates: [8.55, 60.86] }, masl: 604 };
const OSLO = { ...HEMSEDAL, id: 'SN18700', geometry: { coordinates: [10.72, 59.94] } };
const HEMSEDAL_VALUE = {
    stationId: 'SN24960',
    station: 'Hemsedal II',
    location: { lon: 8.55, lat: 60.86 },
    elevationM: 604,
    provider: { name: 'MET Norway', url: 'https://www.met.no/' },
};

const day = (date: string, value: number, sourceId = 'SN24960:0'): unknown => ({
    sourceId,
    referenceTime: `${date}T00:00:00.000Z`,
    observations: [{ elementId: 'surface_snow_thickness', value, unit: 'cm', timeOffset: 'PT6H', timeResolution: 'P1D', qualityCode: 0 }],
});

interface Setup {
    urls: string[];
    authorizations: Set<string | null>;
    options: ConstructorParameters<typeof MetNorwaySnowDepthArchive>[0];
}

function setup(answers: Record<string, unknown>): Setup {
    const { urls, options } = fakeJsonApi(answers);
    const authorizations = new Set<string | null>();
    const fetchFn = (url: string, init?: RequestInit): Promise<Response> => {
        authorizations.add(new Headers(init?.headers).get('Authorization'));
        return options.fetchFn(url);
    };
    return { urls, authorizations, options: { ...options, fetchFn, clientId: 'my-id', now: () => Date.parse('2026-12-29T11:00:00Z') } };
}

async function readArchive(answers: Record<string, unknown>): Promise<{ values: SnowMeasurement[]; urls: URL[] }> {
    const { urls, options } = setup(answers);
    const values: SnowMeasurement[] = [];
    for await (const part of new MetNorwaySnowDepthArchive(options).read(BOX, new Date('2016-08-01'))) values.push(...part);
    return { values, urls: urls.map((url) => new URL(url)) };
}

describe('MetNorwaySnowDepthSource (FR-WEATHER-002)', () => {
    it('reads the latest snow depths in the box at once, with the client ID as the user', async () => {
        const { urls, authorizations, options } = setup({
            [`${API}/sources/`]: { data: [HEMSEDAL, OSLO, { id: 'SN1', name: 'WITHOUT PLACE' }] },
            [`${API}/observations/`]: { data: [day('2026-12-29', 42)] },
        });

        expect(await new MetNorwaySnowDepthSource(options).readLatest(BOX)).toEqual([
            { ...HEMSEDAL_VALUE, depthCm: 42, measuredAt: new Date('2026-12-29T06:00:00Z') },
        ]);
        expect(urls).toHaveLength(2);
        expect(Object.fromEntries(new URL(urls[1]!).searchParams)).toMatchObject({ sources: 'SN24960', referencetime: 'latest' });
        expect([...authorizations]).toEqual([`Basic ${btoa('my-id:')}`]);
    });

    it('has no values if none are found, which the service answers with an error', async () => {
        const { options } = setup({
            [`${API}/sources/`]: { data: [HEMSEDAL] },
            [`${API}/observations/`]: new Response('', { status: 412 }),
        });
        expect(await new MetNorwaySnowDepthSource(options).readLatest(BOX)).toEqual([]);
    });
});

describe('MetNorwaySnowDepthArchive (ADR-0055)', () => {
    it('knows the numbers for no snow and for a depth that could not be measured', async () => {
        const { values } = await readArchive({
            [`${API}/sources/`]: { data: [HEMSEDAL] },
            [`${API}/observations/`]: { data: [day('2016-10-01', -1), day('2016-10-02', -3), day('2016-10-03', 0), day('2016-10-04', 7)] },
        });
        expect(values.map(({ measuredAt, depthCm }) => [measuredAt.toISOString(), depthCm])).toEqual([
            ['2016-10-01T06:00:00.000Z', 0],
            ['2016-10-03T06:00:00.000Z', 0],
            ['2016-10-04T06:00:00.000Z', 7],
        ]);
    });

    it('asks for ten stations at a time, also closed ones, up to today', async () => {
        const stations = Array.from({ length: 11 }, (_, i) => ({ ...HEMSEDAL, id: `SN${i}` }));
        const { urls } = await readArchive({ [`${API}/sources/`]: { data: stations }, [`${API}/observations/`]: { data: [] } });
        expect(urls[0]!.searchParams.get('validtime')).toBe('2016-08-01/now');
        expect(urls.slice(1).map(({ searchParams }) => searchParams.get('sources')!.split(',').length)).toEqual([10, 1]);
        expect(urls[1]!.searchParams.get('referencetime')).toBe('2016-08-01/2026-12-30');
    });

    it('follows an answer in several parts', async () => {
        const { values } = await readArchive({
            [`${API}/sources/`]: { data: [HEMSEDAL] },
            [`${API}/observations/`]: { data: [day('2016-10-04', 7)], nextLink: `${API}/observations/v0.jsonld?offset=1` },
            [`${API}/observations/v0.jsonld?offset=1`]: { data: [day('2016-10-05', 8)] },
        });
        expect(values.map(({ depthCm }) => depthCm)).toEqual([7, 8]);
    });

    it('does not send the client ID to another host', async () => {
        const answers = {
            [`${API}/sources/`]: { data: [HEMSEDAL] },
            [`${API}/observations/`]: { data: [day('2016-10-04', 7)], nextLink: 'https://other.example/' },
        };
        await expect(readArchive(answers)).rejects.toThrow('Unexpected link');
    });
});
