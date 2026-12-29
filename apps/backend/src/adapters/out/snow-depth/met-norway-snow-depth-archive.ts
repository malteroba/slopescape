import type { JsonClient } from '@/adapters/out/http/json-client';
import type { SnowDepthArchive } from '@/application/ports/snow-depth-archive';
import type { GeoArea } from '@/domain/bounding-box';
import type { SnowMeasurement } from '@/domain/snow-depth';
import {
    MET_NORWAY_ID,
    type MetNorwayOptions,
    createMetNorwayClient,
    readMetNorwayDepths,
    readMetNorwayStations,
} from './met-norway-stations';
import { inGroups, readEachStation } from './read-stations';

/** With all winters; the service asks to split large requests. */
const STATIONS_PER_REQUEST = 10;
/** Patient, as nobody waits and stations that are left out are not read again. */
const RETRY = { attempts: 3, baseDelayMs: 5_000, timeoutMs: 120_000 };
const DAY_MS = 24 * 60 * 60 * 1000;

/** The past winters of the stations of the Norwegian weather service, also of closed ones. */
export class MetNorwaySnowDepthArchive implements SnowDepthArchive {
    readonly id = MET_NORWAY_ID;
    readonly isSparse = true;
    private readonly client: JsonClient;
    private readonly now: () => number;

    constructor(options: MetNorwayOptions & { now?: () => number }) {
        this.client = createMetNorwayClient({ ...options, retry: { ...RETRY, ...options.retry } });
        this.now = options.now ?? Date.now;
    }

    async *read(area: GeoArea, from: Date): AsyncGenerator<SnowMeasurement[]> {
        const fromDay = dayOf(from.getTime());
        const all = await readMetNorwayStations(this.client, `${fromDay}/now`);
        const stations = all.filter(({ location }) => area.contains(location));
        // the end of the period is not part of it
        const period = { referencetime: `${fromDay}/${dayOf(this.now() + DAY_MS)}` };
        yield* readEachStation(inGroups(stations, STATIONS_PER_REQUEST), (group) => readMetNorwayDepths(this.client, group, period));
    }
}

const dayOf = (time: number): string => new Date(time).toISOString().slice(0, 10);
