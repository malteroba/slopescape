import { describe, expect, it } from 'vitest';
import { SlfSnowDepthSource } from '@/adapters/out/snow-depth/slf-snow-depth-source';
import { BoundingBox } from '@/domain/bounding-box';
import { fakeJsonApi } from '~/fakes/fake-json-api';

const API = 'https://measurement-api.slf.ch/public/api';
const BOX = BoundingBox.create(9.7, 46.7, 9.9, 46.9);
const station = (code: string, extra: object = {}): object => ({ code, label: code, lon: 9.81, lat: 46.83, elevation: 2536, ...extra });

describe('SlfSnowDepthSource (FR-WEATHER-002)', () => {
    it('reads all stations at once and gives those in the box', async () => {
        const { urls, options } = fakeJsonApi({
            [`${API}/imis/stations`]: [
                station('WFJ2', { label: 'Weissfluhjoch', type: 'SNOW_FLAT' }),
                station('WFJ1', { type: 'WIND' }),
                station('ZER2', { lon: 7.7, type: 'SNOW_FLAT' }),
            ],
            [`${API}/study-plot/stations`]: [station('5DF0'), station('5KU0')],
            [`${API}/imis/measurements`]: [
                { station_code: 'WFJ2', measure_date: '2026-12-24T14:30:00Z', HS: 96.4 },
                { station_code: 'WFJ2', measure_date: '2026-12-24T14:00:00Z', HS: 97 },
                { station_code: 'WFJ2', measure_date: '2026-12-24T15:00:00Z', HS: null },
            ],
            // some listed stations, here 5KU0, do not report
            [`${API}/study-plot/measurements`]: [{ station_code: '5DF0', measure_date: '2026-12-24T06:00:00Z', HS: 54 }],
        });
        const source = new SlfSnowDepthSource(options);

        const measurements = await source.readLatest(BOX);

        expect(measurements).toHaveLength(2);
        expect(measurements[0]).toEqual({
            stationId: 'WFJ2',
            station: 'Weissfluhjoch',
            location: { lon: 9.81, lat: 46.83 },
            elevationM: 2536,
            depthCm: 96.4,
            measuredAt: new Date('2026-12-24T14:30:00Z'),
            provider: { name: 'SLF', url: 'https://www.slf.ch/' },
        });
        expect(urls).toHaveLength(4);
        // the stations are kept
        await source.readLatest(BOX);
        expect(urls).toHaveLength(6);
    });

    it('fails if the measurements are not available', async () => {
        const { options } = fakeJsonApi({ [`${API}/imis/stations`]: [station('WFJ2')], [`${API}/study-plot/stations`]: [] });
        await expect(new SlfSnowDepthSource(options).readLatest(BOX)).rejects.toThrow('slf answered HTTP 404');
    });
});
