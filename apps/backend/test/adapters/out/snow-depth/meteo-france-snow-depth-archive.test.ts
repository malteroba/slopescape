import { describe, expect, it } from 'vitest';
import { gzipSync } from 'node:zlib';
import { MeteoFranceSnowDepthArchive } from '@/adapters/out/snow-depth/meteo-france-snow-depth-archive';
import { BoundingBox } from '@/domain/bounding-box';
import type { SnowMeasurement } from '@/domain/snow-depth';
import { fakeJsonApi } from '~/fakes/fake-json-api';

const BASE = 'https://meteofrance.s3.sbg.io.cloud.ovh.net';
const FOLDER = 'data/synchro_ftp/BASE/QUOT';
const PREVIOUS = 'Q_73_previous-1950-2024_autres-parametres.csv.gz';
const LATEST = 'Q_73_latest-2025-2026_autres-parametres.csv.gz';
const AREA = BoundingBox.create(6, 45, 7, 46);
const FROM = new Date('2016-08-01');
const HEADER = 'NUM_POSTE;NOM_USUEL;LAT;LON;ALTI;AAAAMMJJ;UM;QUM;NEIGETOTX;QNEIGETOTX;NEIGETOT06;QNEIGETOT06';
const OBSERVERS = 'lat;lon;Altitude;geo_id_wmo;geo_id_wigos;name;validity_time;ht_neige';

const gzipped = (...lines: string[]): Response => new Response(new Uint8Array(gzipSync([...lines, ''].join('\n'))));
const tignes = (day: string, depth: string, quality = '1'): string =>
    `73296400;Tignes -S-;45.468333;6.908333;2080;${day};;;99;1;${depth};${quality}`;
const listing = (...files: string[]): Response =>
    new Response(files.map((file) => `<Contents><Key>${FOLDER}/${file}</Key><Size>1</Size></Contents>`).join(''));

function api(files: Record<string, Response>, observers: Record<number, string[]> = {}): ReturnType<typeof fakeJsonApi> {
    return fakeJsonApi({
        [`${BASE}/?list-type=2&prefix=${FOLDER}/Q_`]: listing(...Object.keys(files)),
        [`${BASE}/data/OBS/NIVOSE/nivo_2025.csv.gz`]: gzipped(OBSERVERS, ...(observers[2025] ?? [])),
        [`${BASE}/data/OBS/NIVOSE/nivo_2026.csv.gz`]: gzipped(OBSERVERS, ...(observers[2026] ?? [])),
        ...Object.fromEntries(Object.entries(files).map(([name, file]) => [`${BASE}/${FOLDER}/${name}`, file])),
    });
}

async function read(options: ReturnType<typeof fakeJsonApi>['options']): Promise<SnowMeasurement[]> {
    const values: SnowMeasurement[] = [];
    const archive = new MeteoFranceSnowDepthArchive(options, () => Date.parse('2026-12-28T12:00:00Z'));
    for await (const part of archive.read(AREA, FROM)) values.push(...part);
    return values;
}

describe('MeteoFranceSnowDepthArchive (ADR-0055)', () => {
    it('reads the days since the start from both files of a department, without empty and doubtful values', async () => {
        const { options } = api({
            [PREVIOUS]: gzipped(
                HEADER,
                tignes('20160731', '5'),
                tignes('20160801', '0'),
                tignes('20240101', ''),
                tignes('20240102', '7', '2')
            ),
            [LATEST]: gzipped(HEADER, tignes('20250101', '120')),
        });
        const values = await read(options);
        expect(values.map(({ measuredAt, depthCm }) => [measuredAt.toISOString(), depthCm])).toEqual([
            ['2016-08-01T06:00:00.000Z', 0],
            ['2025-01-01T06:00:00.000Z', 120],
        ]);
        expect(values[0]).toMatchObject({
            stationId: '73296400',
            station: 'Tignes',
            location: { lon: 6.908333, lat: 45.468333 },
            elevationM: 2080,
            provider: { name: 'Météo-France' },
        });
    });

    it('gives a station of the current values the id, name and place it has there', async () => {
        const { options } = api(
            { [LATEST]: gzipped(HEADER, tignes('20250101', '120')) },
            {
                // the observer of the winter before, and a row without the number of the archive
                2025: ['45.4;6.9;2000;7904;0-250-0-73296400;TIGNES OLD;2025-12-31T06:30:00Z;0.9'],
                2026: [
                    '45.47;6.91;2081;7904;0-250-0-73296400;TIGNES_NIVO;2026-12-27T06:30:00Z;0.5',
                    '45.47;6.91;2081;7904;;TIGNES_NIVO;2026-12-27T07:30:00Z;0.5',
                ],
            }
        );
        const [value] = await read(options);
        expect(value).toMatchObject({
            stationId: '7904',
            station: 'Tignes',
            location: { lon: 6.91, lat: 45.47 },
            elevationM: 2081,
            depthCm: 120,
        });
    });

    it('asks only for files of the mountains that reach the period, and leaves out stations elsewhere', async () => {
        const { urls, options } = api({
            'Q_73_avant-1949_autres-parametres.csv.gz': gzipped(HEADER),
            'Q_73_previous-1950-2015_autres-parametres.csv.gz': gzipped(HEADER),
            'Q_75_latest-2025-2026_autres-parametres.csv.gz': gzipped(HEADER),
            'Q_73_latest-2025-2026_RR-T-Vent.csv.gz': gzipped(HEADER),
            [LATEST]: gzipped(HEADER, '73000001;FAR;44.1;6.9;900;20250101;;;9;1;9;1'),
        });
        expect(await read(options)).toEqual([]);
        expect(urls.filter((url) => url.startsWith(`${BASE}/${FOLDER}`))).toEqual([`${BASE}/${FOLDER}/${LATEST}`]);
    });

    it('reads a file again that did not arrive completely', async () => {
        const { options } = api({ [LATEST]: gzipped(HEADER, tignes('20250101', '120')) });
        let broken = false;
        const fetchFn = (url: string): Promise<Response> => {
            if (broken || !url.endsWith(LATEST)) return options.fetchFn(url);
            broken = true;
            const body = new ReadableStream({ start: (controller): void => controller.error(new Error('terminated')) });
            return Promise.resolve(new Response(body));
        };
        const values = await read({ ...options, fetchFn });
        expect(broken).toBe(true);
        expect(values.map(({ depthCm }) => depthCm)).toEqual([120]);
    });

    it('names its edition by the years of the files', async () => {
        const { urls, options } = api({
            [LATEST]: gzipped(HEADER),
            [PREVIOUS]: gzipped(HEADER),
            [PREVIOUS.replace('73', '74')]: gzipped(HEADER),
            'Q_75_previous-1950-2023_autres-parametres.csv.gz': gzipped(HEADER),
        });
        expect(await new MeteoFranceSnowDepthArchive(options).readEdition()).toBe('1950-2024,2025-2026');
        expect(urls).toHaveLength(1);
    });

    it('fails if no file is listed or a column is missing, as the form may have changed', async () => {
        await expect(read(api({}).options)).rejects.toThrow('No files listed');
        const { options } = api({ [LATEST]: gzipped('NUM_POSTE;AAAAMMJJ') });
        await expect(read({ ...options, fetchFn: async (url) => (await options.fetchFn(url)).clone() })).rejects.toThrow(
            'Unexpected columns'
        );
    });
});
