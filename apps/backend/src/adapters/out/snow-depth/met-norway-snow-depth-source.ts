import type { JsonClient } from '@/adapters/out/http/json-client';
import type { SnowDepthSource } from '@/application/ports/snow-depth-source';
import { BoundingBox, type GeoArea } from '@/domain/bounding-box';
import type { SnowMeasurement } from '@/domain/snow-depth';
import {
    MET_NORWAY_ID,
    type MetNorwayOptions,
    createMetNorwayClient,
    readMetNorwayDepths,
    readMetNorwayStations,
} from './met-norway-stations';
import { inGroups, readStations } from './read-stations';

const STATIONS_PER_REQUEST = 100;
const TIMEOUT_MS = 30_000;

/** Snow depths that the stations of the Norwegian weather service measure in the morning. */
export class MetNorwaySnowDepthSource implements SnowDepthSource {
    readonly id = MET_NORWAY_ID;
    readonly attribution = 'Snow depths: MET Norway (CC BY 4.0)';
    readonly publishes = 'daily';
    readonly coverage = BoundingBox.create(4.5, 57.9, 31.2, 71.3);
    private readonly client: JsonClient;

    constructor(options: MetNorwayOptions) {
        this.client = createMetNorwayClient({ ...options, retry: { timeoutMs: TIMEOUT_MS, ...options.retry } });
    }

    async readLatest(area: GeoArea): Promise<SnowMeasurement[]> {
        const stations = (await readMetNorwayStations(this.client)).filter(({ location }) => area.contains(location));
        return readStations(inGroups(stations, STATIONS_PER_REQUEST), (group) =>
            readMetNorwayDepths(this.client, group, { referencetime: 'latest', maxage: 'P2D' })
        );
    }
}
