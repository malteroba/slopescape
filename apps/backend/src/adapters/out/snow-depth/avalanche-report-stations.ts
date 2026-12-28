import { promisify } from 'node:util';
import { gunzip } from 'node:zlib';
import { z } from 'zod';
import type { JsonClient } from '@/adapters/out/http/json-client';
import type { SnowMeasurement, WeatherProvider } from '@/domain/snow-depth';

const STATIONS_URL = 'https://static.avalanche.report/eaws_weather_stations/linea.geojson.gz';
export const AVALANCHE_REPORT_ID = 'avalanche-report';
export const CM_PER_M = 100;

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
        /** Of the past values. */
        dataURLs: z.array(z.string()).default([]),
    }),
});

export interface AvalancheReportStation {
    readonly current: SnowMeasurement;
    readonly dataUrls: readonly string[];
}

/** The stations of these operators that measure snow. */
export async function readAvalancheReportStations(client: JsonClient): Promise<AvalancheReportStation[]> {
    const { features } = await client.read(STATIONS_URL, collectionSchema, async (response): Promise<unknown> =>
        JSON.parse(await readGzippedText(response))
    );
    return features.flatMap((feature) => {
        // stations without an id, a snow depth, a date or an elevation do not match
        const station = stationSchema.safeParse(feature).data;
        const provider = station && OPERATORS[station.properties.operator];
        if (!provider) return [];
        const [lon, lat, elevationM] = station.geometry.coordinates;
        const { name, shortName, operator, HS, date, dataURLs } = station.properties;
        const stationId = WITH_CHANGING_IDS.has(operator) ? shortName : station.id;
        // with a changing id every value would be that of a new station
        if (!stationId) return [];
        const current = {
            stationId,
            station: name,
            location: { lon, lat },
            elevationM,
            depthCm: HS * CM_PER_M,
            measuredAt: new Date(date),
            provider,
        };
        return [{ current, dataUrls: dataURLs }];
    });
}

const GZIP_MAGIC = [0x1f, 0x8b] as const;

/** The files are compressed themselves, not all of them; `fetch` has already unpacked one if the server declares that as the encoding. */
export async function readGzippedText(response: Response): Promise<string> {
    const body = new Uint8Array(await response.arrayBuffer());
    const isGzipped = GZIP_MAGIC.every((byte, i) => body[i] === byte);
    return new TextDecoder().decode(isGzipped ? await promisify(gunzip)(body) : body);
}
