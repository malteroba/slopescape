import { z } from 'zod';
import type { JsonClient } from '@/adapters/out/http/json-client';
import type { GeoArea, GeoPoint } from '@/domain/bounding-box';
import type { SnowMeasurement, WeatherProvider } from '@/domain/snow-depth';

export const CHMI_ID = 'chmi';
export const CHMI_BASE_URL = 'https://opendata.chmi.cz/meteorology/climate';
export const CHMI_SNOW_URL = `${CHMI_BASE_URL}/historical_csv/data/daily/snow/`;
const PROVIDER: WeatherProvider = { name: 'ČHMÚ', url: 'https://www.chmi.cz/' };
/** Station id, abbreviation, first and last day, name, longitude, latitude, elevation (empty at two places of the 1950s). */
const HEADER = 'WSI,GH_ID,BEGIN_DATE,END_DATE,FULL_NAME,GEOGR1,GEOGR2,ELEVATION';
/** The snow cover is “influenced by artificial snow”. */
const ARTIFICIAL_SNOW = 'A';
/** A file in the listing with the time it was written: `<a href="dly-<id>-SCE.csv">…</a>  04-Sep-2026 08:34  1284621`. */
const FILE = /href="dly-([\w-]+)-SCE\.csv">[^<]*<\/a>\s+(\d{2}-\w{3}-\d{4})/g;

const placesSchema = z.object({
    data: z.object({
        data: z.object({
            header: z.literal(HEADER),
            values: z.array(
                z.tuple([
                    z.string(),
                    z.string(),
                    z.string(),
                    z.string(),
                    z.string(),
                    z.number(),
                    z.number(),
                    z.union([z.number(), z.literal('')]),
                ])
            ),
        }),
    }),
});

export interface ChmiStation {
    id: string;
    name: string;
    location: GeoPoint;
    elevationM: number;
    /** Its last day, far in the future if it is open. */
    until: string;
}

/** The stations in the area that measure or have measured the snow depth, at their last place. */
export async function readChmiStations(client: JsonClient, area: GeoArea): Promise<ChmiStation[]> {
    const withSnow = await readChmiSnowFiles(client);
    const { data } = await client.read(`${CHMI_BASE_URL}/historical/metadata/meta1.json`, placesSchema);
    const newest = new Map<string, ChmiStation>();
    for (const [id, , , until, name, lon, lat, elevationM] of data.data.values) {
        if (elevationM === '' || !withSnow.has(id) || until < (newest.get(id)?.until ?? '')) continue;
        newest.set(id, { id, name: name.replace(/\s+/g, ' '), location: { lon, lat }, elevationM, until });
    }
    return [...newest.values()].filter(({ location }) => area.contains(location));
}

/** When the file with the snow depths of each station was written, as `04-Sep-2026`. */
export async function readChmiSnowFiles(client: JsonClient): Promise<Map<string, string>> {
    const html = await client.read(CHMI_SNOW_URL, z.string(), (response) => response.text());
    const files = new Map([...html.matchAll(FILE)].map(([, id = '', writtenOn = '']) => [id, writtenOn]));
    if (files.size === 0) throw new Error(`No files listed at ${CHMI_SNOW_URL}`);
    return files;
}

/** Undefined without a depth, or with one that is not natural. */
export function chmiMeasurement(station: ChmiStation, time: string, depth: string | number, flag: string): SnowMeasurement | undefined {
    if (depth === '' || flag === ARTIFICIAL_SNOW) return undefined;
    return {
        stationId: station.id,
        station: station.name,
        location: station.location,
        elevationM: station.elevationM,
        depthCm: Number(depth),
        measuredAt: new Date(time),
        provider: PROVIDER,
    };
}
