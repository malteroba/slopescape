import { promisify } from 'node:util';
import { gunzip } from 'node:zlib';
import { z } from 'zod';
import { JsonClient, type JsonClientOptions } from '@/adapters/out/http/json-client';
import type { SnowDepthSource } from '@/application/ports/snow-depth-source';
import { BoundingBox, type GeoArea } from '@/domain/bounding-box';
import type { SnowMeasurement, WeatherProvider } from '@/domain/snow-depth';

const STATIONS_URL = 'https://static.avalanche.report/eaws_weather_stations/linea.geojson.gz';
const CM_PER_M = 100;

/**
 * The file has the stations of many operators. Used are those whose snow depths are under CC BY 4.0: by the terms of
 * avalanche.report (Tyrol, South Tyrol, Carinthia) or by their own; see specs/05-data-sources.md.
 */
const OPERATORS: Readonly<Record<string, WeatherProvider>> = {
    'LWD Tirol': { name: 'LWD Tirol', url: 'https://lawine.tirol.gv.at/' },
    'LWD Bozen': { name: 'LWD Südtirol', url: 'https://wetter.provinz.bz.it/' },
    'LWD Kärnten': { name: 'LWD Kärnten', url: 'https://lawinenwarndienst.ktn.gv.at/' },
    'LWD Salzburg': { name: 'LWD Salzburg', url: 'https://lawine.salzburg.at/' },
    'Land Steiermark LWD': { name: 'LWD Steiermark', url: 'https://lawine-steiermark.at/' },
    'HD Tirol': { name: 'Hydrographischer Dienst Tirol', url: 'https://www.tirol.gv.at/umwelt/wasserwirtschaft/wasserkreislauf/' },
};

/** Their stations get other ids in the file within less than an hour; their short names stay (seen on 2026-12-28). */
const WITH_CHANGING_IDS: ReadonlySet<string> = new Set(['LWD Salzburg', 'Land Steiermark LWD']);

const collectionSchema = z.object({ features: z.array(z.unknown()) });
const stationSchema = z.object({
    id: z.string(),
    geometry: z.object({ coordinates: z.tuple([z.number(), z.number(), z.number()]) }),
    properties: z.object({
        name: z.string(),
        shortName: z.string().optional(),
        operator: z.string(),
        date: z.iso.datetime({ offset: true }),
        HS: z.number(),
    }),
});

/** Snow depths of the avalanche warning services in Austria and South Tyrol with an open licence (raw data, not checked by them). */
export class AvalancheReportSnowDepthSource implements SnowDepthSource {
    readonly id = 'avalanche-report';
    readonly attribution =
        'Snow depths: Lawinenwarndienst des Landes Tirol; Lawinenwarndienst der Autonomen Provinz Bozen; Lawinenwarndienst Kärnten, ' +
        'Amt der Kärntner Landesregierung; Land Salzburg, Lawinenwarndienst Salzburg; Lawinenwarndienst Steiermark, Amt der ' +
        'Steiermärkischen Landesregierung; Hydrographischer Dienst Tirol (each CC BY 4.0)';
    readonly publishes = 'hourly';
    readonly coverage = BoundingBox.create(10.0, 46.2, 16.2, 47.9);
    private readonly client: JsonClient;

    constructor(options: JsonClientOptions) {
        this.client = new JsonClient(this.id, options);
    }

    async readLatest(area: GeoArea): Promise<SnowMeasurement[]> {
        const all = await this.readAll();
        return all.filter(({ location }) => area.contains(location));
    }

    private async readAll(): Promise<SnowMeasurement[]> {
        const { features } = await this.client.read(STATIONS_URL, collectionSchema, readGzippedJson);
        return features.flatMap((feature) => {
            // stations without an id, a snow depth, a date or an elevation do not match
            const station = stationSchema.safeParse(feature).data;
            const provider = station && OPERATORS[station.properties.operator];
            if (!provider) return [];
            const [lon, lat, elevationM] = station.geometry.coordinates;
            const { name, shortName, operator, HS, date } = station.properties;
            const stationId = WITH_CHANGING_IDS.has(operator) ? shortName : station.id;
            // with a changing id every value would be that of a new station
            if (!stationId) return [];
            return [
                {
                    stationId,
                    station: name,
                    location: { lon, lat },
                    elevationM,
                    depthCm: HS * CM_PER_M,
                    measuredAt: new Date(date),
                    provider,
                },
            ];
        });
    }
}

const GZIP_MAGIC = [0x1f, 0x8b] as const;

/** The file is compressed itself; `fetch` has already unpacked it if the server declares that as the encoding. */
async function readGzippedJson(response: Response): Promise<unknown> {
    const body = new Uint8Array(await response.arrayBuffer());
    const isGzipped = GZIP_MAGIC.every((byte, i) => body[i] === byte);
    return JSON.parse(new TextDecoder().decode(isGzipped ? await promisify(gunzip)(body) : body)) as unknown;
}
