import { describe, expect, it } from 'vitest';
import { MeteoSwissSnowDepthSource } from '@/adapters/out/snow-depth/meteoswiss-snow-depth-source';
import { BoundingBox } from '@/domain/bounding-box';
import { fakeJsonApi } from '~/fakes/fake-json-api';

const API = 'https://data.geo.admin.ch/ch.meteoschweiz.ogd-smn';
const csv = (...lines: string[]): Response => new Response(new Uint8Array(Buffer.from(lines.join('\n'), 'latin1')));

describe('MeteoSwissSnowDepthSource (FR-WEATHER-002)', () => {
    it('reads the last hour with a snow depth of the stations that measure it', async () => {
        const { urls, options } = fakeJsonApi({
            [`${API}/ogd-smn_meta_stations.csv`]: csv(
                'station_abbr;station_name;station_height_masl;station_coordinates_wgs84_lat;station_coordinates_wgs84_lon',
                'GRC;Grächen;1605.0;46.195;7.837',
                'ZER;Zermatt;1638.0;46.029;7.753',
                'DAV;Davos;1594.0;46.813;9.843'
            ),
            [`${API}/ogd-smn_meta_datainventory.csv`]: csv(
                'station_abbr;parameter_shortname;data_since;data_till',
                'GRC;htoauths;20.12.2022 11:00;',
                'ZER;htoauths;20.12.2022 11:00;01.01.2024 00:00',
                'DAV;htoauths;20.12.2022 11:00;'
            ),
            [`${API}/grc/ogd-smn_grc_h_now.csv`]: csv(
                'station_abbr;reference_timestamp;htoauths',
                'GRC;24.12.2026 15:00;11',
                'GRC;24.12.2026 16:00;12',
                'GRC;24.12.2026 17:00;'
            ),
        });

        expect(await new MeteoSwissSnowDepthSource(options).readLatest(BoundingBox.create(7.5, 46, 8, 46.5))).toEqual([
            {
                stationId: 'GRC',
                station: 'Grächen',
                location: { lon: 7.837, lat: 46.195 },
                elevationM: 1605,
                depthCm: 12,
                measuredAt: new Date('2026-12-24T16:00:00Z'),
                provider: { name: 'MeteoSwiss', url: 'https://www.meteoswiss.admin.ch/' },
            },
        ]);
        expect(urls).toHaveLength(3);
    });
});
