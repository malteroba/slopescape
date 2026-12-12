import type { Building } from './building';
import type { Point2 } from './feature-layers';
import type { SolidMesh } from './layer-geometry';
import { LocalProjection } from './local-projection';
import { type BuildingStyle, DEFAULT_RENDERING_STYLE } from './rendering-style';
import { SolidBuilder } from './solid-builder';
import { type TerrainModel, terrainHeightAt } from './terrain-model';

/** Blocks reach this far below the lowest ground point so that they do not float on slopes. */
const FOUNDATION_M = 1;
/** Minimum height of a block's roof above the highest ground point. */
const MIN_CLEARANCE_M = 1;
/** Lift stations are made this much taller than computed so that sloping cables do not clip through their roof. */
export const LIFT_STATION_HEIGHT_FACTOR = 1.1;

/**
 * Turns buildings into flat-roofed blocks on the terrain (FR-FEAT-004): footprints are extruded, points become
 * oriented boxes. Heights are true metres, not exaggerated. Lift stations reach at least up to the lift cables
 * (`cableHeight` above their highest ground point) and are then raised by 10 % of their height above the lowest
 * ground point. Buildings not entirely on the terrain are skipped.
 */
export function buildBuildingBlocks(
    buildings: readonly Building[],
    model: TerrainModel,
    style: BuildingStyle = DEFAULT_RENDERING_STYLE.buildings,
    cableHeight: number = DEFAULT_RENDERING_STYLE.lifts.cableHeight
): SolidMesh {
    const projection = new LocalProjection(model.origin);
    const builder = new SolidBuilder();
    for (const building of buildings) {
        const footprint = buildingFootprint(building, projection, style);
        if (footprint.length < 3 || !footprint.every((p) => inside(p, model))) continue;
        const ground = footprint.map((p) => terrainHeightAt(model, p.x, p.z));
        const low = Math.min(...ground);
        const high = Math.max(...ground);
        const isLiftStation = building.category === 'lift-station';
        const clearance = isLiftStation ? Math.max(cableHeight, MIN_CLEARANCE_M) : MIN_CLEARANCE_M;
        const height = Math.max(heightOf(building, style), high + clearance - low);
        const top = low + (isLiftStation ? height * LIFT_STATION_HEIGHT_FACTOR : height);
        builder.startObject();
        builder.addPrism(footprint, low - FOUNDATION_M, top, style.colors[building.category]);
    }
    return builder.build();
}

function heightOf(building: Building, style: BuildingStyle): number {
    if (building.height !== undefined) return building.height;
    if (building.levels !== undefined) return building.levels * style.levelHeight;
    return building.shape.type === 'point' ? style.liftStation.height : style.defaultHeights[building.category];
}

/** Open ring of the building's walls in local coordinates; lift stations mapped as points become rectangles. */
export function buildingFootprint(building: Building, projection: LocalProjection, style: BuildingStyle): Point2[] {
    const { shape } = building;
    if (shape.type === 'footprint') {
        const ring = shape.ring.map((point) => {
            const { x, z } = projection.toLocal(point, 0);
            return { x, z };
        });
        const first = ring[0];
        const last = ring.at(-1);
        if (first && last && ring.length > 1 && first.x === last.x && first.z === last.z) ring.pop();
        return ring;
    }
    const { x, z } = projection.toLocal(shape.position, 0);
    const bearing = ((shape.bearingDeg ?? 0) * Math.PI) / 180;
    // along the lift: north is -z, east is +x
    const along = { x: Math.sin(bearing), z: -Math.cos(bearing) };
    const across = { x: -along.z, z: along.x };
    const l = style.liftStation.length / 2;
    const w = style.liftStation.width / 2;
    return [
        [l, w],
        [l, -w],
        [-l, -w],
        [-l, w],
    ].map(([a, c]) => ({ x: x + along.x * a! + across.x * c!, z: z + along.z * a! + across.z * c! }));
}

function inside(p: Point2, model: TerrainModel): boolean {
    const { min, max } = model.bounds;
    return p.x >= min.x && p.x <= max.x && p.z >= min.z && p.z <= max.z;
}
