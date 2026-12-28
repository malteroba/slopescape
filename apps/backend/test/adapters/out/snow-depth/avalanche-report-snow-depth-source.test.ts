import { describe, expect, it } from 'vitest';
import { gzipSync } from 'node:zlib';
import { AvalancheReportSnowDepthSource } from '@/adapters/out/snow-depth/avalanche-report-snow-depth-source';
import { BoundingBox } from '@/domain/bounding-box';
import type { SnowMeasurement } from '@/domain/snow-depth';
import { fakeJsonApi } from '~/fakes/fake-json-api';

const URL_START = 'https://static.avalanche.report/eaws_weather_stations/';
const BOX = BoundingBox.create(11, 47, 12, 48);
const station = (properties: object, coordinates: (number | null)[] = [11.75, 47.18, 2020]): object => ({
    id: '028f3167',
    geometry: { type: 'Point', coordinates },
    properties: { name: 'Lämmerbichlalm', operator: 'LWD Tirol', date: '2026-12-24T15:20:00.000Z', HS: 0.872, ...properties },
});
const COLLECTION = {
    type: 'FeatureCollection',
    features: [
        station({}),
        station({ operator: 'LWD Bozen' }, [11.5, 46.5, 2000]),
        station({ operator: 'LWD Bayern' }),
        station({ HS: undefined }),
        station({}, [11.75, 47.18]),
    ],
};

describe('AvalancheReportSnowDepthSource (FR-WEATHER-002)', () => {
    it.each([
        ['the compressed file', gzipSync(JSON.stringify(COLLECTION))],
        ['a file unpacked by fetch', Buffer.from(JSON.stringify(COLLECTION))],
    ])('reads the stations with an open licence from %s', async (_name, body) => {
        const read = (box: BoundingBox): Promise<SnowMeasurement[]> =>
            new AvalancheReportSnowDepthSource(fakeJsonApi({ [URL_START]: new Response(new Uint8Array(body)) }).options).readLatest(box);

        expect(await read(BOX)).toEqual([
            {
                stationId: '028f3167',
                station: 'Lämmerbichlalm',
                location: { lon: 11.75, lat: 47.18 },
                elevationM: 2020,
                depthCm: 87.2,
                measuredAt: new Date('2026-12-24T15:20:00Z'),
                provider: { name: 'LWD Tirol', url: 'https://lawine.tirol.gv.at/' },
            },
        ]);
        const southTyrol = await read(BoundingBox.create(11, 46, 12, 47));
        expect(southTyrol.map(({ provider }) => provider.name)).toEqual(['LWD Südtirol']);
    });

    it('takes the short name where the ids change from file to file', async () => {
        const features = [
            station({ operator: 'LWD Salzburg', shortName: 'OTST1' }),
            station({ operator: 'Land Steiermark LWD', shortName: 'TAUP1' }),
            station({ operator: 'LWD Salzburg' }),
            station({ shortName: 'TLAE2' }),
        ];
        const { options } = fakeJsonApi({ [URL_START]: Response.json({ type: 'FeatureCollection', features }) });
        const found = await new AvalancheReportSnowDepthSource(options).readLatest(BOX);
        expect(found.map(({ stationId }) => stationId)).toEqual(['OTST1', 'TAUP1', '028f3167']);
    });
});
