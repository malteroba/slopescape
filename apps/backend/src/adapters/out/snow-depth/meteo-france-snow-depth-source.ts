import { promisify } from 'node:util';
import { gunzip } from 'node:zlib';
import { z } from 'zod';
import { JsonClient, type JsonClientOptions } from '@/adapters/out/http/json-client';
import { numberIn, readTable } from '@/adapters/out/http/semicolon-table';
import type { SnowDepthSource } from '@/application/ports/snow-depth-source';
import { ExpiringCache } from '@/application/services/expiring-cache';
import { BoundingBox, type GeoArea } from '@/domain/bounding-box';
import type { SnowMeasurement } from '@/domain/snow-depth';
import { stationName } from './station-name';

const BASE_URL = 'https://meteofrance.s3.sbg.io.cloud.ovh.net/data/OBS/NIVOSE';
/** The file is written once a day, early in the morning. */
const LIFETIME_MS = 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const CM_PER_M = 100;

/** Snow depths that observers in the French mountains, mostly of the ski areas, report to Météo-France, up to the day before. */
export class MeteoFranceSnowDepthSource implements SnowDepthSource {
    readonly id = 'meteo-france';
    readonly attribution = 'Snow depths: Météo-France (Licence Ouverte 2.0)';
    readonly coverage = BoundingBox.create(-2, 41.3, 9.7, 48.6);
    private readonly client: JsonClient;
    private readonly now: () => number;
    private readonly stations: ExpiringCache<SnowMeasurement[]>;

    constructor(options: JsonClientOptions & { now?: () => number }) {
        this.client = new JsonClient(this.id, options);
        this.now = options.now ?? Date.now;
        this.stations = new ExpiringCache(LIFETIME_MS, this.now);
    }

    async readLatest(area: GeoArea): Promise<SnowMeasurement[]> {
        const all = await this.stations.get('all', () => this.readAll());
        return all.filter(({ location }) => area.contains(location));
    }

    private async readAll(): Promise<SnowMeasurement[]> {
        // a file per year, and the newest values are of yesterday
        const year = new Date(this.now() - DAY_MS).getUTCFullYear();
        const text = await this.client.read(`${BASE_URL}/nivo_${year}.csv.gz`, z.string(), readGzippedText);
        const latest = new Map<string, SnowMeasurement>();
        for (const row of readTable(text)) {
            const lat = numberIn(row.lat);
            const lon = numberIn(row.lon);
            const elevationM = numberIn(row.Altitude);
            const depthM = numberIn(row.ht_neige);
            const measuredAt = new Date(row.validity_time ?? '');
            // unlike `geo_id_wigos`, never empty
            const stationId = row.geo_id_wmo;
            if (!stationId || !row.name || lat === undefined || lon === undefined || elevationM === undefined || depthM === undefined)
                continue;
            if (Number.isNaN(measuredAt.getTime()) || (latest.get(stationId)?.measuredAt ?? 0) > measuredAt) continue;
            latest.set(stationId, {
                stationId,
                station: stationName(row.name),
                location: { lon, lat },
                elevationM,
                depthCm: depthM * CM_PER_M,
                measuredAt,
                provider: { name: 'Météo-France', url: 'https://www.data.gouv.fr/datasets/archive-reseau-nivo-meteorologique' },
            });
        }
        return [...latest.values()];
    }
}

const GZIP_MAGIC = [0x1f, 0x8b] as const;

/** The file is compressed itself; `fetch` has already unpacked it if the server declares that as the encoding. */
async function readGzippedText(response: Response): Promise<string> {
    const body = new Uint8Array(await response.arrayBuffer());
    const isGzipped = GZIP_MAGIC.every((byte, i) => body[i] === byte);
    return new TextDecoder().decode(isGzipped ? await promisify(gunzip)(body) : body);
}
