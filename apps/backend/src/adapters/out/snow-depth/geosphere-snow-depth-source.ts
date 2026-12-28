import { z } from 'zod';
import { JsonClient, type JsonClientOptions } from '@/adapters/out/http/json-client';
import type { SnowDepthSource } from '@/application/ports/snow-depth-source';
import { ExpiringCache } from '@/application/services/expiring-cache';
import { BoundingBox, type GeoArea } from '@/domain/bounding-box';
import type { SnowMeasurement } from '@/domain/snow-depth';
import { GEOSPHERE_ID, GEOSPHERE_PROVIDER, TAWES_URL, type TawesStation, readTawesStations } from './geosphere-stations';
import { stationName } from './station-name';

const STATIONS_LIFETIME_MS = 24 * 60 * 60 * 1000;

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

/** Snow depths of the weather stations of GeoSphere Austria, every 10 minutes. */
export class GeoSphereSnowDepthSource implements SnowDepthSource {
    readonly id = GEOSPHERE_ID;
    readonly attribution = 'Snow depths: © GeoSphere Austria (CC BY 4.0)';
    readonly publishes = 'hourly';
    readonly coverage = BoundingBox.create(9.5, 46.3, 17.2, 49.1);
    private readonly client: JsonClient;
    private readonly stations = new ExpiringCache<TawesStation[]>(STATIONS_LIFETIME_MS);

    constructor(options: JsonClientOptions) {
        this.client = new JsonClient(this.id, options);
    }

    async readLatest(area: GeoArea): Promise<SnowMeasurement[]> {
        const all = await this.readAll();
        return all.filter(({ location }) => area.contains(location));
    }

    /** All stations at once: the API allows 240 requests an hour. */
    private async readAll(): Promise<SnowMeasurement[]> {
        const all = await this.stations.get('all', () => readTawesStations(this.client));
        const stations = new Map(all.map((station) => [station.id, station]));
        if (stations.size === 0) return [];
        const params = new URLSearchParams({ parameters: 'SCHNEE', station_ids: [...stations.keys()].join(',') });
        const { timestamps, features } = await this.client.read(`${TAWES_URL}?${params.toString()}`, currentSchema);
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
                    provider: GEOSPHERE_PROVIDER,
                },
            ];
        });
    }
}
