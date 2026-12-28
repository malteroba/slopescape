import { JsonClient, type JsonClientOptions } from '@/adapters/out/http/json-client';
import { numberIn } from '@/adapters/out/http/semicolon-table';
import type { SnowDepthSource } from '@/application/ports/snow-depth-source';
import { ExpiringCache } from '@/application/services/expiring-cache';
import { BoundingBox, type GeoArea } from '@/domain/bounding-box';
import type { SnowMeasurement } from '@/domain/snow-depth';
import {
    METEOSWISS_ID,
    METEOSWISS_PROVIDER,
    type MeteoSwissStation,
    meteoSwissFile,
    meteoSwissTime,
    readMeteoSwissRows,
    readMeteoSwissStations,
} from './meteoswiss-stations';
import { readStations } from './read-stations';

/** The automatic snow depth of the hour, in centimetres. */
const SNOW_DEPTH = 'htoauths';
const STATIONS_LIFETIME_MS = 24 * 60 * 60 * 1000;

/** Snow depths of SwissMetNet, the automatic weather stations of MeteoSwiss, every hour. */
export class MeteoSwissSnowDepthSource implements SnowDepthSource {
    readonly id = METEOSWISS_ID;
    readonly attribution = 'Snow depths: MeteoSwiss (CC BY 4.0)';
    readonly publishes = 'hourly';
    readonly coverage = BoundingBox.create(5.9, 45.7, 10.6, 47.9);
    private readonly client: JsonClient;
    private readonly stations = new ExpiringCache<MeteoSwissStation[]>(STATIONS_LIFETIME_MS);

    constructor(options: JsonClientOptions) {
        this.client = new JsonClient(this.id, options);
    }

    async readLatest(area: GeoArea): Promise<SnowMeasurement[]> {
        const all = await this.stations.get('all', () => readMeteoSwissStations(this.client, 'ogd-smn', SNOW_DEPTH));
        const stations = all.filter(({ location, tillYear }) => tillYear === undefined && area.contains(location));
        return readStations(stations, (station) => this.readStation(station));
    }

    private async readStation({ code, name, location, elevationM }: MeteoSwissStation): Promise<SnowMeasurement[]> {
        const rows = await readMeteoSwissRows(this.client, meteoSwissFile('ogd-smn', code, 'h_now'));
        const latest = rows.findLast((row) => numberIn(row[SNOW_DEPTH]) !== undefined);
        const measuredAt = meteoSwissTime(latest?.reference_timestamp);
        if (!latest || !measuredAt) return [];
        return [
            {
                stationId: code,
                station: name,
                location,
                elevationM,
                depthCm: Number(latest[SNOW_DEPTH]),
                measuredAt,
                provider: METEOSWISS_PROVIDER,
            },
        ];
    }
}
