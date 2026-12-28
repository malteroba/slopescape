import { z } from 'zod';
import type { JsonClient } from '@/adapters/out/http/json-client';
import { numberIn } from '@/adapters/out/http/semicolon-table';
import type { SnowMeasurement } from '@/domain/snow-depth';
import { unzipFile } from './unzip';

export const DWD_ID = 'dwd';
/** `recent` holds the last 500 days, `historical` everything up to the end of a year; a ZIP archive for each station. */
export const DWD_BASE_URL = 'https://opendata.dwd.de/climate_environment/CDC/observations_germany/climate/daily/more_precip';
/** The list of stations has several megabytes. */
export const DWD_TIMEOUT_MS = 30_000;

/** Columns: id, first day, last day, elevation, latitude, longitude, name (padded with spaces), state. */
const STATION = /^(\d{5}) \d{8} (\d{8})\s+(-?\d+)\s+(-?[\d.]+)\s+(-?[\d.]+)\s+(\S.*?)\s{2,}/;

export interface DwdStation {
    id: string;
    name: string;
    location: { lon: number; lat: number };
    elevationM: number;
}

/** The stations with values on `oldestDay` (`YYYYMMDD`) or later. */
export async function readDwdStations(client: JsonClient, oldestDay: string): Promise<DwdStation[]> {
    const url = `${DWD_BASE_URL}/recent/RR_Tageswerte_Beschreibung_Stationen.txt`;
    const text = await client.read(url, z.string(), async (response) => new TextDecoder('latin1').decode(await response.arrayBuffer()));
    return text.split('\n').flatMap((line) => {
        const [, id, lastDay, elevation, lat, lon, name] = STATION.exec(line) ?? [];
        if (!id || !lastDay || !name || lastDay < oldestDay) return [];
        return [{ id, name, location: { lon: Number(lon), lat: Number(lat) }, elevationM: Number(elevation) }];
    });
}

/** The table with the daily values from the ZIP archive of a station. */
export async function readDwdTable(client: JsonClient, url: string): Promise<string> {
    const archive = await client.read(url, z.instanceof(Buffer), async (response) => Buffer.from(await response.arrayBuffer()));
    const table = await unzipFile(archive, /^produkt_/);
    return table?.toString('latin1') ?? '';
}

/** `undefined` for a day without a snow depth (-999). */
export function dwdMeasurement(station: DwdStation, row: Readonly<Record<string, string>>): SnowMeasurement | undefined {
    const depthCm = numberIn(row.SH_TAG);
    const [, year, month, day] = /^(\d{4})(\d{2})(\d{2})$/.exec(row.MESS_DATUM ?? '') ?? [];
    if (depthCm === undefined || depthCm < 0 || !year) return undefined;
    return {
        stationId: station.id,
        station: station.name,
        location: station.location,
        elevationM: station.elevationM,
        depthCm,
        // read at 7:00 in the morning, CET
        measuredAt: new Date(`${year}-${month}-${day}T06:00:00Z`),
        provider: { name: 'Deutscher Wetterdienst', url: 'https://www.dwd.de/' },
    };
}

/** As in the files: `YYYYMMDD`. */
export const dwdDay = (time: Date): string => time.toISOString().slice(0, 10).replaceAll('-', '');
