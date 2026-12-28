import { z } from 'zod';
import type { JsonClient } from '@/adapters/out/http/json-client';
import { fromUtm } from '@/domain/projections/utm';
import type { SnowMeasurement } from '@/domain/snow-depth';
import { stationName } from './station-name';

export const METEOTRENTINO_ID = 'meteotrentino';
export const METEOTRENTINO_URL = 'https://dati.meteotrentino.it/service.asmx';
const PROVIDER = { name: 'Meteotrentino', url: 'https://www.meteotrentino.it/' };
const UTM_ZONE = 32;

export type MeteotrentinoStation = Omit<SnowMeasurement, 'depthCm' | 'measuredAt'>;

/** The places where observers measure snow, also those given up. */
export async function readMeteotrentinoStations(client: JsonClient): Promise<MeteotrentinoStation[]> {
    const records = await readRecords(client, 'listaCampiNeve', 'anagrafica_neve');
    return records.flatMap(({ codice, nome, quota, utmlat, utmlon }) => {
        // the names are swapped: `utmlat` is the easting
        const easting = Number(utmlat);
        const northing = Number(utmlon);
        if (!codice || !nome || !quota || !(easting > 0) || !(northing > 0)) return [];
        return [
            {
                stationId: codice,
                station: stationName(nome),
                location: fromUtm(UTM_ZONE, easting, northing),
                elevationM: Number(quota),
                provider: PROVIDER,
            },
        ];
    });
}

/** The answers are flat lists of records, which need no XML parser. */
export async function readRecords(client: JsonClient, operation: string, element: string): Promise<Record<string, string>[]> {
    const xml = await client.read(`${METEOTRENTINO_URL}/${operation}`, z.string().includes('<ArrayOf'), (response) => response.text());
    return [...xml.matchAll(new RegExp(`<${element}>(.*?)</${element}>`, 'gs'))].map(([, record = '']) =>
        Object.fromEntries([...record.matchAll(/<(\w+)>([^<]*)<\/\1>/g)].map(([, name = '', value = '']) => [name, value.trim()]))
    );
}

/** `025`, `25 ` → 25; `undefined` for `///`, where nothing was measured. */
export const surveyDepth = (depth: string | null | undefined): number | undefined =>
    /^\d+$/.test(depth?.trim() ?? '') ? Number(depth) : undefined;

/** `2026-12-24` and `940` → 9:40 in Trento; 8:00, the usual time, if that is missing. */
export function surveyTime(day: string, time = ''): Date | undefined {
    const clock = /^\d{3,4}$/.test(time) ? time.padStart(4, '0') : '0800';
    const asUtc = new Date(`${day}T${clock.slice(0, 2)}:${clock.slice(2)}:00Z`);
    if (Number.isNaN(asUtc.getTime())) return undefined;
    const hour = HOUR_IN_TRENTO.format(asUtc);
    const offsetHours = (Number(hour) - asUtc.getUTCHours() + 24) % 24;
    return new Date(asUtc.getTime() - offsetHours * 60 * 60 * 1000);
}

const HOUR_IN_TRENTO = new Intl.DateTimeFormat('en', { timeZone: 'Europe/Rome', hour: 'numeric', hourCycle: 'h23' });
