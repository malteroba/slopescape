import { describe, expect, it } from 'vitest';
import { EhydSnowDepthArchive } from '@/adapters/out/snow-depth/ehyd-snow-depth-archive';
import { BoundingBox } from '@/domain/bounding-box';
import { WEB_MERCATOR } from '@/domain/projections/web-mercator';
import type { SnowMeasurement } from '@/domain/snow-depth';
import { fakeJsonApi } from '~/fakes/fake-json-api';

const BASE = 'https://ehyd.gv.at/services';
const AREA = BoundingBox.create(10, 46.8, 13, 47.8);
const FROM = new Date('2016-08-01');

const latin1 = (...lines: string[]): Response => new Response(new Uint8Array(Buffer.from(lines.join('\r\n'), 'latin1')));
const station = (id: string, { lon = 12.4, till = 2023, type = 'nlv_schneehoehe', written = '2024-02-08' } = {}): unknown => {
    const { x, y } = WEB_MERCATOR.forward({ lon, lat: 47.45 });
    const files = [
        { hzbnr: id, filenr: 1, filefrom: 0, fileto: 0, ftime: 0, ftyp: null },
        { hzbnr: id, filenr: 4, filefrom: 1970, fileto: till, ftime: Date.parse(written) / 1000, ftyp: type },
    ];
    return { geometry: { type: 'Point', coordinates: [x, y] }, properties: { fjson: JSON.stringify(files) } };
};
const MASTER_DATA = [
    'Messstelle:                Kitzbühel',
    'HZB-Nummer:                101',
    '',
    'Höhe:',
    ' gültig seit:              Höhe [m ü.A.]:',
    '  01.08.1895               763',
    '  16.11.2011               745',
    '  27.06.1979               760',
    '',
    'Geographische Koordinaten (Referenzellipsoid: Bessel 1841):',
    ' gültig seit:              Länge (Grad,Min,Sek):    Breite  (Grad,Min,Sek):',
    '  16.11.2011               12 23 30                 47 27 00',
];
const row = (day: string, value: string): string => `${day} 07:00:00   ;${value.padStart(6)}`;
const HEADER = ['Messstelle:                ;Kitzbühel', 'Exportzeitraum:            ;01.09.1970 07:00; bis ;01.09.2023 07:00', 'Werte:'];
/** The end of a longer file, beginning within a row. */
const endOf = (...rows: string[]): Response =>
    new Response(['   ;     9', ...rows].join('\r\n'), { status: 206, headers: { 'Content-Range': 'bytes 5000-6000/6001' } });

async function read(
    stations: unknown[],
    files: Record<string, Response | Response[]> = {}
): Promise<{ values: SnowMeasurement[]; files: string[] }> {
    const { options } = fakeJsonApi({ [`${BASE}/Messstellen?filter=nlv`]: { features: stations } });
    const asked: string[] = [];
    const fetchFn = (url: string): Promise<Response> => {
        const [, id, file] = /id=(\d+)&file=(\d+)$/.exec(url) ?? [];
        if (!id) return options.fetchFn(url);
        asked.push(`${id}/${file}`);
        const answer = file === '1' ? latin1(...MASTER_DATA) : files[id];
        return Promise.resolve((Array.isArray(answer) ? answer.shift() : answer) ?? new Response('', { status: 404 }));
    };
    const values: SnowMeasurement[] = [];
    for await (const part of new EhydSnowDepthArchive({ ...options, fetchFn }).read(AREA, FROM)) values.push(...part);
    return { values, files: asked };
}

describe('EhydSnowDepthArchive (ADR-0055)', () => {
    it('reads the end of a file, without earlier days and gaps', async () => {
        const { values } = await read([station('101')], {
            101: endOf(
                row('31.07.2016', '3'),
                row('01.08.2016', '0'),
                row('01.01.2017', '0,001'),
                row('02.01.2017', '45'),
                row('03.01.2017', 'Lücke')
            ),
        });
        expect(values.map(({ measuredAt, depthCm }) => [measuredAt.toISOString(), depthCm])).toEqual([
            ['2016-08-01T06:00:00.000Z', 0],
            ['2017-01-01T06:00:00.000Z', 0.001],
            ['2017-01-02T06:00:00.000Z', 45],
        ]);
        expect(values[0]).toMatchObject({
            stationId: '101',
            station: 'Kitzbühel',
            // the newest height, whatever the order
            elevationM: 745,
            provider: { name: 'ehyd.gv.at', url: 'https://ehyd.gv.at' },
        });
        expect(values[0]?.location.lon).toBeCloseTo(12.4);
        expect(values[0]?.location.lat).toBeCloseTo(47.45);
    });

    it('reads the whole file if its end does not reach the start', async () => {
        const { values, files } = await read([station('101')], {
            101: [endOf(row('01.01.2020', '5')), latin1(...HEADER, row('01.01.2017', '7'), row('01.01.2020', '5'))],
        });
        expect(values.map(({ depthCm }) => depthCm)).toEqual([7, 5]);
        expect(files).toEqual(['101/1', '101/4', '101/4']);
    });

    it('takes a short file of a new station as it is', async () => {
        const { values, files } = await read([station('101')], { 101: latin1(...HEADER, row('01.01.2022', '7')) });
        expect(values.map(({ depthCm }) => depthCm)).toEqual([7]);
        expect(files).toHaveLength(2);
    });

    it('asks only for stations of the area with snow depths of the period', async () => {
        const { files } = await read([
            station('102', { lon: 16 }),
            station('103', { till: 2010 }),
            station('104', { type: 'nlv_tagessummen' }),
        ]);
        expect(files).toEqual([]);
    });

    it('names its edition by the last year and the newest file', async () => {
        const stations = [station('101', { till: 2021 }), station('102', { written: '2026-04-24' }), station('103')];
        const { options } = fakeJsonApi({ [`${BASE}/Messstellen?filter=nlv`]: { features: stations } });
        expect(await new EhydSnowDepthArchive(options).readEdition()).toBe('2023 of 2026-04-24');
    });

    it('fails if no snow depths are listed, as the form may have changed', async () => {
        await expect(read([])).rejects.toThrow('No stations');
    });
});
