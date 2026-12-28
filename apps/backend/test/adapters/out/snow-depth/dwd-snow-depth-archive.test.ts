import { describe, expect, it } from 'vitest';
import { DwdSnowDepthArchive } from '@/adapters/out/snow-depth/dwd-snow-depth-archive';
import { BoundingBox } from '@/domain/bounding-box';
import type { SnowMeasurement } from '@/domain/snow-depth';
import { fakeJsonApi } from '~/fakes/fake-json-api';
import { zip } from '~/fakes/zip';

const API = 'https://opendata.dwd.de/climate_environment/CDC/observations_germany/climate/daily/more_precip';
const AREA = BoundingBox.create(10, 47.3, 10.5, 47.6);
const HEADER = 'STATIONS_ID;MESS_DATUM;QN_6;  RS; RSF;SH_TAG;NSH_TAG;eor';
const HISTORICAL = 'tageswerte_RR_00275_19510101_20251231_hist.zip';
const RECENT = 'tageswerte_RR_00275_akt.zip';

const station = (id: string, lastDay: string, lon = 10.1043): string =>
    `${id} 19510101 ${lastDay}           1039   47.4650     ${lon} Balderschwang                            Bayern    Frei`;
const listing = (...files: string[]): Response =>
    new Response(files.map((file) => `<a href="${file}">${file}</a> 28-Dec-2026 1000`).join('\r\n'));
const table = (...days: [string, number][]): Response => {
    const rows = days.map(([day, depth]) => `        275;${day};    3;   0.0;   0;${String(depth).padStart(4)};   0;eor`);
    return new Response(zip({ 'Metadaten.txt': 'x', 'produkt_nieder_tag.txt': [HEADER, ...rows, ''].join('\r\n') }));
};

async function read(stations: string[], files: Record<string, Response>): Promise<{ values: SnowMeasurement[]; files: string[] }> {
    const { urls, options } = fakeJsonApi({
        [`${API}/recent/RR_Tageswerte_Beschreibung_Stationen.txt`]: new Response(stations.join('\r\n')),
        [`${API}/historical/`]: listing(HISTORICAL, 'tageswerte_RR_00001_19510101_20101231_hist.zip'),
        [`${API}/recent/`]: listing(RECENT),
        ...Object.fromEntries(Object.entries(files).map(([name, file]) => [`${API}/${name}`, file])),
    });
    const values: SnowMeasurement[] = [];
    for await (const part of new DwdSnowDepthArchive(options).read(AREA, new Date('2016-08-01'))) values.push(...part);
    return { values, files: urls.filter((url) => url.endsWith('.zip')).map((url) => url.slice(API.length + 1)) };
}

describe('DwdSnowDepthArchive (ADR-0055)', () => {
    it('joins the historical and the recent days of a station', async () => {
        const { values } = await read([station('00275', '20261227')], {
            [`historical/${HISTORICAL}`]: table(['20160731', 5], ['20160801', 0], ['20251230', -999], ['20251231', 40]),
            // changed since, but the historical values are the checked ones
            [`recent/${RECENT}`]: table(['20251231', 99], ['20260101', 42]),
        });
        expect(values.map(({ measuredAt, depthCm }) => [measuredAt.toISOString(), depthCm])).toEqual([
            ['2016-08-01T06:00:00.000Z', 0],
            ['2025-12-31T06:00:00.000Z', 40],
            ['2026-01-01T06:00:00.000Z', 42],
        ]);
        expect(values[0]).toMatchObject({ stationId: '00275', station: 'Balderschwang', elevationM: 1039 });
    });

    it('asks only for files that are listed, reach the period and belong to stations of the area', async () => {
        const { values, files } = await read(
            // closed long ago, elsewhere, without files
            [station('00001', '20101231'), station('00002', '20261227', 12), station('00003', '20261227')],
            {}
        );
        expect(values).toEqual([]);
        expect(files).toEqual([]);
    });

    it('leaves out a station that fails', async () => {
        const { values, files } = await read([station('00275', '20261227'), station('00003', '20261227')], {
            [`historical/${HISTORICAL}`]: new Response('', { status: 404 }),
        });
        expect(values).toEqual([]);
        expect(files).toEqual([`historical/${HISTORICAL}`]);
    });

    it('reads a station again whose file did not arrive completely', async () => {
        const { options } = fakeJsonApi({
            [`${API}/recent/RR_Tageswerte_Beschreibung_Stationen.txt`]: new Response(station('00275', '20251231')),
            [`${API}/historical/`]: listing(HISTORICAL),
            [`${API}/recent/`]: listing('tageswerte_RR_00009_akt.zip'),
            [`${API}/historical/${HISTORICAL}`]: table(['20251231', 40]),
        });
        let broken = false;
        const fetchFn = (url: string): Promise<Response> => {
            if (broken || !url.endsWith('.zip')) return options.fetchFn(url);
            broken = true;
            const body = new ReadableStream({ start: (controller): void => controller.error(new Error('terminated')) });
            return Promise.resolve(new Response(body));
        };
        const values: SnowMeasurement[] = [];
        for await (const part of new DwdSnowDepthArchive({ ...options, fetchFn }).read(AREA, new Date('2016-08-01'))) values.push(...part);
        expect(broken).toBe(true);
        expect(values.map(({ depthCm }) => depthCm)).toEqual([40]);
    });

    it('names its edition by the last day of the checked values', async () => {
        const { urls, options } = fakeJsonApi({
            [`${API}/historical/`]: listing(HISTORICAL, 'tageswerte_RR_00300_19510101_20101231_hist.zip'),
        });
        expect(await new DwdSnowDepthArchive(options).readEdition()).toBe('20251231');
        expect(urls).toHaveLength(1);
    });

    it('fails if the listing has no files, as its form may have changed', async () => {
        const { options } = fakeJsonApi({
            [`${API}/recent/RR_Tageswerte_Beschreibung_Stationen.txt`]: new Response(station('00275', '20261227')),
            [`${API}/historical/`]: new Response('<html></html>'),
        });
        await expect(new DwdSnowDepthArchive(options).read(AREA, new Date('2016-08-01')).next()).rejects.toThrow('No files listed');
    });
});
