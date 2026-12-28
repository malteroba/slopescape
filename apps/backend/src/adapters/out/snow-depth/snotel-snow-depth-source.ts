import { JsonClient, type JsonClientOptions } from '@/adapters/out/http/json-client';
import type { SnowDepthSource } from '@/application/ports/snow-depth-source';
import { ExpiringCache } from '@/application/services/expiring-cache';
import { BoundingBox, type GeoArea } from '@/domain/bounding-box';
import type { SnowMeasurement } from '@/domain/snow-depth';
import { SNOTEL_ID, type SnotelStation, readSnotelDepths, readSnotelStations } from './snotel-stations';

const STATIONS_LIFETIME_MS = 24 * 60 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;
/** The hours asked for: back far enough for a station that has missed some transmissions. */
const HOURS_BACK = 24;
/** They are listed in the URL. */
const STATIONS_PER_REQUEST = 100;

/** Snow depths of the SNOTEL stations in the mountains of the western USA and Alaska, every hour. */
export class SnotelSnowDepthSource implements SnowDepthSource {
    readonly id = SNOTEL_ID;
    readonly attribution = 'Snow depths: SNOTEL, USDA Natural Resources Conservation Service';
    readonly publishes = 'hourly';
    readonly coverage = BoundingBox.create(-170, 31, -102, 71);
    private readonly client: JsonClient;
    private readonly now: () => number;
    private readonly stations = new ExpiringCache<SnotelStation[]>(STATIONS_LIFETIME_MS);

    constructor(options: JsonClientOptions & { now?: () => number }) {
        this.client = new JsonClient(this.id, options);
        this.now = options.now ?? Date.now;
    }

    async readLatest(area: GeoArea): Promise<SnowMeasurement[]> {
        const all = await this.stations.get('all', () => readSnotelStations(this.client, { activeOnly: true }));
        const stations = all.filter(({ location }) => area.contains(location));
        const measurements: SnowMeasurement[] = [];
        for (let i = 0; i < stations.length; i += STATIONS_PER_REQUEST) {
            const depths = await readSnotelDepths(this.client, stations.slice(i, i + STATIONS_PER_REQUEST), {
                duration: 'HOURLY',
                // generous by the time zones; only the last value counts
                beginDate: hourOf(this.now() - HOURS_BACK * HOUR_MS),
                endDate: hourOf(this.now()),
            });
            measurements.push(...depths.flatMap((ofStation) => ofStation.slice(-1)));
        }
        return measurements;
    }
}

/** `2026-12-24 09:00`, the format of the API. */
const hourOf = (time: number): string => `${new Date(time).toISOString().slice(0, 13).replace('T', ' ')}:00`;
