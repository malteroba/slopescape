import { z } from 'zod';
import { JsonClient, type JsonClientOptions } from '@/adapters/out/http/json-client';
import type { SnowDepthSource } from '@/application/ports/snow-depth-source';
import { BoundingBox, type GeoArea } from '@/domain/bounding-box';
import type { SnowMeasurement, WeatherProvider } from '@/domain/snow-depth';
import { readEachStation } from './read-stations';
import { stationName } from './station-name';

const OBSERVATIONS_URL = 'https://meteohub.agenziaitaliameteo.it/api/observations';
const HOUR_MS = 60 * 60 * 1000;
/** Back far enough for a network that is late; the values come every 10 to 60 minutes. */
const HOURS_BACK = 6;
const SNOW_DEPTH = 'B13013';
const NAME = 'B01019';
const ELEVATION = 'B07030';
/** Sensors report a little less than nothing over bare ground. */
const MIN_DEPTH_CM = -5;
const CM_PER_M = 100;

const ARPAE: WeatherProvider = { name: 'Arpae Emilia-Romagna', url: 'https://www.arpae.it/' };
/**
 * The networks whose values are under CC BY 4.0 by the list of datasets of MeteoHub. The stations of South Tyrol are left out, as they
 * come from the avalanche warning service (`avalanche-report`).
 */
const PROVIDERS: Readonly<Record<string, WeatherProvider>> = {
    'dpcn-piemonte': { name: 'Arpa Piemonte', url: 'https://www.arpa.piemonte.it/' },
    'dpcn-lombardia': { name: 'ARPA Lombardia', url: 'https://www.arpalombardia.it/' },
    'dpcn-veneto': { name: 'ARPAV', url: 'https://www.arpa.veneto.it/' },
    'dpcn-liguria': { name: 'ARPAL', url: 'https://www.arpal.liguria.it/' },
    'simnbo': ARPAE,
    'simnpr': ARPAE,
    'dpcn-marche': { name: 'Regione Marche', url: 'https://www.regione.marche.it/' },
    'dpcn-umbria': { name: 'Regione Umbria', url: 'https://www.regione.umbria.it/' },
    'dpcn-lazio': { name: 'Regione Lazio', url: 'https://www.regione.lazio.it/' },
    'dpcn-molise': { name: 'Regione Molise', url: 'https://www.regione.molise.it/' },
    'dpcn-campania': { name: 'Regione Campania', url: 'https://www.regione.campania.it/' },
    'dpcn-basilicata': { name: 'Regione Basilicata', url: 'https://www.regione.basilicata.it/' },
    'dpcn-calabria': { name: 'Arpacal', url: 'https://www.arpacal.it/' },
};

/**
 * Elevations from the Copernicus DEM (2026-12-29), by the id of the station, where MeteoHub has 0 or, in Veneto, one that is off by up
 * to 700 m.
 */
const ELEVATIONS_M: Readonly<Record<string, number>> = {
    'dpcn-lombardia/45.7539,10.17541': 1788,
    'dpcn-lombardia/45.9575,10.44272': 2413,
    'dpcn-lombardia/45.95949,9.50113': 1713,
    'dpcn-lombardia/45.98117,10.04158': 1856,
    'dpcn-lombardia/46.00186,9.75913': 834,
    'dpcn-lombardia/46.02444,9.86306': 1959,
    'dpcn-lombardia/46.07183,8.76882': 1301,
    'dpcn-lombardia/46.07195,9.23832': 1287,
    'dpcn-lombardia/46.09651,9.96999': 2442,
    'dpcn-lombardia/46.22932,9.58164': 2276,
    'dpcn-lombardia/46.24409,10.17332': 1737,
    'dpcn-lombardia/46.29149,9.86405': 2008,
    'dpcn-lombardia/46.30576,9.92752': 1964,
    'dpcn-lombardia/46.32146,9.76307': 2034,
    'dpcn-lombardia/46.3498,9.91515': 3012,
    'dpcn-lombardia/46.38438,10.35398': 1117,
    'dpcn-lombardia/46.41215,10.49466': 1735,
    'dpcn-lombardia/46.42312,9.36883': 1881,
    'dpcn-lombardia/46.51445,10.31682': 1948,
    'dpcn-marche/43.00013,13.23803': 1471,
    'dpcn-veneto/45.77314,10.86569': 1757,
    'dpcn-veneto/45.96362,11.4193': 1605,
    'dpcn-veneto/46.07508,12.30125': 1609,
    'dpcn-veneto/46.26239,11.95947': 1760,
    'dpcn-veneto/46.41522,12.07313': 1914,
    'dpcn-veneto/46.51583,11.87944': 2011,
    'dpcn-veneto/46.54917,12.07692': 2597,
    'dpcn-veneto/46.61522,12.24475': 2307,
    'dpcn-veneto/46.66519,12.44353': 1931,
};

