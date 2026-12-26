import type { ViewState } from './view-state';

/** The eight directions of a compass, clockwise from north, 45° apart. */
export const COMPASS_DIRECTIONS = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'] as const;
export type CompassDirection = (typeof COMPASS_DIRECTIONS)[number];

/** Direction the camera looks in, in degrees clockwise from north, in [0, 360); 0 when looking straight down. */
export function headingDegrees({ cameraPosition, target }: ViewState): number {
    const east = target.x - cameraPosition.x;
    const north = cameraPosition.z - target.z;
    if (Math.hypot(east, north) < 1e-9) return 0;
    const degrees = (Math.atan2(east, north) * 180) / Math.PI;
    // a tiny negative angle would round up to 360
    return (degrees + 360) % 360;
}

/** The nearest of the eight directions. */
export function compassDirection(heading: number): CompassDirection {
    return COMPASS_DIRECTIONS[Math.round(heading / 45) % COMPASS_DIRECTIONS.length]!;
}
