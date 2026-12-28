import { z } from 'zod';
import type { JsonClient } from '@/adapters/out/http/json-client';
import type { WeatherProvider } from '@/domain/snow-depth';

export const GEOSPHERE_ID = 'geosphere';
export const GEOSPHERE_PROVIDER: WeatherProvider = { name: 'GeoSphere Austria', url: 'https://data.hub.geosphere.at/' };
/** The current values of the weather stations (TAWES). */
export const TAWES_URL = 'https://dataset.api.hub.geosphere.at/v1/station/current/tawes-v1-10min';

const metadataSchema = z.object({
    stations: z.array(
        z.object({ id: z.string(), name: z.string(), lat: z.number(), lon: z.number(), altitude: z.number(), is_active: z.boolean() })
    ),
});

export type TawesStation = z.infer<typeof metadataSchema>['stations'][number];

/** The stations in operation that report current values. */
export async function readTawesStations(client: JsonClient): Promise<TawesStation[]> {
    const { stations } = await client.read(`${TAWES_URL}/metadata`, metadataSchema);
    return stations.filter((station) => station.is_active);
}
