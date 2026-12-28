import { z } from 'zod';
import { ConcurrencyLimiter } from '@/adapters/out/http/concurrency-limiter';
import { JsonClient, type JsonClientOptions } from '@/adapters/out/http/json-client';
import { numberIn, readTable } from '@/adapters/out/http/semicolon-table';
import type { SnowDepthSource } from '@/application/ports/snow-depth-source';
import { ExpiringCache } from '@/application/services/expiring-cache';
import { BoundingBox, type GeoArea } from '@/domain/bounding-box';
import type { SnowMeasurement } from '@/domain/snow-depth';

const BASE_URL = 'https://data.geo.admin.ch/ch.meteoschweiz.ogd-smn';
/** The automatic snow depth of the hour, in centimetres. */
const SNOW_DEPTH = 'htoauths';
const STATIONS_LIFETIME_MS = 24 * 60 * 60 * 1000;
const MEASUREMENTS_LIFETIME_MS = 30 * 60 * 1000;
const MAX_PARALLEL = 4;

interface Station {
    code: string;
    name: string;
    location: { lon: number; lat: number };
    elevationM: number;
}

/** Snow depths of SwissMetNet, the automatic weather stations of MeteoSwiss, every hour. */
export class MeteoSwissSnowDepthSource implements SnowDepthSource {
    readonly id = 'meteoswiss';
    readonly attribution = 'Snow depths: MeteoSwiss (CC BY 4.0)';
    readonly coverage = BoundingBox.create(5.9, 45.7, 10.6, 47.9);
    private readonly client: JsonClient;
    private readonly limiter = new ConcurrencyLimiter(MAX_PARALLEL);
    private readonly stations = new ExpiringCache<Station[]>(STATIONS_LIFETIME_MS);
    private readonly measurements = new ExpiringCache<SnowMeasurement[]>(MEASUREMENTS_LIFETIME_MS);

    constructor(options: JsonClientOptions) {
        this.client = new JsonClient(this.id, options);
    }

    async readLatest(area: GeoArea): Promise<SnowMeasurement[]> {
        const stations = (await this.stations.get('all', () => this.readStations())).filter(({ location }) => area.contains(location));
        const results = await Promise.allSettled(
            stations.map((station) => this.measurements.get(station.code, () => this.limiter.run(() => this.readStation(station))))
        );
        const failure = results.find((result) => result.status === 'rejected');
        if (failure && results.every(({ status }) => status === 'rejected')) throw failure.reason;
        return results.flatMap((result) => (result.status === 'fulfilled' ? result.value : []));
    }

    /** Those that measure snow. */
    private async readStations(): Promise<Station[]> {
        const [stations, inventory] = await Promise.all([
            this.readRows(`${BASE_URL}/ogd-smn_meta_stations.csv`),
            this.readRows(`${BASE_URL}/ogd-smn_meta_datainventory.csv`),
        ]);
        const withSnow = new Set(
            inventory.filter((row) => row.parameter_shortname === SNOW_DEPTH && row.data_till === '').map((row) => row.station_abbr)
        );
        return stations.flatMap((row) => {
            const lat = numberIn(row.station_coordinates_wgs84_lat);
            const lon = numberIn(row.station_coordinates_wgs84_lon);
            const elevationM = numberIn(row.station_height_masl);
            const { station_abbr: code, station_name: name } = row;
            if (!code || !name || !withSnow.has(code) || lat === undefined || lon === undefined || elevationM === undefined) return [];
            return [{ code, name, location: { lon, lat }, elevationM }];
        });
    }

    private async readStation({ code, name, location, elevationM }: Station): Promise<SnowMeasurement[]> {
        const file = code.toLowerCase();
        const rows = await this.readRows(`${BASE_URL}/${file}/ogd-smn_${file}_h_now.csv`);
        const latest = rows.findLast((row) => numberIn(row[SNOW_DEPTH]) !== undefined);
        const [, day, month, year, time] = /^(\d{2})\.(\d{2})\.(\d{4}) (\d{2}:\d{2})$/.exec(latest?.reference_timestamp ?? '') ?? [];
        if (!latest || !year) return [];
        return [
            {
                stationId: code,
                station: name,
                location,
                elevationM,
                depthCm: Number(latest[SNOW_DEPTH]),
                measuredAt: new Date(`${year}-${month}-${day}T${time}:00Z`),
                provider: { name: 'MeteoSwiss', url: 'https://www.meteoswiss.admin.ch/' },
            },
        ];
    }

    private async readRows(url: string): Promise<Record<string, string>[]> {
        const decode = async (response: Response): Promise<string> => new TextDecoder('latin1').decode(await response.arrayBuffer());
        return readTable(await this.client.read(url, z.string(), decode));
    }
}
