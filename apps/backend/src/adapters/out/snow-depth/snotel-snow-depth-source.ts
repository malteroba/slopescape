import { z } from 'zod';
import { JsonClient, type JsonClientOptions } from '@/adapters/out/http/json-client';
import type { SnowDepthSource } from '@/application/ports/snow-depth-source';
import { ExpiringCache } from '@/application/services/expiring-cache';
import { BoundingBox, type GeoArea } from '@/domain/bounding-box';
import type { SnowMeasurement } from '@/domain/snow-depth';

const BASE_URL = 'https://wcc.sc.egov.usda.gov/awdbRestApi/services/v1';
const STATIONS_LIFETIME_MS = 24 * 60 * 60 * 1000;
const MEASUREMENTS_LIFETIME_MS = 30 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;
/** The hours asked for: back far enough for a station that has missed some transmissions. */
const HOURS_BACK = 24;
/** They are listed in the URL. */
const STATIONS_PER_REQUEST = 100;
const M_PER_FOOT = 0.3048;
const CM_PER_INCH = 2.54;

const stationsSchema = z.array(
    z.object({
        stationTriplet: z.string(),
        name: z.string(),
        /** In feet. */
        elevation: z.number(),
        latitude: z.number(),
        longitude: z.number(),
        /** Hours from UTC of the station's times, the whole year. */
        dataTimeZone: z.number(),
    })
);
const dataSchema = z.array(
    z.object({
        stationTriplet: z.string(),
        data: z.array(z.object({ values: z.array(z.object({ date: z.string(), value: z.number().nullish() })) })),
    })
);

type Station = z.infer<typeof stationsSchema>[number];

/** Snow depths of the SNOTEL stations in the mountains of the western USA and Alaska, every hour. */
export class SnotelSnowDepthSource implements SnowDepthSource {
    readonly id = 'snotel';
    readonly attribution = 'Snow depths: SNOTEL, USDA Natural Resources Conservation Service';
    readonly coverage = BoundingBox.create(-170, 31, -102, 71);
    private readonly client: JsonClient;
    private readonly now: () => number;
    private readonly stations = new ExpiringCache<Station[]>(STATIONS_LIFETIME_MS);
    /** By the stations asked for: the API has no answer for all at once. */
    private readonly measurements = new ExpiringCache<SnowMeasurement[]>(MEASUREMENTS_LIFETIME_MS);

    constructor(options: JsonClientOptions & { now?: () => number }) {
        this.client = new JsonClient(this.id, options);
        this.now = options.now ?? Date.now;
    }

    async readLatest(area: GeoArea): Promise<SnowMeasurement[]> {
        const all = await this.stations.get('all', () => {
            const params = new URLSearchParams({ stationTriplets: '*:*:SNTL', elements: 'SNWD', activeOnly: 'true' });
            return this.client.read(`${BASE_URL}/stations?${params.toString()}`, stationsSchema);
        });
        const stations = all.filter(({ longitude: lon, latitude: lat }) => area.contains({ lon, lat }));
        const measurements: SnowMeasurement[] = [];
        // one request after the other: many are asked for only when collecting, and nobody waits for that
        for (let i = 0; i < stations.length; i += STATIONS_PER_REQUEST) {
            const some = new Map(stations.slice(i, i + STATIONS_PER_REQUEST).map((station) => [station.stationTriplet, station]));
            measurements.push(...(await this.measurements.get([...some.keys()].join(), () => this.readStations(some))));
        }
        return measurements;
    }

    private async readStations(stations: ReadonlyMap<string, Station>): Promise<SnowMeasurement[]> {
        const params = new URLSearchParams({
            stationTriplets: [...stations.keys()].join(','),
            elements: 'SNWD',
            duration: 'HOURLY',
            // generous by the time zones; only the last value counts
            beginDate: hourOf(this.now() - HOURS_BACK * HOUR_MS),
            endDate: hourOf(this.now()),
        });
        const rows = await this.client.read(`${BASE_URL}/data?${params.toString()}`, dataSchema);
        return rows.flatMap(({ stationTriplet, data }) => {
            const station = stations.get(stationTriplet);
            const latest = data[0]?.values.findLast(({ value }) => typeof value === 'number');
            if (!station || !latest) return [];
            return [
                {
                    stationId: stationTriplet,
                    station: station.name,
                    location: { lon: station.longitude, lat: station.latitude },
                    elevationM: station.elevation * M_PER_FOOT,
                    depthCm: latest.value! * CM_PER_INCH,
                    measuredAt: new Date(Date.parse(`${latest.date.replace(' ', 'T')}:00Z`) - station.dataTimeZone * HOUR_MS),
                    provider: { name: 'USDA NRCS SNOTEL', url: 'https://www.nrcs.usda.gov/wps/portal/wcc/home/' },
                },
            ];
        });
    }
}

/** `2026-12-24 09:00`, the format of the API. */
const hourOf = (time: number): string => `${new Date(time).toISOString().slice(0, 13).replace('T', ' ')}:00`;
