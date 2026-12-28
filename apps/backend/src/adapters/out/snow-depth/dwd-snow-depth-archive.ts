import { z } from 'zod';
import { HttpStatusError, JsonClient, type JsonClientOptions } from '@/adapters/out/http/json-client';
import { readTable } from '@/adapters/out/http/semicolon-table';
import type { SnowDepthArchive } from '@/application/ports/snow-depth-archive';
import type { GeoArea } from '@/domain/bounding-box';
import type { SnowMeasurement } from '@/domain/snow-depth';
import {
    DWD_BASE_URL,
    DWD_ID,
    DWD_TIMEOUT_MS,
    type DwdStation,
    dwdDay,
    dwdMeasurement,
    readDwdStations,
    readDwdTable,
} from './dwd-stations';
import { readEachStation } from './read-stations';

/** Links in the listings, e.g. `tageswerte_RR_00275_19510101_20251231_hist.zip` and `tageswerte_RR_00275_akt.zip`. */
const FILE = /href="(tageswerte_RR_(\d{5})_(?:\d{8}_(\d{8})_hist|akt)\.zip)"/g;

/** Patient, as nobody waits and a station that is left out is not read again. */
const RETRY = { attempts: 3, baseDelayMs: 5_000, timeoutMs: DWD_TIMEOUT_MS };

interface StationFile {
    url: string;
    /** `YYYYMMDD`; open for the recent days. */
    lastDay?: string;
}

/** The past winters of the precipitation stations of the Deutscher Wetterdienst, also of closed ones: up to two files for each. */
export class DwdSnowDepthArchive implements SnowDepthArchive {
    readonly id = DWD_ID;
    private readonly client: JsonClient;

    constructor(options: JsonClientOptions) {
        this.client = new JsonClient(this.id, { ...options, retry: { ...RETRY, ...options.retry } });
    }

    /** The last day of the checked values, `20251231`: part of the names of their files. */
    async readEdition(): Promise<string> {
        const files = await this.readListing('historical');
        return [...files.values()].reduce((newest, { lastDay = '' }) => (lastDay > newest ? lastDay : newest), '');
    }

    async *read(area: GeoArea, from: Date): AsyncGenerator<SnowMeasurement[]> {
        const fromDay = dwdDay(from);
        const stations = (await readDwdStations(this.client, fromDay)).filter(({ location }) => area.contains(location));
        if (stations.length === 0) return;
        const historical = await this.readListing('historical');
        const recent = await this.readListing('recent');
        yield* readEachStation(stations, async (station) => {
            const files = [historical.get(station.id), recent.get(station.id)].filter((file) => file !== undefined);
            try {
                return await this.readStation(station, files, fromDay);
            } catch (reason) {
                if (reason instanceof HttpStatusError) throw reason;
                // e.g. a transfer that broke off, which the client does not repeat
                return this.readStation(station, files, fromDay);
            }
        });
    }

    /** The files by station. Their names hold the period, and not every station has both. */
    private async readListing(directory: 'historical' | 'recent'): Promise<Map<string, StationFile>> {
        const url = `${DWD_BASE_URL}/${directory}/`;
        const html = await this.client.read(url, z.string(), (response) => response.text());
        const files = new Map<string, StationFile>();
        for (const [, name = '', id = '', lastDay] of html.matchAll(FILE)) {
            files.set(id, { url: url + name, ...(lastDay && { lastDay }) });
        }
        if (files.size === 0) throw new Error(`No files listed at ${url}`);
        return files;
    }

    private async readStation(station: DwdStation, files: readonly StationFile[], fromDay: string): Promise<SnowMeasurement[]> {
        const measurements: SnowMeasurement[] = [];
        // the recent file repeats days of the historical one, which are checked
        let lastRead = '';
        for (const { url, lastDay } of files) {
            if (lastDay && lastDay < fromDay) continue;
            const table = await readDwdTable(this.client, url);
            for (const row of readTable(selectRows(table, (day) => day >= fromDay && day > lastRead))) {
                const measurement = dwdMeasurement(station, row);
                if (measurement) measurements.push(measurement);
            }
            lastRead = lastDay ?? '';
        }
        return measurements;
    }
}

/** The table with some of its days only, as many begin decades ago; the day is the second column. */
function selectRows(table: string, wanted: (day: string) => boolean): string {
    const [header = '', ...rows] = table.split('\n');
    return [header, ...rows.filter((row) => wanted(row.split(';', 2)[1] ?? ''))].join('\n');
}
