import { describe, expect, it } from 'vitest';
import { SlfSnowDepthSource } from '@/adapters/out/slf/slf-snow-depth-source';
import { BoundingBox } from '@/domain/bounding-box';
import { fakeJsonApi } from '~/fakes/fake-json-api';

const API = 'https://measurement-api.slf.ch/public/api';
const BOX = BoundingBox.create(9.7, 46.7, 9.9, 46.9);
const station = (code: string, extra: object = {}): object => ({ code, label: code, lon: 9.81, lat: 46.83, elevation: 2536, ...extra });

describe('SlfSnowDepthSource (FR-WEATHER-002)', () => {
    it('reads the latest snow depth of the stations in the box', async () => {
        const { urls, options } = fakeJsonApi({
            [`${API}/imis/stations`]: [
                station('WFJ2', { label: 'Weissfluhjoch', type: 'SNOW_FLAT' }),
                station('WFJ1', { type: 'WIND' }),
                station('ZER2', { lon: 7.7, type: 'SNOW_FLAT' }),
            ],
            [`${API}/study-plot/stations`]: [station('5DF0'), station('5KU0')],
            [`${API}/imis/station/WFJ2/measurements`]: [
                { station_code: 'WFJ2', measure_date: '2026-12-24T14:30:00Z', HS: 96.4 },
                { station_code: 'WFJ2', measure_date: '2026-12-24T14:00:00Z', HS: 97 },
                { station_code: 'WFJ2', measure_date: '2026-12-24T15:00:00Z', HS: null },
            ],
            // 5KU0 answers 404, as some listed stations do
            [`${API}/study-plot/station/5DF0/measurements`]: [{ measure_date: '2026-12-24T06:00:00Z', HS: 54 }],
        });
        const source = new SlfSnowDepthSource(options);

        const measurements = await source.readLatest(BOX);

        expect(measurements).toHaveLength(2);
        expect(measurements[0]).toEqual({
            station: 'Weissfluhjoch',
            location: { lon: 9.81, lat: 46.83 },
            elevationM: 2536,
            depthCm: 96.4,
            measuredAt: new Date('2026-12-24T14:30:00Z'),
            provider: { name: 'SLF', url: 'https://www.slf.ch/' },
        });
        await source.readLatest(BOX);
        expect(urls.filter((url) => url.endsWith('/stations'))).toHaveLength(2);
    });

    it('fails if no station answers', async () => {
        const { options } = fakeJsonApi({ [`${API}/imis/stations`]: [station('WFJ2')], [`${API}/study-plot/stations`]: [] });
        await expect(new SlfSnowDepthSource(options).readLatest(BOX)).rejects.toThrow('slf answered HTTP 404');
    });
});
