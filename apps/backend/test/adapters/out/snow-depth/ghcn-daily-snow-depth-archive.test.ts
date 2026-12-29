import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { GhcnDailySnowDepthArchive } from '@/adapters/out/snow-depth/ghcn-daily-snow-depth-archive';
import { BoundingBox } from '@/domain/bounding-box';
import type { SnowMeasurement } from '@/domain/snow-depth';
import { fakeJsonApi } from '~/fakes/fake-json-api';

const BASE = 'https://noaa-ghcn-pds.s3.amazonaws.com';
const COLORADO = BoundingBox.create(-107, 39, -104, 41);
const STATIONS = [
    'CA001100030  39.9000 -105.3000  100.0    IN CANADA',
    'US1COBO0001  40.0356 -105.0786 1577.9 CO ERIE 1.7 SW',
    'USC00050848  39.9928 -105.2669 1673.0 CO BOULDER                            HCN      72533',
    'USS0005K14S  39.8000 -105.7800 3444.2 CO Berthoud Summit',
    'USW00014739  42.3606  -71.0097    3.4 MA BOSTON                                      72509',
];
/**
 * Written by the same library as the files of NOAA (Arrow, Snappy): all stations of the list on every day of the winters from January
 * 2016 to March 2023, Erie only in 2020, and two days of Boulder in July 2019, the first with a value that failed a check.
 */
const FILE = readFileSync(new URL('../../../fixtures/ghcn-daily-snwd.parquet', import.meta.url));

/** Only the listing of 2016 has a file. */
async function read({ stations = STATIONS, from = '2016-08-01', files = ['a_0.snappy.parquet'] } = {}): Promise<{
    values: SnowMeasurement[];
    urls: string[];
}> {
    const { urls, options } = fakeJsonApi({});
    const fetchFn = async (url: string): Promise<Response> => {
        urls.push(url);
        if (url.endsWith('ghcnd-stations.txt')) return new Response(stations.join('\n'));
        if (url.endsWith('.parquet')) return new Response(FILE);
        const keys = url.includes('YEAR=2016/') ? files.map((name) => `<Key>parquet/by_year/YEAR=2016/ELEMENT=SNWD/${name}</Key>`) : [];
        return new Response(`<ListBucketResult>${keys.join('')}</ListBucketResult>`);
    };
    const archive = new GhcnDailySnowDepthArchive({ ...options, fetchFn, now: () => Date.parse('2017-01-01T12:00:00Z') });
    const values: SnowMeasurement[] = [];
    for await (const part of archive.read(COLORADO, new Date(from))) values.push(...part);
    return { values, urls };
}

describe('GhcnDailySnowDepthArchive (ADR-0055)', () => {
    it('gives the depth in centimetres in the morning of each day', async () => {
        const { values } = await read();
        expect(values[0]).toEqual({
            stationId: 'USC00050848',
            station: 'BOULDER',
            location: { lon: -105.2669, lat: 39.9928 },
            elevationM: 1673,
            depthCm: 25.4,
            measuredAt: new Date('2016-12-01T14:00:00Z'),
            provider: {
                name: 'NOAA GHCN-Daily',
                url: 'https://www.ncei.noaa.gov/products/land-based-station/global-historical-climatology-network-daily',
            },
        });
    });

    it('leaves out other countries, SNOTEL, stations outside the area and those with too few winters', async () => {
        const { values } = await read();
        expect(new Set(values.map(({ stationId }) => stationId))).toEqual(new Set(['USC00050848']));
    });

    it('leaves out values that failed a check of NOAA', async () => {
        const { values } = await read();
        const july = values.filter(({ measuredAt }) => measuredAt.getUTCMonth() === 6);
        expect(july.map(({ measuredAt, depthCm }) => [measuredAt.toISOString(), depthCm])).toEqual([['2019-07-02T14:00:00.000Z', 0]]);
    });

    it('leaves out stations without a known elevation', async () => {
        const unknown = 'USC00050848  39.9928 -105.2669 -999.9 CO BOULDER';
        await expect(read({ stations: [unknown] })).rejects.toThrow('No snow depths found');
    });

    it('reads the files of all years, listed under their names of today, twice', async () => {
        const { urls } = await read({ files: ['a_0.snappy.parquet', 'a_1.snappy.parquet'] });
        const list = (year: number): string => `${BASE}/?list-type=2&prefix=parquet/by_year/YEAR=${year}/ELEMENT=SNWD/`;
        const file = (part: number): string => `${BASE}/parquet/by_year/YEAR=2016/ELEMENT=SNWD/a_${part}.snappy.parquet`;
        const pass = [list(2016), file(0), file(1), list(2017)];
        expect(urls).toEqual([`${BASE}/ghcnd-stations.txt`, ...pass, ...pass]);
    });

    it('fails if there are no files, so that the import is tried again', async () => {
        await expect(read({ files: [] })).rejects.toThrow('No snow depths found');
    });
});
