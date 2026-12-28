import { z } from 'zod';
import type { JsonClient } from '@/adapters/out/http/json-client';
import type { SnowMeasurement } from '@/domain/snow-depth';

export const SNOTEL_ID = 'snotel';
const BASE_URL = 'https://wcc.sc.egov.usda.gov/awdbRestApi/services/v1';
const HOUR_MS = 60 * 60 * 1000;
const M_PER_FOOT = 0.3048;
const CM_PER_INCH = 2.54;

const stationsSchema = z.array(
    z.object({
        stationTriplet: z.string(),
        name: z.string(),
        /** In feet. */
        elevation: z.number(),
        latitude: z.number(),
        longitude: z.number(),
        /** Hours from UTC of the station's times, the whole year. */
        dataTimeZone: z.number(),
    })
);
const dataSchema = z.array(
    z.object({
        stationTriplet: z.string(),
        data: z.array(z.object({ values: z.array(z.object({ date: z.string(), value: z.number().nullish() })) })),
    })
);

export type SnotelStation = Omit<SnowMeasurement, 'depthCm' | 'measuredAt'> & { readonly utcOffsetHours: number };

/** The stations that measure the snow depth. */
export async function readSnotelStations(client: JsonClient, { activeOnly }: { activeOnly: boolean }): Promise<SnotelStation[]> {
    const params = new URLSearchParams({ stationTriplets: '*:*:SNTL', elements: 'SNWD', activeOnly: String(activeOnly) });
    const stations = await client.read(`${BASE_URL}/stations?${params.toString()}`, stationsSchema);
    return stations.map(({ stationTriplet, name, elevation, latitude, longitude, dataTimeZone }) => ({
        stationId: stationTriplet,
        station: name,
        location: { lon: longitude, lat: latitude },
        elevationM: elevation * M_PER_FOOT,
        provider: { name: 'USDA NRCS SNOTEL', url: 'https://www.nrcs.usda.gov/wps/portal/wcc/home/' },
        utcOffsetHours: dataTimeZone,
    }));
}

/** The snow depths of some stations, a list for each in the order of time. */
export async function readSnotelDepths(
    client: JsonClient,
    stations: readonly SnotelStation[],
    period: { duration: 'DAILY' | 'HOURLY'; beginDate: string; endDate: string; periodRef?: 'START' }
): Promise<SnowMeasurement[][]> {
    const byId = new Map(stations.map((station) => [station.stationId, station]));
    const params = new URLSearchParams({ stationTriplets: [...byId.keys()].join(','), elements: 'SNWD', ...period });
    const rows = await client.read(`${BASE_URL}/data?${params.toString()}`, dataSchema);
    return rows.flatMap(({ stationTriplet, data }) => {
        const found = byId.get(stationTriplet);
        if (!found) return [];
        const { utcOffsetHours, ...station } = found;
        const values = data[0]?.values ?? [];
        return [
            values.flatMap(({ date, value }) =>
                typeof value === 'number' ? [{ ...station, depthCm: value * CM_PER_INCH, measuredAt: timeOf(date, utcOffsetHours) }] : []
            ),
        ];
    });
}

/** `2026-12-24 09:00`, or `2026-12-24` for midnight. */
function timeOf(date: string, utcOffsetHours: number): Date {
    const [day = '', time = '00:00'] = date.split(' ');
    return new Date(Date.parse(`${day}T${time}:00Z`) - utcOffsetHours * HOUR_MS);
}
