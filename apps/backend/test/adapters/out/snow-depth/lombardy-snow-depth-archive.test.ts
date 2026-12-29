import { describe, expect, it } from 'vitest';
import { LombardySnowDepthArchive } from '@/adapters/out/snow-depth/lombardy-snow-depth-archive';
import { BoundingBox } from '@/domain/bounding-box';
import type { SnowMeasurement } from '@/domain/snow-depth';
import { fakeJsonApi } from '~/fakes/fake-json-api';

const API = 'https://www.dati.lombardia.it/resource';
const STATIONS = `${API}/nf78-nj6b.json`;
const OLD_VALUES = `${API}/id9e-7wf3.json`;
const NEW_VALUES = `${API}/uqbu-tt6m.json`;
const BOX = BoundingBox.create(8, 45, 11, 47);

const OGA = { idsensore: '8009', nomestazione: 'Valdisotto Oga S. Colombano', quota: '2300', lng: '10.306', lat: '46.4536' };
const row = (day: string, valore: string, idsensore = '8009'): unknown => ({ idsensore, data: `${day}T07:00:00.000`, valore });

async function read(answers: Record<string, unknown>, from: string): Promise<{ values: SnowMeasurement[]; urls: string[] }> {
    const { urls, options } = fakeJsonApi(answers);
    const values: SnowMeasurement[] = [];
    for await (const part of new LombardySnowDepthArchive(options).read(BOX, new Date(from))) values.push(...part);
    return { values, urls };
}

describe('LombardySnowDepthArchive (ADR-0055)', () => {
    it('reads the valid values of the stations in the area from both datasets', async () => {
        const { values, urls } = await read(
            {
                [STATIONS]: [OGA, { ...OGA, idsensore: '1', lat: '44.5' }],
                [OLD_VALUES]: [row('2016-08-01', '0'), row('2016-08-01', '5', '1')],
                [NEW_VALUES]: [row('2026-02-28', '143')],
            },
            '2016-08-01'
        );

        const station = {
            stationId: '8009',
            station: 'Valdisotto Oga S. Colombano',
            location: { lon: 10.306, lat: 46.4536 },
            elevationM: 2300,
            provider: { name: 'ARPA Lombardia', url: 'https://www.arpalombardia.it/' },
        };
        expect(values).toEqual([
            { ...station, depthCm: 0, measuredAt: new Date('2016-08-01T06:00:00Z') },
            { ...station, depthCm: 143, measuredAt: new Date('2026-02-28T06:00:00Z') },
        ]);
        expect(new URL(urls[1] ?? '').searchParams.get('$where')).toBe(
            "data>='2016-08-01' and date_extract_hh(data)=7 and date_extract_mm(data)=0 and stato='VA'"
        );
    });

    it('leaves out the old dataset once no winter reaches into it', async () => {
        const { values, urls } = await read({ [STATIONS]: [OGA], [NEW_VALUES]: [row('2026-02-28', '143')] }, '2021-08-01');
        expect(values).toHaveLength(1);
        expect(urls).toHaveLength(2);
    });

    it('names the edition after the last day', async () => {
        const { options } = fakeJsonApi({ [NEW_VALUES]: [{ last: '2026-02-28T23:50:00.000' }] });
        expect(await new LombardySnowDepthArchive(options).readEdition()).toBe('2026-02-28');
    });
});
