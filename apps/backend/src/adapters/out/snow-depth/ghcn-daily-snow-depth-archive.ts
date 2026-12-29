import { parquetReadObjects } from 'hyparquet';
import { z } from 'zod';
import { JsonClient, type JsonClientOptions } from '@/adapters/out/http/json-client';
import type { SnowDepthArchive } from '@/application/ports/snow-depth-archive';
import type { GeoArea } from '@/domain/bounding-box';
import type { SnowMeasurement, WeatherProvider } from '@/domain/snow-depth';
import { RATED_WINTERS, averageWinters } from '@/domain/snow-reliability';

/** The copy of the dataset that NOAA publishes for downloads. */
const BASE_URL = 'https://noaa-ghcn-pds.s3.amazonaws.com';
const PROVIDER: WeatherProvider = {
    name: 'NOAA GHCN-Daily',
    url: 'https://www.ncei.noaa.gov/products/land-based-station/global-historical-climatology-network-daily',
};
/** The list of stations has 11 MB, the other files about 1.5 MB. */
const RETRY = { attempts: 3, baseDelayMs: 5_000, timeoutMs: 60_000 };
/** Stations of the USA other than those of SNOTEL (`USS…`), which are read from their operator. */
const STATION_ID = /^US[^S]/;
const FILE = /<Key>([^<]+\.parquet)<\/Key>/g;
const COLUMNS = ['ID', 'DATE', 'DATA_VALUE', 'Q_FLAG'];
const UNKNOWN_ELEVATION_M = -999.9;
/** Most observers measure in the morning; only a part of the values has its time. */
const MEASURING_HOUR = 7;
const DEGREES_PER_HOUR = 15;
const HOUR_MS = 60 * 60 * 1000;

type Station = Omit<SnowMeasurement, 'depthCm' | 'measuredAt'>;

interface DayDepth {
    stationId: string;
    /** `20261228` */
    day: string;
    depthMm: number;
}

/**
 * Checked daily values of the weather stations and observers in the USA, from the collection of NOAA. They come a few days late, so
 * this is an archive without a `SnowDepthSource`. Other countries are left out: their weather services have terms of their own.
 */
export class GhcnDailySnowDepthArchive implements SnowDepthArchive {
    readonly id = 'ghcn-daily';
    readonly isSparse = true;
    private readonly client: JsonClient;
    private readonly now: () => number;

    constructor(options: JsonClientOptions & { now?: () => number }) {
        this.client = new JsonClient(this.id, { ...options, retry: { ...RETRY, ...options.retry } });
        this.now = options.now ?? Date.now;
    }

    /**
     * Reads the files twice: most observers have measured for too few winters to count for the snow reliability, which only shows at
     * the end. Without them the database gets little more than half of the values and a seventh of the stations.
     */
    async *read(area: GeoArea, from: Date): AsyncGenerator<SnowMeasurement[]> {
        const stations = await this.readStations(area);
        /** Measured days by station and month. */
        const measuredDays = new Map<string, Map<string, number>>();
        for await (const depths of this.readDepths(stations, from)) {
            for (const { stationId, day } of depths) {
                const months = measuredDays.get(stationId) ?? new Map<string, number>();
                const month = `${day.slice(0, 4)}-${day.slice(4, 6)}`;
                measuredDays.set(stationId, months.set(month, (months.get(month) ?? 0) + 1));
            }
        }
        if (measuredDays.size === 0) throw new Error('No snow depths found');
        for (const id of stations.keys()) {
            if (!hasEnoughWinters(measuredDays.get(id) ?? new Map(), from)) stations.delete(id);
        }
        for await (const depths of this.readDepths(stations, from)) {
            yield depths.map(({ stationId, day, depthMm }) => {
                const station = stations.get(stationId)!;
                return { ...station, depthCm: depthMm / 10, measuredAt: measuringTime(day, station.location.lon) };
            });
        }
    }

    /** A table with columns of fixed width, described in `readme.txt`. */
    private async readStations(area: GeoArea): Promise<Map<string, Station>> {
        const stations = new Map<string, Station>();
        for await (const lines of this.client.readLines(`${BASE_URL}/ghcnd-stations.txt`)) {
            for (const line of lines) {
                const stationId = line.slice(0, 11);
                if (!STATION_ID.test(stationId)) continue;
                const location = { lat: Number(line.slice(12, 20)), lon: Number(line.slice(21, 30)) };
                const elevationM = Number(line.slice(31, 37));
                if (elevationM === UNKNOWN_ELEVATION_M || !area.contains(location)) continue;
                stations.set(stationId, { stationId, station: line.slice(41, 71).trim(), location, elevationM, provider: PROVIDER });
            }
        }
        return stations;
    }

    /** The values of the given stations that passed the checks of NOAA. */
    private async *readDepths(stations: ReadonlyMap<string, Station>, from: Date): AsyncGenerator<DayDepth[]> {
        const fromDay = from.toISOString().slice(0, 10).replaceAll('-', '');
        for (let year = from.getUTCFullYear(); year <= new Date(this.now()).getUTCFullYear(); year++) {
            for (const url of await this.listFiles(year)) {
                const file = await this.client.read(url, z.instanceof(ArrayBuffer), (response) => response.arrayBuffer());
                const rows = await parquetReadObjects({ file, columns: COLUMNS });
                yield rows.flatMap(({ ID, DATE, DATA_VALUE, Q_FLAG }) => {
                    const depth = { stationId: String(ID), day: String(DATE), depthMm: Number(DATA_VALUE) };
                    return Q_FLAG || depth.day < fromDay || !stations.has(depth.stationId) ? [] : [depth];
                });
            }
        }
    }

    /** Written anew every day under other names. */
    private async listFiles(year: number): Promise<string[]> {
        const url = `${BASE_URL}/?list-type=2&prefix=parquet/by_year/YEAR=${year}/ELEMENT=SNWD/`;
        const xml = await this.client.read(url, z.string(), (response) => response.text());
        return [...xml.matchAll(FILE)].map(([, key]) => `${BASE_URL}/${key}`);
    }
}

/** Whether the station will count for the snow reliability. */
function hasEnoughWinters(measuredDays: ReadonlyMap<string, number>, from: Date): boolean {
    const months = [...measuredDays].map(([month, days]) => ({ month, measuredDays: days, snowDays: 0 }));
    return averageWinters(months, from.getUTCFullYear() + RATED_WINTERS) !== undefined;
}

/** In the morning of the day by the sun. */
function measuringTime(day: string, lon: number): Date {
    const midnight = Date.UTC(Number(day.slice(0, 4)), Number(day.slice(4, 6)) - 1, Number(day.slice(6)));
    return new Date(midnight + (MEASURING_HOUR - Math.round(lon / DEGREES_PER_HOUR)) * HOUR_MS);
}
