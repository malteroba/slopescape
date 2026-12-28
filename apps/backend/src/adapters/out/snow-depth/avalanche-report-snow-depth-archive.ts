import { z } from 'zod';
import { HttpStatusError, JsonClient, type JsonClientOptions } from '@/adapters/out/http/json-client';
import type { SnowDepthArchive } from '@/application/ports/snow-depth-archive';
import type { GeoArea } from '@/domain/bounding-box';
import type { SnowMeasurement } from '@/domain/snow-depth';
import { AVALANCHE_REPORT_ID, CM_PER_M, readAvalancheReportStations, readGzippedText } from './avalanche-report-stations';
import { readEachStation } from './read-stations';

/** Several megabytes, and nobody waits. */
const RETRY = { attempts: 3, baseDelayMs: 5_000, timeoutMs: 60_000 };

/** Files of a station, those that reach back the farthest first; there are others with the last week only. */
const PAST_VALUES = [
    // Tyrol: all winters by day
    /^https:\/\/wiski\.tirol\.gv\.at\/lawine\/grafiken\/smet\/all\//,
    // the hydrographic service of Tyrol, whose files with all winters are listed but missing: a year, every 15 minutes
    /^https:\/\/wiski\.tirol\.gv\.at\/lawine\/grafiken\/smet\/winter\//,
    // South Tyrol: all winters by day
    /^https:\/\/geoservices\.buergernetz\.bz\.it\/services\/meteo\/v1\/station\/data\/smetwinterstats\//,
    // Carinthia, Salzburg and Styria: a year, every ten minutes
    /^https:\/\/smet\.hydrographie\.info\/.+_12m\.smet$/,
    /^https:\/\/lawinen\.at\/smet\/(sbg|stm)\/jahr\//,
];

const NOT_FOUND = 404;

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
/** The days of all operators are those of Central European Time, also in summer. */
const CET_MS = HOUR_MS;
/** A sensor above bare ground is a little off; anything lower stands for no value. */
const MIN_DEPTH_CM = -10;

/** The past winters of the avalanche warning services, with a file in the format SMET for each station. */
export class AvalancheReportSnowDepthArchive implements SnowDepthArchive {
    readonly id = AVALANCHE_REPORT_ID;
    private readonly client: JsonClient;

    constructor(
        options: JsonClientOptions,
        private readonly now: () => number = Date.now
    ) {
        this.client = new JsonClient(this.id, { ...options, retry: { ...RETRY, ...options.retry } });
    }

    async *read(area: GeoArea, from: Date): AsyncGenerator<SnowMeasurement[]> {
        const stations = await readAvalancheReportStations(this.client);
        const files = stations.flatMap(({ current, dataUrls }) => {
            const urls = PAST_VALUES.flatMap((pattern) => dataUrls.filter((url) => pattern.test(url)));
            return urls.length > 0 && area.contains(current.location) ? [{ station: current, urls }] : [];
        });
        yield* readEachStation(files, async ({ station, urls }) => {
            const text = await this.readFirst(urls);
            return dailyDepths(text, from.getTime(), this.now()).map((day) => ({ ...station, ...day }));
        });
    }

    /** The first of the files that exists. */
    private async readFirst([url = '', ...others]: readonly string[]): Promise<string> {
        try {
            return await this.client.read(url, z.string().startsWith('SMET'), readGzippedText);
        } catch (reason) {
            if (others.length > 0 && reason instanceof HttpStatusError && reason.status === NOT_FOUND) return this.readFirst(others);
            throw reason;
        }
    }
}

/** The median of each complete day, since single values can be far off. Files with a value a day have the mean, at the start of the day. */
function dailyDepths(smet: string, from: number, now: number): Pick<SnowMeasurement, 'depthCm' | 'measuredAt'>[] {
    const [header = '', data = ''] = smet.split('[DATA]');
    const fields = /^fields\s*=\s*(.+)$/m.exec(header)?.[1]?.trim().split(/\s+/) ?? [];
    const column = fields.indexOf('HS');
    if (column === -1) return [];
    const today = Math.floor((now + CET_MS) / DAY_MS);
    const days = new Map<number, number[]>();
    for (const line of data.split('\n')) {
        const values = line.trim().split(/\s+/);
        const depthCm = Number(values[column]) * CM_PER_M;
        const time = localTime(values[0] ?? '');
        const day = Math.floor(time / DAY_MS);
        // also leaves out what is no number
        if (!(depthCm >= MIN_DEPTH_CM && time >= from && day < today)) continue;
        const depths = days.get(day);
        if (depths) depths.push(Math.max(0, depthCm));
        else days.set(day, [Math.max(0, depthCm)]);
    }
    return [...days].map(([day, depths]) => ({ depthCm: median(depths), measuredAt: new Date(day * DAY_MS + DAY_MS / 2 - CET_MS) }));
}

/** `2026-12-26T23:00:00Z`, or without a zone in CET: milliseconds in CET. */
const localTime = (timestamp: string): number => (timestamp.endsWith('Z') ? Date.parse(timestamp) + CET_MS : Date.parse(`${timestamp}Z`));

const median = (values: readonly number[]): number => values.toSorted((a, b) => a - b)[Math.floor(values.length / 2)]!;
