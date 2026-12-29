import { z } from 'zod';
import type { JsonClient } from '@/adapters/out/http/json-client';
import { numberIn } from '@/adapters/out/http/semicolon-table';
import type { GeoPoint } from '@/domain/bounding-box';
import type { SnowMeasurement, WeatherProvider } from '@/domain/snow-depth';

export const SMHI_ID = 'smhi';
const PROVIDER: WeatherProvider = { name: 'SMHI', url: 'https://www.smhi.se/' };
/** Snow depth, once a day at 6:00 UTC. */
const PARAMETER_URL = 'https://opendata-download-metobs.smhi.se/api/version/1.0/parameter/8';
/** `2026-12-28;06:00:00;0.46;G`, followed by notes in the first rows. The table comes after others that describe the station. */
const ROW = /^(\d{4}-\d{2}-\d{2});(\d{2}:\d{2}:\d{2});([\d.]+);/gm;

const listSchema = z.object({
    station: z.array(
        z.object({
            id: z.number(),
            name: z.string(),
            height: z.number(),
            latitude: z.number(),
            longitude: z.number(),
            active: z.boolean(),
            to: z.number(),
        })
    ),
});

export interface SmhiStation {
    id: string;
    name: string;
    location: GeoPoint;
    elevationM: number;
    isActive: boolean;
    /** Milliseconds since 1970. */
    lastValueAt: number;
}

/** All stations that measure or have measured the snow depth, at their last place. */
export async function readSmhiStations(client: JsonClient): Promise<SmhiStation[]> {
    const { station: stations } = await client.read(`${PARAMETER_URL}.json`, listSchema);
    return stations.map(({ id, name, height, latitude, longitude, active, to }) => ({
        id: String(id),
        name,
        location: { lon: longitude, lat: latitude },
        elevationM: height,
        isActive: active,
        lastValueAt: to,
    }));
}

/**
 * The values of a station since a day (`2016-08-01`), oldest first.
 *
 * @param period `corrected-archive`: checked, without about the last three months; `latest-months`: the last four, unchecked;
 * `latest-day`: the newest one.
 */
export async function readSmhiDepths(
    client: JsonClient,
    station: SmhiStation,
    period: 'corrected-archive' | 'latest-months' | 'latest-day',
    fromDay = ''
): Promise<SnowMeasurement[]> {
    const url = `${PARAMETER_URL}/station/${station.id}/period/${period}/data.csv`;
    const text = await client.read(url, z.string(), (response) => response.text());
    return [...text.matchAll(ROW)].flatMap(([, day = '', time, depth]) => {
        const depthM = numberIn(depth);
        if (day < fromDay || depthM === undefined) return [];
        return [
            {
                stationId: station.id,
                station: station.name,
                location: station.location,
                elevationM: station.elevationM,
                depthCm: Math.round(depthM * 100),
                measuredAt: new Date(`${day}T${time}Z`),
                provider: PROVIDER,
            },
        ];
    });
}
