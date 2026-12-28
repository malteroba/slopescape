import { describe, expect, it } from 'vitest';
import { GeoSphereSnowDepthSource } from '@/adapters/out/snow-depth/geosphere-snow-depth-source';
import { BoundingBox } from '@/domain/bounding-box';
import { fakeJsonApi } from '~/fakes/fake-json-api';

const API = 'https://dataset.api.hub.geosphere.at/v1/station/current/tawes-v1-10min';
const station = (id: string, extra: object = {}): object => ({
    id,
    name: 'ST.ANTON/ARLBERG',
    lat: 47.13,
    lon: 10.27,
    altitude: 1304,
    is_active: true,
    ...extra,
});
const feature = (id: string, data: (number | null)[]): object => ({ properties: { station: id, parameters: { SCHNEE: { data } } } });

describe('GeoSphereSnowDepthSource (FR-WEATHER-002)', () => {
    it('reads all active stations at once and gives those in the box', async () => {
        const { urls, options } = fakeJsonApi({
            [`${API}/metadata`]: {
                stations: [station('1'), station('2'), station('3', { is_active: false }), station('4', { lon: 16 })],
            },
            [`${API}?`]: {
                timestamps: ['2026-12-24T16:40+00:00'],
                features: [feature('1', [12]), feature('2', [null]), feature('4', [30])],
            },
        });

        expect(await new GeoSphereSnowDepthSource(options).readLatest(BoundingBox.create(10, 47, 11, 48))).toEqual([
            {
                stationId: '1',
                station: 'St.Anton/Arlberg',
                location: { lon: 10.27, lat: 47.13 },
                elevationM: 1304,
                depthCm: 12,
                measuredAt: new Date('2026-12-24T16:40:00Z'),
                provider: { name: 'GeoSphere Austria', url: 'https://data.hub.geosphere.at/' },
            },
        ]);
        expect(new URL(urls[1]!).searchParams.get('station_ids')).toBe('1,2,4');
    });

    it('asks for no measurements without a station', async () => {
        const { urls, options } = fakeJsonApi({ [`${API}/metadata`]: { stations: [] } });
        expect(await new GeoSphereSnowDepthSource(options).readLatest(BoundingBox.create(10, 47, 11, 48))).toEqual([]);
        expect(urls).toHaveLength(1);
    });
});
