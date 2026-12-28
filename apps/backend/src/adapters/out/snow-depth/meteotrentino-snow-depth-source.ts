import { JsonClient, type JsonClientOptions } from '@/adapters/out/http/json-client';
import type { SnowDepthSource } from '@/application/ports/snow-depth-source';
import { ExpiringCache } from '@/application/services/expiring-cache';
import { BoundingBox, type GeoArea } from '@/domain/bounding-box';
import type { SnowMeasurement } from '@/domain/snow-depth';
import {
    METEOTRENTINO_ID,
    type MeteotrentinoStation,
    readMeteotrentinoStations,
    readRecords,
    surveyDepth,
    surveyTime,
} from './meteotrentino-stations';

const STATIONS_LIFETIME_MS = 24 * 60 * 60 * 1000;

/** Snow depths that observers of the province of Trento measure in the morning. */
export class MeteotrentinoSnowDepthSource implements SnowDepthSource {
    readonly id = METEOTRENTINO_ID;
    readonly attribution = 'Snow depths: Meteotrentino, Provincia autonoma di Trento (CC BY 4.0)';
    readonly publishes = 'hourly';
    readonly coverage = BoundingBox.create(10.4, 45.6, 12.1, 46.6);
    private readonly client: JsonClient;
    private readonly stations = new ExpiringCache<Map<string, MeteotrentinoStation>>(STATIONS_LIFETIME_MS);

    constructor(options: JsonClientOptions) {
        this.client = new JsonClient(this.id, options);
    }

    async readLatest(area: GeoArea): Promise<SnowMeasurement[]> {
        const all = await this.readAll();
        return all.filter(({ location }) => area.contains(location));
    }

    private async readAll(): Promise<SnowMeasurement[]> {
        const [stations, surveys] = await Promise.all([
            this.stations.get('all', () => this.readStations()),
            readRecords(this.client, 'tuttiUltimiRilieviNeve', 'rilievo_neve'),
        ]);
        const latest = new Map<string, SnowMeasurement>();
        for (const survey of surveys) {
            const code = survey.codStaz ?? '';
            const station = stations.get(code);
            const measuredAt = surveyTime(isoDay(survey.dataMis), survey.oraDB);
            const depthCm = surveyDepth(survey.hs);
            if (!station || !measuredAt || depthCm === undefined) continue;
            if ((latest.get(code)?.measuredAt ?? 0) > measuredAt) continue;
            latest.set(code, { ...station, depthCm, measuredAt });
        }
        return [...latest.values()];
    }

    private async readStations(): Promise<Map<string, MeteotrentinoStation>> {
        const stations = await readMeteotrentinoStations(this.client);
        return new Map(stations.map((station) => [station.stationId, station]));
    }
}

/** `24/12/2026 00:00:00` → `2026-12-24` */
const isoDay = (date = ''): string => date.slice(0, 10).split('/').reverse().join('-');
