import type { Vec3 } from './geo';
import type { TerrainModel } from './terrain-model';

export interface ViewState {
    cameraPosition: Vec3;
    target: Vec3;
}

const ELEVATION_ANGLE = (35 * Math.PI) / 180;
const DISTANCE_PER_DIAGONAL = 0.9;

/** Horizontal diagonal of the terrain in metres. */
export function terrainDiagonal(model: TerrainModel): number {
    const { min, max } = model.bounds;
    return Math.hypot(max.x - min.x, max.z - min.z);
}

/** Looks at the terrain centre from the south-east (+x, +z) at about 35° elevation so the whole region is visible. */
export function initialViewFor(model: TerrainModel): ViewState {
    const { min, max } = model.bounds;
    const target = { x: (min.x + max.x) / 2, y: (min.y + max.y) / 2, z: (min.z + max.z) / 2 };
    const distance = terrainDiagonal(model) * DISTANCE_PER_DIAGONAL;
    const horizontal = distance * Math.cos(ELEVATION_ANGLE);
    return {
        target,
        cameraPosition: {
            x: target.x + horizontal * Math.SQRT1_2,
            y: target.y + distance * Math.sin(ELEVATION_ANGLE),
            z: target.z + horizontal * Math.SQRT1_2,
        },
    };
}
