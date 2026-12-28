import { JsonClient, type JsonClientOptions } from '@/adapters/out/http/json-client';
import type { SnowDepthSource } from '@/application/ports/snow-depth-source';
import { BoundingBox, type GeoArea } from '@/domain/bounding-box';
import type { SnowMeasurement } from '@/domain/snow-depth';
import { METEO_FRANCE_ID, readObservers } from './meteo-france-stations';

const DAY_MS = 24 * 60 * 60 * 1000;

/** Snow depths that observers in the French mountains, mostly of the ski areas, report to Météo-France, up to the day before. */
export class MeteoFranceSnowDepthSource implements SnowDepthSource {
    readonly id = METEO_FRANCE_ID;
    readonly attribution = 'Snow depths: Météo-France (Licence Ouverte 2.0)';
    readonly publishes = 'daily';
    readonly coverage = BoundingBox.create(-2, 41.3, 9.7, 48.6);
    private readonly client: JsonClient;
    private readonly now: () => number;

    constructor(options: JsonClientOptions & { now?: () => number }) {
        this.client = new JsonClient(this.id, options);
        this.now = options.now ?? Date.now;
    }

    async readLatest(area: GeoArea): Promise<SnowMeasurement[]> {
        // a file per year, and the newest values are of yesterday
        const year = new Date(this.now() - DAY_MS).getUTCFullYear();
        const latest = new Map<string, SnowMeasurement>();
        for (const { measurement } of await readObservers(this.client, year)) {
            const { stationId, measuredAt, location } = measurement;
            if (!area.contains(location) || (latest.get(stationId)?.measuredAt ?? 0) > measuredAt) continue;
            latest.set(stationId, measurement);
        }
        return [...latest.values()];
    }
}
