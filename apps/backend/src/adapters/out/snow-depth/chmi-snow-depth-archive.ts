import { JsonClient, type JsonClientOptions } from '@/adapters/out/http/json-client';
import type { SnowDepthArchive } from '@/application/ports/snow-depth-archive';
import type { GeoArea } from '@/domain/bounding-box';
import type { SnowMeasurement } from '@/domain/snow-depth';
import { CHMI_ID, CHMI_SNOW_URL, type ChmiStation, chmiMeasurement, readChmiSnowFiles, readChmiStations } from './chmi-stations';
import { readEachStation } from './read-stations';

/** Patient, as nobody waits and a station that is left out is not read again. */
const RETRY = { attempts: 3, baseDelayMs: 5_000, timeoutMs: 60_000 };
const DAY_MS = 24 * 60 * 60 * 1000;
/** More than any row has: of the files, which begin decades ago, only the end is loaded. */
const MAX_BYTES_PER_DAY = 70;
/** `0-20000-0-11414,SCE,06:00,2025-12-31T06:00Z,3.0,,0.0,` with depth and flag, which may be empty. */
const ROW = /^[\w-]+,SCE,06:00,(\d{4}-\d{2}-\d{2}T06:00Z),([\d.]*),([^,]*),/gm;

/** The past winters of the stations of the Czech weather service ČHMÚ, also of those closed since: checked values up to the end of a year. */
export class ChmiSnowDepthArchive implements SnowDepthArchive {
    readonly id = CHMI_ID;
    /** The months after the last edition would be a file with all elements for each station and month. */
    readonly hasOnlyEditions = true;
    private readonly client: JsonClient;

    constructor(options: JsonClientOptions) {
        this.client = new JsonClient(this.id, { ...options, retry: { ...RETRY, ...options.retry } });
    }

    /** `2026-09-05`: when the newest file was written. */
    async readEdition(): Promise<string> {
        const days = [...(await readChmiSnowFiles(this.client)).values()].map((day) => new Date(`${day} UTC`).getTime());
        return new Date(days.reduce((a, b) => Math.max(a, b))).toISOString().slice(0, 10);
    }

    async *read(area: GeoArea, from: Date): AsyncGenerator<SnowMeasurement[]> {
        const stations = (await readChmiStations(this.client, area)).filter(({ until }) => until >= from.toISOString());
        yield* readEachStation(stations, (station) => this.readStation(station, from));
    }

    private async readStation(station: ChmiStation, from: Date): Promise<SnowMeasurement[]> {
        const bytes = Math.ceil((Date.now() - from.getTime()) / DAY_MS) * MAX_BYTES_PER_DAY;
        const { text } = await this.client.readEnd(`${CHMI_SNOW_URL}dly-${station.id}-SCE.csv`, bytes);
        return [...text.matchAll(ROW)].flatMap(([, time = '', depth = '', flag = '']) => {
            const measurement = chmiMeasurement(station, time, depth, flag);
            return measurement && measurement.measuredAt >= from ? [measurement] : [];
        });
    }
}
