import { describe, expect, it } from 'vitest';
import { MeteotrentinoSnowDepthArchive } from '@/adapters/out/snow-depth/meteotrentino-snow-depth-archive';
import { BoundingBox } from '@/domain/bounding-box';
import type { SnowMeasurement } from '@/domain/snow-depth';
import { fakeJsonApi } from '~/fakes/fake-json-api';

const API = 'https://dati.meteotrentino.it/service.asmx';
const AREA = BoundingBox.create(10.9, 46.1, 11.1, 46.3);
const seasonUrl = (code: string, season: number): string =>
    `${API}/rilieviNeveStagionaliUnaStazioneJson?stagione=${season}&camponeve=${code}`;
const station = (code: string, name: string, easting = 654463): string =>
    `<anagrafica_neve><codice>${code}</codice><nome>${name}</nome><quota>1047</quota><utmlat>${easting}</utmlat><utmlon>5115044</utmlon></anagrafica_neve>`;
const survey = (day: string, time: number | null, depth: string | null): object => ({
    DataRilievo: `${day}T00:00:00`,
    Ora: time,
    HS: depth,
    HSnum: '0  ',
});

async function read(
    stations: string[],
    seasons: Record<string, object[] | Response>,
    { from = '2024-08-01', now = '2025-12-28' } = {}
): Promise<{ values: SnowMeasurement[]; urls: string[] }> {
    const { urls, options } = fakeJsonApi({
        [`${API}/listaCampiNeve`]: new Response(`<ArrayOfAnagrafica_neve>${stations.join('')}</ArrayOfAnagrafica_neve>`),
        ...Object.fromEntries(
            Object.entries(seasons).map(([url, surveys]) => [url, surveys instanceof Response ? surveys : { osservazioni: surveys }])
        ),
    });
    const values: SnowMeasurement[] = [];
    for await (const part of new MeteotrentinoSnowDepthArchive(options, () => new Date(now)).read(AREA, new Date(from)))
        values.push(...part);
    return { values, urls };
}

describe('MeteotrentinoSnowDepthArchive (ADR-0055)', () => {
    it('gives the surveys of all seasons under the id and name of the current values', async () => {
        const { values } = await read([station('11AN', 'ANDALO PAESE')], {
            [seasonUrl('11AN', 2023)]: [],
            [seasonUrl('11AN', 2024)]: [survey('2025-01-02', 815, '035')],
            [seasonUrl('11AN', 2025)]: [survey('2025-12-24', 940, '9  ')],
        });
        expect(values).toHaveLength(2);
        expect(values[0]).toMatchObject({
            stationId: '11AN',
            station: 'Andalo Paese',
            elevationM: 1047,
            depthCm: 35,
            measuredAt: new Date('2025-01-02T07:15:00Z'),
            provider: { name: 'Meteotrentino' },
        });
        expect(values[1]).toMatchObject({ depthCm: 9, measuredAt: new Date('2025-12-24T08:40:00Z') });
    });

    it('leaves out earlier days and surveys without a depth, and takes 8:00 where the time is missing', async () => {
        const { values } = await read(
            [station('11AN', 'ANDALO')],
            {
                [seasonUrl('11AN', 2024)]: [
                    survey('2024-12-31', 800, '010'),
                    survey('2025-01-01', 800, '///'),
                    survey('2025-01-02', 800, null),
                    survey('2025-01-03', null, '000'),
                    survey('2025-06-04', 800, '000'),
                ],
            },
            { from: '2025-01-01', now: '2025-08-31' }
        );
        expect(values.map(({ depthCm, measuredAt }) => [measuredAt.toISOString(), depthCm])).toEqual([
            ['2025-01-03T07:00:00.000Z', 0],
            ['2025-06-04T06:00:00.000Z', 0],
        ]);
    });

    it('asks only for the stations of the area', async () => {
        const { urls } = await read([station('11AN', 'ANDALO'), station('FAR', 'LONTANO', 754463)], {
            [seasonUrl('11AN', 2023)]: [],
            [seasonUrl('11AN', 2024)]: [],
            [seasonUrl('11AN', 2025)]: [],
        });
        expect(urls.filter((url) => url.includes('FAR'))).toEqual([]);
    });

    it('keeps the other seasons where the service cannot read one of any station', async () => {
        const codes = ['A', 'B', 'C', 'D', 'E', 'F'];
        const { values } = await read(
            codes.map((code) => station(code, code)),
            Object.fromEntries(
                codes.flatMap((code) => [
                    [seasonUrl(code, 2024), [survey('2025-01-02', 800, '020')]],
                    [seasonUrl(code, 2025), new Response('SqlException', { status: 500 })],
                ])
            ),
            { from: '2024-09-01' }
        );
        expect(values.map(({ stationId }) => stationId)).toEqual(codes);
    });
});
