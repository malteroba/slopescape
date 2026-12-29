import { describe, expect, it } from 'vitest';
import { ChmiSnowDepthArchive } from '@/adapters/out/snow-depth/chmi-snow-depth-archive';
import { ChmiSnowDepthSource } from '@/adapters/out/snow-depth/chmi-snow-depth-source';
import { BoundingBox } from '@/domain/bounding-box';
import type { SnowMeasurement } from '@/domain/snow-depth';
import { fakeJsonApi } from '~/fakes/fake-json-api';

const BASE = 'https://opendata.chmi.cz/meteorology/climate';
const PLACES = `${BASE}/historical/metadata/meta1.json`;
const SNOW = `${BASE}/historical_csv/data/daily/snow/`;
const DAILY = `${BASE}/recent/data/daily/`;
const BOX = BoundingBox.create(12, 48.5, 18.9, 51.1);

const OPEN = '3999-12-31T23:59:00Z';
const places = (...values: unknown[]): unknown => ({
    data: { data: { header: 'WSI,GH_ID,BEGIN_DATE,END_DATE,FULL_NAME,GEOGR1,GEOGR2,ELEVATION', values } },
});
const PEC = ['0-20000-0-1', 'H1PEC01', '1961-01-01T00:00:00Z', OPEN, 'Pec pod  Sněžkou', 15.7287, 50.6919, 816];
const PEC_VALUE = {
    stationId: '0-20000-0-1',
    station: 'Pec pod Sněžkou',
    location: { lon: 15.7287, lat: 50.6919 },
    elevationM: 816,
    provider: { name: 'ČHMÚ', url: 'https://www.chmi.cz/' },
};

const listing = (...files: [name: string, writtenOn: string][]): Response =>
    new Response(files.map(([name, day]) => `<a href="${name}">${name}</a>      ${day} 08:34      1284621\n`).join(''));
const snowFiles = (...ids: string[]): Response =>
    listing(
        ...ids.flatMap((id): [string, string][] => [
            [`dly-${id}-SCE.csv`, '04-Sep-2026'],
            [`dly-${id}-SCEdif.csv`, '09-Sep-2026'],
        ])
    );
const month = (...values: unknown[]): unknown => ({ data: { data: { header: 'STATION,ELEMENT,VTYPE,DT,VAL,FLAG,QUALITY', values } } });

describe('ChmiSnowDepthSource (FR-WEATHER-002)', () => {
    it('reads the newest snow depth of the open stations in the box, at their last place', async () => {
        const { urls, options } = fakeJsonApi({
            [DAILY]: listing(
                ['dly-0-20000-0-1-202612.json', '29-Dec-2026'],
                ['dly-0-20000-0-1-202611.json', '03-Dec-2026'],
                ['dly-0-20000-0-3-202612.json', '29-Dec-2026'],
                ['dly-0-20000-0-4-202612.json', '29-Dec-2026']
            ),
            // 2 is closed, 3 lies elsewhere and 4 does not measure snow
            [SNOW]: snowFiles('0-20000-0-1', '0-20000-0-2', '0-20000-0-3'),
            [PLACES]: places(
                PEC,
                ['0-20000-0-1', 'H1PEC01', '1931-01-01T00:00:00Z', '1960-12-31T23:59:00Z', 'Pec', 15.7, 50.6, 700],
                ['0-20000-0-2', 'X', '1931-01-01T00:00:00Z', '1960-12-31T23:59:00Z', 'Closed', 15, 50, ''],
                ['0-20000-0-3', 'X', '1931-01-01T00:00:00Z', OPEN, 'Reykjavik', -21.9, 64.1, 51],
                ['0-20000-0-4', 'X', '1931-01-01T00:00:00Z', OPEN, 'No snow', 15, 50, 500]
            ),
            [`${DAILY}dly-0-20000-0-1-202612.json`]: month(
                ['0-20000-0-1', 'SCE', '06:00', '2026-12-26T06:00:00Z', 40.0, '', 0.0],
                ['0-20000-0-1', 'SCE', '06:00', '2026-12-27T06:00:00Z', 46.0, '', 0.0],
                ['0-20000-0-1', 'SCE', '06:00', '2026-12-28T06:00:00Z', '', '', 4.0],
                ['0-20000-0-1', 'SNO', '06:00', '2026-12-28T06:00:00Z', 6.0, '', 0.0]
            ),
        });

        expect(await new ChmiSnowDepthSource(options).readLatest(BOX)).toEqual([
            { ...PEC_VALUE, depthCm: 46, measuredAt: new Date('2026-12-27T06:00:00Z') },
        ]);
        expect(urls).toHaveLength(4);
    });

    it('fails if there are no files, so that it is asked again', async () => {
        const { options } = fakeJsonApi({ [DAILY]: new Response('<html></html>') });
        await expect(new ChmiSnowDepthSource(options).readLatest(BOX)).rejects.toThrow('No files listed');
    });
});

describe('ChmiSnowDepthArchive (ADR-0055)', () => {
    it('reads the natural snow depths since the first winter', async () => {
        const row = (day: string, depth: string, flag = ''): string => `0-20000-0-1,SCE,06:00,${day}T06:00Z,${depth},${flag},0.0,`;
        const { options, urls } = fakeJsonApi({
            [SNOW]: snowFiles('0-20000-0-1', '0-20000-0-2'),
            [PLACES]: places(PEC, ['0-20000-0-2', 'X', '1931-01-01T00:00:00Z', '2016-07-31T23:59:00Z', 'Closed', 15, 50, 500]),
            [`${SNOW}dly-0-20000-0-1-SCE.csv`]: new Response(
                [
                    'STATION,ELEMENT,TIMEFUNC,DT,VALUE,FLAG,QUALITY,',
                    row('2016-07-31', '0.0'),
                    row('2016-08-01', '0.0'),
                    row('2025-12-28', '12.0', 'N'),
                    row('2025-12-29', ''),
                    row('2025-12-30', '80.0', 'A'),
                    row('2025-12-31', '13.0'),
                ].join('\n')
            ),
        });
        const values: SnowMeasurement[] = [];
        for await (const part of new ChmiSnowDepthArchive(options).read(BOX, new Date('2016-08-01'))) values.push(...part);

        expect(values.map(({ measuredAt, depthCm }) => [measuredAt.toISOString().slice(0, 10), depthCm])).toEqual([
            ['2016-08-01', 0],
            ['2025-12-28', 12],
            ['2025-12-31', 13],
        ]);
        expect(urls).toHaveLength(3);
        expect(values[0]).toEqual({ ...PEC_VALUE, depthCm: 0, measuredAt: new Date('2016-08-01T06:00:00Z') });
    });

    it('names the edition after the newest file', async () => {
        const { options } = fakeJsonApi({
            [SNOW]: listing(['dly-1-SCE.csv', '05-Sep-2026'], ['dly-2-SCE.csv', '31-Aug-2026'], ['dly-2-SNO.csv', '07-Sep-2026']),
        });
        expect(await new ChmiSnowDepthArchive(options).readEdition()).toBe('2026-09-05');
    });
});
