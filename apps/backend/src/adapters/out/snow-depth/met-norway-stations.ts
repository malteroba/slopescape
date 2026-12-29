import { z } from 'zod';
import { HttpStatusError, JsonClient, type JsonClientOptions } from '@/adapters/out/http/json-client';
import type { GeoPoint } from '@/domain/bounding-box';
import type { SnowMeasurement, WeatherProvider } from '@/domain/snow-depth';
import { stationName } from './station-name';

export const MET_NORWAY_ID = 'met-norway';
const PROVIDER: WeatherProvider = { name: 'MET Norway', url: 'https://www.met.no/' };
const BASE_URL = 'https://frost.met.no';
/** Daily, at 6:00 UTC. */
const ELEMENT = 'surface_snow_thickness';
/** Leaves out the values that the quality control found to be wrong or very uncertain. */
const QUALITIES = '0,1,2,3,4';
/** No snow, or not everywhere. The other negative number, -3, stands for a depth that could not be measured. */
const NO_SNOW = -1;
/** The answers without any data: no station or no value fits. */
const NOTHING_FOUND: ReadonlySet<number> = new Set([404, 412]);

const sourcesSchema = z.object({
    data: z.array(
        z.object({
            id: z.string(),
            name: z.string(),
            geometry: z.object({ coordinates: z.tuple([z.number(), z.number()]) }).optional(),
            masl: z.number().optional(),
        })
    ),
});
const observationsSchema = z.object({
    data: z.array(
        z.object({
            /** `SN18700:0`: the station and the number of its sensor. */
            sourceId: z.string(),
            referenceTime: z.string(),
            observations: z.array(z.object({ value: z.number(), timeOffset: z.string() })),
        })
    ),
    /** Given if the answer holds only a part. */
    nextLink: z.string().optional(),
});

export interface MetNorwayStation {
    id: string;
    name: string;
    location: GeoPoint;
    elevationM: number;
}

export type MetNorwayOptions = JsonClientOptions & {
    /** From https://frost.met.no/auth/requestCredentials.html */
    clientId: string;
};

/** The service asks for the client ID as the user of HTTP Basic, without a password. */
export function createMetNorwayClient({ clientId, ...options }: MetNorwayOptions): JsonClient {
    const headers = { Authorization: `Basic ${Buffer.from(`${clientId}:`).toString('base64')}` };
    return new JsonClient(MET_NORWAY_ID, { ...options, headers });
}

/** The stations with snow depths in a period, `2016-08-01/now`, or now. */
export async function readMetNorwayStations(client: JsonClient, period = 'now'): Promise<MetNorwayStation[]> {
    const params = new URLSearchParams({ types: 'SensorSystem', country: 'NO', elements: ELEMENT, validtime: period });
    const { data } = await client.read(`${BASE_URL}/sources/v0.jsonld?${params.toString()}`, sourcesSchema);
    return data.flatMap(({ id, name, geometry, masl }) => {
        if (!geometry || masl === undefined) return [];
        const [lon, lat] = geometry.coordinates;
        return [{ id, name: stationName(name), location: { lon, lat }, elevationM: masl }];
    });
}

/** The values of the stations, by `period`: `{ referencetime: '2016-08-01/2026-12-30' }`, or the latest with their highest age. */
export async function readMetNorwayDepths(
    client: JsonClient,
    stations: readonly MetNorwayStation[],
    period: Readonly<Record<string, string>>
): Promise<SnowMeasurement[]> {
    const byId = new Map(stations.map((station) => [station.id, station]));
    const params = new URLSearchParams({
        sources: [...byId.keys()].join(','),
        elements: ELEMENT,
        timeresolutions: 'P1D',
        timeoffsets: 'default',
        qualities: QUALITIES,
        ...period,
    });
    const measurements: SnowMeasurement[] = [];
    let url: string | undefined = `${BASE_URL}/observations/v0.jsonld?${params.toString()}`;
    while (url) {
        const { data, nextLink } = await readObservations(client, url);
        for (const { sourceId, referenceTime, observations } of data) {
            const station = byId.get(sourceId.split(':')[0]!);
            const observation = observations[0];
            if (!station || !observation || (observation.value < 0 && observation.value !== NO_SNOW)) continue;
            measurements.push({
                stationId: station.id,
                station: station.name,
                location: station.location,
                elevationM: station.elevationM,
                depthCm: Math.max(observation.value, 0),
                measuredAt: new Date(Date.parse(referenceTime) + offsetMs(observation.timeOffset)),
                provider: PROVIDER,
            });
        }
        // the client ID goes along
        if (nextLink && !nextLink.startsWith(`${BASE_URL}/`)) throw new Error(`Unexpected link of ${MET_NORWAY_ID}: ${nextLink}`);
        url = nextLink;
    }
    return measurements;
}

async function readObservations(client: JsonClient, url: string): Promise<z.infer<typeof observationsSchema>> {
    try {
        return await client.read(url, observationsSchema);
    } catch (reason) {
        if (reason instanceof HttpStatusError && NOTHING_FOUND.has(reason.status)) return { data: [] };
        throw reason;
    }
}

/** `PT6H` */
const offsetMs = (period: string): number => Number(/^PT(\d+)H$/.exec(period)?.[1] ?? 0) * 60 * 60 * 1000;
