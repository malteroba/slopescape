import { describe, expect, it } from 'vitest';
import { MeteoSwissSnowDepthArchive } from '@/adapters/out/snow-depth/meteoswiss-snow-depth-archive';
import { BoundingBox } from '@/domain/bounding-box';
import type { SnowMeasurement } from '@/domain/snow-depth';
import { fakeJsonApi } from '~/fakes/fake-json-api';

const BASE = 'https://data.geo.admin.ch/ch.meteoschweiz';
const AREA = BoundingBox.create(7, 46, 8, 47);
const STATIONS = 'station_abbr;station_name;station_height_masl;station_coordinates_wgs84_lat;station_coordinates_wgs84_lon';
const INVENTORY = 'station_abbr;parameter_shortname;meas_cat_nr;data_since;data_till;owner';
const SMN = 'station_abbr;reference_timestamp;tre200d0;htoautd0';
const NIME = 'station_abbr;reference_timestamp;rre150d0;hns000d0;hto000d0';
const ABO = 'ABO;Adelboden;1321.0;46.4917;7.5607';

const csv = (...lines: string[]): Response => new Response([...lines, ''].join('\r\n'));
/** The end of a longer file, beginning within a row. */
const endOf = (...lines: string[]): Response =>
    new Response(['.2;3', ...lines, ''].join('\r\n'), { status: 206, headers: { 'Content-Range': 'bytes 5000-6000/6001' } });

interface Files {
    smn?: string[];
    nime?: string[];
    stations?: string[];
    files?: Record<string, Response | Response[]>;
}

async function read({ smn = [], nime = [], stations = [ABO], files = {} }: Files): Promise<{ values: SnowMeasurement[]; files: string[] }> {
    const { options } = fakeJsonApi({
        [`${BASE}.ogd-smn/ogd-smn_meta_stations.csv`]: csv(STATIONS, ...stations),
        [`${BASE}.ogd-smn/ogd-smn_meta_datainventory.csv`]: csv(INVENTORY, ...smn),
        [`${BASE}.ogd-nime/ogd-nime_meta_stations.csv`]: csv(STATIONS, ...stations),
        [`${BASE}.ogd-nime/ogd-nime_meta_datainventory.csv`]: csv(INVENTORY, ...nime),
    });
    const asked: string[] = [];
    const fetchFn = (url: string): Promise<Response> => {
        if (url.includes('_meta_')) return options.fetchFn(url);
        const name = url.split('/').at(-1) ?? '';
        asked.push(name);
        const answer = files[name];
        return Promise.resolve((Array.isArray(answer) ? answer.shift() : answer) ?? new Response('', { status: 404 }));
    };
    const values: SnowMeasurement[] = [];
    const archive = new MeteoSwissSnowDepthArchive({ ...options, fetchFn }, () => Date.parse('2026-12-28T12:00:00Z'));
    for await (const part of archive.read(AREA, new Date('2016-08-01'))) values.push(...part);
    return { values, files: asked };
}
const days = (values: readonly SnowMeasurement[]): unknown[] =>
    values.map(({ stationId, measuredAt, depthCm }) => [stationId, measuredAt.toISOString(), depthCm]);

