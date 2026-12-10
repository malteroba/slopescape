import type { Vec3 } from './geo';
import type { TerrainModel } from './terrain-model';

export interface ViewState {
    cameraPosition: Vec3;
    target: Vec3;
}

/** Looks at the terrain centre from the south, slightly above. */
export function initialViewFor(model: TerrainModel): ViewState {
    const { min, max } = model.bounds;
    const target = { x: (min.x + max.x) / 2, y: (min.y + max.y) / 2, z: (min.z + max.z) / 2 };
    const extent = Math.max(max.x - min.x, max.z - min.z);
    return {
        target,
        cameraPosition: { x: target.x, y: max.y + extent * 0.45, z: target.z + extent * 0.9 },
    };
}
