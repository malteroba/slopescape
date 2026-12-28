import { promisify } from 'node:util';
import { gunzip } from 'node:zlib';
import { z } from 'zod';
import type { JsonClient } from '@/adapters/out/http/json-client';
import { numberIn, readTable } from '@/adapters/out/http/semicolon-table';
import type { SnowMeasurement } from '@/domain/snow-depth';
import { stationName } from './station-name';

export const METEO_FRANCE_ID = 'meteo-france';
export const METEO_FRANCE_URL = 'https://meteofrance.s3.sbg.io.cloud.ovh.net';
const CM_PER_M = 100;
const GZIP_MAGIC = [0x1f, 0x8b] as const;

/** Technical additions to the names: `AURON_NIVO`, `TIGNES_SAPC`, `ABRIES -S-`. */
const NAME_SUFFIX = /[ _-]+(?:NIVO\d?|SAPC|NEIGE|OBS|CLIM|DOUBLE|S-)$/i;

/** `AURON_NIVO` → `Auron`. */
export const meteoFranceName = (name: string): string => stationName(name.replace(NAME_SUFFIX, '').replaceAll('_', ' '));

export interface ObserverMeasurement {
    measurement: SnowMeasurement;
    /** Number of the station in the climatological files, `73296400`; unlike the WMO number it is missing in some rows. */
    climateNumber?: string;
}

/** What the observers in the mountains reported in a year, in the order of the file; the newest values are of yesterday. */
export async function readObservers(client: JsonClient, year: number): Promise<ObserverMeasurement[]> {
    const text = await client.read(`${METEO_FRANCE_URL}/data/OBS/NIVOSE/nivo_${year}.csv.gz`, z.string(), readGzippedText);
    return readTable(text).flatMap((row) => {
        const lat = numberIn(row.lat);
        const lon = numberIn(row.lon);
        const elevationM = numberIn(row.Altitude);
        const depthM = numberIn(row.ht_neige);
        const measuredAt = new Date(row.validity_time ?? '');
        // unlike `geo_id_wigos`, never empty
        const stationId = row.geo_id_wmo;
        if (!stationId || !row.name || lat === undefined || lon === undefined || elevationM === undefined || depthM === undefined)
            return [];
        if (Number.isNaN(measuredAt.getTime())) return [];
        const measurement: SnowMeasurement = {
            stationId,
            station: meteoFranceName(row.name),
            location: { lon, lat },
            elevationM,
            depthCm: depthM * CM_PER_M,
            measuredAt,
            provider: { name: 'Météo-France', url: 'https://www.data.gouv.fr/datasets/archive-reseau-nivo-meteorologique' },
        };
        // `0-250-0-73296400`; leading zeros are missing
        const climateNumber = /^0-250-0-(\d+)$/.exec(row.geo_id_wigos ?? '')?.[1]?.padStart(8, '0');
        return [{ measurement, ...(climateNumber && { climateNumber }) }];
    });
}

/** The file is compressed itself; `fetch` has already unpacked it if the server declares that as the encoding. */
async function readGzippedText(response: Response): Promise<string> {
    const body = new Uint8Array(await response.arrayBuffer());
    const isGzipped = GZIP_MAGIC.every((byte, i) => body[i] === byte);
    return new TextDecoder().decode(isGzipped ? await promisify(gunzip)(body) : body);
}
