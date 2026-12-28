import { z } from 'zod';
import { JsonClient, type JsonClientOptions } from '@/adapters/out/http/json-client';
import type { SnowDepthArchive } from '@/application/ports/snow-depth-archive';
import type { GeoArea } from '@/domain/bounding-box';
import { distanceKm } from '@/domain/geo-distance';
import type { SnowMeasurement } from '@/domain/snow-depth';
import { GEOSPHERE_ID, GEOSPHERE_PROVIDER, readTawesStations } from './geosphere-stations';
import { stationName } from './station-name';

const BASE_URL = 'https://dataset.api.hub.geosphere.at/v1/station/historical/klima-v2-1d';
/** All stations of a year are ready after about 5 s. */
const RETRY = { attempts: 3, baseDelayMs: 5_000, timeoutMs: 120_000 };
const DAY_MS = 24 * 60 * 60 * 1000;
/** The snow is measured at 6:00 UTC. */
const MEASURED_AT_MS = 6 * 60 * 60 * 1000;
/** A station of the same place in both datasets: the coordinates differ by a few metres at most, for a few by some hundred. */
const SAME_PLACE_KM = 0.3;
const SAME_PLACE_ELEVATION_M = 20;
/** The first winter with values of the server itself, which are those of the sensors. */
const FIRST_COLLECTED_WINTER = Date.UTC(2026, 7);

const metadataSchema = z.object({
    stations: z.array(
        z.object({
            id: z.number(),
            type: z.string(),
            group_id: z.number().nullable(),
            name: z.string(),
            lat: z.number(),
            lon: z.number(),
            altitude: z.number().nullable(),
            valid_to: z.string(),
        })
    ),
});
const depthsSchema = z.array(z.number().nullable());
const historicalSchema = z.object({
    timestamps: z.array(z.string()),
    features: z.array(
        z.object({
            properties: z.object({
                station: z.union([z.number(), z.string()]),
                parameters: z.object({ sh: z.object({ data: depthsSchema }), sh_manu: z.object({ data: depthsSchema }) }),
            }),
        })
    ),
});

type Station = Omit<SnowMeasurement, 'depthCm' | 'measuredAt'>;

/**
 * Checked daily snow depths of GeoSphere Austria (dataset `klima-v2-1d`), a year of all stations per request. Stations that report
 * their current values too are numbered as there, the others `klima-<id>`. The values are those of the observer, else of the sensor; since
 * the first collected winter only those of the sensor, where there is one.
 */
export class GeoSphereSnowDepthArchive implements SnowDepthArchive {
    readonly id = GEOSPHERE_ID;
    private readonly client: JsonClient;

    constructor(
        options: JsonClientOptions,
        private readonly now: () => number = Date.now
    ) {
        this.client = new JsonClient(this.id, { ...options, retry: { ...RETRY, ...options.retry } });
    }

    async *read(area: GeoArea, from: Date): AsyncGenerator<SnowMeasurement[]> {
        const stations = await this.readStations(area, from);
        if (stations.size === 0) return;
        const now = this.now();
        for (let start = from.getTime(); start <= now;) {
            const next = new Date(start);
            next.setUTCFullYear(next.getUTCFullYear() + 1);
            const end = Math.min(next.getTime() - DAY_MS, now);
            yield await this.readDays(stations, isoDay(start), isoDay(end), start >= FIRST_COLLECTED_WINTER);
            start = next.getTime();
        }
    }

    /** By their id in the archive. */
    private async readStations(area: GeoArea, from: Date): Promise<Map<string, Station>> {
        const current = await readTawesStations(this.client);
        const { stations } = await this.client.read(`${BASE_URL}/metadata`, metadataSchema);
        const candidates = stations.flatMap(({ id, group_id: group, name, lat, lon, altitude, valid_to: validTo }) => {
            // a station with a group is a part of the combined one with that id
            if (group !== null || altitude === null || new Date(validTo) < from || !area.contains({ lon, lat })) return [];
            const same = current
                .map((station) => ({ station, km: distanceKm({ lon, lat }, station) }))
                .filter(({ station, km }) => km <= SAME_PLACE_KM && Math.abs(station.altitude - altitude) <= SAME_PLACE_ELEVATION_M)
                .toSorted((a, b) => a.km - b.km)[0];
            return [{ id, name, lat, lon, altitude, same: same?.station, km: same?.km ?? Infinity }];
        });
        const result = new Map<string, Station>();
        const taken = new Set<string>();
        // two stations beside the same one would mix their values: the nearest gets its id
        for (const { id, name, lat, lon, altitude, same: nearest } of candidates.toSorted((a, b) => a.km - b.km)) {
            const same = nearest && !taken.has(nearest.id) ? nearest : undefined;
            if (same) taken.add(same.id);
            result.set(String(id), {
                stationId: same?.id ?? `klima-${id}`,
                station: stationName(same?.name ?? name),
                location: same ? { lon: same.lon, lat: same.lat } : { lon, lat },
                elevationM: same?.altitude ?? altitude,
                provider: GEOSPHERE_PROVIDER,
            });
        }
        return result;
    }

    private async readDays(
        stations: ReadonlyMap<string, Station>,
        start: string,
        end: string,
        isCollectedWinter: boolean
    ): Promise<SnowMeasurement[]> {
        const params = new URLSearchParams({ parameters: 'sh_manu,sh', start, end, station_ids: [...stations.keys()].join(',') });
        const { timestamps, features } = await this.client.read(`${BASE_URL}?${params.toString()}`, historicalSchema);
        return features.flatMap(({ properties: { station: id, parameters } }) => {
            const station = stations.get(String(id));
            if (!station) return [];
            const [observer, sensor] = [parameters.sh_manu.data, parameters.sh.data];
            // both can differ by more than a metre, and the values collected in between are those of the sensor
            const onlySensor = isCollectedWinter && countDays(sensor) >= countDays(observer) / 2 && countDays(sensor) > 0;
            return timestamps.flatMap((time, i) => {
                const depthCm = onlySensor ? sensor[i] : (observer[i] ?? sensor[i]);
                if (depthCm === undefined || depthCm === null) return [];
                // -1: no snow
                return [{ ...station, depthCm: Math.max(depthCm, 0), measuredAt: new Date(new Date(time).getTime() + MEASURED_AT_MS) }];
            });
        });
    }
}

const countDays = (depths: readonly (number | null)[]): number => depths.filter((depth) => depth !== null).length;

const isoDay = (time: number): string => new Date(time).toISOString().slice(0, 10);
