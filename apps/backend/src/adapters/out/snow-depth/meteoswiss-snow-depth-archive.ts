import { z } from 'zod';
import { HttpStatusError, JsonClient, type JsonClientOptions } from '@/adapters/out/http/json-client';
import { numberIn } from '@/adapters/out/http/semicolon-table';
import type { SnowDepthArchive } from '@/application/ports/snow-depth-archive';
import type { GeoArea } from '@/domain/bounding-box';
import type { SnowMeasurement } from '@/domain/snow-depth';
import {
    METEOSWISS_ID,
    METEOSWISS_PROVIDER,
    type MeteoSwissDataset,
    type MeteoSwissStation,
    meteoSwissFile,
    meteoSwissTime,
    readMeteoSwissStations,
} from './meteoswiss-stations';
import { readEachStation } from './read-stations';

interface Network {
    dataset: MeteoSwissDataset;
    /** The snow depth at 6:00 UTC, in centimetres. */
    parameter: string;
    /** Before the code of a station: both networks have stations at a place, with the same code. */
    idPrefix: string;
    /** More than any row has: of the files, which begin up to a century ago, only the end is loaded. */
    maxBytesPerDay: number;
}

const NETWORKS: readonly Network[] = [
    { dataset: 'ogd-smn', parameter: 'htoautd0', idPrefix: '', maxBytesPerDay: 300 },
    { dataset: 'ogd-nime', parameter: 'hto000d0', idPrefix: 'nime-', maxBytesPerDay: 45 },
];
/** Their stations are also in the archive of the SLF. */
const SLF_OWNER = /\bSLF\b/;
/** Patient, as nobody waits and a station that is left out is not read again. */
const RETRY = { attempts: 3, baseDelayMs: 5_000, timeoutMs: 30_000 };
const DAY_MS = 24 * 60 * 60 * 1000;
const TIME = 'reference_timestamp';
const MEASURED_AT_MS = 6 * 60 * 60 * 1000;

/** The past winters of the automatic stations and of the observers of MeteoSwiss, up to two files for each. */
export class MeteoSwissSnowDepthArchive implements SnowDepthArchive {
    readonly id = METEOSWISS_ID;
    private readonly client: JsonClient;

    constructor(
        options: JsonClientOptions,
        private readonly now: () => number = Date.now
    ) {
        this.client = new JsonClient(this.id, { ...options, retry: { ...RETRY, ...options.retry } });
    }

    async *read(area: GeoArea, from: Date): AsyncGenerator<SnowMeasurement[]> {
        for (const network of NETWORKS) {
            const all = await readMeteoSwissStations(this.client, network.dataset, network.parameter);
            const stations = all.filter(
                ({ location, owner, tillYear = Infinity }) =>
                    tillYear >= from.getUTCFullYear() && !SLF_OWNER.test(owner) && area.contains(location)
            );
            yield* readEachStation(stations, async (station) => {
                try {
                    return await this.readStation(network, station, from);
                } catch (reason) {
                    if (reason instanceof HttpStatusError) throw reason;
                    // e.g. a transfer that broke off, which the client does not repeat
                    return this.readStation(network, station, from);
                }
            });
        }
    }

    /** `recent` holds the current year, `historical` everything before. */
    private async readStation(network: Network, station: MeteoSwissStation, from: Date): Promise<SnowMeasurement[]> {
        const { code, sinceYear, tillYear = Infinity } = station;
        const year = new Date(this.now()).getUTCFullYear();
        const measurements: SnowMeasurement[] = [];
        let header: string | undefined;
        if (tillYear >= year) {
            const recent = await this.client.read(meteoSwissFile(network.dataset, code, 'd_recent'), z.string(), (response) =>
                response.text()
            );
            header = headerOf(recent);
            measurements.push(...toMeasurements(network, station, recent, from));
        }
        // second, so that its checked values win where both have a day
        if (sinceYear < year)
            measurements.push(...toMeasurements(network, station, await this.readHistorical(network, code, from, header), from));
        return measurements;
    }

    /** The table since `from` at least. The end is enough if the header of the other file fits it. */
    private async readHistorical({ dataset, maxBytesPerDay }: Network, code: string, from: Date, header?: string): Promise<string> {
        const url = meteoSwissFile(dataset, code, 'd_historical');
        if (header !== undefined) {
            const days = Math.ceil((this.now() - from.getTime()) / DAY_MS);
            const { text, isWhole } = await this.client.readEnd(url, days * maxBytesPerDay);
            if (isWhole) return text;
            const table = `${header}\n${text}`;
            const cells = headerOf(text).split(';');
            const firstDay = meteoSwissTime(cells[header.split(';').indexOf(TIME)]);
            if (cells.length === header.split(';').length && firstDay && firstDay <= from) return table;
        }
        return this.client.read(url, z.string(), (response) => response.text());
    }
}

const headerOf = (table: string): string => table.split('\n', 1)[0]?.trimEnd() ?? '';

function toMeasurements(
    { parameter, idPrefix }: Network,
    { code, name, location, elevationM }: MeteoSwissStation,
    table: string,
    from: Date
): SnowMeasurement[] {
    const header = headerOf(table).split(';');
    const timeColumn = header.indexOf(TIME);
    const depthColumn = header.indexOf(parameter);
    if (timeColumn < 0 || depthColumn < 0) throw new Error(`Unexpected columns for ${code}: ${header.join(';')}`);
    return table.split('\n').flatMap((line) => {
        const cells = line.trimEnd().split(';');
        const day = meteoSwissTime(cells[timeColumn]);
        const depthCm = numberIn(cells[depthColumn]);
        if (!day || day < from || depthCm === undefined) return [];
        const measuredAt = new Date(day.getTime() + MEASURED_AT_MS);
        return [{ stationId: idPrefix + code, station: name, location, elevationM, depthCm, measuredAt, provider: METEOSWISS_PROVIDER }];
    });
}
