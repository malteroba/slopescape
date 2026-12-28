import { z } from 'zod';
import { JsonClient, type JsonClientOptions } from '@/adapters/out/http/json-client';
import type { SnowDepthSource } from '@/application/ports/snow-depth-source';
import { ExpiringCache } from '@/application/services/expiring-cache';
import { BoundingBox, type GeoArea } from '@/domain/bounding-box';
import type { SnowMeasurement } from '@/domain/snow-depth';
import { stationName } from './station-name';

const BASE_URL = 'https://dataset.api.hub.geosphere.at/v1/station/current/tawes-v1-10min';
const STATIONS_LIFETIME_MS = 24 * 60 * 60 * 1000;
const MEASUREMENTS_LIFETIME_MS = 20 * 60 * 1000;

const metadataSchema = z.object({
    stations: z.array(
        z.object({ id: z.string(), name: z.string(), lat: z.number(), lon: z.number(), altitude: z.number(), is_active: z.boolean() })
    ),
});
const currentSchema = z.object({
    timestamps: z.array(z.string()),
    features: z.array(
        z.object({
            properties: z.object({
                station: z.string(),
                parameters: z.object({ SCHNEE: z.object({ data: z.array(z.number().nullable()) }) }),
            }),
        })
    ),
});

type Station = z.infer<typeof metadataSchema>['stations'][number];

/** Snow depths of the weather stations of GeoSphere Austria, every 10 minutes. */
export class GeoSphereSnowDepthSource implements SnowDepthSource {
    readonly id = 'geosphere';
    readonly attribution = 'Snow depths: © GeoSphere Austria (CC BY 4.0)';
    readonly coverage = BoundingBox.create(9.5, 46.3, 17.2, 49.1);
    private readonly client: JsonClient;
    private readonly stations = new ExpiringCache<Station[]>(STATIONS_LIFETIME_MS);
    private readonly measurements = new ExpiringCache<SnowMeasurement[]>(MEASUREMENTS_LIFETIME_MS);

    constructor(options: JsonClientOptions) {
        this.client = new JsonClient(this.id, options);
    }

    async readLatest(area: GeoArea): Promise<SnowMeasurement[]> {
        const all = await this.measurements.get('all', () => this.readAll());
        return all.filter(({ location }) => area.contains(location));
    }

    /** All stations at once: the API allows 240 requests an hour. */
    private async readAll(): Promise<SnowMeasurement[]> {
        const all = await this.stations.get('all', async () => (await this.client.read(`${BASE_URL}/metadata`, metadataSchema)).stations);
        const stations = new Map(all.filter((station) => station.is_active).map((station) => [station.id, station]));
        if (stations.size === 0) return [];
        const params = new URLSearchParams({ parameters: 'SCHNEE', station_ids: [...stations.keys()].join(',') });
        const { timestamps, features } = await this.client.read(`${BASE_URL}?${params.toString()}`, currentSchema);
        return features.flatMap(({ properties }) => {
            const station = stations.get(properties.station);
            const { data } = properties.parameters.SCHNEE;
            const last = data.findLastIndex((value) => value !== null);
            const time = timestamps[last];
            if (!station || time === undefined) return [];
            return [
                {
                    stationId: station.id,
                    station: stationName(station.name),
                    location: { lon: station.lon, lat: station.lat },
                    elevationM: station.altitude,
                    depthCm: data[last]!,
                    measuredAt: new Date(time),
                    provider: { name: 'GeoSphere Austria', url: 'https://data.hub.geosphere.at/' },
                },
            ];
        });
    }
}
