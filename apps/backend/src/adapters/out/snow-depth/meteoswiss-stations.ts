import { z } from 'zod';
import type { JsonClient } from '@/adapters/out/http/json-client';
import { numberIn, readTable } from '@/adapters/out/http/semicolon-table';
import type { WeatherProvider } from '@/domain/snow-depth';

export const METEOSWISS_ID = 'meteoswiss';
export const METEOSWISS_PROVIDER: WeatherProvider = { name: 'MeteoSwiss', url: 'https://www.meteoswiss.admin.ch/' };
const BASE_URL = 'https://data.geo.admin.ch';

/** `ogd-smn`: SwissMetNet, the automatic weather stations; `ogd-nime`: observers at the precipitation stations. */
export type MeteoSwissDataset = 'ogd-smn' | 'ogd-nime';

export interface MeteoSwissStation {
    code: string;
    name: string;
    location: { lon: number; lat: number };
    elevationM: number;
    /** The year of the first value and, if it was closed, of the last one. */
    sinceYear: number;
    tillYear?: number;
    owner: string;
}

/** The stations that measure or have measured the parameter. */
export async function readMeteoSwissStations(
    client: JsonClient,
    dataset: MeteoSwissDataset,
    parameter: string
): Promise<MeteoSwissStation[]> {
    const [stations, inventory] = await Promise.all([
        readMeteoSwissRows(client, `${meteoSwissUrl(dataset)}/${dataset}_meta_stations.csv`),
        readMeteoSwissRows(client, `${meteoSwissUrl(dataset)}/${dataset}_meta_datainventory.csv`),
    ]);
    const periods = new Map(inventory.filter((row) => row.parameter_shortname === parameter).map((row) => [row.station_abbr, row]));
    return stations.flatMap((row) => {
        const { station_abbr: code, station_name: name } = row;
        const lat = numberIn(row.station_coordinates_wgs84_lat);
        const lon = numberIn(row.station_coordinates_wgs84_lon);
        const elevationM = numberIn(row.station_height_masl);
        const period = periods.get(code);
        if (!code || !name || !period || lat === undefined || lon === undefined || elevationM === undefined) return [];
        const tillYear = yearOf(period.data_till);
        return [
            {
                code,
                name,
                location: { lon, lat },
                elevationM,
                sinceYear: yearOf(period.data_since) ?? 0,
                ...(tillYear !== undefined && { tillYear }),
                owner: period.owner ?? '',
            },
        ];
    });
}

/** `granularity` as in the names of the files: `h_now`, `d_recent`, … */
export const meteoSwissFile = (dataset: MeteoSwissDataset, code: string, granularity: string): string =>
    `${meteoSwissUrl(dataset)}/${code.toLowerCase()}/${dataset}_${code.toLowerCase()}_${granularity}.csv`;

export async function readMeteoSwissRows(client: JsonClient, url: string): Promise<Record<string, string>[]> {
    const decode = async (response: Response): Promise<string> => new TextDecoder('latin1').decode(await response.arrayBuffer());
    return readTable(await client.read(url, z.string(), decode));
}

/** `24.12.2026 16:00`, in UTC. */
export function meteoSwissTime(text = ''): Date | undefined {
    const [, day, month, year, time] = /^(\d{2})\.(\d{2})\.(\d{4}) (\d{2}:\d{2})$/.exec(text) ?? [];
    return year ? new Date(`${year}-${month}-${day}T${time}:00Z`) : undefined;
}

const meteoSwissUrl = (dataset: MeteoSwissDataset): string => `${BASE_URL}/ch.meteoschweiz.${dataset}`;
const yearOf = (text: string | undefined): number | undefined => meteoSwissTime(text)?.getUTCFullYear();
