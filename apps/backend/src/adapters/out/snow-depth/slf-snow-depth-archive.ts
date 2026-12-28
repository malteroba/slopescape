import { JsonClient, type JsonClientOptions } from '@/adapters/out/http/json-client';
import type { SnowDepthArchive } from '@/application/ports/snow-depth-archive';
import type { GeoArea } from '@/domain/bounding-box';
import type { SnowMeasurement } from '@/domain/snow-depth';
import { SLF_ID, SLF_PROVIDER, measuresSnow } from './slf-stations';

const BASE_URL = 'https://measurement-data.slf.ch';
/** Automatic stations (a value of midnight UTC per day) and observers (6:00 UTC): the stations and all values since the beginning. */
const NETWORKS = [
    { stations: `${BASE_URL}/imis/stations.csv`, depths: `${BASE_URL}/imis/data/daily_snow_values/daily_snow.csv` },
    { stations: `${BASE_URL}/study-plot/stations.csv`, depths: `${BASE_URL}/study-plot/data/all-stations.csv` },
] as const;
/** The files have 50 to 100 MB. */
const RETRY = { attempts: 3, baseDelayMs: 5_000, timeoutMs: 60_000 };
const PART_SIZE = 20_000;
/** Without snow the sensors read a few centimetres too little; lower values are errors. */
const MIN_SENSOR_ERROR_CM = -5;

/** Only names with a comma are quoted; the check first, as the files have a million rows without. */
const splitRow = (row: string): string[] =>
    row.includes('"') ? row.split(/,(?=(?:[^"]*"[^"]*")*[^"]*$)/).map((value) => value.replaceAll('"', '')) : row.split(',');

type Station = Omit<SnowMeasurement, 'depthCm' | 'measuredAt'>;

/** The past winters of the stations of the SLF, also of closed ones, from two files with all values by day. */
export class SlfSnowDepthArchive implements SnowDepthArchive {
    readonly id = SLF_ID;
    private readonly client: JsonClient;

    constructor(options: JsonClientOptions) {
        this.client = new JsonClient(this.id, { ...options, retry: { ...RETRY, ...options.retry } });
    }

    async *read(area: GeoArea, from: Date): AsyncGenerator<SnowMeasurement[]> {
        for (const network of NETWORKS) {
            const stations = await this.readStations(network.stations, area);
            if (stations.size > 0) yield* this.readDepths(network.depths, stations, from.toISOString().slice(0, 10));
        }
    }

    private async readStations(url: string, area: GeoArea): Promise<Map<string, Station>> {
        const stations = new Map<string, Station>();
        for await (const rows of this.readRows(url, ['station_code', 'label', 'lon', 'lat', 'elevation', 'station_type'])) {
            for (const [stationId = '', station = '', lon, lat, elevation, type] of rows) {
                const location = { lon: Number(lon), lat: Number(lat) };
                if (!elevation || !measuresSnow(type) || !area.contains(location)) continue;
                stations.set(stationId, { stationId, station, location, elevationM: Number(elevation), provider: SLF_PROVIDER });
            }
        }
        return stations;
    }

    /** The files are in the order of the days, so every part has values of all stations. */
    private async *readDepths(url: string, stations: ReadonlyMap<string, Station>, from: string): AsyncGenerator<SnowMeasurement[]> {
        let part: SnowMeasurement[] = [];
        for await (const rows of this.readRows(url, ['station_code', 'measure_date', 'HS'])) {
            for (const [code = '', date = '', depth] of rows) {
                const station = stations.get(code);
                // `2016-08-01 06:00:00+00:00`
                if (!station || !depth || date < from) continue;
                const depthCm = Number(depth);
                if (depthCm < MIN_SENSOR_ERROR_CM) continue;
                part.push({ ...station, depthCm: Math.max(depthCm, 0), measuredAt: new Date(date.replace(' ', 'T')) });
            }
            if (part.length >= PART_SIZE) {
                yield part;
                part = [];
            }
        }
        yield part;
    }

    /**
     * The given columns of a CSV file.
     *
     * @throws if a column is missing.
     */
    private async *readRows(url: string, columns: readonly string[]): AsyncGenerator<(string | undefined)[][]> {
        let indices: number[] | undefined;
        for await (const lines of this.client.readLines(url)) {
            const rows = lines.filter((line) => line !== '').map((line) => splitRow(line.trimEnd()));
            if (!indices) {
                const header = rows.shift();
                if (!header) continue;
                indices = columns.map((column) => header.indexOf(column));
                if (indices.includes(-1)) throw new Error(`Unexpected columns in ${url}: ${header.join(',')}`);
            }
            const wanted = indices;
            yield rows.map((row) => wanted.map((i) => row[i]));
        }
    }
}
