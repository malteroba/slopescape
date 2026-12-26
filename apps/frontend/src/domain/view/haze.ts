/** Distance over which the haze takes 63 % of the colour of the terrain, beyond its start. */
const REACH_M = 13_000;
/** Seen from afar the reach grows with the distance, so that an overview stays clear up to its far edge. */
const REACH_PER_DISTANCE = 1.6;
/** Close to the ground the haze starts no nearer than this. */
const MIN_START_M = 1500;

export interface Haze {
    /** Distance from the camera at which the haze starts, in metres. */
    startM: number;
    reachM: number;
}

/** Haze behind what the camera looks at (FR-TERRAIN-013): the place in the centre and all before it stay clear. */
export function hazeFor(distanceToTargetM: number): Haze {
    return {
        startM: Math.max(distanceToTargetM, MIN_START_M),
        reachM: Math.max(REACH_M, distanceToTargetM * REACH_PER_DISTANCE),
    };
}
