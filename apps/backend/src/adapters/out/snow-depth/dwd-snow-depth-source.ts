import { JsonClient, type JsonClientOptions } from '@/adapters/out/http/json-client';
import { readTable } from '@/adapters/out/http/semicolon-table';
import type { SnowDepthSource } from '@/application/ports/snow-depth-source';
import { ExpiringCache } from '@/application/services/expiring-cache';
import { BoundingBox, type GeoArea } from '@/domain/bounding-box';
import type { SnowMeasurement } from '@/domain/snow-depth';
import {
    DWD_BASE_URL,
    DWD_ID,
    DWD_TIMEOUT_MS,
    type DwdStation,
    dwdDay,
    dwdMeasurement,
    readDwdStations,
    readDwdTable,
} from './dwd-stations';
import { readStations } from './read-stations';

const DAY_MS = 24 * 60 * 60 * 1000;
/** Stations without values for longer are closed or interrupted. */
const MAX_DAYS_SINCE_LAST_VALUE = 5;

/** Snow depths that the precipitation stations of the Deutscher Wetterdienst measure in the morning, published a day later. */
export class DwdSnowDepthSource implements SnowDepthSource {
    readonly id = DWD_ID;
    readonly attribution = 'Snow depths: Deutscher Wetterdienst (CC BY 4.0)';
    readonly publishes = 'daily';
    readonly coverage = BoundingBox.create(5.8, 47.2, 15.1, 55.1);
    private readonly client: JsonClient;
    private readonly now: () => number;
    private readonly stations: ExpiringCache<DwdStation[]>;

    constructor(options: JsonClientOptions & { now?: () => number }) {
        this.client = new JsonClient(this.id, { ...options, retry: { timeoutMs: DWD_TIMEOUT_MS, ...options.retry } });
        this.now = options.now ?? Date.now;
        this.stations = new ExpiringCache(DAY_MS, this.now);
    }

    async readLatest(area: GeoArea): Promise<SnowMeasurement[]> {
        const stations = (await this.stations.get('all', () => this.readOpenStations())).filter(({ location }) => area.contains(location));
        return readStations(stations, (station) => this.readStation(station));
    }

    private readOpenStations(): Promise<DwdStation[]> {
        return readDwdStations(this.client, dwdDay(new Date(this.now() - MAX_DAYS_SINCE_LAST_VALUE * DAY_MS)));
    }

    private async readStation(station: DwdStation): Promise<SnowMeasurement[]> {
        const table = await readDwdTable(this.client, `${DWD_BASE_URL}/recent/tageswerte_RR_${station.id}_akt.zip`);
        const latest = readTable(table)
            .map((row) => dwdMeasurement(station, row))
            .findLast((measurement) => measurement !== undefined);
        return latest ? [latest] : [];
    }
}
