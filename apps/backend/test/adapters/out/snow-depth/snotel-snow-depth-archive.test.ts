import { describe, expect, it } from 'vitest';
import { SnotelSnowDepthArchive } from '@/adapters/out/snow-depth/snotel-snow-depth-archive';
import { BoundingBox } from '@/domain/bounding-box';
import type { SnowMeasurement } from '@/domain/snow-depth';
import { fakeJsonApi } from '~/fakes/fake-json-api';

const API = 'https://wcc.sc.egov.usda.gov/awdbRestApi/services/v1';
const VAIL = '842:CO:SNTL';
const station = (stationTriplet: string, longitude = -106.38): object => ({
    stationTriplet,
    name: 'Vail Mountain',
    elevation: 10290,
    latitude: 39.62,
    longitude,
    dataTimeZone: -8,
});

async function read(stations: object[], data: object[]): Promise<{ values: SnowMeasurement[]; queries: Record<string, string>[] }> {
    const { urls, options } = fakeJsonApi({ [`${API}/stations`]: stations, [`${API}/data`]: data });
    const archive = new SnotelSnowDepthArchive({ ...options, now: () => Date.parse('2026-12-28T16:40:00Z') });
    const values: SnowMeasurement[] = [];
    for await (const part of archive.read(BoundingBox.create(-106.5, 39.5, -106.2, 39.7), new Date('2016-08-01'))) values.push(...part);
    return { values, queries: urls.map((url) => Object.fromEntries(new URL(url).searchParams)) };
}

describe('SnotelSnowDepthArchive (ADR-0055)', () => {
    it('gives the depth at midnight in the time of the station, without days that have no value', async () => {
        const values2017 = [
            { date: '2017-01-01', value: 18 },
            { date: '2017-01-02', value: null },
            { date: '2017-01-03', value: 0 },
        ];
        const { values, queries } = await read(
            [station(VAIL), station('1:CO:SNTL', -108)],
            [{ stationTriplet: VAIL, data: [{ values: values2017 }] }]
        );
        expect(values.map(({ measuredAt }) => measuredAt.toISOString())).toEqual(['2017-01-01T08:00:00.000Z', '2017-01-03T08:00:00.000Z']);
        expect(values[0]).toMatchObject({ stationId: VAIL, station: 'Vail Mountain', provider: { name: 'USDA NRCS SNOTEL' } });
        expect(values[0]!.elevationM).toBeCloseTo(3136.4, 1);
        expect(values[0]!.depthCm).toBeCloseTo(45.7, 1);
        expect(queries).toMatchObject([
            { activeOnly: 'false' },
            { stationTriplets: VAIL, duration: 'DAILY', beginDate: '2016-08-01', endDate: '2026-12-28', periodRef: 'START' },
        ]);
    });

    it('asks for ten stations at a time', async () => {
        const stations = Array.from({ length: 12 }, (_, i) => station(`${i}:CO:SNTL`));
        const { queries } = await read(stations, []);
        expect(queries.slice(1).map(({ stationTriplets }) => stationTriplets!.split(',').length)).toEqual([10, 2]);
    });
});