const stationSchema = z.object({
    stat: z.object({
        lat: z.number(),
        lon: z.number(),
        net: z.string(),
        details: z.array(z.object({ var: z.string(), val: z.union([z.string(), z.number()]) })),
    }),
    prod: z.array(z.object({ var: z.string(), val: z.array(z.object({ val: z.number(), ref: z.string(), rel: z.number() })) })),
});
type MeteoHubStation = z.infer<typeof stationSchema>;
const answerSchema = z.object({ data: z.array(stationSchema) });

/** Current snow depths of the Italian regions, which MeteoHub of the national weather agency ItaliaMeteo collects. */
export class MeteoHubSnowDepthSource implements SnowDepthSource {
    readonly id = 'meteohub';
    readonly attribution = 'Snow depths: MeteoHub, Agenzia ItaliaMeteo (CC BY 4.0)';
    readonly publishes = 'hourly';
    readonly coverage = BoundingBox.create(6.6, 37.9, 16.9, 46.7);
    private readonly client: JsonClient;
    private readonly now: () => number;
    /** By the id of the station, 0 if it is unknown. They need a request each, so they are only asked for once. */
    private readonly elevationsM = new Map<string, number>(Object.entries(ELEVATIONS_M));

    constructor(options: JsonClientOptions & { now?: () => number }) {
        this.client = new JsonClient(this.id, options);
        this.now = options.now ?? Date.now;
    }

    async readLatest(area: GeoArea): Promise<SnowMeasurement[]> {
        const { data } = await this.read(this.now() - HOURS_BACK * HOUR_MS, this.now());
        const stations = data.filter(({ stat }) => stat.net in PROVIDERS && area.contains({ lon: stat.lon, lat: stat.lat }));
        const measurements: SnowMeasurement[] = [];
        for await (const ofStation of readEachStation(stations, (station) => this.toMeasurements(station))) measurements.push(...ofStation);
        return measurements;
    }

    private async toMeasurements({ stat, prod }: MeteoHubStation): Promise<SnowMeasurement[]> {
        const provider = PROVIDERS[stat.net];
        const latest = prod
            .flatMap(({ var: product, val }) => (product === SNOW_DEPTH ? val : []))
            .filter(({ rel, val }) => rel === 1 && val * CM_PER_M >= MIN_DEPTH_CM)
            .reduce<{ val: number; ref: string } | undefined>((a, b) => (a && a.ref > b.ref ? a : b), undefined);
        if (!latest || !provider) return [];
        const stationId = `${stat.net}/${stat.lat},${stat.lon}`;
        const measuredAt = new Date(`${latest.ref}Z`);
        const elevationM = await this.elevationOf(stationId, stat, measuredAt.getTime());
        if (elevationM === 0) return [];
        const name = stat.details.find((detail) => detail.var === NAME)?.val;
        return [
            {
                stationId,
                station: stationName(String(name ?? provider.name)),
                location: { lon: stat.lon, lat: stat.lat },
                elevationM,
                depthCm: Math.max(0, Math.round(latest.val * CM_PER_M)),
                measuredAt,
                provider,
            },
        ];
    }

    private async elevationOf(id: string, { net, lat, lon }: MeteoHubStation['stat'], time: number): Promise<number> {
        const known = this.elevationsM.get(id);
        if (known !== undefined) return known;
        const { data } = await this.read(time, time, { networks: net, lat: String(lat), lon: String(lon), stationDetails: 'true' });
        const elevationM = Number(data[0]?.stat.details.find((detail) => detail.var === ELEVATION)?.val ?? 0);
        this.elevationsM.set(id, elevationM);
        return elevationM;
    }

    private async read(from: number, to: number, station: Record<string, string> = {}): Promise<z.infer<typeof answerSchema>> {
        const q = `reftime:>=${minuteOf(from)},<=${minuteOf(to)};product:${SNOW_DEPTH};license:CCBY_COMPLIANT`;
        return this.client.read(`${OBSERVATIONS_URL}?${new URLSearchParams({ q, ...station }).toString()}`, answerSchema);
    }
}

/** `2026-12-29 09:30`, the format of the API, in UTC. */
const minuteOf = (time: number): string => new Date(time).toISOString().slice(0, 16).replace('T', ' ');
