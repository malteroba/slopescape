import { describe, expect, it } from 'vitest';
import { SmhiSnowDepthArchive } from '@/adapters/out/snow-depth/smhi-snow-depth-archive';
import { SmhiSnowDepthSource } from '@/adapters/out/snow-depth/smhi-snow-depth-source';
import { BoundingBox } from '@/domain/bounding-box';
import type { SnowMeasurement } from '@/domain/snow-depth';
import { fakeJsonApi } from '~/fakes/fake-json-api';

const API = 'https://opendata-download-metobs.smhi.se/api/version/1.0/parameter/8';
const BOX = BoundingBox.create(12, 61, 20, 67);
const FROM = new Date('2016-08-01');

const ADAK = {
    id: 158820,
    name: 'Adak',
    height: 400.079,
    latitude: 65.353,
    longitude: 18.5837,
    active: true,
    to: Date.parse('2026-12-29T09:00:00Z'),
};
const ADAK_VALUE = {
    stationId: '158820',
    station: 'Adak',
    location: { lon: 18.5837, lat: 65.353 },
    elevationM: 400.079,
    provider: { name: 'SMHI', url: 'https://www.smhi.se/' },
};
const CLOSED = { ...ADAK, id: 2, name: 'Stängd', active: false, to: Date.parse('2020-05-01T06:00:00Z') };

/** As the files are: the description of the station first, then the values with notes beside the first of them. */
const file = (...rows: string[]): Response =>
    new Response(
        [
            '\uFEFFStationsnamn;Stationsnummer;Stationsnät;Mäthöjd (meter över marken)',
            'Adak;158820;SMHIs stationsnät;0.0',
            '',
            'Tidsperiod (fr.o.m);Tidsperiod (t.o.m);Höjd (meter över havet);Latitud (decimalgrader);Longitud (decimalgrader)',
            '2008-06-01 00:00:00;2020-09-30 23:59:59;412.169;65.3816;18.6164',
            '',
            'Datum;Tid (UTC);Snödjup;Kvalitet;;Tidsutsnitt:',
            ...rows,
            '',
        ].join('\n')
    );

async function readArchive(stations: unknown[], files: Record<string, Response>): Promise<{ values: SnowMeasurement[]; urls: string[] }> {
    const { urls, options } = fakeJsonApi({ [`${API}.json`]: { station: stations }, ...files });
    const values: SnowMeasurement[] = [];
    for await (const part of new SmhiSnowDepthArchive(options).read(BOX, FROM)) values.push(...part);
    return { values, urls };
}

const daysOf = (values: SnowMeasurement[]): [string, number][] =>
    values.map(({ measuredAt, depthCm }) => [measuredAt.toISOString().slice(0, 10), depthCm]);

describe('SmhiSnowDepthSource (FR-WEATHER-002)', () => {
    it('reads the newest snow depth of the open stations in the box', async () => {
        const { urls, options } = fakeJsonApi({
            [`${API}.json`]: { station: [ADAK, CLOSED, { ...ADAK, id: 3, latitude: 56 }, { ...ADAK, id: 4 }] },
            [`${API}/station/158820/period/latest-day/data.csv`]: file(
                '2026-12-29;06:00:00;0.46;G;;Data från senaste dygnet',
                ';;;;;Tidsperiod (fr.o.m.) = 2026-12-28 08:00:01 (UTC)'
            ),
            // one that has not reported in the last day
            [`${API}/station/4/period/latest-day/data.csv`]: file(';;;;;Data från senaste dygnet'),
        });

        expect(await new SmhiSnowDepthSource(options).readLatest(BOX)).toEqual([
            { ...ADAK_VALUE, depthCm: 46, measuredAt: new Date('2026-12-29T06:00:00Z') },
        ]);
        expect(urls).toHaveLength(3);
    });
});

describe('SmhiSnowDepthArchive (ADR-0055)', () => {
    it('continues the checked values with those of the last months', async () => {
        const { values } = await readArchive([ADAK], {
            [`${API}/station/158820/period/corrected-archive/data.csv`]: file(
                '2016-07-31;06:00:00;0.00;Y;;Kvalitetskontrollerade historiska data (utom de senaste 3 mån)',
                '2016-08-01;06:00:00;0.00;Y',
                '2026-09-01;06:00:00;0.03;G'
            ),
            [`${API}/station/158820/period/latest-months/data.csv`]: file('2026-09-01;06:00:00;0.09;G', '2026-09-02;06:00:00;0.29;G'),
        });
        expect(daysOf(values)).toEqual([
            ['2016-08-01', 0],
            ['2026-09-01', 3],
            ['2026-09-02', 29],
        ]);
        expect(values[0]).toMatchObject(ADAK_VALUE);
    });

    it('reads closed stations that have values since the first winter, without the last months', async () => {
        const { values, urls } = await readArchive([CLOSED, { ...CLOSED, id: 5, to: Date.parse('2016-05-01T06:00:00Z') }], {
            [`${API}/station/2/period/corrected-archive/data.csv`]: file('2019-01-01;06:00:00;0.50;G'),
        });
        expect(daysOf(values)).toEqual([['2019-01-01', 50]]);
        expect(urls).toHaveLength(2);
    });

    it('reads a new station that has no checked values yet', async () => {
        const { values } = await readArchive([ADAK], {
            [`${API}/station/158820/period/latest-months/data.csv`]: file('2026-12-28;06:00:00;0.10;G'),
        });
        expect(daysOf(values)).toEqual([['2026-12-28', 10]]);
    });
});
