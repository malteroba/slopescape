import { z } from 'zod';
import { JsonClient, type JsonClientOptions } from '@/adapters/out/http/json-client';
import type { SnowDepthSource } from '@/application/ports/snow-depth-source';
import { ExpiringCache } from '@/application/services/expiring-cache';
import { BoundingBox, type GeoArea } from '@/domain/bounding-box';
import type { SnowMeasurement } from '@/domain/snow-depth';

const BASE_URL = 'https://measurement-api.slf.ch/public/api';
/** Automatic stations (every 30 minutes) and observers (every morning). */
const NETWORKS = ['imis', 'study-plot'] as const;
const STATIONS_LIFETIME_MS = 24 * 60 * 60 * 1000;
const MEASUREMENTS_LIFETIME_MS = 30 * 60 * 1000;

const stationsSchema = z.array(
    z.object({ code: z.string(), label: z.string(), lon: z.number(), lat: z.number(), elevation: z.number(), type: z.string().optional() })
);
const measurementsSchema = z.array(z.object({ station_code: z.string(), measure_date: z.iso.datetime(), HS: z.number().nullish() }));

type Station = z.infer<typeof stationsSchema>[number] & { network: (typeof NETWORKS)[number] };

/** Snow depths of the WSL Institute for Snow and Avalanche Research SLF, Switzerland. */
export class SlfSnowDepthSource implements SnowDepthSource {
    readonly id = 'slf';
    readonly attribution = 'Snow depths: © WSL Institute for Snow and Avalanche Research SLF (CC BY 4.0)';
    readonly coverage = BoundingBox.create(5.9, 45.7, 10.6, 47.9);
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

    /** All stations at once: the SLF asks not to serve the requests of its users' visitors. */
    private async readAll(): Promise<SnowMeasurement[]> {
        const stations = await this.stations.get('all', () => this.readStations());
        const networks = await Promise.all(NETWORKS.map((network) => this.readNetwork(network, stations)));
        return networks.flat();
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

    private async readNetwork(network: Station['network'], stations: readonly Station[]): Promise<SnowMeasurement[]> {
        const latest = new Map<string, { date: string; depthCm: number }>();
        for (const { station_code, measure_date, HS } of await this.client.read(
            `${BASE_URL}/${network}/measurements`,
            measurementsSchema
        )) {
            if (typeof HS !== 'number' || (latest.get(station_code)?.date ?? '') > measure_date) continue;
            latest.set(station_code, { date: measure_date, depthCm: HS });
        }
        return stations.flatMap((station) => {
            const measurement = station.network === network ? latest.get(station.code) : undefined;
            if (!measurement) return [];
            return [
                {
                    stationId: station.code,
                    station: station.label,
                    location: { lon: station.lon, lat: station.lat },
                    elevationM: station.elevation,
                    depthCm: measurement.depthCm,
                    measuredAt: new Date(measurement.date),
                    provider: { name: 'SLF', url: 'https://www.slf.ch/' },
                },
            ];
        });
    }
}
