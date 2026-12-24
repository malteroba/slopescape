import { LocalProjection } from '@/domain/geometry/local-projection';
import { isWithinBounds } from '@/domain/geometry/polyline';
import { SolidBuilder } from '@/domain/geometry/solid-builder';
import type { SolidMesh } from '@/domain/geometry/solid-mesh';
import type { Building, BuildingCategory } from '@/domain/map-data/building';
import type { Vec3 } from '@/domain/shared/geo';
import type { Point2 } from '@/domain/shared/point';
import { type BuildingStyle, DEFAULT_RENDERING_STYLE } from '@/domain/style/rendering-style';
import { type TerrainModel, terrainHeightAt } from '@/domain/terrain/terrain-model';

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
    const builder = new SolidBuilder();
    for (const block of blocks(buildings, model, style, cableHeight)) {
        builder.startObject();
        builder.addPrism(block.footprint, block.low - FOUNDATION_M, block.top, style.colors[block.building.category]);
    }
    return builder.build();
}

/** Outline of a lift station block, to highlight it with its lift (FR-FEAT-008). */
export interface LiftStationOutline {
    /** Centre of the footprint. */
    center: Point2;
    /** Open ring of the walls (x/z). */
    footprint: Point2[];
    /** Edges of the block (roof ring and corners down to the ground), slightly outside its faces. */
    edges: Vec3[][];
}

/** The outline sits this far outside the block, so it does not flicker on its faces. */
const OUTLINE_MARGIN_M = 0.5;

/** Outlines of the lift station blocks of `buildBuildingBlocks`. */
export function buildLiftStationOutlines(
    buildings: readonly Building[],
    model: TerrainModel,
    style: BuildingStyle = DEFAULT_RENDERING_STYLE.buildings,
    cableHeight: number = DEFAULT_RENDERING_STYLE.lifts.cableHeight
): LiftStationOutline[] {
    const stations = buildings.filter((building) => building.category === 'lift-station');
    return buildBuildingOutlines(stations, model, style, cableHeight).map(({ center, footprint, edges }) => ({ center, footprint, edges }));
}

/** Outline of any building block, e.g. a restaurant's house (FR-FEAT-008). */
export interface BuildingOutline extends LiftStationOutline {
    /** OSM id of the building. */
    id: string;
    category: BuildingCategory;
    /** OSM `name` of the building, e.g. a lift station's `Talstation Uga-Express`. */
    name?: string;
    /** Height of the roof in the local frame. */
    top: number;
    /** Every corner of the block on the ground and on the roof: the pointer hits the building inside their hull. */
    corners: Vec3[];
}

/** Outlines of the blocks of `buildBuildingBlocks`; buildings not entirely on the terrain are left out. */
export function buildBuildingOutlines(
    buildings: readonly Building[],
    model: TerrainModel,
    style: BuildingStyle = DEFAULT_RENDERING_STYLE.buildings,
    cableHeight: number = DEFAULT_RENDERING_STYLE.lifts.cableHeight
): BuildingOutline[] {
    return blocks(buildings, model, style, cableHeight).map(({ building, footprint, top }) => {
        const center = {
            x: footprint.reduce((sum, p) => sum + p.x, 0) / footprint.length,
            z: footprint.reduce((sum, p) => sum + p.z, 0) / footprint.length,
        };
        const outside = footprint.map((p) => {
            const length = Math.hypot(p.x - center.x, p.z - center.z) || 1;
            return { x: p.x + ((p.x - center.x) / length) * OUTLINE_MARGIN_M, z: p.z + ((p.z - center.z) / length) * OUTLINE_MARGIN_M };
        });
        const roof = [...outside, outside[0]!].map((p) => ({ x: p.x, y: top + OUTLINE_MARGIN_M, z: p.z }));
        const corners = outside.map((p) => [
            { x: p.x, y: terrainHeightAt(model, p.x, p.z), z: p.z },
            { x: p.x, y: top + OUTLINE_MARGIN_M, z: p.z },
        ]);
        return {
            id: building.id,
            category: building.category,
            ...(building.name !== undefined && { name: building.name }),
            center,
            footprint,
            edges: [roof, ...corners],
            top,
            corners: corners.flat(),
        };
    });
}

interface Block {
    building: Building;
    footprint: Point2[];
    /** Lowest ground point under the footprint. */
    low: number;
    top: number;
}

function blocks(buildings: readonly Building[], model: TerrainModel, style: BuildingStyle, cableHeight: number): Block[] {
    const projection = new LocalProjection(model.origin);
    return buildings.flatMap((building) => {
        const footprint = buildingFootprint(building, projection, style);
        if (footprint.length < 3 || !footprint.every((p) => isWithinBounds(p, model.bounds))) return [];
        const ground = footprint.map((p) => terrainHeightAt(model, p.x, p.z));
        const low = Math.min(...ground);
        const high = Math.max(...ground);
        const isLiftStation = building.category === 'lift-station';
        const clearance = isLiftStation ? Math.max(cableHeight, MIN_CLEARANCE_M) : MIN_CLEARANCE_M;
        const height = Math.max(heightOf(building, style), high + clearance - low);
        const top = low + (isLiftStation ? height * LIFT_STATION_HEIGHT_FACTOR : height);
        return [{ building, footprint, low, top }];
    });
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
