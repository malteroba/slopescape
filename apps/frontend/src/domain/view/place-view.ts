import type { Vec3 } from '@/domain/shared/geo';
import type { ViewState } from './view-state';

/** A single place is seen from at most this far away. */
const PLACE_DISTANCE_M = 2000;
/** Distances from which something of a certain size is seen as a whole without getting lost, in its sizes. */
const MIN_DISTANCE_PER_SIZE = 1.2;
const MAX_DISTANCE_PER_SIZE = 2;
/** From lower angles mountains would hide the place. */
const MIN_ELEVATION_ANGLE = (35 * Math.PI) / 180;
/** Where the camera comes from when a region is opened: this much farther away than the view it arrives at, and turned by this angle. */
const ARRIVAL_DISTANCE_FACTOR = 1.35;
const ARRIVAL_TURN = (20 * Math.PI) / 180;

/**
 * The view that shows a place found by the search (FR-SEARCH-023): from the same side as before, but not from below 35°, and only
 * as far away as needed to see what is there, `sizeM` across.
 */
export function placeView({ cameraPosition, target }: ViewState, place: Vec3, sizeM: number): ViewState {
    const [dx, dy, dz] = [cameraPosition.x - target.x, cameraPosition.y - target.y, cameraPosition.z - target.z];
    const horizontal = Math.hypot(dx, dz);
    const angle = Math.max(Math.atan2(dy, horizontal), MIN_ELEVATION_ANGLE);
    const nearest = sizeM * MIN_DISTANCE_PER_SIZE;
    const farthest = Math.max(sizeM * MAX_DISTANCE_PER_SIZE, PLACE_DISTANCE_M);
    const distance = Math.min(Math.max(Math.hypot(horizontal, dy), nearest), farthest);
    // straight from above there is no side: from the south then
    const [sideX, sideZ] = horizontal > 0 ? [dx / horizontal, dz / horizontal] : [0, 1];
    const away = distance * Math.cos(angle);
    return {
        target: { ...place },
        cameraPosition: { x: place.x + sideX * away, y: place.y + distance * Math.sin(angle), z: place.z + sideZ * away },
    };
}

/** The view the camera sets out from to arrive at `view` when a region is opened (FR-CAM-011): the same place from farther away and aside. */
export function arrivalStart({ cameraPosition, target }: ViewState): ViewState {
    const [dx, dy, dz] = [cameraPosition.x - target.x, cameraPosition.y - target.y, cameraPosition.z - target.z];
    const [cos, sin] = [Math.cos(ARRIVAL_TURN), Math.sin(ARRIVAL_TURN)];
    return {
        target: { ...target },
        cameraPosition: {
            x: target.x + (dx * cos + dz * sin) * ARRIVAL_DISTANCE_FACTOR,
            y: target.y + dy * ARRIVAL_DISTANCE_FACTOR,
            z: target.z + (dz * cos - dx * sin) * ARRIVAL_DISTANCE_FACTOR,
        },
    };
}

/** The view on the way from one to another; `share` 0 to 1, slow at both ends. */
export function viewBetween(from: ViewState, to: ViewState, share: number): ViewState {
    const eased = share * share * (3 - 2 * share);
    const between = (a: Vec3, b: Vec3): Vec3 => ({
        x: a.x + (b.x - a.x) * eased,
        y: a.y + (b.y - a.y) * eased,
        z: a.z + (b.z - a.z) * eased,
    });
    return { target: between(from.target, to.target), cameraPosition: between(from.cameraPosition, to.cameraPosition) };
}
