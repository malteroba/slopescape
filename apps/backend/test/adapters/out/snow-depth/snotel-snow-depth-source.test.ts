import { describe, expect, it } from 'vitest';
import { SnotelSnowDepthSource } from '@/adapters/out/snow-depth/snotel-snow-depth-source';
import { BoundingBox } from '@/domain/bounding-box';
import { fakeJsonApi } from '~/fakes/fake-json-api';

const API = 'https://wcc.sc.egov.usda.gov/awdbRestApi/services/v1';
const station = (stationTriplet: string, longitude: number): object => ({
    stationTriplet,
    name: 'Vail Mountain',
    elevation: 10290,
    latitude: 39.62,
    longitude,
    dataTimeZone: -8,
});

describe('SnotelSnowDepthSource (FR-WEATHER-002)', () => {
    it('converts feet, inches and the time of the station', async () => {
        const { urls, options } = fakeJsonApi({
            [`${API}/stations`]: [station('842:CO:SNTL', -106.38), station('1:CO:SNTL', -108)],
            [`${API}/data`]: [
                {
                    stationTriplet: '842:CO:SNTL',
                    data: [
                        {
                            values: [
                                { date: '2026-12-24 07:00', value: 18 },
                                { date: '2026-12-24 08:00', value: 17 },
                                { date: '2026-12-24 09:00', value: null },
                            ],
                        },
                    ],
                },
            ],
        });
        const source = new SnotelSnowDepthSource({ ...options, now: () => Date.parse('2026-12-24T16:40:00Z') });

        const [found, ...others] = await source.readLatest(BoundingBox.create(-106.5, 39.5, -106.2, 39.7));

        expect(others).toEqual([]);
        expect(found).toMatchObject({ stationId: '842:CO:SNTL', station: 'Vail Mountain', measuredAt: new Date('2026-12-24T16:00:00Z') });
        expect(found!.elevationM).toBeCloseTo(3136.4, 1);
        expect(found!.depthCm).toBeCloseTo(43.2, 1);
        expect(Object.fromEntries(new URL(urls[1]!).searchParams)).toMatchObject({
            stationTriplets: '842:CO:SNTL',
            beginDate: '2026-12-23 16:00',
            endDate: '2026-12-24 16:00',
        });
    });

    it('asks for many stations in several requests', async () => {
        const { urls, options } = fakeJsonApi({
            [`${API}/stations`]: Array.from({ length: 150 }, (_, i) => station(`${i}:CO:SNTL`, -106)),
            [`${API}/data`]: [],
        });
        await new SnotelSnowDepthSource(options).readLatest({ contains: () => true });
        expect(urls.slice(1).map((url) => new URL(url).searchParams.get('stationTriplets')!.split(',').length)).toEqual([100, 50]);
    });
});
