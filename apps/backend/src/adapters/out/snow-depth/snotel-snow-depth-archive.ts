import { JsonClient, type JsonClientOptions } from '@/adapters/out/http/json-client';
import type { SnowDepthArchive } from '@/application/ports/snow-depth-archive';
import type { GeoArea } from '@/domain/bounding-box';
import type { SnowMeasurement } from '@/domain/snow-depth';
import { readEachStation } from './read-stations';
import { SNOTEL_ID, type SnotelStation, readSnotelDepths, readSnotelStations } from './snotel-stations';

/** About 1.2 MB for ten winters. */
const STATIONS_PER_REQUEST = 10;
const RETRY = { attempts: 3, baseDelayMs: 5_000, timeoutMs: 60_000 };

/** The past winters of the SNOTEL stations, also of closed ones: the snow depth at midnight of each day. */
export class SnotelSnowDepthArchive implements SnowDepthArchive {
    readonly id = SNOTEL_ID;
    readonly isSparse = true;
    private readonly client: JsonClient;
    private readonly now: () => number;

    constructor(options: JsonClientOptions & { now?: () => number }) {
        this.client = new JsonClient(this.id, { ...options, retry: { ...RETRY, ...options.retry } });
        this.now = options.now ?? Date.now;
    }

    async *read(area: GeoArea, from: Date): AsyncGenerator<SnowMeasurement[]> {
        const all = await readSnotelStations(this.client, { activeOnly: false });
        const stations = all.filter(({ location }) => area.contains(location));
        const groups: SnotelStation[][] = [];
        for (let i = 0; i < stations.length; i += STATIONS_PER_REQUEST) groups.push(stations.slice(i, i + STATIONS_PER_REQUEST));
        yield* readEachStation(groups, async (group) => {
            const depths = await readSnotelDepths(this.client, group, {
                duration: 'DAILY',
                beginDate: dayOf(from.getTime()),
                endDate: dayOf(this.now()),
                // the value of midnight belongs to the day that begins, not to the one that ends
                periodRef: 'START',
            });
            return depths.flat();
        });
    }
}

const dayOf = (time: number): string => new Date(time).toISOString().slice(0, 10);
