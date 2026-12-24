import { z } from 'zod';
import { ConcurrencyLimiter } from '@/adapters/out/http/concurrency-limiter';
import { JsonClient, type JsonClientOptions } from '@/adapters/out/http/json-client';
import type { SnowDepthSource } from '@/application/ports/snow-depth-source';
import { ExpiringCache } from '@/application/services/expiring-cache';
import { BoundingBox } from '@/domain/bounding-box';
import type { SnowMeasurement } from '@/domain/snow-depth';

const BASE_URL = 'https://measurement-api.slf.ch/public/api';
/** Automatic stations (every 30 minutes) and observers (every morning). */
const NETWORKS = ['imis', 'study-plot'] as const;
const STATIONS_LIFETIME_MS = 24 * 60 * 60 * 1000;
const MAX_PARALLEL = 4;

const stationsSchema = z.array(
    z.object({ code: z.string(), label: z.string(), lon: z.number(), lat: z.number(), elevation: z.number(), type: z.string().optional() })
);
const measurementsSchema = z.array(z.object({ measure_date: z.iso.datetime(), HS: z.number().nullish() }));

type Station = z.infer<typeof stationsSchema>[number] & { network: (typeof NETWORKS)[number] };

/** Snow depths of the WSL Institute for Snow and Avalanche Research SLF, Switzerland. */
export class SlfSnowDepthSource implements SnowDepthSource {
    readonly id = 'slf';
    readonly attribution = 'Snow depths: © WSL Institute for Snow and Avalanche Research SLF (CC BY 4.0)';
    readonly coverage = BoundingBox.create(5.9, 45.7, 10.6, 47.9);
    private readonly client: JsonClient;
    private readonly limiter = new ConcurrencyLimiter(MAX_PARALLEL);
    private readonly stations = new ExpiringCache<Station[]>(STATIONS_LIFETIME_MS);

    constructor(options: JsonClientOptions) {
        this.client = new JsonClient(this.id, options);
    }

    async readLatest(box: BoundingBox): Promise<SnowMeasurement[]> {
        const stations = await this.stations.get('all', () => this.readStations());
        const results = await Promise.allSettled(
            stations.filter((station) => box.contains(station)).map((station) => this.limiter.run(() => this.readStation(station)))
        );
        // some listed stations have no measurements (404); the others count
        const measurements = results.flatMap((result) => (result.status === 'fulfilled' ? result.value : []));
        const failure = results.find((result) => result.status === 'rejected');
        if (failure && results.every(({ status }) => status === 'rejected')) throw failure.reason;
        return measurements;
    }

    private async readStations(): Promise<Station[]> {
        const networks = await Promise.all(
            NETWORKS.map(async (network) =>
                (await this.client.read(`${BASE_URL}/${network}/stations`, stationsSchema)).map((station) => ({ ...station, network }))
            )
        );
        // the others measure wind on the ridges
        return networks.flat().filter(({ type }) => type === undefined || type.startsWith('SNOW'));
    }

    private async readStation({ network, code, label, lon, lat, elevation }: Station): Promise<SnowMeasurement[]> {
        const rows = await this.client.read(`${BASE_URL}/${network}/station/${encodeURIComponent(code)}/measurements`, measurementsSchema);
        const latest = rows
            .filter((row) => typeof row.HS === 'number')
            .sort((a, b) => a.measure_date.localeCompare(b.measure_date))
            .at(-1);
        if (!latest) return [];
        return [
            {
                station: label,
                location: { lon, lat },
                elevationM: elevation,
                depthCm: latest.HS!,
                measuredAt: new Date(latest.measure_date),
                provider: { name: 'SLF', url: 'https://www.slf.ch/' },
            },
        ];
    }
}
