import { JsonClient, type JsonClientOptions } from '@/adapters/out/http/json-client';
import type { SnowDepthSource } from '@/application/ports/snow-depth-source';
import { BoundingBox, type GeoArea } from '@/domain/bounding-box';
import type { SnowMeasurement } from '@/domain/snow-depth';
import { readStations } from './read-stations';
import { SMHI_ID, readSmhiDepths, readSmhiStations } from './smhi-stations';

/** Snow depths that the stations of the Swedish weather service SMHI measure in the morning. */
export class SmhiSnowDepthSource implements SnowDepthSource {
    readonly id = SMHI_ID;
    readonly attribution = 'Snow depths: SMHI (CC BY 4.0)';
    readonly publishes = 'daily';
    readonly coverage = BoundingBox.create(10.9, 55.3, 24.2, 69.1);
    private readonly client: JsonClient;

    constructor(options: JsonClientOptions) {
        this.client = new JsonClient(this.id, options);
    }

    async readLatest(area: GeoArea): Promise<SnowMeasurement[]> {
        const stations = (await readSmhiStations(this.client)).filter(({ isActive, location }) => isActive && area.contains(location));
        return readStations(stations, async (station) => (await readSmhiDepths(this.client, station, 'latest-day')).slice(-1));
    }
}
