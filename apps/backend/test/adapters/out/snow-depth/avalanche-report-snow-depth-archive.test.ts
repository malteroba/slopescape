import { describe, expect, it } from 'vitest';
import { gzipSync } from 'node:zlib';
import { AvalancheReportSnowDepthArchive } from '@/adapters/out/snow-depth/avalanche-report-snow-depth-archive';
import { BoundingBox } from '@/domain/bounding-box';
import type { SnowMeasurement } from '@/domain/snow-depth';
import { fakeJsonApi } from '~/fakes/fake-json-api';

const AREA = BoundingBox.create(11, 47, 14, 48);
const TYROL = 'https://wiski.tirol.gv.at/lawine/grafiken/smet';
const SALZBURG = 'https://lawinen.at/smet/sbg';

const station = (operator: string, shortName: string, dataURLs: string[], lat = 47.2): object => ({
    id: `id-${shortName}`,
    geometry: { type: 'Point', coordinates: [13.5, lat, 1738] },
    properties: { name: `Station ${shortName}`, shortName, operator, date: '2026-12-28T11:00:00Z', HS: 1.26, dataURLs },
});
const smet = (fields: string, ...rows: string[]): string =>
    `SMET 1.1 ASCII\n[HEADER]\nstation_id = X\nnodata = -777\nfields   = ${fields}\n[DATA]\n${rows.join('\n')}\n`;

async function read(
    stations: object[],
    files: Record<string, Response>,
    from = '2016-08-01'
): Promise<{ values: SnowMeasurement[]; urls: string[] }> {
    const { urls, options } = fakeJsonApi({
        'https://static.avalanche.report/': Response.json({ type: 'FeatureCollection', features: stations }),
        ...files,
    });
    const archive = new AvalancheReportSnowDepthArchive(options, () => Date.parse('2026-12-28T12:00:00Z'));
    const values: SnowMeasurement[] = [];
    for await (const part of archive.read(AREA, new Date(from))) values.push(...part);
    return { values, urls: urls.slice(1) };
}
const short = (values: SnowMeasurement[]): [string, number][] =>
    values.map(({ measuredAt, depthCm }) => [measuredAt.toISOString(), Math.round(depthCm)]);

describe('AvalancheReportSnowDepthArchive (ADR-0055)', () => {
    it('reads the days of all winters of a station in Tyrol, which start at midnight there', async () => {
        const text = smet(
            'timestamp HS TA',
            '2016-07-30T23:00:00Z 0.5 270',
            '2016-07-31T23:00:00Z 0.6 270',
            '2026-12-25T23:00:00Z -777 -777',
            '2026-12-26T23:00:00Z 1.0746 270',
            // today, not over yet
            '2026-12-27T23:00:00Z 1.0735 -777'
        );
        const files = [`${TYROL}/woche/A.smet.gz`, `${TYROL}/winter/A.smet.gz`, `${TYROL}/all/A.smet.gz`];
        const { values, urls } = await read([station('LWD Tirol', 'A', files)], {
            [TYROL]: new Response(new Uint8Array(gzipSync(text))),
        });
        expect(urls).toEqual([`${TYROL}/all/A.smet.gz`]);
        expect(short(values)).toEqual([
            ['2016-08-01T11:00:00.000Z', 60],
            ['2026-12-27T11:00:00.000Z', 107],
        ]);
        expect(values[0]).toMatchObject({ stationId: 'id-A', station: 'Station A', elevationM: 1738, provider: { name: 'LWD Tirol' } });
    });

    it('takes the median of a day where there are values every ten minutes, under the id of the current values', async () => {
        const text = smet(
            'timestamp HS',
            '2026-12-25T22:50:00Z 1.20',
            '2026-12-25T23:00:00Z 1.30',
            '2026-12-26T10:00:00Z 9.99',
            '2026-12-26T12:00:00Z 1.32',
            '2026-12-26T13:00:00Z -999'
        );
        const { values } = await read([station('LWD Salzburg', 'OTST1', [`${SALZBURG}/woche/B.smet.gz`, `${SALZBURG}/jahr/B.smet.gz`])], {
            [`${SALZBURG}/jahr/`]: new Response(text),
        });
        expect(short(values)).toEqual([
            ['2026-12-25T11:00:00.000Z', 120],
            ['2026-12-26T11:00:00.000Z', 132],
        ]);
        expect(values[0]!.stationId).toBe('OTST1');
    });

    it('reads tables with tabs and times without a zone, and takes values just below 0 as no snow', async () => {
        const text = smet(
            'timestamp\tTA\tHS ',
            '2026-12-26T00:00:00\t270\t-0.02',
            '2026-12-26T23:50:00\t270\t-0.01',
            '2026-12-27T00:00:00\t270\t-7.77'
        );
        const { values } = await read(
            [station('LWD Kärnten', 'C', ['https://smet.hydrographie.info/C.smet', 'https://smet.hydrographie.info/C_12m.smet'])],
            {
                'https://smet.hydrographie.info/C_12m.smet': new Response(text),
            }
        );
        expect(short(values)).toEqual([['2026-12-26T11:00:00.000Z', 0]]);
    });

    it('takes the last year of a station whose file with all winters is missing', async () => {
        const files = [`${TYROL}/woche/D.smet.gz`, `${TYROL}/winter/D.smet.gz`, `${TYROL}/all/D.smet.gz`];
        const { values, urls } = await read([station('HD Tirol', 'D', files)], {
            [`${TYROL}/all/`]: new Response('', { status: 404 }),
            [`${TYROL}/winter/`]: new Response(smet('timestamp HS', '2026-12-26T10:00:00Z 0.40', '2026-12-26T10:15:00Z 0.40')),
        });
        expect(urls).toEqual([`${TYROL}/all/D.smet.gz`, `${TYROL}/winter/D.smet.gz`]);
        expect(short(values)).toEqual([['2026-12-26T11:00:00.000Z', 40]]);
    });

    it('leaves out stations elsewhere, files on unknown servers and those without snow depths', async () => {
        const { values, urls } = await read(
            [
                station('LWD Tirol', 'far', [`${TYROL}/all/far.smet.gz`], 46),
                station('LWD Tirol', 'other', ['https://example.com/all/other.smet.gz']),
                station('LWD Tirol', 'wind', [`${TYROL}/all/wind.smet.gz`]),
            ],
            { [TYROL]: new Response(smet('timestamp VW', '2026-12-26T00:00:00Z 3')) }
        );
        expect(values).toEqual([]);
        expect(urls).toEqual([`${TYROL}/all/wind.smet.gz`]);
    });
});
