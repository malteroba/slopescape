import type { Vec3 } from '@/domain/shared/geo';
import type { TerrainModel } from '@/domain/terrain/terrain-model';

export interface ViewState {
    cameraPosition: Vec3;
    target: Vec3;
}

/** Axis-aligned box the orbit target must stay in, e.g. `TerrainModel.bounds`. */
export interface ViewBounds {
    min: Vec3;
    max: Vec3;
}

const ELEVATION_ANGLE = (35 * Math.PI) / 180;
const DISTANCE_PER_DIAGONAL = 0.9;
/** Largest camera-target distance of a restored view, in terrain diagonals (the renderer's zoom limit). */
const MAX_DISTANCE_PER_DIAGONAL = 2;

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

/**
 * Whether a saved view still fits the terrain: finite, target above the terrain's footprint and camera not farther
 * away than the zoom limit. Guards against views from another terrain scale or corrupted storage.
 */
export function isViewWithin(view: ViewState, model: TerrainModel): boolean {
    const { cameraPosition: camera, target } = view;
    const values = [camera.x, camera.y, camera.z, target.x, target.y, target.z];
    if (!values.every(Number.isFinite)) return false;
    const { min, max } = model.bounds;
    if (target.x < min.x || target.x > max.x || target.z < min.z || target.z > max.z) return false;
    const distance = Math.hypot(camera.x - target.x, camera.y - target.y, camera.z - target.z);
    return distance > 0 && distance <= terrainDiagonal(model) * MAX_DISTANCE_PER_DIAGONAL;
}

/** The same view of a terrain whose heights were scaled by `factor`: the camera moves up or down with its target. */
export function scaleViewHeight({ cameraPosition, target }: ViewState, factor: number): ViewState {
    const y = target.y * factor;
    return { target: { ...target, y }, cameraPosition: { ...cameraPosition, y: cameraPosition.y + y - target.y } };
}

/**
 * Moves the target back into `bounds` and the camera by the same offset, so the viewing direction is kept.
 * With the target inside the terrain's box the screen centre always points at the rendered area (FR-CAM-008).
 */
export function constrainView(view: ViewState, bounds: ViewBounds): ViewState {
    const { target, cameraPosition } = view;
    const dx = clamp(target.x, bounds.min.x, bounds.max.x) - target.x;
    const dy = clamp(target.y, bounds.min.y, bounds.max.y) - target.y;
    const dz = clamp(target.z, bounds.min.z, bounds.max.z) - target.z;
    if (dx === 0 && dy === 0 && dz === 0) return view;
    return {
        target: { x: target.x + dx, y: target.y + dy, z: target.z + dz },
        cameraPosition: { x: cameraPosition.x + dx, y: cameraPosition.y + dy, z: cameraPosition.z + dz },
    };
}

function clamp(value: number, min: number, max: number): number {
    return Math.min(Math.max(value, min), max);
}
