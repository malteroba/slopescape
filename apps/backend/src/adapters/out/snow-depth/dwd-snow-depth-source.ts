import { z } from 'zod';
import { ConcurrencyLimiter } from '@/adapters/out/http/concurrency-limiter';
import { JsonClient, type JsonClientOptions } from '@/adapters/out/http/json-client';
import { numberIn, readTable } from '@/adapters/out/http/semicolon-table';
import type { SnowDepthSource } from '@/application/ports/snow-depth-source';
import { ExpiringCache } from '@/application/services/expiring-cache';
import { BoundingBox, type GeoArea } from '@/domain/bounding-box';
import type { SnowMeasurement } from '@/domain/snow-depth';
import { unzipFile } from './unzip';

const BASE_URL = 'https://opendata.dwd.de/climate_environment/CDC/observations_germany/climate/daily/more_precip/recent';
const STATIONS_URL = `${BASE_URL}/RR_Tageswerte_Beschreibung_Stationen.txt`;
const DAY_MS = 24 * 60 * 60 * 1000;
/** New values come once a day. */
const MEASUREMENTS_LIFETIME_MS = 3 * 60 * 60 * 1000;
/** Stations without values for longer are closed or interrupted. */
const MAX_DAYS_SINCE_LAST_VALUE = 5;
const MAX_PARALLEL = 4;
/** The list of stations has several megabytes. */
const TIMEOUT_MS = 30_000;
/** Columns: id, first day, last day, elevation, latitude, longitude, name (padded with spaces), state. */
const STATION = /^(\d{5}) \d{8} (\d{8})\s+(-?\d+)\s+(-?[\d.]+)\s+(-?[\d.]+)\s+(\S.*?)\s{2,}/;

interface Station {
    id: string;
    name: string;
    location: { lon: number; lat: number };
    elevationM: number;
}

/** Snow depths that the precipitation stations of the Deutscher Wetterdienst measure in the morning, published a day later. */
export class DwdSnowDepthSource implements SnowDepthSource {
    readonly id = 'dwd';
    readonly attribution = 'Snow depths: Deutscher Wetterdienst (CC BY 4.0)';
    readonly coverage = BoundingBox.create(5.8, 47.2, 15.1, 55.1);
    private readonly client: JsonClient;
    private readonly now: () => number;
    private readonly limiter = new ConcurrencyLimiter(MAX_PARALLEL);
    private readonly stations: ExpiringCache<Station[]>;
    private readonly measurements: ExpiringCache<SnowMeasurement[]>;

    constructor(options: JsonClientOptions & { now?: () => number }) {
        this.client = new JsonClient(this.id, { ...options, retry: { timeoutMs: TIMEOUT_MS, ...options.retry } });
        this.now = options.now ?? Date.now;
        this.stations = new ExpiringCache(DAY_MS, this.now);
        this.measurements = new ExpiringCache(MEASUREMENTS_LIFETIME_MS, this.now);
    }

    async readLatest(area: GeoArea): Promise<SnowMeasurement[]> {
        const stations = (await this.stations.get('all', () => this.readStations())).filter(({ location }) => area.contains(location));
        const results = await Promise.allSettled(
            stations.map((station) => this.measurements.get(station.id, () => this.limiter.run(() => this.readStation(station))))
        );
        const failure = results.find((result) => result.status === 'rejected');
        if (failure && results.every(({ status }) => status === 'rejected')) throw failure.reason;
        return results.flatMap((result) => (result.status === 'fulfilled' ? result.value : []));
    }

    private async readStations(): Promise<Station[]> {
        const text = await this.client.read(STATIONS_URL, z.string(), async (response) =>
            new TextDecoder('latin1').decode(await response.arrayBuffer())
        );
        const oldest = dayOf(this.now() - MAX_DAYS_SINCE_LAST_VALUE * DAY_MS);
        return text.split('\n').flatMap((line) => {
            const [, id, lastDay, elevation, lat, lon, name] = STATION.exec(line) ?? [];
            if (!id || !lastDay || !name || lastDay < oldest) return [];
            return [{ id, name, location: { lon: Number(lon), lat: Number(lat) }, elevationM: Number(elevation) }];
        });
    }

    private async readStation({ id, name, location, elevationM }: Station): Promise<SnowMeasurement[]> {
        const archive = await this.client.read(`${BASE_URL}/tageswerte_RR_${id}_akt.zip`, z.instanceof(Buffer), async (response) =>
            Buffer.from(await response.arrayBuffer())
        );
        const table = await unzipFile(archive, /^produkt_/);
        const latest = readTable(table?.toString('latin1') ?? '').findLast(({ SH_TAG }) => (numberIn(SH_TAG) ?? -1) >= 0);
        const [, year, month, day] = /^(\d{4})(\d{2})(\d{2})$/.exec(latest?.MESS_DATUM ?? '') ?? [];
        if (!latest || !year) return [];
        return [
            {
                stationId: id,
                station: name,
                location,
                elevationM,
                depthCm: Number(latest.SH_TAG),
                // read at 7:00 in the morning, CET
                measuredAt: new Date(`${year}-${month}-${day}T06:00:00Z`),
                provider: { name: 'Deutscher Wetterdienst', url: 'https://www.dwd.de/' },
            },
        ];
    }
}

const dayOf = (time: number): string => new Date(time).toISOString().slice(0, 10).replaceAll('-', '');
