import { z } from 'zod';
import { JsonClient, type JsonClientOptions } from '@/adapters/out/http/json-client';
import type { SnowDepthSource } from '@/application/ports/snow-depth-source';
import { ExpiringCache } from '@/application/services/expiring-cache';
import { BoundingBox, type GeoArea } from '@/domain/bounding-box';
import { fromUtm } from '@/domain/projections/utm';
import type { SnowMeasurement } from '@/domain/snow-depth';
import { stationName } from './station-name';

const BASE_URL = 'https://dati.meteotrentino.it/service.asmx';
const STATIONS_LIFETIME_MS = 24 * 60 * 60 * 1000;
const LIFETIME_MS = 30 * 60 * 1000;
const UTM_ZONE = 32;

type Station = Pick<SnowMeasurement, 'stationId' | 'station' | 'location' | 'elevationM'>;

/** Snow depths that observers of the province of Trento measure in the morning. */
export class MeteotrentinoSnowDepthSource implements SnowDepthSource {
    readonly id = 'meteotrentino';
    readonly attribution = 'Snow depths: Meteotrentino, Provincia autonoma di Trento (CC BY 4.0)';
    readonly coverage = BoundingBox.create(10.4, 45.6, 12.1, 46.6);
    private readonly client: JsonClient;
    private readonly stations = new ExpiringCache<Map<string, Station>>(STATIONS_LIFETIME_MS);
    private readonly measurements = new ExpiringCache<SnowMeasurement[]>(LIFETIME_MS);

    constructor(options: JsonClientOptions) {
        this.client = new JsonClient(this.id, options);
    }

    async readLatest(area: GeoArea): Promise<SnowMeasurement[]> {
        const all = await this.measurements.get('all', () => this.readAll());
        return all.filter(({ location }) => area.contains(location));
    }

    private async readAll(): Promise<SnowMeasurement[]> {
        const [stations, surveys] = await Promise.all([
            this.stations.get('all', () => this.readStations()),
            this.readRecords('tuttiUltimiRilieviNeve', 'rilievo_neve'),
        ]);
        const latest = new Map<string, SnowMeasurement>();
        for (const survey of surveys) {
            const code = survey.codStaz ?? '';
            const station = stations.get(code);
            const measuredAt = surveyTime(survey.dataMis, survey.oraDB);
            // `///` where nothing was measured
            if (!station || !measuredAt || !/^\d+$/.test(survey.hs ?? '')) continue;
            if ((latest.get(code)?.measuredAt ?? 0) > measuredAt) continue;
            latest.set(code, {
                ...station,
                depthCm: Number(survey.hs),
                measuredAt,
                provider: { name: 'Meteotrentino', url: 'https://www.meteotrentino.it/' },
            });
        }
        return [...latest.values()];
    }

    private async readStations(): Promise<Map<string, Station>> {
        const records = await this.readRecords('listaCampiNeve', 'anagrafica_neve');
        return new Map(
            records.flatMap(({ codice, nome, quota, utmlat, utmlon }) => {
                // the names are swapped: `utmlat` is the easting
                const easting = Number(utmlat);
                const northing = Number(utmlon);
                if (!codice || !nome || !quota || !(easting > 0) || !(northing > 0)) return [];
                const station = {
                    stationId: codice,
                    station: stationName(nome),
                    location: fromUtm(UTM_ZONE, easting, northing),
                    elevationM: Number(quota),
                };
                return [[codice, station] as const];
            })
        );
    }

    /** Both answers are flat lists of records, which need no XML parser. */
    private async readRecords(operation: string, element: string): Promise<Record<string, string>[]> {
        const xml = await this.client.read(`${BASE_URL}/${operation}`, z.string().includes('<ArrayOf'), (response) => response.text());
        return [...xml.matchAll(new RegExp(`<${element}>(.*?)</${element}>`, 'gs'))].map(([, record = '']) =>
            Object.fromEntries([...record.matchAll(/<(\w+)>([^<]*)<\/\1>/g)].map(([, name = '', value = '']) => [name, value.trim()]))
        );
    }
}

/** `24/12/2026 00:00:00` and `940` → 9:40 in Trento; 8:00, the usual time, if that is missing. */
function surveyTime(date = '', time = ''): Date | undefined {
    const [, day, month, year] = /^(\d{2})\/(\d{2})\/(\d{4})/.exec(date) ?? [];
    if (!year) return undefined;
    const clock = /^\d{3,4}$/.test(time) ? time.padStart(4, '0') : '0800';
    const asUtc = new Date(`${year}-${month}-${day}T${clock.slice(0, 2)}:${clock.slice(2)}:00Z`);
    if (Number.isNaN(asUtc.getTime())) return undefined;
    const hour = new Intl.DateTimeFormat('en', { timeZone: 'Europe/Rome', hour: 'numeric', hourCycle: 'h23' }).format(asUtc);
    const offsetHours = (Number(hour) - asUtc.getUTCHours() + 24) % 24;
    return new Date(asUtc.getTime() - offsetHours * 60 * 60 * 1000);
}
