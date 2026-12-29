import { z } from 'zod';
import { JsonClient, type JsonClientOptions } from '@/adapters/out/http/json-client';
import type { SnowDepthArchive } from '@/application/ports/snow-depth-archive';
import type { GeoArea } from '@/domain/bounding-box';
import type { SnowMeasurement, WeatherProvider } from '@/domain/snow-depth';

const BASE_URL = 'https://www.dati.lombardia.it/resource';
const PROVIDER: WeatherProvider = { name: 'ARPA Lombardia', url: 'https://www.arpalombardia.it/' };
const STATIONS = 'nf78-nj6b';
/** The snow depths from 2011 to 2020 and those since. */
const OLD_VALUES = 'id9e-7wf3';
const NEW_VALUES = 'uqbu-tt6m';
const FIRST_NEW_YEAR = 2021;
/** An answer for all stations takes a few seconds. */
const RETRY = { attempts: 3, baseDelayMs: 5_000, timeoutMs: 60_000 };
/** 6:00 UTC, as in the other archives. The times are CET all year. */
const HOUR_CET = 7;
/** More than ten years of all stations have; without a limit only 1,000 rows come. */
const MAX_ROWS = 500_000;

/** All numbers are strings. */
const stationsSchema = z.array(
    z.object({
        idsensore: z.string(),
        nomestazione: z.string(),
        quota: z.coerce.number(),
        lng: z.coerce.number(),
        lat: z.coerce.number(),
    })
);
const valuesSchema = z.array(z.object({ idsensore: z.string(), data: z.string(), valore: z.coerce.number() }));

/**
 * Snow depths of the automatic stations of ARPA Lombardia, once a day, from the open data of the region. The current ones come about a day
 * late, so this is an archive without a `SnowDepthSource`.
 */
export class LombardySnowDepthArchive implements SnowDepthArchive {
    readonly id = 'arpa-lombardia';
    readonly hasOnlyEditions = true;
    private readonly client: JsonClient;

    constructor(options: JsonClientOptions) {
        this.client = new JsonClient(this.id, { ...options, retry: { ...RETRY, ...options.retry } });
    }

    /** The last day with values, `2026-02-28`. */
    async readEdition(): Promise<string> {
        const [row] = await this.query(NEW_VALUES, { select: 'max(data) as last' }, z.array(z.object({ last: z.string() })));
        if (!row) throw new Error('No snow depths in the open data of Lombardy');
        return row.last.slice(0, 10);
    }

    async *read(area: GeoArea, from: Date): AsyncGenerator<SnowMeasurement[]> {
        const sensors = await this.query(STATIONS, { where: "tipologia='Altezza Neve'" }, stationsSchema);
        if (sensors.length === 0) throw new Error('No stations with snow depths in the open data of Lombardy');
        const inArea = sensors.filter(({ lng, lat }) => area.contains({ lon: lng, lat }));
        const stations = new Map(inArea.map((sensor) => [sensor.idsensore, sensor]));
        if (stations.size === 0) return;
        const datasets = from.getUTCFullYear() < FIRST_NEW_YEAR ? [OLD_VALUES, NEW_VALUES] : [NEW_VALUES];
        for (const dataset of datasets) {
            const values = await this.readValues(dataset, from);
            yield values.flatMap(({ idsensore, data, valore }) => {
                const station = stations.get(idsensore);
                if (!station) return [];
                return [
                    {
                        stationId: idsensore,
                        station: station.nomestazione,
                        location: { lon: station.lng, lat: station.lat },
                        elevationM: station.quota,
                        depthCm: valore,
                        measuredAt: new Date(`${data}+01:00`),
                        provider: PROVIDER,
                    },
                ];
            });
        }
    }

    /** The valid values (`VA`) of one hour of each day; `NA` is a missing one. */
    private readValues(dataset: string, from: Date): Promise<z.infer<typeof valuesSchema>> {
        const conditions = [
            `data>='${from.toISOString().slice(0, 10)}'`,
            `date_extract_hh(data)=${HOUR_CET}`,
            'date_extract_mm(data)=0',
            "stato='VA'",
        ];
        const clauses = { where: conditions.join(' and '), select: 'idsensore,data,valore', order: 'idsensore,data' };
        return this.query(dataset, clauses, valuesSchema);
    }

    /** By the query language of the portal (SoQL). */
    private query<S extends z.ZodType>(dataset: string, clauses: Record<string, string>, schema: S): Promise<z.infer<S>> {
        const params = new URLSearchParams({ $limit: String(MAX_ROWS) });
        for (const [name, value] of Object.entries(clauses)) params.set('$' + name, value);
        return this.client.read(`${BASE_URL}/${dataset}.json?${params.toString()}`, schema);
    }
}