describe('MeteoSwissSnowDepthArchive (ADR-0055)', () => {
    it('reads the current year and the end of the years before, without earlier and empty days', async () => {
        const { values, files } = await read({
            smn: ['ABO;htoautd0;1;03.11.2009 00:00;;MeteoSchweiz'],
            files: {
                'ogd-smn_abo_d_recent.csv': csv(SMN, 'ABO;01.01.2026 00:00;-1.5;30', 'ABO;02.01.2026 00:00;-1.5;'),
                'ogd-smn_abo_d_historical.csv': endOf(
                    'ABO;31.07.2016 00:00;12;1',
                    'ABO;01.08.2016 00:00;12;0',
                    'ABO;31.12.2025 00:00;-2;25'
                ),
            },
        });
        expect(days(values)).toEqual([
            ['ABO', '2026-01-01T06:00:00.000Z', 30],
            ['ABO', '2016-08-01T06:00:00.000Z', 0],
            ['ABO', '2025-12-31T06:00:00.000Z', 25],
        ]);
        expect(values[0]).toMatchObject({ station: 'Adelboden', elevationM: 1321, location: { lon: 7.5607, lat: 46.4917 } });
        expect(files).toHaveLength(2);
    });

    it('keeps observers apart from the automatic station with the same code', async () => {
        const { values } = await read({
            nime: ['ABO;hto000d0;1;01.01.2026 00:00;;MeteoSchweiz'],
            files: { 'ogd-nime_abo_d_recent.csv': csv(NIME, 'ABO;01.01.2026 00:00;0;0;31') },
        });
        expect(days(values)).toEqual([['nime-ABO', '2026-01-01T06:00:00.000Z', 31]]);
    });

    it.each([
        ['does not reach the start', endOf('ABO;01.01.2020 00:00;0;0;5')],
        ['has other columns', endOf('ABO;01.01.2016 00:00;0;5')],
    ])('reads the whole file if its end %s', async (_case, end) => {
        const { values, files } = await read({
            nime: ['ABO;hto000d0;1;01.01.2014 00:00;;MeteoSchweiz'],
            files: {
                'ogd-nime_abo_d_recent.csv': csv(NIME),
                'ogd-nime_abo_d_historical.csv': [end, csv(NIME, 'ABO;02.01.2017 00:00;0;0;40')],
            },
        });
        expect(days(values)).toEqual([['nime-ABO', '2017-01-02T06:00:00.000Z', 40]]);
        expect(files).toHaveLength(3);
    });

    it('asks only for files that hold the period, of stations of the area that the SLF does not have', async () => {
        const { files } = await read({
            stations: [
                ABO,
                'NEW;New;1000;46.5;7.5',
                'OLD;Old;1000;46.5;7.5',
                'SLF;Slf;1000;46.5;7.5',
                'FAR;Far;1000;46.5;9',
                'SHU;Shut;1000;46.5;7.5',
            ],
            nime: [
                'NEW;hto000d0;1;01.10.2026 00:00;;MeteoSchweiz',
                'OLD;hto000d0;1;01.01.1950 00:00;31.12.2010 00:00;MeteoSchweiz',
                'SLF;hto000d0;1;01.01.1950 00:00;;WSL-Institut für Schnee- und Lawinenforschung SLF',
                'FAR;hto000d0;1;01.01.1950 00:00;;MeteoSchweiz',
                'SHU;hto000d0;1;01.01.1950 00:00;31.12.2020 00:00;MeteoSchweiz',
                'ABO;rre150d0;1;01.01.1950 00:00;;MeteoSchweiz',
            ],
            files: {
                'ogd-nime_new_d_recent.csv': csv(NIME),
                'ogd-nime_shu_d_historical.csv': csv(NIME),
            },
        });
        expect(files).toEqual(['ogd-nime_new_d_recent.csv', 'ogd-nime_shu_d_historical.csv']);
    });

    it('names its edition by the day on which the past years were last renewed', async () => {
        const catalog = (historical: string): unknown => ({
            features: [
                {
                    assets: {
                        'ogd_abo_d_recent.csv': { updated: '2026-12-28T11:32:36.369806Z' },
                        'ogd_abo_d_historical.csv': { updated: historical },
                    },
                },
            ],
        });
        const collections = 'https://data.geo.admin.ch/api/stac/v1/collections/ch.meteoschweiz';
        const { options } = fakeJsonApi({
            [`${collections}.ogd-smn/items`]: catalog('2026-02-19T19:51:01.708966Z'),
            [`${collections}.ogd-nime/items`]: catalog('2026-02-18T19:51:01.102504Z'),
        });
        expect(await new MeteoSwissSnowDepthArchive(options).readEdition()).toBe('2026-02-19');

        const { options: empty } = fakeJsonApi({ [collections]: { features: [] } });
        await expect(new MeteoSwissSnowDepthArchive(empty).readEdition()).rejects.toThrow('No files');
    });
});
