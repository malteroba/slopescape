import { z } from 'zod';
import { JsonClient, type JsonClientOptions } from '@/adapters/out/http/json-client';
import type { SnowDepthArchive } from '@/application/ports/snow-depth-archive';
import type { GeoArea } from '@/domain/bounding-box';
import type { SnowMeasurement } from '@/domain/snow-depth';
import {
    METEOTRENTINO_ID,
    METEOTRENTINO_URL,
    type MeteotrentinoStation,
    readMeteotrentinoStations,
    surveyDepth,
    surveyTime,
} from './meteotrentino-stations';
import { readEachStation } from './read-stations';

const RETRY = { attempts: 2, baseDelayMs: 2_000, timeoutMs: 30_000 };
/** The seasons of the service begin in September. August has no snow, so it is no reason to ask for one more. */
const AUGUST = 7;

const surveysSchema = z.object({
    osservazioni: z.array(
        z.object({
            /** `2022-11-22T00:00:00` */
            DataRilievo: z.string(),
            /** `815` */
            Ora: z.number().nullish(),
            HS: z.string().nullish(),
        })
    ),
});

/** The past winters of the observers of the province of Trento, with an answer for each station and season. */
export class MeteotrentinoSnowDepthArchive implements SnowDepthArchive {
    readonly id = METEOTRENTINO_ID;
    private readonly client: JsonClient;

    constructor(
        options: JsonClientOptions,
        private readonly now = (): Date => new Date()
    ) {
        this.client = new JsonClient(this.id, { ...options, retry: { ...RETRY, ...options.retry } });
    }

    async *read(area: GeoArea, from: Date): AsyncGenerator<SnowMeasurement[]> {
        const stations = (await readMeteotrentinoStations(this.client)).filter(({ location }) => area.contains(location));
        const seasons = seasonsBetween(from, this.now());
        // Station by station: a season that the service cannot read for many of them (2025/26) must not look like an outage.
        const parts = stations.flatMap((station) => seasons.map((season) => ({ station, season })));
        yield* readEachStation(parts, ({ station, season }) => this.readSeason(station, season, from));
    }

    private async readSeason(station: MeteotrentinoStation, season: number, from: Date): Promise<SnowMeasurement[]> {
        const query = new URLSearchParams({ stagione: String(season), camponeve: station.stationId });
        const { osservazioni } = await this.client.read(
            `${METEOTRENTINO_URL}/rilieviNeveStagionaliUnaStazioneJson?${query.toString()}`,
            surveysSchema
        );
        return osservazioni.flatMap(({ DataRilievo, Ora, HS }) => {
            const measuredAt = surveyTime(DataRilievo.slice(0, 10), String(Ora ?? ''));
            const depthCm = surveyDepth(HS);
            return measuredAt && depthCm !== undefined && measuredAt >= from ? [{ ...station, depthCm, measuredAt }] : [];
        });
    }
}

const seasonOf = (date: Date): number => (date.getUTCMonth() >= AUGUST ? date.getUTCFullYear() : date.getUTCFullYear() - 1);

/** The years in which the seasons began. */
const seasonsBetween = (from: Date, to: Date): number[] =>
    Array.from({ length: seasonOf(to) - seasonOf(from) + 1 }, (_, i) => seasonOf(from) + i);
