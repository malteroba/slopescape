import type { GeoPoint } from '../bounding-box';
import { worldX, worldY } from '../web-mercator';
import type { Projection } from './projection';

/** Edge length of the Web Mercator square in its own metres (true metres on the equator only). */
export const MERCATOR_WORLD_M = 2 * Math.PI * 6_378_137;

/** Edge length of the whole world in `worldX`/`worldY` pixels at zoom 0. */
const WORLD_PIXELS = worldX(180, 0);

/** EPSG:3857, the CRS of XYZ tiles. */
export const WEB_MERCATOR: Projection = {
    epsg: 3857,
    forward: ({ lon, lat }) => ({
        x: (worldX(lon, 0) / WORLD_PIXELS - 0.5) * MERCATOR_WORLD_M,
        y: (0.5 - worldY(lat, 0) / WORLD_PIXELS) * MERCATOR_WORLD_M,
    }),
};

/** The place at the coordinates of `WEB_MERCATOR`, in metres. */
export const fromWebMercator = (x: number, y: number): GeoPoint => ({
    lon: (x / MERCATOR_WORLD_M) * 360,
    lat: (Math.atan(Math.sinh((y / MERCATOR_WORLD_M) * 2 * Math.PI)) * 180) / Math.PI,
});
