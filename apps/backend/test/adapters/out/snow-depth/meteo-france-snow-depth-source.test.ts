import { describe, expect, it } from 'vitest';
import { gzipSync } from 'node:zlib';
import { MeteoFranceSnowDepthSource } from '@/adapters/out/snow-depth/meteo-france-snow-depth-source';
import { BoundingBox } from '@/domain/bounding-box';
import { fakeJsonApi } from '~/fakes/fake-json-api';

const TABLE = [
    'lat;lon;Altitude;geo_id_wmo;name;validity_time;ht_neige',
    '45.160833;6.4635;2295;7922;Valloire;2026-12-22T13:49:00Z;0.40',
    '45.160833;6.4635;2295;7922;Valloire;2026-12-23T13:49:00Z;0.45',
    '45.160833;6.4635;2295;7922;Valloire;2026-12-23T15:00:00Z;',
    '42.6;0.5;1800;7800;Pyrenees;2026-12-23T07:00:00Z;1.2',
].join('\n');

describe('MeteoFranceSnowDepthSource (FR-WEATHER-002)', () => {
    it.each([
        ['2026-12-24T12:00:00Z', 2026],
        ['2027-01-01T12:00:00Z', 2026],
        ['2027-01-02T12:00:00Z', 2027],
    ])('reads the latest snow depths on %s from the file of %i', async (now, year) => {
        const { urls, options } = fakeJsonApi({ 'https://meteofrance.s3': new Response(new Uint8Array(gzipSync(TABLE))) });
        const source = new MeteoFranceSnowDepthSource({ ...options, now: () => Date.parse(now) });

        const [found, ...others] = await source.readLatest(BoundingBox.create(6, 45, 7, 46));

        expect(others).toEqual([]);
        expect(found).toMatchObject({
            stationId: '7922',
            station: 'Valloire',
            elevationM: 2295,
            measuredAt: new Date('2026-12-23T13:49:00Z'),
            provider: { name: 'Météo-France' },
        });
        expect(found!.depthCm).toBeCloseTo(45);
        expect(urls).toEqual([`https://meteofrance.s3.sbg.io.cloud.ovh.net/data/OBS/NIVOSE/nivo_${year}.csv.gz`]);
    });
});
