import { z } from 'zod';
import { HttpStatusError, JsonClient, type JsonClientOptions } from '@/adapters/out/http/json-client';
import { numberIn } from '@/adapters/out/http/semicolon-table';
import type { SnowDepthArchive } from '@/application/ports/snow-depth-archive';
import type { GeoArea, GeoPoint } from '@/domain/bounding-box';
import { fromWebMercator } from '@/domain/projections/web-mercator';
import type { SnowMeasurement, WeatherProvider } from '@/domain/snow-depth';
import { readEachStation } from './read-stations';

const BASE_URL = 'https://ehyd.gv.at/services';
/** Named and linked as the licence asks for. */
const PROVIDER: WeatherProvider = { name: 'ehyd.gv.at', url: 'https://ehyd.gv.at' };
/** Patient, as nobody waits and a station that is left out is not read again. The list of stations has 7 MB. */
const RETRY = { attempts: 3, baseDelayMs: 5_000, timeoutMs: 60_000 };
const DAY_MS = 24 * 60 * 60 * 1000;
/** More than any row has: of the files, which begin in 1970, only the end is loaded. */
const MAX_BYTES_PER_DAY = 32;
/** The number of the file with the name and the heights of a station. */
const MASTER_DATA = 1;

const listSchema = z.object({
    features: z.array(
        z.object({
            geometry: z.object({ coordinates: z.tuple([z.number(), z.number()]) }),
            properties: z.object({ fjson: z.string().nullish() }),
        })
    ),
});
/** The files of a station, as JSON within the JSON. */
const filesSchema = z.array(
    z.object({ hzbnr: z.string(), filenr: z.number(), fileto: z.number(), ftime: z.number(), ftyp: z.string().nullable() })
);

interface Station {
    id: string;
    location: GeoPoint;
    /** The number of the file with the snow depths, the last year it reaches into and when it was written, in seconds since 1970. */
    file: number;
    lastYear: number;
    writtenAt: number;
}

/**
 * Checked daily snow depths of the observers of the Austrian hydrographic service, up to the last yearbook. There are no current
 * values, so this is an archive without a `SnowDepthSource`.
 */
export class EhydSnowDepthArchive implements SnowDepthArchive {
    readonly id = 'ehyd';
    readonly hasOnlyEditions = true;
    private readonly client: JsonClient;

    constructor(options: JsonClientOptions) {
        this.client = new JsonClient(this.id, { ...options, retry: { ...RETRY, ...options.retry } });
    }

    /** `2023 of 2026-04-24`: the last year and when the newest file was written, which also changes with a correction. */
    async readEdition(): Promise<string> {
        const stations = await this.readStations();
        const newest = (values: number[]): number => values.reduce((a, b) => Math.max(a, b), 0);
        const writtenAt = new Date(newest(stations.map((station) => station.writtenAt)) * 1000);
        return `${newest(stations.map(({ lastYear }) => lastYear))} of ${writtenAt.toISOString().slice(0, 10)}`;
    }

    async *read(area: GeoArea, from: Date): AsyncGenerator<SnowMeasurement[]> {
        const stations = (await this.readStations()).filter(
            ({ location, lastYear }) => lastYear >= from.getUTCFullYear() && area.contains(location)
        );
        yield* readEachStation(stations, async (station) => {
            try {
                return await this.readStation(station, from);
            } catch (reason) {
                if (reason instanceof HttpStatusError) throw reason;
                // e.g. a transfer that broke off, which the client does not repeat
                return this.readStation(station, from);
            }
        });
    }

    private async readStations(): Promise<Station[]> {
        const { features } = await this.client.read(`${BASE_URL}/Messstellen?filter=nlv`, listSchema);
        const stations = features.flatMap(({ geometry, properties }) => {
            const files = filesSchema.parse(JSON.parse(properties.fjson ?? '[]'));
            const depths = files.find(({ ftyp }) => ftyp === 'nlv_schneehoehe');
            if (!depths) return [];
            const [x, y] = geometry.coordinates;
            return [
                {
                    id: depths.hzbnr,
                    location: fromWebMercator(x, y),
                    file: depths.filenr,
                    lastYear: depths.fileto,
                    writtenAt: depths.ftime,
                },
            ];
        });
        if (stations.length === 0) throw new Error('No stations with snow depths listed');
        return stations;
    }

    private async readStation(station: Station, from: Date): Promise<SnowMeasurement[]> {
        const { id, location } = station;
        const decode = async (response: Response): Promise<string> => new TextDecoder('latin1').decode(await response.arrayBuffer());
        const masterData = await this.client.read(fileUrl(id, MASTER_DATA), z.string(), decode);
        const name = /^Messstelle:\s*(\S.*?)\s*$/m.exec(masterData)?.[1];
        const elevationM = currentElevation(masterData);
        if (!name || elevationM === undefined) throw new Error(`Unexpected master data of station ${id}`);
        return (await this.readDepths(station, from)).map(({ day, depthCm }) => ({
            stationId: id,
            station: name,
            location,
            elevationM,
            depthCm,
            // 7:00, CET all year
            measuredAt: new Date(day + 6 * 60 * 60 * 1000),
            provider: PROVIDER,
        }));
    }

    /** The end of the file is enough if it reaches back to `from`. */
    private async readDepths({ id, file, lastYear }: Station, from: Date): Promise<DayDepth[]> {
        const url = fileUrl(id, file);
        const days = (Date.UTC(lastYear + 1, 0) - from.getTime()) / DAY_MS;
        const { text, isWhole } = await this.client.readEnd(url, Math.ceil(days * MAX_BYTES_PER_DAY));
        const rows = toRows(text);
        const reaches = isWhole || (rows[0] !== undefined && rows[0].day <= from.getTime());
        const all = reaches ? rows : toRows(await this.client.read(url, z.string(), (response) => response.text()));
        return all.flatMap(({ day, depthCm }) => (day >= from.getTime() && depthCm !== undefined ? [{ day, depthCm }] : []));
    }
}

interface DayDepth {
    /** Midnight UTC. */
    day: number;
    depthCm: number;
}

const fileUrl = (id: string, file: number): string => `${BASE_URL}/MessstellenExtraData/nlv?id=${id}&file=${file}`;

/** `31.12.2022 07:00:00   ;    25`; no depth where it says `Lücke`. `0,001` stands for less than half a centimetre. */
const toRows = (text: string): (Omit<DayDepth, 'depthCm'> & { depthCm?: number })[] =>
    [...text.matchAll(/^(\d{2})\.(\d{2})\.(\d{4}) 07:00:00\s*;\s*(\S*)/gm)].map(([, day, month, year, value = '']) => {
        const depthCm = numberIn(value.replace(',', '.'));
        return { day: Date.UTC(Number(year), Number(month) - 1, Number(day)), ...(depthCm !== undefined && { depthCm }) };
    });

/** The last one of the list `valid since – height`, as stations are moved now and then. */
function currentElevation(masterData: string): number | undefined {
    const section = /^Höhe:([\s\S]*?)^Geographische/m.exec(masterData)?.[1] ?? '';
    const heights = [...section.matchAll(/^\s*(\d{2})\.(\d{2})\.(\d{4})\s+(-?[\d.,]+)\s*$/gm)]
        .map(([, day, month, year, height = '']) => ({ since: `${year}-${month}-${day}`, elevationM: numberIn(height.replace(',', '.')) }))
        .toSorted((a, b) => a.since.localeCompare(b.since));
    return heights.at(-1)?.elevationM;
}
